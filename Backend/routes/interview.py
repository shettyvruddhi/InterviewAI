"""
routes/interview.py — Question generation, adaptive mock interviews, evaluation and history.

Endpoints:
  POST /api/generate-questions     → personalised questions (difficulty, category, count, uniqueness)
  POST /api/evaluate-answer        → score an answer on 6 dimensions with AI feedback
  POST /api/mock/start             → start a mock interview, returns interview_id + first question
  POST /api/mock/next-question     → adaptive next question based on the previous evaluation
  POST /api/mock/report            → final report built from the stored evaluations
  GET  /api/history/{session_id}   → raw evaluations for a resume session
  GET  /api/sessions               → interview summaries for the History page
  GET  /api/interviews/{id}        → detailed report for one interview
  GET  /api/weaknesses             → recurring weak topics / dimensions across interviews
"""

import logging
import random
import re
import uuid
from collections import OrderedDict, deque
from typing import Annotated, Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field, StringConstraints

from services.chroma_service import (
    get_all_sessions,
    get_interview_evaluations,
    get_interview_report,
    get_session_history,
    get_weaknesses,
    store_answer_evaluation,
    store_interview_report,
    summarize_interview,
)
from services.gemini_service import generate_json
from utils.errors import AppError
from utils.prompts import (
    ANSWER_EVALUATION_PROMPT,
    CATEGORY_GUIDE,
    DATA_GUARD,
    DIFFICULTY_GUIDE,
    INTERVIEW_REPORT_PROMPT,
    NEXT_QUESTION_PROMPT,
    QUESTION_GENERATION_PROMPT,
    QUESTION_STYLES,
)
from utils.scoring import DIMENSIONS, adapt_difficulty, category_scores, overall_score
from utils.validation import clean_str, fence, join_items, require_int, str_list

logger = logging.getLogger("interviewiq.interview")
router = APIRouter()

Difficulty = Literal["beginner", "intermediate", "advanced"]
Category = Literal[
    "behavioral", "technical", "resume", "project", "role", "scenario",
    "system-design", "problem-solving", "weak-areas", "mixed",
]
InterviewType = Literal["technical", "behavioral", "mixed", "role"]
Item = Annotated[str, StringConstraints(max_length=400)]
ItemList = Annotated[list[Item], Field(max_length=40)]
QuestionList = Annotated[list[Annotated[str, StringConstraints(max_length=600)]], Field(max_length=100)]

_INTERVIEW_CATEGORY: dict[str, str] = {
    "technical": "technical", "behavioral": "behavioral", "mixed": "mixed", "role": "role",
}

# Questions already served per resume session (in-process; complements the
# client-supplied previous_questions list so repeats are avoided even across tabs).
# Bounded LRU so a long-running server doesn't grow this map forever.
_served: "OrderedDict[str, deque]" = OrderedDict()
_SERVED_MAX_SESSIONS = 500


# ── Models ────────────────────────────────────────────────────────────────────

class CandidateContext(BaseModel):
    session_id: str | None = Field(default=None, max_length=64)
    role: str = Field(default="", max_length=200)
    skills: ItemList
    experience: ItemList = []
    projects: ItemList = []
    experience_level: str = Field(default="", max_length=40)
    jd_summary: str = Field(default="", max_length=6000)


class GenerateQuestionsRequest(BaseModel):
    skills: ItemList
    projects: ItemList = []
    jd_summary: str = Field(default="", max_length=6000)
    session_id: str | None = Field(default=None, max_length=64)
    experience: ItemList = []
    role: str = Field(default="", max_length=200)
    experience_level: str = Field(default="", max_length=40)
    difficulty: Difficulty = "intermediate"
    category: Category = "mixed"
    count: int = Field(default=5, ge=1, le=15)
    previous_questions: QuestionList = []
    focus_topics: Annotated[list[Annotated[str, StringConstraints(max_length=100)]], Field(max_length=10)] = []


class QuestionItem(BaseModel):
    id: str
    question: str
    category: str
    difficulty: str
    topics: list[str]
    whyThisQuestion: str
    source: str


class GenerateQuestionsResponse(BaseModel):
    questions: list[QuestionItem]
    warning: str | None = None


class EvaluateAnswerRequest(BaseModel):
    question: str = Field(max_length=1000)
    answer: str = Field(max_length=8000)
    session_id: str | None = Field(default=None, max_length=64)
    interview_id: str | None = Field(default=None, max_length=64)
    question_index: int | None = Field(default=None, ge=0, le=50)
    role: str = Field(default="", max_length=200)
    difficulty: Difficulty = "intermediate"
    interview_type: str = Field(default="", max_length=40)
    topics: Annotated[list[Annotated[str, StringConstraints(max_length=100)]], Field(max_length=6)] = []


class EvaluateAnswerResponse(BaseModel):
    confidence: int
    clarity: int
    technicalDepth: int
    technicalAccuracy: int
    structure: int
    relevance: int
    overallScore: int
    feedback: str
    improvedAnswer: str
    strengths: list[str]
    improvements: list[str]
    strongTopics: list[str]
    weakTopics: list[str]


class MockStartRequest(BaseModel):
    context: CandidateContext
    difficulty: Difficulty = "intermediate"
    interview_type: InterviewType = "mixed"
    count: Literal[5, 10, 15] = 5


class MockStartResponse(BaseModel):
    interview_id: str
    question: QuestionItem


class AskedQuestion(BaseModel):
    question: str = Field(max_length=1000)
    topics: Annotated[list[Annotated[str, StringConstraints(max_length=100)]], Field(max_length=6)] = []
    difficulty: Difficulty = "intermediate"
    score: int | None = Field(default=None, ge=0, le=100)  # None = skipped
    weakTopics: Annotated[list[Annotated[str, StringConstraints(max_length=100)]], Field(max_length=6)] = []


class NextQuestionRequest(BaseModel):
    context: CandidateContext
    interview_type: InterviewType = "mixed"
    asked: Annotated[list[AskedQuestion], Field(min_length=1, max_length=20)]


class Adaptation(BaseModel):
    action: Literal["harder", "follow-up", "steady"]
    previousScore: int | None
    fromDifficulty: str
    toDifficulty: str
    reason: str


class NextQuestionResponse(BaseModel):
    question: QuestionItem
    adaptation: Adaptation


class ReportRequest(BaseModel):
    interview_id: str = Field(max_length=64)
    role: str = Field(default="", max_length=200)


# ── Helpers: uniqueness ───────────────────────────────────────────────────────

_WORD_RE = re.compile(r"[a-z0-9+#]+")
_STOP = {"the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with", "you", "your", "how", "what",
         "why", "would", "do", "did", "is", "are", "can", "could", "this", "that", "it", "me", "about", "when"}


def _tokens(text: str) -> set[str]:
    return {w for w in _WORD_RE.findall(text.lower()) if w not in _STOP}


def _is_duplicate(question: str, existing: list[set[str]]) -> bool:
    toks = _tokens(question)
    if len(toks) < 2:
        return True
    for other in existing:
        overlap = len(toks & other) / max(1, len(toks | other))
        if overlap >= 0.6 or toks <= other or other <= toks:
            return True
    return False


def _remember(session_id: str | None, questions: list[str]) -> None:
    if session_id:
        _served.setdefault(session_id, deque(maxlen=200)).extend(questions)
        _served.move_to_end(session_id)
        while len(_served) > _SERVED_MAX_SESSIONS:
            _served.popitem(last=False)


def _avoid_list(session_id: str | None, previous: list[str]) -> list[str]:
    served = list(_served.get(session_id, [])) if session_id else []
    seen, out = set(), []
    for q in reversed(served + previous):  # most recent first
        key = q.strip().lower()
        if key and key not in seen:
            seen.add(key)
            out.append(q)
    return out[:60]


def _question_item(raw: dict, category: str, difficulty: str) -> QuestionItem | None:
    text = clean_str(raw.get("question"))
    if not text:
        return None
    return QuestionItem(
        id=uuid.uuid4().hex[:10],
        question=text,
        category=category,
        difficulty=difficulty,
        topics=str_list(raw.get("topics"), limit=3),
        whyThisQuestion=clean_str(raw.get("whyThisQuestion")),
        source=_SOURCE_ALIASES.get(clean_str(raw.get("source")).lower(), "role"),
    )


_SOURCE_ALIASES = {
    "resume": "resume", "experience": "resume", "skills": "resume",
    "project": "project", "projects": "project",
    "jd": "jd", "job": "jd", "job description": "jd",
    "role": "role", "weakness": "weakness", "weak-areas": "weakness",
}


async def _generate_batch(
    *, skills, projects, experience, jd_summary, role, experience_level,
    difficulty: str, category: str, count: int, avoid: list[str], focus_topics: list[str],
) -> tuple[list[QuestionItem], str | None]:
    """
    Generate `count` unique questions. Uniqueness comes from several layers:
    a randomised focus subset of the resume, randomised question styles, a
    variation seed, an explicit avoid-list, and token-overlap de-duplication
    against both the avoid-list and the batch itself (with top-up retries).
    """
    existing = [_tokens(q) for q in avoid]
    collected: list[QuestionItem] = []
    pool = list(projects) + list(skills)

    for _attempt in range(3):
        need = count - len(collected)
        if need <= 0:
            break
        ask_for = min(need + 2, 17)  # over-generate a little, then sample

        focus = focus_topics or random.sample(pool, k=min(len(pool), 4))
        prompt = QUESTION_GENERATION_PROMPT.format(
            guard=DATA_GUARD,
            role=fence(role, 200) or "Software Engineer",
            difficulty_guide=DIFFICULTY_GUIDE[difficulty],
            category_guide=CATEGORY_GUIDE[category],
            experience_level=fence(experience_level, 40) or "unknown",
            min_personal=max(1, (ask_for * 2) // 3) if category not in ("behavioral", "problem-solving") else max(1, ask_for // 2),
            focus_areas=", ".join(fence(f, 150) for f in focus) or "the candidate's strongest skills",
            styles="; ".join(random.sample(QUESTION_STYLES, k=4)),
            count=ask_for,
            avoid="\n".join(f"- {fence(q, 300)}" for q in (avoid + [c.question for c in collected])[:60]) or "None yet",
            skills=join_items(skills, sep=", "),
            experience=join_items(experience),
            projects=join_items(projects),
            jd_summary=fence(jd_summary, 3000) or "Not provided",
            seed=uuid.uuid4().hex[:8],
        )
        parsed = await generate_json(prompt, temperature=0.9, required_keys=("questions",))

        fresh: list[QuestionItem] = []
        for raw in parsed.get("questions") or []:
            item = _question_item(raw, category, difficulty) if isinstance(raw, dict) else None
            if item and not _is_duplicate(item.question, existing):
                existing.append(_tokens(item.question))
                fresh.append(item)
        random.shuffle(fresh)
        collected.extend(fresh[:need])

    if not collected:
        raise AppError(502, "The AI could not generate new, non-repeating questions. Please try again.", "ai_incomplete")
    warning = None
    if len(collected) < count:
        warning = f"Only {len(collected)} unique questions could be generated without repeating earlier ones."
    return collected, warning


# ── POST /generate-questions ──────────────────────────────────────────────────

@router.post("/generate-questions", response_model=GenerateQuestionsResponse)
async def generate_questions(body: GenerateQuestionsRequest):
    """Generate personalised, non-repeating interview questions."""
    if not body.skills:
        raise AppError(400, "Upload a resume first — questions are generated from your skills and projects.", "no_resume")
    if body.category == "weak-areas" and not body.focus_topics:
        raise AppError(400, "No weak areas to practise yet. Complete a mock interview first.", "no_weak_areas")

    questions, warning = await _generate_batch(
        skills=body.skills, projects=body.projects, experience=body.experience,
        jd_summary=body.jd_summary, role=body.role, experience_level=body.experience_level,
        difficulty=body.difficulty, category=body.category, count=body.count,
        avoid=_avoid_list(body.session_id, body.previous_questions), focus_topics=body.focus_topics,
    )
    _remember(body.session_id, [q.question for q in questions])
    return GenerateQuestionsResponse(questions=questions, warning=warning)


# ── POST /evaluate-answer ─────────────────────────────────────────────────────

@router.post("/evaluate-answer", response_model=EvaluateAnswerResponse)
async def evaluate_answer(body: EvaluateAnswerRequest):
    """
    Score a candidate's answer on six dimensions and return actionable feedback.
    Stores the result in ChromaDB for history, progress and weakness tracking.
    """
    if not body.question.strip():
        raise AppError(400, "question cannot be empty.", "bad_request")
    if len(body.answer.strip()) < 3:
        raise AppError(400, "Please write an answer before submitting.", "empty_answer")

    prompt = ANSWER_EVALUATION_PROMPT.format(
        guard=DATA_GUARD,
        role=fence(body.role, 200) or "Software Engineer",
        difficulty=body.difficulty,
        topics=", ".join(fence(t, 100) for t in body.topics) or "general",
        question=fence(body.question, 1000),
        answer=fence(body.answer, 8000),
    )
    parsed, scores = await generate_json(
        prompt, temperature=0.2, required_keys=(*DIMENSIONS.keys(), "feedback"),
        validate=lambda raw: (raw, {camel: require_int(raw.get(camel), camel, 1, 10) for camel in DIMENSIONS}),
    )
    feedback = clean_str(parsed.get("feedback"))
    improved = clean_str(parsed.get("improvedAnswer"))
    if not feedback:
        raise AppError(502, "The AI evaluation was incomplete. Please submit again.", "ai_incomplete")

    result = EvaluateAnswerResponse(
        **scores,
        overallScore=overall_score({snake: scores[camel] for camel, snake in DIMENSIONS.items()}),
        feedback=feedback,
        improvedAnswer=improved,
        strengths=str_list(parsed.get("strengths"), limit=3),
        improvements=str_list(parsed.get("improvements"), limit=3),
        strongTopics=str_list(parsed.get("strongTopics"), limit=4),
        weakTopics=str_list(parsed.get("weakTopics"), limit=4),
    )

    if body.session_id:
        store_answer_evaluation(
            session_id=body.session_id,
            question=body.question,
            answer=body.answer,
            evaluation=result.model_dump(),
            context={
                "interview_id": body.interview_id,
                "question_index": body.question_index,
                "role": body.role or None,
                "difficulty": body.difficulty,
                "interview_type": body.interview_type or None,
                "topics": body.topics,
            },
        )

    return result


# ── Mock interview ────────────────────────────────────────────────────────────

@router.post("/mock/start", response_model=MockStartResponse)
async def mock_start(body: MockStartRequest):
    """Create an interview id and generate the first personalised question."""
    ctx = body.context
    if not ctx.skills:
        raise AppError(400, "Upload a resume first — the interview is built from your resume.", "no_resume")
    if not ctx.session_id:
        raise AppError(400, "A resume session is required so results can be saved to your history.", "no_session")

    questions, _ = await _generate_batch(
        skills=ctx.skills, projects=ctx.projects, experience=ctx.experience,
        jd_summary=ctx.jd_summary, role=ctx.role, experience_level=ctx.experience_level,
        difficulty=body.difficulty, category=_INTERVIEW_CATEGORY[body.interview_type], count=1,
        avoid=_avoid_list(ctx.session_id, []), focus_topics=[],
    )
    _remember(ctx.session_id, [questions[0].question])
    return MockStartResponse(interview_id=uuid.uuid4().hex, question=questions[0])


@router.post("/mock/next-question", response_model=NextQuestionResponse)
async def mock_next_question(body: NextQuestionRequest):
    """
    Adaptive step: the previous answer's score decides the next difficulty and
    focus (strong → harder, weak → follow-up on the weakness, otherwise new topic).
    """
    ctx = body.context
    last = body.asked[-1]
    next_difficulty, action = adapt_difficulty(last.difficulty, last.score)
    topics = ", ".join(last.topics) or "the previous topic"
    weak = ", ".join(last.weakTopics) or topics

    if last.score is None:
        instruction = "The candidate skipped the previous question. Move to a different topic from their resume or the JD."
        reason = "Previous question was skipped — moving to a new topic at the same level."
    elif action == "harder":
        instruction = (f"The candidate answered the previous question on {topics} strongly ({last.score}/100). "
                       f"Go one level deeper: a more advanced aspect of {topics} or a closely related harder topic.")
        reason = f"You scored {last.score}/100 on {topics}, so the difficulty increases."
    elif action == "follow-up":
        instruction = (f"The candidate struggled with {weak} ({last.score}/100). Ask a follow-up that checks the "
                       f"fundamentals of {weak} from a different angle so they can demonstrate understanding.")
        reason = f"You scored {last.score}/100 — this follow-up revisits {weak} at a more fundamental level."
    else:
        instruction = (f"The previous answer was solid but not outstanding ({last.score}/100). Move to a different "
                       f"topic from the candidate's resume or the JD that has not been covered yet.")
        reason = f"You scored {last.score}/100 — moving to a new topic at the same level."

    category = _INTERVIEW_CATEGORY[body.interview_type]
    asked_texts = [a.question for a in body.asked]
    existing = [_tokens(q) for q in asked_texts]

    item = None
    for _attempt in range(2):
        prompt = NEXT_QUESTION_PROMPT.format(
            guard=DATA_GUARD,
            role=fence(ctx.role, 200) or "Software Engineer",
            interview_type=body.interview_type,
            difficulty_guide=DIFFICULTY_GUIDE[next_difficulty],
            adaptation_instruction=fence(instruction, 800),
            style=random.choice(QUESTION_STYLES),
            asked="\n".join(f"- {fence(q, 300)}" for q in asked_texts),
            skills=join_items(ctx.skills, sep=", "),
            experience=join_items(ctx.experience),
            projects=join_items(ctx.projects),
            jd_summary=fence(ctx.jd_summary, 3000) or "Not provided",
        )
        parsed = await generate_json(prompt, temperature=0.8, required_keys=("question",))
        candidate = _question_item(parsed, category, next_difficulty)
        if candidate and not _is_duplicate(candidate.question, existing):
            item = candidate
            break

    if item is None:
        raise AppError(502, "The AI could not produce a new question. Please try again.", "ai_incomplete")

    _remember(ctx.session_id, [item.question])
    return NextQuestionResponse(
        question=item,
        adaptation=Adaptation(
            action=action, previousScore=last.score,
            fromDifficulty=last.difficulty, toDifficulty=next_difficulty, reason=reason,
        ),
    )


def _question_from_document(doc: str) -> str:
    return doc.split("\nA:", 1)[0].removeprefix("Q: ").strip() if doc else ""


def _split_topics(value) -> list[str]:
    return [t for t in str(value or "").split("|") if t]


def _build_report(interview_id: str, evals: list[dict], role: str) -> dict:
    """Deterministic part of the report — computed only from stored evaluations."""
    results = []
    for i, e in enumerate(evals, start=1):
        results.append({
            "index": i,
            "question": _question_from_document(e.get("document", "")),
            "topics": _split_topics(e.get("topics")),
            "difficulty": e.get("difficulty", ""),
            "score": overall_score(e),
            "feedback": e.get("feedback", ""),
            "weakTopics": _split_topics(e.get("weak_topics")),
            "strongTopics": _split_topics(e.get("strong_topics")),
        })
    summary = summarize_interview(interview_id, evals, None, None, False)
    return {
        "interview_id": interview_id,
        "role": role or summary["role"],
        "difficulty": summary["difficulty"],
        "interview_type": summary["interview_type"],
        "date": summary["stored_at"],
        "overallScore": summary["score"],
        "categories": category_scores(evals),
        "strongAreas": summary["strongTopics"],
        "weakAreas": summary["weakTopics"],
        "questions": results,
        "summary": None,
        "recommendedPractice": [],
        "aiSummaryError": None,
    }


@router.post("/mock/report")
async def mock_report(body: ReportRequest):
    """
    Build the final interview report. Scores, categories and strong/weak areas
    are computed from the stored evaluations; Gemini only writes the summary and
    practice recommendations. If that AI step fails, the real numbers are still
    returned with a clear note.
    """
    evals = get_interview_evaluations(body.interview_id)
    if not evals:
        raise AppError(404, "No evaluated answers were found for this interview.", "not_found")

    cached = get_interview_report(body.interview_id)
    if cached and len(cached.get("questions", [])) == len(evals) and cached.get("summary"):
        return cached

    report = _build_report(body.interview_id, evals, body.role)
    prompt = INTERVIEW_REPORT_PROMPT.format(
        guard=DATA_GUARD,
        role=fence(report["role"], 200) or "Software Engineer",
        weak_topics=", ".join(report["weakAreas"]) or "none flagged",
        strong_topics=", ".join(report["strongAreas"]) or "none flagged",
        results="\n".join(
            f"Q{r['index']} [{', '.join(r['topics'])}] score {r['score']}: {fence(r['question'], 300)} "
            f"| feedback: {fence(r['feedback'], 400)}"
            for r in report["questions"]
        ),
    )
    try:
        parsed = await generate_json(prompt, temperature=0.3, required_keys=("summary",))
        report["summary"] = clean_str(parsed.get("summary")) or None
        report["recommendedPractice"] = [
            {"title": clean_str(p.get("title")), "detail": clean_str(p.get("detail"))}
            for p in parsed.get("recommendedPractice") or [] if isinstance(p, dict) and clean_str(p.get("title"))
        ][:3]
    except AppError as exc:
        report["aiSummaryError"] = exc.message

    store_interview_report(body.interview_id, report)
    return report


# ── History ───────────────────────────────────────────────────────────────────

@router.get("/history/{session_id}")
async def get_history(session_id: str):
    """Return all stored answer evaluations for a given session."""
    return {"session_id": session_id, "evaluations": get_session_history(session_id[:64])}


@router.get("/sessions")
async def list_sessions():
    """Return a summary list of all interview sessions stored in ChromaDB."""
    return {"sessions": get_all_sessions()}


@router.get("/interviews/{interview_id}")
async def interview_detail(interview_id: str):
    """Detailed report for one interview (stored report if present, else rebuilt)."""
    interview_id = interview_id[:64]
    evals = get_interview_evaluations(interview_id)
    if not evals:
        raise AppError(404, "Interview not found.", "not_found")
    stored = get_interview_report(interview_id)
    report = _build_report(interview_id, evals, "")
    if stored:
        report["summary"] = stored.get("summary")
        report["recommendedPractice"] = stored.get("recommendedPractice", [])
    return report


@router.get("/weaknesses")
async def weaknesses():
    """Recurring weaknesses derived from real stored evaluations."""
    return get_weaknesses()
