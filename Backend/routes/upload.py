"""
routes/upload.py — POST /api/upload-resume

Flow:
  1. Receive multipart file upload from frontend
  2. parser_service extracts clean text (PDF / DOCX / TXT)
  3. gemini_service sends text + RESUME_PARSE_PROMPT to Gemini 2.5 Flash
  4. chroma_service stores the result for session memory
  5. Return structured JSON + session_id back to frontend
"""

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from pydantic import BaseModel

from services.chroma_service import store_resume
from services.gemini_service import generate_json
from services.parser_service import extract_text_from_file
from utils.prompts import RESUME_PARSE_PROMPT

router = APIRouter()


# ── Response model ─────────────────────────────────────────────────────────────
class ResumeResponse(BaseModel):
    session_id: str
    name: str
    skills: list[str]
    experience: list[str]
    projects: list[str]
    weaknesses: list[str]


@router.post("/upload-resume", response_model=ResumeResponse)
async def upload_resume(
    file: UploadFile = File(...),
    session_id: str = Form(default=None),   # optional — frontend can pass one for continuity
):
    """
    Accept a PDF, DOCX, or TXT resume.
    Parse it to text, send to Gemini, return structured candidate profile.
    """
    # 1. Parse file → plain text
    resume_text = await extract_text_from_file(file)

    # 2. Build prompt and call Gemini
    prompt = RESUME_PARSE_PROMPT.format(resume_text=resume_text[:4000])
    parsed: dict = await generate_json(prompt)

    # 3. Validate minimum fields (defensive — Gemini is usually correct)
    if not isinstance(parsed, dict):
        raise HTTPException(status_code=502, detail="Gemini returned unexpected format for resume parsing.")

    # Normalise: ensure all expected keys exist with correct types
    result = {
        "name":       str(parsed.get("name", "")),
        "skills":     _ensure_list(parsed.get("skills")),
        "experience": _ensure_list(parsed.get("experience")),
        "projects":   _ensure_list(parsed.get("projects")),
        "weaknesses": _ensure_list(parsed.get("weaknesses")),
    }

    # 4. Persist to ChromaDB
    sid = store_resume(resume_text, result, session_id)

    return ResumeResponse(session_id=sid, **result)


def _ensure_list(value) -> list[str]:
    """Coerce value to a list of strings regardless of what Gemini returned."""
    if isinstance(value, list):
        return [str(v) for v in value]
    if isinstance(value, str):
        return [value] if value else []
    return []
