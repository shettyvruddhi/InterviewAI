/**
 * src/api/client.js
 *
 * Central API client for the InterviewAI frontend.
 * Drop this file into your existing React project at src/api/client.js
 *
 * Usage:
 *   import { uploadResume, analyzeJD, matchScore, generateQuestions, evaluateAnswer } from './api/client';
 *
 * All functions are async and return the parsed JSON body on success.
 * On error they throw an Error with a human-readable message from the backend.
 */

const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:8000/api";

// ── Generic fetch wrapper ─────────────────────────────────────────────────────

async function apiFetch(path, options = {}) {
  const res = await fetch(`${BASE_URL}${path}`, options);
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    // FastAPI surfaces errors as { detail: "..." }
    throw new Error(data.detail || `Request failed with status ${res.status}`);
  }

  return data;
}

// ── 1. Upload Resume ──────────────────────────────────────────────────────────

/**
 * @param {File}   file       - PDF, DOCX, or TXT file object
 * @param {string} [sessionId]- optional existing session ID
 * @returns {{ session_id, name, skills, experience, projects, weaknesses }}
 */
export async function uploadResume(file, sessionId = null) {
  const form = new FormData();
  form.append("file", file);
  if (sessionId) form.append("session_id", sessionId);

  return apiFetch("/upload-resume", {
    method: "POST",
    body: form,
    // DO NOT set Content-Type — browser sets multipart boundary automatically
  });
}

// ── 2. Analyse Job Description ────────────────────────────────────────────────

/**
 * @param {string} jdText
 * @param {string} [sessionId]
 * @returns {{ requiredSkills, responsibilities, keywords }}
 */
export async function analyzeJD(jdText, sessionId = null) {
  return apiFetch("/analyze-jd", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jd_text: jdText, session_id: sessionId }),
  });
}

// ── 3. Match Score ────────────────────────────────────────────────────────────

/**
 * @param {string[]} resumeSkills
 * @param {string[]} resumeExperience
 * @param {string[]} jdSkills
 * @param {string[]} jdKeywords
 * @param {string}   [sessionId]
 * @returns {{ matchScore, missingSkills, strengths, suggestions }}
 */
export async function matchScore(resumeSkills, resumeExperience, jdSkills, jdKeywords, sessionId = null) {
  return apiFetch("/match-score", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      resume_skills: resumeSkills,
      resume_experience: resumeExperience,
      jd_skills: jdSkills,
      jd_keywords: jdKeywords,
      session_id: sessionId,
    }),
  });
}

// ── 4. Generate Questions ─────────────────────────────────────────────────────

/**
 * @param {string[]} skills
 * @param {string[]} projects
 * @param {string}   [jdSummary]
 * @param {string}   [sessionId]
 * @returns {{ hr, technical, project }}
 */
export async function generateQuestions(skills, projects = [], jdSummary = "", sessionId = null) {
  return apiFetch("/generate-questions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      skills,
      projects,
      jd_summary: jdSummary,
      session_id: sessionId,
    }),
  });
}

// ── 5. Evaluate Answer ────────────────────────────────────────────────────────

/**
 * @param {string} question
 * @param {string} answer
 * @param {string} [sessionId]
 * @returns {{ confidence, clarity, technicalDepth, feedback, improvedAnswer }}
 */
export async function evaluateAnswer(question, answer, sessionId = null) {
  return apiFetch("/evaluate-answer", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question, answer, session_id: sessionId }),
  });
}

// ── 6. History ────────────────────────────────────────────────────────────────

export async function getHistory(sessionId) {
  return apiFetch(`/history/${sessionId}`);
}

export async function getSessions() {
  return apiFetch("/sessions");
}
