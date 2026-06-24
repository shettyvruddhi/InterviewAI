"""
routes/interview.py — Interview question generation, answer evaluation, and history.

Endpoints:
  POST /api/generate-questions  → generate HR + technical + project questions
  POST /api/evaluate-answer     → score a candidate's answer with AI feedback
  GET  /api/history/{session_id}→ retrieve past evaluations from ChromaDB
  GET  /api/sessions            → list all stored sessions
"""

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from services.chroma_service import (
    get_all_sessions,
    get_session_history,
    store_answer_evaluation,
)
from services.gemini_service import generate_json
from utils.prompts import ANSWER_EVALUATION_PROMPT, QUESTION_GENERATION_PROMPT

router = APIRouter()


# ── Request / Response models ──────────────────────────────────────────────────

class GenerateQuestionsRequest(BaseModel):
    skills: list[str]
    projects: list[str]
    jd_summary: str = ""       # optional — the raw JD text or a brief description
    session_id: str | None = None


class GenerateQuestionsResponse(BaseModel):
    hr: list[str]
    technical: list[str]
    project: list[str]


class EvaluateAnswerRequest(BaseModel):
    question: str
    answer: str
    session_id: str | None = None


class EvaluateAnswerResponse(BaseModel):
    confidence: int
    clarity: int
    technicalDepth: int
    feedback: str
    improvedAnswer: str


# ── POST /generate-questions ──────────────────────────────────────────────────

@router.post("/generate-questions", response_model=GenerateQuestionsResponse)
async def generate_questions(body: GenerateQuestionsRequest):
    """
    Generate a personalised set of interview questions based on
    the candidate's skills, projects, and the target JD.
    """
    if not body.skills:
        raise HTTPException(status_code=400, detail="skills list cannot be empty.")

    prompt = QUESTION_GENERATION_PROMPT.format(
        skills=", ".join(body.skills),
        projects="; ".join(body.projects) if body.projects else "Not provided",
        jd_summary=body.jd_summary or "General software engineering role",
    )
    parsed: dict = await generate_json(prompt)

    return GenerateQuestionsResponse(
        hr=_ensure_list(parsed.get("hr")),
        technical=_ensure_list(parsed.get("technical")),
        project=_ensure_list(parsed.get("project")),
    )


# ── POST /evaluate-answer ─────────────────────────────────────────────────────

@router.post("/evaluate-answer", response_model=EvaluateAnswerResponse)
async def evaluate_answer(body: EvaluateAnswerRequest):
    """
    Score a candidate's answer on confidence, clarity, and technical depth.
    Returns a critique + model improved answer.
    Stores the result in ChromaDB for session memory.
    """
    if not body.question.strip():
        raise HTTPException(status_code=400, detail="question cannot be empty.")
    if not body.answer.strip():
        raise HTTPException(status_code=400, detail="answer cannot be empty.")

    prompt = ANSWER_EVALUATION_PROMPT.format(
        question=body.question,
        answer=body.answer,
    )
    parsed: dict = await generate_json(prompt)

    def _clamp(val) -> int:
        try:
            return max(1, min(10, int(val)))
        except (TypeError, ValueError):
            return 5

    result = EvaluateAnswerResponse(
        confidence=_clamp(parsed.get("confidence")),
        clarity=_clamp(parsed.get("clarity")),
        technicalDepth=_clamp(parsed.get("technicalDepth")),
        feedback=str(parsed.get("feedback", "")),
        improvedAnswer=str(parsed.get("improvedAnswer", "")),
    )

    # Persist to ChromaDB for history and memory
    if body.session_id:
        store_answer_evaluation(
            session_id=body.session_id,
            question=body.question,
            answer=body.answer,
            evaluation=result.model_dump(),
        )

    return result


# ── GET /history/{session_id} ─────────────────────────────────────────────────

@router.get("/history/{session_id}")
async def get_history(session_id: str):
    """Return all stored answer evaluations for a given session."""
    history = get_session_history(session_id)
    return {"session_id": session_id, "evaluations": history}


# ── GET /sessions ─────────────────────────────────────────────────────────────

@router.get("/sessions")
async def list_sessions():
    """Return a summary list of all sessions stored in ChromaDB."""
    return {"sessions": get_all_sessions()}


def _ensure_list(value) -> list[str]:
    if isinstance(value, list):
        return [str(v) for v in value]
    if isinstance(value, str):
        return [value] if value else []
    return []
