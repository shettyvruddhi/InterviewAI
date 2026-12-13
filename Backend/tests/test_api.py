"""End-to-end API tests with a scripted Gemini fake and a temporary ChromaDB."""

from conftest import PARSED_RESUME, RESUME_TEXT, make_docx, make_pdf
from services import chroma_service
from services.parser_service import resume_quality
from utils.validation import coverage, require_int

JD_TEXT = (
    "Senior Frontend Engineer. You will build React and TypeScript applications, write Jest tests, "
    "deploy to AWS and work with Java microservices. Nice to have: GraphQL."
)
JD_PARSED = {
    "roleTitle": "Senior Frontend Engineer",
    "seniority": "senior",
    "requiredSkills": ["React", "TypeScript", "Jest", "AWS", "Java"],
    "preferredSkills": ["GraphQL"],
    "responsibilities": ["Build React applications"],
    "keywords": ["microservices", "frontend"],
}
MATCH_REPLY = {
    "matchScore": 68, "skillsMatch": 70, "experienceMatch": 60, "projectsMatch": 72,
    "verdict": "Good frontend fit; missing AWS and Java.",
    "skillGaps": [
        {"skill": "AWS", "importance": "critical", "reason": "Deploys to AWS", "recommendation": "Deploy ShopLite to AWS"},
        {"skill": "GraphQL", "importance": "moderate", "reason": "Nice to have", "recommendation": "Add GraphQL"},
        {"skill": "Java", "importance": "high", "reason": "Microservices", "recommendation": "Learn Spring basics"},
    ],
    "strongAreas": [{"skill": "React", "evidence": "Acme dashboards"}],
    "suggestions": ["Quantify ChatNow usage"],
    "topImprovements": [{"title": "Learn AWS", "detail": "Deploy a project"}],
}


def upload(client, fake_ai, parsed=None, filename="resume.txt", content=None):
    fake_ai.queue(parsed or PARSED_RESUME)
    data = content if content is not None else RESUME_TEXT.encode()
    return client.post("/api/upload-resume", files={"file": (filename, data)})


# ── Resume upload ─────────────────────────────────────────────────────────────

def test_upload_txt_pdf_docx_extract_real_text(client, fake_ai):
    for name, content in [
        ("r.txt", RESUME_TEXT.encode()),
        ("r.pdf", make_pdf(RESUME_TEXT)),
        ("r.docx", make_docx(RESUME_TEXT)),
        ("r.txt", RESUME_TEXT.encode("utf-16")),  # Windows Notepad "Unicode"
    ]:
        from services import gemini_service
        gemini_service._cache.clear()  # identical text would otherwise be served from cache
        fake_ai.queue(PARSED_RESUME)
        res = client.post("/api/upload-resume", files={"file": (name, content)})
        assert res.status_code == 200, (name, res.json())
        body = res.json()
        assert body["session_id"] and body["skills"] == PARSED_RESUME["skills"]
        # The resume text really reached the AI prompt
        assert "ShopLite" in fake_ai.prompts[-1] and "Acme Corp" in fake_ai.prompts[-1], name
        assert body["resumeQuality"]["wordCount"] > 50


def test_upload_rejects_bad_files(client, fake_ai):
    cases = [
        ("cv.exe", b"MZ" * 100, 415, "bad_file_type"),
        ("cv.pdf", b"", 400, "empty_file"),
        ("cv.pdf", b"not a pdf at all" * 20, 415, "bad_file_type"),
        ("cv.pdf", b"%PDF-1.4 truncated garbage" * 20, 422, "pdf_parse_failed"),
        ("cv.docx", b"PK\x03\x04 broken zip" * 20, 422, "docx_parse_failed"),
        ("cv.txt", bytes(range(256)) * 8, 422, "txt_unreadable"),  # binary renamed .txt
        ("cv.txt", b"too short", 422, "too_little_text"),
        ("cv.pdf", b"%PDF" + b"0" * (5 * 1024 * 1024 + 10), 413, "file_too_large"),
    ]
    for name, content, status, code in cases:
        res = client.post("/api/upload-resume", files={"file": (name, content)})
        assert (res.status_code, res.json()["code"]) == (status, code), name
    assert fake_ai.prompts == []  # nothing invalid was sent to the AI


def test_upload_incomplete_ai_reply_is_retried_and_never_cached(client, fake_ai):
    fake_ai.queue({"name": "x"}, {"name": "x"})  # both attempts miss "skills"
    res = client.post("/api/upload-resume", files={"file": ("r.txt", RESUME_TEXT.encode())})
    assert res.status_code == 502 and res.json()["code"] == "ai_incomplete"
    # Same file again: must call the AI again (bad reply was not cached) and succeed.
    res = upload(client, fake_ai)
    assert res.status_code == 200 and len(fake_ai.prompts) == 3


def test_upload_unknown_level_is_not_invented(client, fake_ai):
    parsed = {**PARSED_RESUME, "experienceLevel": "wizard"}
    assert upload(client, fake_ai, parsed).json()["experienceLevel"] == ""


def test_upload_without_ai_key_returns_clear_503(client, monkeypatch):
    from services import gemini_service
    monkeypatch.setattr(gemini_service, "_model", None)
    res = client.post("/api/upload-resume", files={"file": ("r.txt", RESUME_TEXT.encode())})
    assert res.status_code == 503 and res.json()["code"] == "ai_config"


# ── JD analysis & match ───────────────────────────────────────────────────────

def test_jd_and_match_flow(client, fake_ai):
    sid = upload(client, fake_ai).json()["session_id"]

    assert client.post("/api/analyze-jd", json={"jd_text": "too short"}).status_code == 400
    fake_ai.queue(JD_PARSED)
    jd = client.post("/api/analyze-jd", json={"jd_text": JD_TEXT, "session_id": sid}).json()
    assert "Java microservices" in fake_ai.prompts[-1]  # the real JD reached the AI
    assert jd["requiredSkills"] == JD_PARSED["requiredSkills"]

    fake_ai.queue(MATCH_REPLY)
    res = client.post("/api/match-score", json={
        "resume_skills": PARSED_RESUME["skills"], "jd_skills": jd["requiredSkills"],
        "jd_keywords": jd["keywords"], "session_id": sid, "role_title": jd["roleTitle"],
    })
    assert res.status_code == 200, res.json()
    m = res.json()
    # Scores come from the AI reply, unchanged
    assert (m["matchScore"], m["skillsMatch"], m["experienceMatch"], m["projectsMatch"]) == (68, 70, 60, 72)
    # Missing skills are the real gaps; "high" is normalised to critical and sorted first
    assert m["missingSkills"] == ["AWS", "Java", "GraphQL"]
    det = m["deterministic"]
    # JavaScript must NOT count as Java; React/TypeScript/Jest are found
    assert set(det["missingRequired"]) == {"AWS", "Java"}
    assert det["requiredSkillsCoverage"] == 60
    assert det["atsScore"] is not None  # stored resume text was used
    assert abs(m["readiness"]["score"] - round(
        sum(c["value"] * c["weight"] for c in m["readiness"]["components"])
        / sum(c["weight"] for c in m["readiness"]["components"]))) <= 0


def test_match_missing_subscore_is_not_faked(client, fake_ai):
    bad = {k: v for k, v in MATCH_REPLY.items() if k != "experienceMatch"}
    fake_ai.queue(bad, bad)
    body = {"resume_skills": ["React"], "jd_skills": ["React", "AWS"]}
    res = client.post("/api/match-score", json=body)
    assert res.status_code == 502 and res.json()["code"] == "ai_incomplete"
    # Not cached: a good reply on the next try succeeds
    fake_ai.queue(MATCH_REPLY)
    assert client.post("/api/match-score", json=body).status_code == 200


def test_match_invalid_values_retry_then_accept_percent_strings(client, fake_ai):
    fake_ai.queue({**MATCH_REPLY, "matchScore": "high"}, {**MATCH_REPLY, "matchScore": "81%", "skillGaps": []})
    res = client.post("/api/match-score", json={"resume_skills": ["React"], "jd_skills": ["React"]})
    assert res.status_code == 200 and res.json()["matchScore"] == 81 and res.json()["missingSkills"] == []


def test_match_requires_inputs(client):
    assert client.post("/api/match-score", json={"resume_skills": [], "jd_skills": ["x"]}).json()["code"] == "no_resume"
    assert client.post("/api/match-score", json={"resume_skills": ["x"], "jd_skills": []}).json()["code"] == "no_jd"


# ── Roles & plan ──────────────────────────────────────────────────────────────

def test_recommend_roles_ignores_invented_roles_and_retries(client, fake_ai):
    roles = [{"role": "Frontend Developer", "skills": ["React", "Java"]}, {"role": "Data Engineer", "skills": ["Spark"]}]
    fake_ai.queue(
        {"recommendations": [{"role": "Astronaut", "score": 99}]},
        {"recommendations": [{"role": "frontend developer", "score": 77, "reason": "React at Acme"}]},
    )
    res = client.post("/api/recommend-roles", json={"skills": ["React", "JavaScript"], "roles": roles})
    assert res.status_code == 200, res.json()
    rec = res.json()["recommendations"]
    assert [r["role"] for r in rec] == ["Frontend Developer"] and rec[0]["score"] == 77
    assert rec[0]["skillOverlap"] == 50  # React yes, Java no (JavaScript ≠ Java)
    assert "Data Engineer" in fake_ai.prompts[-1] and "JavaScript" in fake_ai.prompts[-1]


def test_preparation_plan(client, fake_ai):
    fake_ai.queue({"title": "Plan", "summary": "S", "days": [{"focus": "AWS"}, {"focus": ""}, {"focus": "Java"}]})
    res = client.post("/api/preparation-plan", json={
        "role": "FE", "skills": ["React"], "days": 3, "skill_gaps": [{"skill": "AWS", "importance": "critical"}],
    })
    assert res.status_code == 200
    assert [d["day"] for d in res.json()["days"]] == [1, 2]
    assert "Critical gaps: AWS" in fake_ai.prompts[-1]


# ── Questions ─────────────────────────────────────────────────────────────────

def test_generate_questions_uses_difficulty_dedupes_and_avoids(client, fake_ai):
    q = lambda text: {"question": text, "topics": ["React"], "whyThisQuestion": "w", "source": "project"}
    fake_ai.queue({"questions": [
        q("How did you design state management in ShopLite with React?"),
        q("How did you design state management in ShopLite with React?"),  # duplicate
        q("Walk me through how you reduced page load time by 40% at Acme."),
        q("What trade-offs did you make choosing MongoDB for ShopLite orders?"),
    ]})
    res = client.post("/api/generate-questions", json={
        "skills": ["React"], "projects": ["ShopLite"], "difficulty": "advanced", "count": 3,
        "previous_questions": ["Explain the virtual DOM in React."], "session_id": "s-q",
    })
    assert res.status_code == 200, res.json()
    qs = res.json()["questions"]
    assert len(qs) == 3 and len({x["question"] for x in qs}) == 3
    assert all(x["difficulty"] == "advanced" for x in qs)
    prompt = fake_ai.prompts[-1]
    assert "ADVANCED" in prompt and "Explain the virtual DOM in React." in prompt

    # Next generation for the same session avoids what was just served
    fake_ai.queue({"questions": [q("How would you test the ChatNow WebSocket reconnect logic?")]})
    client.post("/api/generate-questions", json={"skills": ["React"], "count": 1, "difficulty": "beginner", "session_id": "s-q"})
    assert qs[0]["question"] in fake_ai.prompts[-1] and "BEGINNER" in fake_ai.prompts[-1]


def test_generate_questions_validation(client):
    assert client.post("/api/generate-questions", json={"skills": []}).json()["code"] == "no_resume"
    assert client.post("/api/generate-questions", json={"skills": ["a"], "difficulty": "expert"}).status_code == 422
    assert client.post("/api/generate-questions", json={"skills": ["a"], "category": "weak-areas"}).json()["code"] == "no_weak_areas"


# ── Mock interview + history ──────────────────────────────────────────────────

EVAL = {"confidence": 8, "technicalAccuracy": 9, "technicalDepth": 8, "clarity": 8, "structure": 7, "relevance": 9,
        "feedback": "Solid.", "strengths": ["Specific"], "improvements": ["Add metrics"], "improvedAnswer": "...",
        "strongTopics": ["React"], "weakTopics": []}


def test_mock_interview_end_to_end_and_history(client, fake_ai):
    sid = upload(client, fake_ai).json()["session_id"]
    ctx = {"session_id": sid, "role": "Frontend Developer", "skills": PARSED_RESUME["skills"], "projects": PARSED_RESUME["projects"]}

    fake_ai.queue({"questions": [{"question": "How did you structure React state in ShopLite?", "topics": ["React"]}]})
    start = client.post("/api/mock/start", json={"context": ctx, "difficulty": "intermediate", "interview_type": "technical", "count": 5}).json()
    iid, q1 = start["interview_id"], start["question"]

    # Evaluation: invalid score on first try → retried
    fake_ai.queue({**EVAL, "clarity": "n/a"}, EVAL)
    ev = client.post("/api/evaluate-answer", json={
        "question": q1["question"], "answer": "I used Redux Toolkit slices and memoised selectors because...",
        "session_id": sid, "interview_id": iid, "question_index": 0, "role": "Frontend Developer",
        "difficulty": "intermediate", "interview_type": "technical", "topics": ["React"],
    }).json()
    assert ev["overallScore"] == round((8 + 9 + 8 + 8 + 7 + 9) / 6 * 10)
    assert client.post("/api/evaluate-answer", json={"question": "q", "answer": " "}).json()["code"] == "empty_answer"

    # Strong answer → harder
    fake_ai.queue({"question": "How would you scale ShopLite's React app to 1M users?", "topics": ["Scaling"]})
    nxt = client.post("/api/mock/next-question", json={"context": ctx, "interview_type": "technical", "asked": [
        {"question": q1["question"], "topics": ["React"], "difficulty": "intermediate", "score": ev["overallScore"]}]}).json()
    assert nxt["adaptation"]["action"] == "harder" and nxt["question"]["difficulty"] == "advanced"

    fake_ai.queue({"summary": "Strong React skills.", "recommendedPractice": [{"title": "Scale", "detail": "Practise"}]})
    report = client.post("/api/mock/report", json={"interview_id": iid, "role": "Frontend Developer"}).json()
    assert report["overallScore"] == ev["overallScore"] and report["summary"] == "Strong React skills."
    assert report["questions"][0]["question"] == q1["question"]

    sessions = client.get("/api/sessions").json()["sessions"]
    mine = [s for s in sessions if s["interview_id"] == iid]
    assert mine and mine[0]["score"] == ev["overallScore"] and mine[0]["hasReport"] and mine[0]["name"] == "Jane Doe"
    detail = client.get(f"/api/interviews/{iid}").json()
    assert detail["summary"] == "Strong React skills."
    assert client.get("/api/interviews/does-not-exist").status_code == 404
    assert client.get(f"/api/history/{sid}").json()["evaluations"]
    assert client.get("/api/weaknesses").json()["evaluatedAnswers"] >= 1


def test_mock_report_survives_ai_failure_with_real_scores(client, fake_ai):
    chroma_service.store_answer_evaluation("s-r", "Q?", "A", {**EVAL, "overallScore": 82},
                                           {"interview_id": "iid-r", "question_index": 0, "topics": ["X"]})
    fake_ai.queue(Exception("429 quota exceeded"))
    report = client.post("/api/mock/report", json={"interview_id": "iid-r"}).json()
    assert report["overallScore"] == 82 and report["summary"] is None and "quota" in report["aiSummaryError"]


def test_db_failure_is_reported_not_shown_as_empty(client, monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("disk I/O error")
    monkeypatch.setattr(chroma_service._sessions_col, "get", boom)
    for path in ("/api/sessions", "/api/weaknesses", "/api/history/x"):
        res = client.get(path)
        assert res.status_code == 503 and res.json()["code"] == "db_unavailable", path


def test_unknown_route_and_health(client):
    assert client.get("/api/nope").status_code == 404
    assert client.get("/health").json()["status"] == "ok"


# ── Pure helpers ──────────────────────────────────────────────────────────────

def test_skill_matching_rules():
    pct, found, missing = coverage(
        ["Java", "React", "CSS", "Kubernetes", "Node.js", "C#", "Go"],
        ["JavaScript", "React Native", "NodeJS", "C#"],
        "deployed services on kubernetes clusters. b.tech cs graduate.",
    )
    assert found == ["React", "Kubernetes", "Node.js", "C#"] and missing == ["Java", "CSS", "Go"]
    assert coverage(["React Testing Library"], ["React"])[2] == ["React Testing Library"]
    assert coverage([], ["React"])[0] is None


def test_require_int_parsing():
    assert require_int("85%", "x", 0, 100) == 85
    assert require_int("7/10", "x", 1, 10) == 7
    assert require_int(150, "x", 0, 100) == 100
    for bad in (None, "high", True, float("nan")):
        try:
            require_int(bad, "x", 0, 100)
        except Exception as exc:
            assert getattr(exc, "code", "") == "ai_invalid_field"
        else:
            raise AssertionError(bad)


def test_ats_phone_check_ignores_date_ranges():
    no_phone = "jane@example.com\nExperience 2019 - 2023\n" + "word " * 300
    assert not next(c for c in resume_quality(no_phone)["checks"] if c["id"] == "contact")["passed"]
    assert next(c for c in resume_quality(RESUME_TEXT)["checks"] if c["id"] == "contact")["passed"]


def test_cache_returns_independent_copies(fake_ai):
    import asyncio
    from services.gemini_service import generate_json
    fake_ai.queue({"a": [1]})
    first = asyncio.run(generate_json("p", cache=True))
    first["a"].append(2)
    assert asyncio.run(generate_json("p", cache=True)) == {"a": [1]}
