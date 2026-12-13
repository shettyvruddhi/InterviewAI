"""
routes/upload.py — POST /api/upload-resume

Flow:
  1. Receive multipart file upload from frontend
  2. parser_service extracts clean text (PDF / DOCX / TXT) and runs ATS checks
  3. gemini_service sends text + RESUME_PARSE_PROMPT to Gemini
  4. chroma_service stores the result for session memory
  5. Return structured JSON + session_id back to frontend
"""

from fastapi import APIRouter, File, Form, UploadFile
from pydantic import BaseModel

from services.chroma_service import store_resume
from services.gemini_service import generate_json
from services.parser_service import extract_text_from_file, resume_quality
from utils.errors import AppError
from utils.prompts import DATA_GUARD, RESUME_PARSE_PROMPT
from utils.validation import clean_str, fence, optional_int, str_list

router = APIRouter()

_LEVELS = {"entry", "junior", "mid", "senior"}


class AtsCheck(BaseModel):
    id: str
    label: str
    passed: bool
    tip: str


class ResumeQuality(BaseModel):
    score: int
    wordCount: int
    checks: list[AtsCheck]


class ResumeResponse(BaseModel):
    session_id: str
    name: str
    headline: str
    experienceLevel: str
    yearsOfExperience: int | None
    skills: list[str]
    experience: list[str]
    projects: list[str]
    education: list[str]
    weaknesses: list[str]
    resumeQuality: ResumeQuality


@router.post("/upload-resume", response_model=ResumeResponse)
async def upload_resume(
    file: UploadFile = File(...),
    session_id: str | None = Form(default=None, max_length=64),
):
    """
    Accept a PDF, DOCX, or TXT resume.
    Parse it to text, send to Gemini, return a structured candidate profile.
    """
    resume_text = await extract_text_from_file(file)
    quality = resume_quality(resume_text)

    prompt = RESUME_PARSE_PROMPT.format(guard=DATA_GUARD, resume_text=fence(resume_text, 12000))
    # Validated before caching: a reply missing "skills" is retried, never cached.
    parsed = await generate_json(prompt, temperature=0.1, cache=True, required_keys=("skills",))

    skills = str_list(parsed.get("skills"), limit=25)
    if not skills:
        raise AppError(422, "No skills could be identified in this resume. Please check the file content.", "no_skills")

    level = clean_str(parsed.get("experienceLevel")).lower()
    result = {
        "name": clean_str(parsed.get("name")),
        "headline": clean_str(parsed.get("headline")),
        # Unknown level stays empty (the UI hides it, prompts say "unknown")
        # instead of silently claiming "junior".
        "experienceLevel": level if level in _LEVELS else "",
        "yearsOfExperience": optional_int(parsed.get("yearsOfExperience"), 0, 60),
        "skills": skills,
        "experience": str_list(parsed.get("experience"), limit=6),
        "projects": str_list(parsed.get("projects"), limit=6),
        "education": str_list(parsed.get("education"), limit=3),
        "weaknesses": str_list(parsed.get("weaknesses"), limit=5),
    }

    sid = store_resume(resume_text, result, session_id, ats_score=quality["score"])
    return ResumeResponse(session_id=sid, resumeQuality=quality, **result)
