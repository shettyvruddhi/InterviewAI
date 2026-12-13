/**
 * src/api/client.js
 *
 * Central API client for the InterviewIQ AI frontend.
 *
 * All functions are async and return the parsed JSON body on success.
 * On error they throw an ApiError whose `message` is safe to show to users
 * (the backend returns { detail, code }) and whose `code`/`status` let the
 * UI react to specific cases such as Gemini quota limits.
 */

const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:8000/api";
const TIMEOUT_MS = 120_000;

export class ApiError extends Error {
  constructor(message, { status = 0, code = "error" } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

// ── Generic fetch wrapper ─────────────────────────────────────────────────────

async function apiFetch(path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let res;
  try {
    res = await fetch(`${BASE_URL}${path}`, { ...options, signal: controller.signal });
  } catch (e) {
    if (e.name === "AbortError") {
      throw new ApiError("The request took too long. Please try again.", { code: "timeout" });
    }
    throw new ApiError(
      "Cannot reach the InterviewIQ server. Make sure the backend is running (uvicorn on port 8000).",
      { code: "network" },
    );
  } finally {
    clearTimeout(timer);
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const detail = typeof data?.detail === "string" ? data.detail : `Request failed (${res.status}).`;
    throw new ApiError(detail, { status: res.status, code: data?.code || "error" });
  }
  // A 200 that isn't JSON (e.g. VITE_API_URL pointing at the frontend host, which
  // serves index.html) used to resolve to {} and crash the page later.
  if (data === null || typeof data !== "object") {
    throw new ApiError(
      "The server returned an unexpected response. Check that VITE_API_URL points to the InterviewIQ backend.",
      { status: res.status, code: "bad_response" },
    );
  }
  return data;
}

const post = (path, body) =>
  apiFetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

/** Candidate fields every AI call needs, built from the parsed resume. */
export function candidateContext(profile, { role = "", jdText = "" } = {}) {
  return {
    session_id: profile?.session_id || null,
    role,
    skills: profile?.skills || [],
    experience: profile?.experience || [],
    projects: profile?.projects || [],
    experience_level: profile?.experienceLevel || "",
    jd_summary: (jdText || "").slice(0, 6000),
  };
}

// ── Resume ────────────────────────────────────────────────────────────────────

/** @returns {{ session_id, name, headline, experienceLevel, skills, experience, projects, education, weaknesses, resumeQuality }} */
export async function uploadResume(file, sessionId = null) {
  const form = new FormData();
  form.append("file", file);
  if (sessionId) form.append("session_id", sessionId);
  // Do not set Content-Type — the browser adds the multipart boundary.
  return apiFetch("/upload-resume", { method: "POST", body: form });
}

// ── Analysis ──────────────────────────────────────────────────────────────────

/** @returns {{ roleTitle, seniority, requiredSkills, preferredSkills, responsibilities, keywords }} */
export function analyzeJD(jdText, sessionId = null) {
  return post("/analyze-jd", { jd_text: jdText, session_id: sessionId });
}

/** Resume ↔ JD match with categorised gaps and readiness breakdown. */
export function matchScore(profile, jd) {
  return post("/match-score", {
    resume_skills: profile.skills || [],
    resume_experience: profile.experience || [],
    resume_projects: profile.projects || [],
    experience_level: profile.experienceLevel || "",
    jd_skills: jd.requiredSkills || [],
    preferred_skills: jd.preferredSkills || [],
    jd_keywords: jd.keywords || [],
    jd_responsibilities: jd.responsibilities || [],
    role_title: jd.roleTitle || "",
    session_id: profile.session_id || null,
  });
}

export function recommendRoles(profile, roles, topN = 5) {
  return post("/recommend-roles", {
    skills: profile.skills || [],
    experience: profile.experience || [],
    projects: profile.projects || [],
    experience_level: profile.experienceLevel || "",
    roles: roles.map((r) => ({ role: r.role, skills: r.skills })),
    top_n: topN,
  });
}

export function preparationPlan({ profile, role, jd, gaps, days = 7, regenerate = false }) {
  return post("/preparation-plan", {
    role,
    skills: profile.skills || [],
    experience: profile.experience || [],
    projects: profile.projects || [],
    experience_level: profile.experienceLevel || "",
    jd_skills: jd?.requiredSkills || [],
    responsibilities: jd?.responsibilities || [],
    // The backend accepts at most 30 gaps of ≤100 chars; a JD with many missing
    // skills used to make this request fail validation. Critical gaps come first.
    skill_gaps: (gaps || []).slice(0, 30).map((g) => ({ skill: g.skill.slice(0, 100), importance: g.importance })),
    days,
    regenerate,
  });
}

// ── Questions ─────────────────────────────────────────────────────────────────

/** @returns {{ questions: [{ id, question, category, difficulty, topics, whyThisQuestion, source }], warning }} */
export function generateQuestions({ profile, role, jdText, difficulty, category, count, previousQuestions = [], focusTopics = [] }) {
  const ctx = candidateContext(profile, { role, jdText });
  return post("/generate-questions", {
    skills: ctx.skills,
    projects: ctx.projects,
    experience: ctx.experience,
    experience_level: ctx.experience_level,
    jd_summary: ctx.jd_summary,
    session_id: ctx.session_id,
    role,
    difficulty,
    category,
    count,
    // Respect the backend limits (≤600 chars per question, ≤100 per topic) so one
    // long stored question can't make every later generation fail validation.
    previous_questions: previousQuestions.slice(-80).map((q) => String(q).slice(0, 600)),
    focus_topics: focusTopics.slice(0, 10).map((t) => String(t).slice(0, 100)),
  });
}

// ── Mock interview ────────────────────────────────────────────────────────────

export function startMockInterview({ context, difficulty, interviewType, count }) {
  return post("/mock/start", { context, difficulty, interview_type: interviewType, count });
}

export function nextMockQuestion({ context, interviewType, asked }) {
  return post("/mock/next-question", { context, interview_type: interviewType, asked });
}

/** Evaluate one answer; mock-interview fields are optional. */
export function evaluateAnswer(question, answer, sessionId = null, extra = {}) {
  return post("/evaluate-answer", { question, answer, session_id: sessionId, ...extra });
}

export function mockReport(interviewId, role = "") {
  return post("/mock/report", { interview_id: interviewId, role });
}

// ── History ───────────────────────────────────────────────────────────────────

export function getHistory(sessionId) {
  return apiFetch(`/history/${encodeURIComponent(sessionId)}`);
}

export function getSessions() {
  return apiFetch("/sessions");
}

export function getInterview(interviewId) {
  return apiFetch(`/interviews/${encodeURIComponent(interviewId)}`);
}

export function getWeaknesses() {
  return apiFetch("/weaknesses");
}
