"""
routes/analysis.py — JD analysis and resume-vs-JD match scoring.

Endpoints:
  POST /api/analyze-jd      → parse job description with Gemini
  POST /api/match-score     → compare resume skills vs JD, return match %
"""

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from services.chroma_service import store_jd
from services.gemini_service import generate_json
from utils.prompts import JD_ANALYSIS_PROMPT, MATCH_SCORE_PROMPT

router = APIRouter()


# ── Request / Response models ──────────────────────────────────────────────────

class AnalyzeJDRequest(BaseModel):
    jd_text: str
    session_id: str | None = None


class AnalyzeJDResponse(BaseModel):
    requiredSkills: list[str]
    responsibilities: list[str]
    keywords: list[str]


class MatchScoreRequest(BaseModel):
    resume_skills: list[str]
    resume_experience: list[str]
    jd_skills: list[str]
    jd_keywords: list[str]
    session_id: str | None = None


class MatchScoreResponse(BaseModel):
    matchScore: int
    missingSkills: list[str]
    strengths: list[str]
    suggestions: list[str]


# ── POST /analyze-jd ──────────────────────────────────────────────────────────

@router.post("/analyze-jd", response_model=AnalyzeJDResponse)
async def analyze_jd(body: AnalyzeJDRequest):
    """
    Extract structured information from a raw job description.
    Optionally persists to ChromaDB if session_id is provided.
    """
    if not body.jd_text.strip():
        raise HTTPException(status_code=400, detail="jd_text cannot be empty.")

    prompt = JD_ANALYSIS_PROMPT.format(jd_text=body.jd_text[:4000])
    parsed: dict = await generate_json(prompt)

    result = {
        "requiredSkills":  _ensure_list(parsed.get("requiredSkills")),
        "responsibilities": _ensure_list(parsed.get("responsibilities")),
        "keywords":        _ensure_list(parsed.get("keywords")),
    }

    # Persist if session active
    if body.session_id:
        store_jd(body.jd_text, result, body.session_id)

    return AnalyzeJDResponse(**result)


# ── POST /match-score ─────────────────────────────────────────────────────────

@router.post("/match-score", response_model=MatchScoreResponse)
async def match_score(body: MatchScoreRequest):
    """
    Compare candidate's resume against the parsed JD.
    Returns a match percentage plus actionable skill gap analysis.
    """
    if not body.resume_skills:
        raise HTTPException(status_code=400, detail="resume_skills cannot be empty.")
    if not body.jd_skills:
        raise HTTPException(status_code=400, detail="jd_skills cannot be empty.")

    prompt = MATCH_SCORE_PROMPT.format(
        resume_skills=", ".join(body.resume_skills),
        resume_experience="; ".join(body.resume_experience),
        jd_skills=", ".join(body.jd_skills),
        jd_keywords=", ".join(body.jd_keywords),
    )
    parsed: dict = await generate_json(prompt)

    # Clamp matchScore to 0-100
    score = parsed.get("matchScore", 0)
    try:
        score = max(0, min(100, int(score)))
    except (TypeError, ValueError):
        score = 0

    return MatchScoreResponse(
        matchScore=score,
        missingSkills=_ensure_list(parsed.get("missingSkills")),
        strengths=_ensure_list(parsed.get("strengths")),
        suggestions=_ensure_list(parsed.get("suggestions")),
    )


def _ensure_list(value) -> list[str]:
    if isinstance(value, list):
        return [str(v) for v in value]
    if isinstance(value, str):
        return [value] if value else []
    return []
