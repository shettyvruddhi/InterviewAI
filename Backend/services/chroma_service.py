"""
services/chroma_service.py — ChromaDB vector store integration.

What this does:
  ChromaDB stores resumes, job descriptions, match analyses and interview
  evaluations so the app can show history, progress and recurring weaknesses
  across visits.

Collections used:
  - resumes            : one document per parsed resume (id = session_id)
  - job_descriptions   : latest analysed JD per session (id = session_id)
  - analyses           : latest resume↔JD match result per session (id = session_id)
  - interview_sessions : one document per evaluate-answer call
                         (grouped by interview_id; older records only have session_id)
  - interview_reports  : final mock-interview report (id = interview_id)

ChromaDB runs embedded (in-process) and persists to disk at CHROMA_PERSIST_DIR.
No separate server is needed for development. Existing records written by the
previous version remain readable — new metadata keys are optional everywhere.
"""

import json
import logging
import os
import uuid
from collections import Counter
from datetime import datetime, timezone

import chromadb
from chromadb.config import Settings
from dotenv import load_dotenv

from utils.errors import AppError
from utils.scoring import DIMENSIONS, WEAK_ANSWER, category_scores, overall_score, status_for

load_dotenv()

logger = logging.getLogger("interviewiq.chroma")

_persist_dir = os.getenv("CHROMA_PERSIST_DIR", "./chroma_data")

# ── Single client instance (reused across requests) ───────────────────────────
_client = chromadb.PersistentClient(
    path=_persist_dir,
    settings=Settings(anonymized_telemetry=False),
)

# ── Collections ───────────────────────────────────────────────────────────────
_resumes_col = _client.get_or_create_collection("resumes")
_jd_col = _client.get_or_create_collection("job_descriptions")
_analyses_col = _client.get_or_create_collection("analyses")
_sessions_col = _client.get_or_create_collection("interview_sessions")
_reports_col = _client.get_or_create_collection("interview_reports")

_SEP = "|"


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _meta(data: dict) -> dict:
    """ChromaDB metadata only accepts str/int/float/bool — drop None values."""
    return {k: v for k, v in data.items() if v is not None}


def _join(items: list[str] | None) -> str:
    return _SEP.join(i.replace(_SEP, "/") for i in (items or []))


def _split(value) -> list[str]:
    return [v for v in str(value or "").split(_SEP) if v]


def _db_error(operation: str, exc: Exception) -> AppError:
    """
    Log a ChromaDB failure and return a user-safe error. Failures are surfaced,
    never swallowed: an unreadable database must not look like "no history yet",
    and a failed write must not report success.
    """
    logger.error("ChromaDB %s failed: %s: %s", operation, type(exc).__name__, exc)
    return AppError(503, "The history database is unavailable right now. Please try again shortly.", "db_unavailable")


# ── Resume store / retrieval ──────────────────────────────────────────────────

def store_resume(resume_text: str, parsed_data: dict, session_id: str | None = None, ats_score: int | None = None) -> str:
    """
    Persist a parsed resume.
    Returns the session_id (generated if not provided).
    """
    sid = session_id or str(uuid.uuid4())
    try:
        _resumes_col.upsert(
            ids=[sid],
            documents=[resume_text[:8000]],
            metadatas=[_meta({
                "name": parsed_data.get("name", ""),
                "headline": parsed_data.get("headline", ""),
                "experience_level": parsed_data.get("experienceLevel", ""),
                "skills": ", ".join(parsed_data.get("skills", [])),
                "ats_score": ats_score,
                "stored_at": _now(),
            })],
        )
    except Exception as exc:
        raise _db_error("store_resume", exc) from None
    return sid


def get_resume(session_id: str) -> dict | None:
    """Retrieve a stored resume record by session_id."""
    try:
        result = _resumes_col.get(ids=[session_id], include=["documents", "metadatas"])
        if result["ids"]:
            return {"text": result["documents"][0], "metadata": result["metadatas"][0]}
    except Exception as exc:
        # Optional enrichment only (match-score works without the raw text), so
        # this degrades instead of failing the request — but it is logged.
        logger.error("get_resume failed: %s", exc)
    return None


# ── JD store ──────────────────────────────────────────────────────────────────

def store_jd(jd_text: str, parsed_data: dict, session_id: str) -> None:
    """Persist a parsed job description linked to a session."""
    try:
        _jd_col.upsert(
            ids=[session_id],
            documents=[jd_text[:4000]],
            metadatas=[{
                "role_title": parsed_data.get("roleTitle", ""),
                "required_skills": ", ".join(parsed_data.get("requiredSkills", [])),
                "stored_at": _now(),
            }],
        )
    except Exception as exc:
        raise _db_error("store_jd", exc) from None


# ── Match analysis store ──────────────────────────────────────────────────────

def store_analysis(session_id: str, role_title: str, match_score: int, readiness: int | None, missing: list[str]) -> None:
    try:
        _analyses_col.upsert(
            ids=[session_id],
            documents=[f"{role_title}: match {match_score}. Missing: {', '.join(missing)}"],
            metadatas=[_meta({
                "role_title": role_title,
                "match_score": match_score,
                "readiness": readiness,
                "missing_skills": _join(missing),
                "stored_at": _now(),
            })],
        )
    except Exception as exc:
        raise _db_error("store_analysis", exc) from None


def _analyses_by_session() -> dict[str, dict]:
    try:
        res = _analyses_col.get(include=["metadatas"])
        return dict(zip(res.get("ids", []), res.get("metadatas", [])))
    except Exception as exc:
        raise _db_error("read analyses", exc) from None


# ── Interview evaluation store ────────────────────────────────────────────────

def store_answer_evaluation(
    session_id: str,
    question: str,
    answer: str,
    evaluation: dict,
    context: dict | None = None,
) -> None:
    """
    Store each answer evaluation.
    Multiple evaluations per session are stored with unique sub-IDs.
    `context` carries interview_id / role / difficulty / topics for mock interviews.
    """
    ctx = context or {}
    record_id = f"{session_id}_{uuid.uuid4().hex[:8]}"
    scores = {snake: evaluation.get(camel) for camel, snake in DIMENSIONS.items()}
    try:
        _upsert_evaluation(record_id, session_id, question, answer, evaluation, ctx, scores)
    except Exception as exc:
        raise _db_error("store_answer_evaluation", exc) from None


def _upsert_evaluation(record_id, session_id, question, answer, evaluation, ctx, scores) -> None:
    _sessions_col.upsert(
        ids=[record_id],
        documents=[f"Q: {question}\nA: {answer[:3000]}"],
        metadatas=[_meta({
            "session_id": session_id,
            **scores,
            "overall": evaluation.get("overallScore"),
            "interview_id": ctx.get("interview_id"),
            "question_index": ctx.get("question_index"),
            "role": ctx.get("role"),
            "difficulty": ctx.get("difficulty"),
            "interview_type": ctx.get("interview_type"),
            "topics": _join(ctx.get("topics")),
            "strong_topics": _join(evaluation.get("strongTopics")),
            "weak_topics": _join(evaluation.get("weakTopics")),
            "feedback": evaluation.get("feedback", "")[:1000],
            "stored_at": _now(),
        })],
    )


def _all_evaluations(where: dict | None = None) -> list[dict]:
    try:
        res = _sessions_col.get(where=where, include=["documents", "metadatas"]) if where \
            else _sessions_col.get(include=["documents", "metadatas"])
    except Exception as exc:
        raise _db_error("read evaluations", exc) from None
    return [{"document": d, **(m or {})} for d, m in zip(res.get("documents", []), res.get("metadatas", []))]


def get_session_history(session_id: str) -> list[dict]:
    """Retrieve all answer evaluations for a resume session."""
    return _all_evaluations({"session_id": session_id})


def get_interview_evaluations(interview_id: str) -> list[dict]:
    evals = _all_evaluations({"interview_id": interview_id})
    if not evals:  # legacy sessions are keyed by session_id only
        evals = [e for e in _all_evaluations({"session_id": interview_id}) if not e.get("interview_id")]
    evals.sort(key=lambda e: (e.get("question_index", 0), e.get("stored_at", "")))
    return evals


# ── Interview reports ─────────────────────────────────────────────────────────

def store_interview_report(interview_id: str, report: dict) -> None:
    try:
        _reports_col.upsert(
            ids=[interview_id],
            documents=[report.get("summary", "") or "Interview report"],
            metadatas=[{"report_json": json.dumps(report), "stored_at": _now()}],
        )
    except Exception as exc:
        raise _db_error("store_interview_report", exc) from None


def get_interview_report(interview_id: str) -> dict | None:
    try:
        res = _reports_col.get(ids=[interview_id], include=["metadatas"])
        if res["ids"]:
            return json.loads(res["metadatas"][0]["report_json"])
    except (ValueError, KeyError, TypeError) as exc:  # corrupt stored JSON → rebuild instead
        logger.warning("Stored report for %s is unreadable: %s", interview_id, exc)
    except Exception as exc:
        raise _db_error("read report", exc) from None
    return None


def _report_ids() -> set[str]:
    try:
        return set(_reports_col.get(include=[]).get("ids", []))
    except Exception as exc:
        raise _db_error("read report ids", exc) from None


# ── Aggregations for History / Progress / Weakness tracker ────────────────────

def _top_topics(evals: list[dict], key: str, n: int = 4) -> list[str]:
    counter: Counter = Counter()
    display: dict[str, str] = {}
    for e in evals:
        for t in _split(e.get(key)):
            counter[t.lower()] += 1
            display[t.lower()] = t
    return [display[k] for k, _ in counter.most_common(n)]


def summarize_interview(group_id: str, evals: list[dict], resume_meta: dict | None, analysis: dict | None, has_report: bool) -> dict:
    scores = [s for s in (overall_score(e) for e in evals) if s is not None]
    score = round(sum(scores) / len(scores)) if scores else None
    dates = sorted(e.get("stored_at", "") for e in evals if e.get("stored_at"))
    first = evals[0] if evals else {}
    is_mock = bool(first.get("interview_id"))
    return {
        "id": group_id,
        "session_id": first.get("session_id", group_id),
        "interview_id": first.get("interview_id"),
        "kind": "mock" if is_mock else "legacy",
        "name": (resume_meta or {}).get("name") or "Interview Session",
        "role": first.get("role") or (analysis or {}).get("role_title") or "",
        "difficulty": first.get("difficulty", ""),
        "interview_type": first.get("interview_type", ""),
        "score": score,
        "status": status_for(score),
        "questions": len(evals),
        "categories": category_scores(evals),
        "strongTopics": _top_topics(evals, "strong_topics"),
        "weakTopics": _top_topics(evals, "weak_topics"),
        "matchScore": (analysis or {}).get("match_score"),
        "started_at": dates[0] if dates else "",
        "stored_at": dates[-1] if dates else "",
        "hasReport": has_report,
    }


def get_all_sessions() -> list[dict]:
    """
    Return real interview sessions built from stored answer evaluations,
    newest first. Mock interviews group by interview_id; records written
    before interview_id existed group by session_id.
    """
    grouped: dict[str, list[dict]] = {}
    for e in _all_evaluations():
        gid = e.get("interview_id") or e.get("session_id")
        if gid:
            grouped.setdefault(gid, []).append(e)

    try:
        res = _resumes_col.get(include=["metadatas"])
        resumes = dict(zip(res.get("ids", []), res.get("metadatas", [])))
    except Exception as exc:
        raise _db_error("read resumes", exc) from None
    analyses = _analyses_by_session()
    reports = _report_ids()

    sessions = []
    for gid, evals in grouped.items():
        sid = evals[0].get("session_id", gid)
        sessions.append(summarize_interview(gid, evals, resumes.get(sid), analyses.get(sid), gid in reports))

    sessions.sort(key=lambda x: x.get("stored_at", ""), reverse=True)
    return sessions


_DIMENSION_WEAKNESSES = [
    ("Communication & structure", ("clarity", "structure")),
    ("Technical accuracy", ("technical_accuracy",)),
    ("Technical depth", ("technical_depth",)),
    ("Confident delivery", ("confidence",)),
    ("Answering the question asked", ("relevance",)),
]


def get_weaknesses() -> dict:
    """
    Recurring weaknesses across all stored evaluations:
      - topics the evaluator flagged as weak, counted per answer
      - scoring dimensions that came in at 5/10 or below
    """
    evals = _all_evaluations()
    topic_counts: Counter = Counter()
    display: dict[str, str] = {}
    last_seen: dict[str, str] = {}

    for e in evals:
        weak = _split(e.get("weak_topics"))
        score = overall_score(e)
        # A topic counts as weak when flagged, or when the whole answer on that topic was weak.
        if not weak and score is not None and score < WEAK_ANSWER:
            weak = _split(e.get("topics"))
        for t in {w.lower(): w for w in weak}.values():
            key = t.lower()
            topic_counts[key] += 1
            display[key] = t
            last_seen[key] = max(last_seen.get(key, ""), e.get("stored_at", ""))

    dims = []
    for label, keys in _DIMENSION_WEAKNESSES:
        count = sum(1 for e in evals if any(isinstance(e.get(k), (int, float)) and 0 < e[k] <= 5 for k in keys))
        if count:
            dims.append({"dimension": label, "count": count})
    dims.sort(key=lambda d: d["count"], reverse=True)

    return {
        "evaluatedAnswers": len(evals),
        "topics": [
            {"topic": display[k], "count": c, "lastSeen": last_seen.get(k, "")}
            for k, c in topic_counts.most_common(10)
        ],
        "dimensions": dims,
    }
