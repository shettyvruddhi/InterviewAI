"""
routes/analysis.py — JD analysis, resume-vs-JD matching, role discovery and prep plans.

Endpoints:
  POST /api/analyze-jd          → parse job description with Gemini
  POST /api/match-score         → resume vs JD: match %, categorised skill gaps,
                                  top improvements and an application readiness score
  POST /api/recommend-roles     → rank catalog roles against the candidate's real resume
  POST /api/preparation-plan    → personalised N-day interview preparation plan
"""

from typing import Annotated, Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field, StringConstraints

from services.chroma_service import get_resume, get_session_history, store_analysis, store_jd
from services.gemini_service import generate_json
from services.parser_service import resume_quality
from utils.errors import AppError
from utils.prompts import (
    DATA_GUARD,
    JD_ANALYSIS_PROMPT,
    MATCH_SCORE_PROMPT,
    PREP_PLAN_PROMPT,
    ROLE_RECOMMENDATION_PROMPT,
)
from utils.scoring import overall_score
from utils.validation import clean_str, coverage, fence, join_items, require_int, str_list

router = APIRouter()

Item = Annotated[str, StringConstraints(max_length=400)]
ItemList = Annotated[list[Item], Field(max_length=40)]


# ── Request / Response models ──────────────────────────────────────────────────

class AnalyzeJDRequest(BaseModel):
    jd_text: str = Field(max_length=20000)
    session_id: str | None = Field(default=None, max_length=64)


class AnalyzeJDResponse(BaseModel):
    roleTitle: str
    seniority: str
    requiredSkills: list[str]
    preferredSkills: list[str]
    responsibilities: list[str]
    keywords: list[str]


class MatchScoreRequest(BaseModel):
    resume_skills: ItemList
    resume_experience: ItemList = []
    jd_skills: ItemList
    jd_keywords: ItemList = []
    session_id: str | None = Field(default=None, max_length=64)
    # Optional richer context (added in v2; older clients may omit them)
    resume_projects: ItemList = []
    preferred_skills: ItemList = []
    jd_responsibilities: ItemList = []
    role_title: str = Field(default="", max_length=200)
    experience_level: str = Field(default="", max_length=40)


class SkillGap(BaseModel):
    skill: str
    importance: Literal["critical", "moderate"]
    reason: str
    recommendation: str


class StrongArea(BaseModel):
    skill: str
    evidence: str


class Improvement(BaseModel):
    title: str
    detail: str


class ReadinessComponent(BaseModel):
    key: str
    label: str
    value: int
    method: Literal["ai", "deterministic"]
    weight: float
    description: str


class Readiness(BaseModel):
    score: int
    label: str
    components: list[ReadinessComponent]


class Deterministic(BaseModel):
    requiredSkillsCoverage: int | None
    matchedRequired: list[str]
    missingRequired: list[str]
    keywordCoverage: int | None
    atsScore: int | None


class MatchScoreResponse(BaseModel):
    matchScore: int
    missingSkills: list[str]
    strengths: list[str]
    suggestions: list[str]
    skillsMatch: int
    experienceMatch: int
    projectsMatch: int
    verdict: str
    skillGaps: list[SkillGap]
    strongAreas: list[StrongArea]
    topImprovements: list[Improvement]
    deterministic: Deterministic
    readiness: Readiness


class RoleOption(BaseModel):
    role: str = Field(max_length=80)
    skills: Annotated[list[Annotated[str, StringConstraints(max_length=60)]], Field(max_length=15)] = []


class RecommendRolesRequest(BaseModel):
    skills: ItemList
    experience: ItemList = []
    projects: ItemList = []
    experience_level: str = Field(default="", max_length=40)
    roles: Annotated[list[RoleOption], Field(min_length=1, max_length=40)]
    top_n: int = Field(default=5, ge=1, le=8)


class RoleRecommendation(BaseModel):
    role: str
    score: int
    reason: str
    matchedSkills: list[str]
    missingSkills: list[str]
    skillOverlap: int


class RecommendRolesResponse(BaseModel):
    recommendations: list[RoleRecommendation]


class GapInput(BaseModel):
    skill: str = Field(max_length=100)
    importance: str = Field(default="moderate", max_length=20)


class PrepPlanRequest(BaseModel):
    role: str = Field(max_length=200)
    skills: ItemList
    experience: ItemList = []
    projects: ItemList = []
    experience_level: str = Field(default="", max_length=40)
    jd_skills: ItemList = []
    responsibilities: ItemList = []
    skill_gaps: Annotated[list[GapInput], Field(max_length=30)] = []
    days: Literal[3, 5, 7, 10, 14] = 7
    regenerate: bool = False


class PlanDay(BaseModel):
    day: int
    focus: str
    goals: list[str]
    tasks: list[str]
    practiceQuestion: str


class PrepPlanResponse(BaseModel):
    title: str
    summary: str
    days: list[PlanDay]


# ── POST /analyze-jd ──────────────────────────────────────────────────────────

@router.post("/analyze-jd", response_model=AnalyzeJDResponse)
async def analyze_jd(body: AnalyzeJDRequest):
    """Extract structured information from a raw job description."""
    if len(body.jd_text.strip()) < 30:
        raise AppError(400, "Please paste a fuller job description (at least a few sentences).", "jd_too_short")

    # Send the whole JD (the request model already caps it at 20,000 chars) — the old
    # 8,000-char cut could drop a "Requirements" section at the end of a long JD.
    prompt = JD_ANALYSIS_PROMPT.format(guard=DATA_GUARD, jd_text=fence(body.jd_text, 20000))
    # All six keys are validated before the result is cached, so a malformed or
    # partial reply is retried / rejected instead of being reused.
    parsed = await generate_json(
        prompt, temperature=0.1, cache=True,
        required_keys=("roleTitle", "requiredSkills", "preferredSkills", "responsibilities", "keywords"),
    )

    required = str_list(parsed.get("requiredSkills"), limit=30)
    required_lower = {s.lower() for s in required}
    result = {
        "roleTitle": clean_str(parsed.get("roleTitle"), "Target role"),
        "seniority": clean_str(parsed.get("seniority"), "unspecified"),
        "requiredSkills": required,
        "preferredSkills": [s for s in str_list(parsed.get("preferredSkills"), limit=20) if s.lower() not in required_lower],
        "responsibilities": str_list(parsed.get("responsibilities"), limit=12),
        "keywords": str_list(parsed.get("keywords"), limit=15),
    }
    if not result["requiredSkills"]:
        raise AppError(422, "No skills or requirements could be identified in this job description.", "jd_no_skills")

    if body.session_id:
        store_jd(body.jd_text, result, body.session_id)

    return AnalyzeJDResponse(**result)


# ── POST /match-score ─────────────────────────────────────────────────────────

_WEIGHTS = {
    "resumeMatch": 0.25,
    "requiredSkills": 0.20,
    "experience": 0.15,
    "projects": 0.10,
    "keywords": 0.10,
    "ats": 0.10,
    "interview": 0.10,
}


@router.post("/match-score", response_model=MatchScoreResponse)
async def match_score(body: MatchScoreRequest):
    """
    Compare the candidate's resume against the parsed JD.
    AI estimates (match, skills/experience/project fit, gaps) are combined with
    deterministic checks (skill & keyword coverage, ATS rules, past interview scores).
    """
    if not body.resume_skills:
        raise AppError(400, "resume_skills cannot be empty. Upload a resume first.", "no_resume")
    if not body.jd_skills:
        raise AppError(400, "jd_skills cannot be empty. Analyze a job description first.", "no_jd")

    stored = get_resume(body.session_id) if body.session_id else None
    resume_text = stored["text"] if stored else ""

    # Deterministic coverage
    req_cov, matched_req, missing_req = coverage(body.jd_skills, body.resume_skills, resume_text)
    kw_cov, _, _ = coverage(body.jd_keywords, body.resume_skills, resume_text) if resume_text else (None, [], [])
    ats = resume_quality(resume_text)["score"] if resume_text else None

    prompt = MATCH_SCORE_PROMPT.format(
        guard=DATA_GUARD,
        deterministic_missing=", ".join(missing_req) or "none",
        experience_level=fence(body.experience_level, 40) or "unknown",
        resume_skills=join_items(body.resume_skills, sep=", "),
        resume_experience=join_items(body.resume_experience),
        resume_projects=join_items(body.resume_projects),
        role_title=fence(body.role_title, 200) or "Not specified",
        jd_skills=join_items(body.jd_skills, sep=", "),
        preferred_skills=join_items(body.preferred_skills, sep=", "),
        responsibilities=join_items(body.jd_responsibilities),
        jd_keywords=join_items(body.jd_keywords, sep=", "),
    )
    # Every score is required: a missing sub-score is retried instead of being
    # silently replaced with the overall match score (which faked the breakdown).
    # Validation runs before caching, so a bad reply is never reused.
    parsed = await generate_json(
        prompt, temperature=0.1, cache=True,
        required_keys=("matchScore", "skillsMatch", "experienceMatch", "projectsMatch", "skillGaps", "strongAreas"),
        validate=_parse_match,
    )
    score = parsed["score"]
    skills_match, exp_match, proj_match = parsed["skills"], parsed["experience"], parsed["projects"]
    gaps, strong, improvements = parsed["gaps"], parsed["strong"], parsed["improvements"]

    # missingSkills is ALWAYS the list of gap skill names, so the summary count
    # and the categorised gap lists can never disagree.
    missing = [g.skill for g in gaps]

    interview_scores = [s for s in (overall_score(e) for e in get_session_history(body.session_id)) if s is not None] \
        if body.session_id else []

    components = _readiness_components(
        score, req_cov, exp_match, proj_match, kw_cov, ats,
        round(sum(interview_scores) / len(interview_scores)) if interview_scores else None,
        len(interview_scores),
    )
    readiness_score = round(sum(c.value * c.weight for c in components) / sum(c.weight for c in components))

    response = MatchScoreResponse(
        matchScore=score,
        missingSkills=missing,
        strengths=[a.skill for a in strong],
        suggestions=parsed["suggestions"],
        skillsMatch=skills_match,
        experienceMatch=exp_match,
        projectsMatch=proj_match,
        verdict=parsed["verdict"],
        skillGaps=gaps,
        strongAreas=strong,
        topImprovements=improvements,
        deterministic=Deterministic(
            requiredSkillsCoverage=req_cov,
            matchedRequired=matched_req,
            missingRequired=missing_req,
            keywordCoverage=kw_cov,
            atsScore=ats,
        ),
        readiness=Readiness(score=readiness_score, label=_readiness_label(readiness_score), components=components),
    )

    if body.session_id:
        store_analysis(body.session_id, body.role_title or "Target role", score, readiness_score, missing)

    return response


def _parse_match(parsed: dict) -> dict:
    """Normalise a match-score reply; raises a retryable AppError on invalid scores."""
    return {
        "score": require_int(parsed.get("matchScore"), "matchScore", 0, 100),
        "skills": require_int(parsed.get("skillsMatch"), "skillsMatch", 0, 100),
        "experience": require_int(parsed.get("experienceMatch"), "experienceMatch", 0, 100),
        "projects": require_int(parsed.get("projectsMatch"), "projectsMatch", 0, 100),
        "gaps": _parse_gaps(parsed.get("skillGaps")),
        "strong": [
            StrongArea(skill=clean_str(a.get("skill")), evidence=clean_str(a.get("evidence")))
            for a in parsed.get("strongAreas") or [] if isinstance(a, dict) and clean_str(a.get("skill"))
        ],
        "improvements": [
            Improvement(title=clean_str(i.get("title")), detail=clean_str(i.get("detail")))
            for i in parsed.get("topImprovements") or [] if isinstance(i, dict) and clean_str(i.get("title"))
        ][:3],
        "suggestions": str_list(parsed.get("suggestions"), limit=5),
        "verdict": clean_str(parsed.get("verdict")),
    }


def _parse_gaps(raw) -> list[SkillGap]:
    if raw is None:
        raw = []
    if not isinstance(raw, list):  # e.g. a comma string would otherwise be iterated char by char
        raise AppError(502, "The AI response had an invalid 'skillGaps' value. Please try again.", "ai_invalid_field")
    gaps: list[SkillGap] = []
    seen: set[str] = set()
    for g in raw:
        if isinstance(g, str):
            g = {"skill": g}
        if not isinstance(g, dict):
            continue
        skill = clean_str(g.get("skill") or g.get("name"))
        if not skill or skill.lower() in seen:
            continue
        seen.add(skill.lower())
        importance = clean_str(g.get("importance")).lower()
        gaps.append(SkillGap(
            skill=skill,
            importance="critical" if importance in ("critical", "high") else "moderate",
            reason=clean_str(g.get("reason")),
            recommendation=clean_str(g.get("recommendation")),
        ))
    gaps.sort(key=lambda g: g.importance != "critical")
    return gaps


def _readiness_components(match, req_cov, exp, proj, kw_cov, ats, interview, n_interview) -> list[ReadinessComponent]:
    rows = [
        ("resumeMatch", "Resume ↔ JD match", match, "ai", "Gemini's overall fit estimate for this job."),
        ("requiredSkills", "Required skills", req_cov, "deterministic",
         "Share of the JD's required skills found in your resume."),
        ("experience", "Experience fit", exp, "ai", "Gemini's estimate of how your experience fits the role's level."),
        ("projects", "Project relevance", proj, "ai", "Gemini's estimate of how relevant your projects are."),
        ("keywords", "Keyword coverage", kw_cov, "deterministic", "Share of JD keywords that appear in your resume text."),
        ("ats", "ATS compatibility", ats, "deterministic", "Rule-based checks: sections, contact info, length, metrics, bullets."),
        ("interview", "Interview performance", interview, "deterministic",
         f"Average score across {n_interview} evaluated mock-interview answers."),
    ]
    return [
        ReadinessComponent(key=k, label=l, value=v, method=m, weight=_WEIGHTS[k], description=d)
        for k, l, v, m, d in rows if v is not None
    ]


def _readiness_label(score: int) -> str:
    if score >= 80:
        return "Ready to apply"
    if score >= 65:
        return "Almost ready"
    if score >= 50:
        return "Needs preparation"
    return "Significant gaps"


# ── POST /recommend-roles ─────────────────────────────────────────────────────

@router.post("/recommend-roles", response_model=RecommendRolesResponse)
async def recommend_roles(body: RecommendRolesRequest):
    """Rank catalog roles for this candidate using their real resume data."""
    if not body.skills:
        raise AppError(400, "Upload a resume first so roles can be matched to your skills.", "no_resume")

    catalog = {r.role.lower(): r for r in body.roles}
    prompt = ROLE_RECOMMENDATION_PROMPT.format(
        guard=DATA_GUARD,
        top_n=body.top_n,
        catalog="\n".join(f"- {fence(r.role, 80)}: {', '.join(fence(s, 60) for s in r.skills)}" for r in body.roles),
        experience_level=fence(body.experience_level, 40) or "unknown",
        skills=join_items(body.skills, sep=", "),
        experience=join_items(body.experience),
        projects=join_items(body.projects),
    )
    def parse(parsed: dict) -> list[RoleRecommendation]:
        recs: list[RoleRecommendation] = []
        for r in parsed.get("recommendations") or []:
            if not isinstance(r, dict):
                continue
            option = catalog.get(clean_str(r.get("role")).lower())
            if not option or any(x.role == option.role for x in recs):
                continue  # ignore roles the model invented
            overlap, _, _ = coverage(option.skills, body.skills)
            recs.append(RoleRecommendation(
                role=option.role,
                score=require_int(r.get("score"), "score", 0, 100),
                reason=clean_str(r.get("reason")),
                matchedSkills=str_list(r.get("matchedSkills"), limit=8),
                missingSkills=str_list(r.get("missingSkills"), limit=4),
                skillOverlap=overlap or 0,
            ))
        if not recs:
            raise AppError(502, "The AI could not produce role recommendations. Please try again.", "ai_incomplete")
        return recs

    # Parsed before caching, so a reply with only invented roles is retried and not reused.
    recs = await generate_json(prompt, temperature=0.2, cache=True, required_keys=("recommendations",), validate=parse)
    recs.sort(key=lambda r: r.score, reverse=True)
    return RecommendRolesResponse(recommendations=recs[: body.top_n])


# ── POST /preparation-plan ────────────────────────────────────────────────────

@router.post("/preparation-plan", response_model=PrepPlanResponse)
async def preparation_plan(body: PrepPlanRequest):
    """Generate a personalised day-by-day preparation plan."""
    if not body.skills:
        raise AppError(400, "Upload a resume first to generate a personalised plan.", "no_resume")

    critical = [g.skill for g in body.skill_gaps if g.importance == "critical"]
    moderate = [g.skill for g in body.skill_gaps if g.importance != "critical"]

    prompt = PREP_PLAN_PROMPT.format(
        guard=DATA_GUARD,
        days=body.days,
        experience_level=fence(body.experience_level, 40) or "unknown",
        role=fence(body.role, 200),
        critical_gaps=", ".join(fence(s, 100) for s in critical) or "none identified",
        moderate_gaps=", ".join(fence(s, 100) for s in moderate) or "none identified",
        skills=join_items(body.skills, sep=", "),
        experience=join_items(body.experience),
        projects=join_items(body.projects),
        jd_skills=join_items(body.jd_skills, sep=", "),
        responsibilities=join_items(body.responsibilities),
    )

    def parse(parsed: dict) -> list[PlanDay]:
        days: list[PlanDay] = []
        for d in parsed.get("days") or []:
            if not isinstance(d, dict) or not clean_str(d.get("focus")):
                continue
            days.append(PlanDay(
                day=len(days) + 1,
                focus=clean_str(d.get("focus")),
                goals=str_list(d.get("goals"), limit=4),
                tasks=str_list(d.get("tasks"), limit=5),
                practiceQuestion=clean_str(d.get("practiceQuestion")),
            ))
        if not days:
            raise AppError(502, "The AI returned an empty preparation plan. Please try again.", "ai_incomplete")
        return days

    # Same inputs → same plan from cache unless the user explicitly asks to regenerate.
    # parse() validates the reply before it is cached; the raw reply supplies title/summary.
    parsed, days = await generate_json(
        prompt, temperature=0.7 if body.regenerate else 0.4, cache=not body.regenerate,
        required_keys=("days",), validate=lambda raw: (raw, parse(raw)),
    )

    return PrepPlanResponse(
        title=clean_str(parsed.get("title"), f"{body.days}-Day Interview Preparation"),
        summary=clean_str(parsed.get("summary")),
        days=days[: body.days],
    )
