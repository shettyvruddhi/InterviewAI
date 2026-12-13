"""
utils/scoring.py — Deterministic scoring rules shared by routes and storage.

Everything here is plain arithmetic on real AI evaluations; nothing is estimated.
"""

DIFFICULTIES = ["beginner", "intermediate", "advanced"]

# camelCase API field → snake_case ChromaDB metadata key
DIMENSIONS = {
    "confidence": "confidence",
    "technicalAccuracy": "technical_accuracy",
    "technicalDepth": "technical_depth",
    "clarity": "clarity",
    "structure": "structure",
    "relevance": "relevance",
}

# Report categories → the 1-10 dimensions they average
CATEGORIES = {
    "technical": ("technical_accuracy", "technical_depth"),
    "communication": ("clarity", "structure"),
    "confidence": ("confidence",),
    "roleReadiness": ("relevance", "technical_accuracy", "technical_depth"),
}

# Thresholds used for the adaptive interview and weakness tracking (0-100 scale)
STRONG_ANSWER = 75
WEAK_ANSWER = 50


def _avg(values: list[float]) -> float | None:
    return sum(values) / len(values) if values else None


def overall_score(meta: dict) -> int | None:
    """Mean of the available 1-10 dimensions on a stored evaluation, as 0-100."""
    vals = [float(meta[k]) for k in DIMENSIONS.values() if _is_score(meta.get(k))]
    avg = _avg(vals)
    return round(avg * 10) if avg is not None else None


def category_scores(metas: list[dict]) -> dict:
    """Average each report category across evaluations (0-100, None if no data)."""
    out = {}
    for name, keys in CATEGORIES.items():
        vals = [float(m[k]) for m in metas for k in keys if _is_score(m.get(k))]
        avg = _avg(vals)
        out[name] = round(avg * 10) if avg is not None else None
    return out


def status_for(score: int | None) -> str:
    if score is None:
        return "unscored"
    if score >= STRONG_ANSWER:
        return "strong"
    if score >= WEAK_ANSWER:
        return "moderate"
    return "needs-work"


def adapt_difficulty(current: str, last_score: int | None) -> tuple[str, str]:
    """
    Adaptive rule: strong answer → one level harder; weak answer → follow-up on the
    weakness one level easier; otherwise keep the level and move to a new topic.
    Returns (next_difficulty, action) where action ∈ {"harder", "follow-up", "steady"}.
    """
    idx = DIFFICULTIES.index(current) if current in DIFFICULTIES else 1
    if last_score is None:
        return DIFFICULTIES[idx], "steady"
    if last_score >= STRONG_ANSWER:
        return DIFFICULTIES[min(idx + 1, 2)], "harder"
    if last_score < WEAK_ANSWER:
        return DIFFICULTIES[max(idx - 1, 0)], "follow-up"
    return DIFFICULTIES[idx], "steady"


def _is_score(value) -> bool:
    return isinstance(value, (int, float)) and value > 0
