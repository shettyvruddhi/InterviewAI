"""
main.py — FastAPI application entry point.

Responsibilities:
- Creates the FastAPI app instance
- Configures CORS so the React frontend (localhost:5173) can call the API
- Registers all route modules under their URL prefixes
- Exposes a /health check endpoint
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from routes.upload import router as upload_router
from routes.analysis import router as analysis_router
from routes.interview import router as interview_router

app = FastAPI(
    title="InterviewAI Backend",
    description="AI-powered interview preparation platform using Gemini 2.5 Flash + ChromaDB + LangGraph",
    version="1.0.0",
)

# ── CORS ──────────────────────────────────────────────────────────────────────
# Allow the Vite dev server and any production domain to call the API.
# In production, replace "*" in allow_origins with your real domain.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",   # Vite default
        "http://localhost:3000",   # CRA / alt port
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Routers ───────────────────────────────────────────────────────────────────
app.include_router(upload_router,   prefix="/api", tags=["Resume"])
app.include_router(analysis_router, prefix="/api", tags=["Analysis"])
app.include_router(interview_router,prefix="/api", tags=["Interview"])


# ── Health check ──────────────────────────────────────────────────────────────
@app.get("/health", tags=["Health"])
async def health():
    return {"status": "ok", "service": "InterviewAI Backend"}
