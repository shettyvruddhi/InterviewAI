"""
services/chroma_service.py — ChromaDB vector store integration.

What this does:
  ChromaDB stores embeddings (vector representations) of resumes, job
  descriptions, and interview Q&A so the AI can "remember" past sessions
  and give personalised advice across multiple visits.

Collections used:
  - resumes       : one document per parsed resume
  - job_descriptions : one document per analysed JD
  - interview_sessions : one document per evaluate-answer call

ChromaDB runs embedded (in-process) and persists to disk at CHROMA_PERSIST_DIR.
No separate server is needed for development.
"""

import os
import uuid
from datetime import datetime

import chromadb
from chromadb.config import Settings
from dotenv import load_dotenv

load_dotenv()

_persist_dir = os.getenv("CHROMA_PERSIST_DIR", "./chroma_data")

# ── Single client instance (reused across requests) ───────────────────────────
_client = chromadb.PersistentClient(
    path=_persist_dir,
    settings=Settings(anonymized_telemetry=False),
)

# ── Collections ───────────────────────────────────────────────────────────────
_resumes_col = _client.get_or_create_collection("resumes")
_jd_col = _client.get_or_create_collection("job_descriptions")
_sessions_col = _client.get_or_create_collection("interview_sessions")


# ── Resume store / retrieval ──────────────────────────────────────────────────

def store_resume(resume_text: str, parsed_data: dict, session_id: str | None = None) -> str:
    """
    Persist a parsed resume.
    Returns the session_id (generated if not provided).
    """
    sid = session_id or str(uuid.uuid4())
    _resumes_col.upsert(
        ids=[sid],
        documents=[resume_text[:2000]],          # ChromaDB embeds this
        metadatas=[{
            "name": parsed_data.get("name", ""),
            "skills": ", ".join(parsed_data.get("skills", [])),
            "stored_at": datetime.utcnow().isoformat(),
        }],
    )
    return sid


def get_resume(session_id: str) -> dict | None:
    """Retrieve a stored resume record by session_id."""
    try:
        result = _resumes_col.get(ids=[session_id], include=["documents", "metadatas"])
        if result["ids"]:
            return {
                "text": result["documents"][0],
                "metadata": result["metadatas"][0],
            }
    except Exception:
        pass
    return None


# ── JD store / retrieval ──────────────────────────────────────────────────────

def store_jd(jd_text: str, parsed_data: dict, session_id: str) -> None:
    """Persist a parsed job description linked to a session."""
    _jd_col.upsert(
        ids=[session_id],
        documents=[jd_text[:2000]],
        metadatas=[{
            "required_skills": ", ".join(parsed_data.get("requiredSkills", [])),
            "stored_at": datetime.utcnow().isoformat(),
        }],
    )


# ── Interview session store ───────────────────────────────────────────────────

def store_answer_evaluation(
    session_id: str,
    question: str,
    answer: str,
    evaluation: dict,
) -> None:
    """
    Store each answer evaluation.
    Multiple evaluations per session are stored with unique sub-IDs.
    This builds the "memory" the AI uses to spot recurring weak spots.
    """
    record_id = f"{session_id}_{str(uuid.uuid4())[:8]}"
    _sessions_col.upsert(
        ids=[record_id],
        documents=[f"Q: {question}\nA: {answer}"],
        metadatas=[{
            "session_id": session_id,
            "confidence": evaluation.get("confidence", 0),
            "clarity": evaluation.get("clarity", 0),
            "technical_depth": evaluation.get("technicalDepth", 0),
            "stored_at": datetime.utcnow().isoformat(),
        }],
    )


def get_session_history(session_id: str) -> list[dict]:
    """
    Retrieve all answer evaluations for a session.
    Used on the History page to surface weak-spot insights.
    """
    try:
        result = _sessions_col.get(
            where={"session_id": session_id},
            include=["documents", "metadatas"],
        )
        history = []
        for doc, meta in zip(result["documents"], result["metadatas"]):
            history.append({"document": doc, **meta})
        return history
    except Exception:
        return []


def get_all_sessions() -> list[dict]:
    """
    Return a summary list of all stored sessions for the History page.
    Each item includes the session_id, candidate name, and average scores.
    """
    try:
        result = _resumes_col.get(include=["metadatas"])
        sessions = []
        for rid, meta in zip(result["ids"], result["metadatas"]):
            sessions.append({
                "session_id": rid,
                "name": meta.get("name", "Unknown"),
                "skills": meta.get("skills", ""),
                "stored_at": meta.get("stored_at", ""),
            })
        return sessions
    except Exception:
        return []
