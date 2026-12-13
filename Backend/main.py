"""
main.py — FastAPI application entry point.

Responsibilities:
- Creates the FastAPI app instance
- Configures CORS so the React frontend can call the API (origins from env)
- Registers all route modules under their URL prefixes
- Converts every error into a consistent, user-safe JSON body:
      {"detail": "<message>", "code": "<machine code>"}
  Raw stack traces are logged server-side, never returned to the client.
- Exposes a /health check endpoint
"""

import logging
import os

from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from routes.analysis import router as analysis_router
from routes.interview import router as interview_router
from routes.upload import router as upload_router
from utils.errors import AppError

load_dotenv()
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("interviewiq")

app = FastAPI(
    title="InterviewIQ AI Backend",
    description="AI-powered interview preparation platform using Gemini + ChromaDB",
    version="2.0.0",
)

# ── CORS ──────────────────────────────────────────────────────────────────────
# Comma-separated list in ALLOWED_ORIGINS; defaults cover the Vite dev server.
_origins = [
    o.strip()
    for o in os.getenv(
        "ALLOWED_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173",
    ).split(",")
    if o.strip()
]
logger.info("CORS allowed origins: %s", ", ".join(_origins) or "(none)")
app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins,
    allow_credentials=False,  # no cookies/auth are used
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


# ── Error handling ────────────────────────────────────────────────────────────

@app.exception_handler(AppError)
async def app_error_handler(_: Request, exc: AppError):
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.message, "code": exc.code})


@app.exception_handler(RequestValidationError)
async def validation_error_handler(_: Request, exc: RequestValidationError):
    first = exc.errors()[0] if exc.errors() else {}
    field = ".".join(str(p) for p in first.get("loc", [])[1:]) or "request"
    message = f"Invalid {field}: {first.get('msg', 'invalid value')}"
    return JSONResponse(status_code=422, content={"detail": message, "code": "validation_error"})


@app.exception_handler(StarletteHTTPException)
async def http_error_handler(_: Request, exc: StarletteHTTPException):
    detail = exc.detail if isinstance(exc.detail, str) else "Request failed."
    return JSONResponse(status_code=exc.status_code, content={"detail": detail, "code": "http_error"})


@app.exception_handler(Exception)
async def unhandled_error_handler(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={"detail": "Something went wrong on the server. Please try again.", "code": "server_error"},
    )


# ── Routers ───────────────────────────────────────────────────────────────────
app.include_router(upload_router, prefix="/api", tags=["Resume"])
app.include_router(analysis_router, prefix="/api", tags=["Analysis"])
app.include_router(interview_router, prefix="/api", tags=["Interview"])


# ── Health check ──────────────────────────────────────────────────────────────
@app.get("/health", tags=["Health"])
async def health():
    return {"status": "ok", "service": "InterviewIQ AI Backend", "ai_configured": bool(os.getenv("GEMINI_API_KEY"))}
