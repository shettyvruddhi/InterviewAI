"""
utils/validation.py — Normalisers for AI output and deterministic text helpers.

Every route used to carry its own copy of `_ensure_list`; they live here now.
These helpers coerce *types* (e.g. a list of {"skill": ...} objects into a list
of strings). They never invent values: a required field that is missing or
invalid raises AppError so the UI shows an error instead of an empty result.
"""

import re

from utils.errors import AppError

_ITEM_KEYS = ("skill", "name", "title", "text", "value", "item", "question")


def str_list(value, *, limit: int | None = None) -> list[str]:
    """Coerce a Gemini list field into a de-duplicated list of non-empty strings."""
    if value is None:
        return []
    if isinstance(value, str):
        value = [value] if value.strip() else []
    if not isinstance(value, list):
        return []

    out: list[str] = []
    seen: set[str] = set()
    for item in value:
        if isinstance(item, dict):
            item = next((item[k] for k in _ITEM_KEYS if isinstance(item.get(k), str)), None)
        if not isinstance(item, (str, int, float)):
            continue
        text = str(item).strip()
        key = text.lower()
        if text and key not in seen:
            seen.add(key)
            out.append(text)
    return out[:limit] if limit else out


def _to_number(value) -> float | None:
    """Accept 85, 85.0, "85", "85%" or "85/100"; reject bools, NaN and anything else."""
    if isinstance(value, bool):
        return None
    if isinstance(value, str):
        value = value.strip().removesuffix("%").split("/")[0].strip()
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if number == number else None  # NaN check


def require_int(value, field: str, lo: int, hi: int) -> int:
    """Parse a numeric AI score and clamp it into [lo, hi]; missing → error."""
    number = _to_number(value)
    if number is None:
        raise AppError(502, f"The AI response had an invalid '{field}' value. Please try again.", "ai_invalid_field")
    return max(lo, min(hi, int(round(number))))


def optional_int(value, lo: int, hi: int) -> int | None:
    number = _to_number(value)
    return None if number is None else max(lo, min(hi, int(round(number))))


def clean_str(value, default: str = "") -> str:
    return value.strip() if isinstance(value, str) else default


# ── Deterministic skill matching ──────────────────────────────────────────────

_SUFFIX_RE = re.compile(r"(\.js|js)$")
_NON_ALNUM_RE = re.compile(r"[^a-z0-9+#]")


def normalize_skill(skill: str) -> str:
    """'React.js' → 'react', 'Node JS' → 'node', 'C#' stays 'c#'."""
    s = _NON_ALNUM_RE.sub("", skill.lower().replace(".js", "js"))
    return _SUFFIX_RE.sub("", s) if len(s) > 3 else s


def _term_pattern(skill: str) -> re.Pattern | None:
    """
    Whole-term regex for a skill: 'React' matches 'React Native' and 'react, node'
    but NOT 'JavaScript' for 'Java' or 'ReactiveX' for 'React'. A plural 's'/'es'
    is tolerated, and a long word ending in 's' ('Kubernetes') also matches its
    singular. Short acronyms such as 'AWS' / 'CSS' are never de-pluralised, so
    'CSS' no longer matches a stray 'CS'.
    """
    base = skill.lower().strip()
    if not base:
        return None
    variants = {base}
    if len(base) > 4 and base.endswith("s") and not base.endswith("ss"):
        variants.add(base[:-1])
    alternation = "|".join(re.escape(v) for v in sorted(variants, key=len, reverse=True))
    return re.compile(r"(?<![a-z0-9+#])(?:" + alternation + r")(?:s|es)?(?![a-z0-9+#])")


def skill_present(skill: str, resume_skills: list[str], text_lower: str = "") -> bool:
    n = normalize_skill(skill)
    if not n:
        return False
    # Exact match after normalisation: 'React.js' == 'ReactJS' == 'React'.
    if any(normalize_skill(r) == n for r in resume_skills if r):
        return True
    # Whole-term match, one direction only: a resume skill "React Native" covers
    # "React", but "React" must NOT cover a required "React Testing Library", and
    # "JavaScript" must NOT cover "Java" (the old substring check did both).
    pattern = _term_pattern(skill)
    if pattern is None:
        return False
    if any(pattern.search(r.lower()) for r in resume_skills if r):
        return True
    return bool(text_lower) and pattern.search(text_lower) is not None


def coverage(required: list[str], resume_skills: list[str], resume_text: str = "") -> tuple[int | None, list[str], list[str]]:
    """
    Deterministic share of `required` items found in the resume.
    Returns (percent or None if nothing to compare, found, not_found).
    """
    if not required:
        return None, [], []
    text_lower = resume_text.lower()
    found = [r for r in required if skill_present(r, resume_skills, text_lower)]
    missing = [r for r in required if r not in found]
    return round(100 * len(found) / len(required)), found, missing


# ── Prompt safety ─────────────────────────────────────────────────────────────

def fence(text: str, limit: int) -> str:
    """
    Trim user-provided text and neutralise our delimiter so content inside the
    <<<...>>> blocks can't "close" the block and inject instructions.
    """
    return (text or "")[:limit].replace("<<<", "‹‹‹").replace(">>>", "›››")


def join_items(items: list[str], limit: int = 30, sep: str = "; ") -> str:
    return sep.join(fence(i, 300) for i in items[:limit]) if items else "Not provided"
