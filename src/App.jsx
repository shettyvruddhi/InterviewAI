import React, { useState, useRef } from "react";
import { uploadResume, analyzeJD, matchScore, generateQuestions, evaluateAnswer } from './api/client';


// ─── Color & Theme ───────────────────────────────────────────────────────────
const getTheme = (darkMode) => ({
  bg: darkMode ? "#050816" : "#F4F7FB",
  surface: darkMode ? "#13161E" : "#FFFFFF",
  card: darkMode ? "#191D28" : "#FFFFFF",
  border: darkMode ? "#252A38" : "#DDE3EE",

  accent: "#6C63FF",
  accentSoft: darkMode ? "#2A2654" : "#E8E6FF",
  accentGlow: darkMode ? "#6C63FF22" : "#6C63FF11",

  teal: "#00D4AA",
  tealSoft: darkMode ? "#00D4AA18" : "#DDFBF4",

  amber: "#F5A623",
  amberSoft: darkMode ? "#F5A62318" : "#FFF1D8",

  red: "#FF5370",
  redSoft: darkMode ? "#FF537018" : "#FFE3E8",

  green: "#57C77A",
  greenSoft: darkMode ? "#57C77A18" : "#DDF7E5",

  text: darkMode ? "#E8EAF0" : "#111827",
  muted: darkMode ? "#7A8099" : "#6B7280",
  dim: darkMode ? "#3E445A" : "#B5BCCB",
});

let C = getTheme(true);
// ─── Shared Styles ────────────────────────────────────────────────────────────
const s = {
  card: {
    background: C.card,
    border: `1px solid ${C.border}`,
    borderRadius: 16,
    padding: "1.5rem",
  },
  tag: (color, bg) => ({
    background: bg,
    color: color,
    borderRadius: 20,
    padding: "3px 12px",
    fontSize: 12,
    fontWeight: 600,
    letterSpacing: "0.04em",
    display: "inline-block",
  }),
  btn: (primary) => ({
    background: primary ? C.accent : "transparent",
    color: primary ? "#fff" : C.muted,
    border: primary ? "none" : `1px solid ${C.border}`,
    borderRadius: 10,
    padding: "10px 22px",
    fontFamily: "inherit",
    fontSize: 14,
    fontWeight: 600,
    cursor: "pointer",
    transition: "all 0.18s",
    letterSpacing: "0.02em",
  }),
};

// ─── Nav ──────────────────────────────────────────────────────────────────────
function Nav({ page, setPage, darkMode, setDarkMode }) {
  const items = [
    { id: "landing", label: "Home" },
    { id: "dashboard", label: "Dashboard" },
    { id: "questions", label: "Questions" },
    { id: "mock", label: "Mock Interview" },
    { id: "history", label: "History" },
  ];
  return (
    <nav style={{
      position: "fixed", top: 0, left: 0, right: 0, zIndex: 100,
      background: "#050816"+ "ee", backdropFilter: "blur(12px)",
      borderBottom: `1px solid ${C.border}`,
      display: "flex", alignItems: "center", justifyContent: "space-between",
      padding: "0 2rem", height: 60,
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }} onClick={() => setPage("landing")}>
        <div style={{
          width: 28, height: 28, borderRadius: 8,
          background: `linear-gradient(135deg, ${C.accent}, ${C.teal})`,
          display: "flex", alignItems: "center", justifyContent: "center",
          fontSize: 14, fontWeight: 800, color: "#fff",
       }}>IQ</div>
        <span style={{ fontWeight: 700, fontSize: 15, color: C.text, letterSpacing: "-0.02em" }}>
          Interview<span style={{ color: C.accent }}>IQ AI</span>
        </span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
  {items.map(i => (
    <button
      key={i.id}
      onClick={() => setPage(i.id)}
      style={{
        background: page === i.id ? C.accentSoft : "transparent",
        color: page === i.id ? C.accent : C.muted,
        border: "none",
        borderRadius: 8,
        padding: "6px 14px",
        fontSize: 13,
        fontWeight: 600,
        cursor: "pointer",
        transition: "all 0.15s",
      }}
    >
      {i.label}
    </button>
  ))}

  {/* Theme Toggle Button */}
  <button
    onClick={() => {
  const nextMode = !darkMode;
        setDarkMode(nextMode);
        C = getTheme(nextMode);
      }}
    style={{
      background: C.card,
      border: `1px solid ${C.border}`,
      borderRadius: "999px",
      width: 44,
      height: 44,
      cursor: "pointer",
      fontSize: 18,
      color: "white",
    }}
  >
    {darkMode ? "🌙" : "☀️"}
  </button>
</div> 
    </nav>
  );
}

// ─── Landing Page ─────────────────────────────────────────────────────────────
function Landing({
  setPage,
  resumeData,
  setResumeData,
  jdText,
  setJdText,
  setSelectedRole,
}) {
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [analysisResult, setAnalysisResult] = useState(null);
  const [error, setError] = useState("");
  const fileRef = useRef();

  
async function handleFile(file) {
  if (!file) return;
  setUploading(true);
  setError("");
  try {
    // Send raw File directly — backend handles PDF/DOCX/TXT parsing
    const data = await uploadResume(file);
    setAnalysisResult(data);
    setResumeData({ parsed: data, sessionId: data.session_id });
  } catch (e) {
    setError(e.message || "Could not parse resume. Please try a different file.");
  }
  setUploading(false);
}
   
  return (
    <div style={{ minHeight: "100vh",background: C.bg, paddingTop: 80 }}>
      {/* Hero */}
      <div style={{ maxWidth: 760, margin: "0 auto", padding: "4rem 2rem 2rem", textAlign: "center" }}>
        <div style={s.tag(C.accent, C.accentGlow)}>Multi-Agent Interview Intelligence</div>
        <h1 style={{
          fontSize: "clamp(2.2rem,5vw,3.8rem)", fontWeight: 800, color: C.text,
          margin: "1.2rem 0 1rem", lineHeight: 1.15, letterSpacing: "-0.03em",
        }}>
          AI-Powered Interview<br />
          <span style={{ background: `linear-gradient(90deg, ${C.accent}, ${C.teal})`, WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}>
            Preparation Platform
          </span>
        </h1>
        <p style={{ color: C.muted, fontSize: 17, lineHeight: 1.7, maxWidth: 520, margin: "0 auto 2.5rem" }}>
          Upload your resume, analyze job descriptions, identify skill gaps, generate personalized interview questions, and receive AI-powered interview feedback tailored to your target role.
        </p>
        <div style={{ display: "flex", gap: 12, justifyContent: "center" }}>
          <button style={s.btn(true)} onClick={() => fileRef.current?.click()}>Upload Resume</button>
          <button style={s.btn(false)} onClick={() => setPage("dashboard")}>View Demo</button>
        </div>
      </div>
       <div style={{
  maxWidth: 1000,
  margin: "2rem auto",
  padding: "0 2rem",
  display: "grid",
  gridTemplateColumns: "repeat(4,1fr)",
  gap: 16,
}}>
  {[
    { value: "93%", label: "Interview Success" },
    { value: "10K+", label: "Questions Generated" },
    { value: "2K+", label: "Resumes Analyzed" },
    { value: "95%", label: "JD Match Accuracy" },
  ].map((stat, i) => (
    <div key={i} style={{
      ...s.card,
      textAlign: "center",
      background: `linear-gradient(180deg, ${C.card}, ${C.surface})`,
    }}>
      <h2 style={{
        color: C.accent,
        margin: 0,
        fontSize: 30,
        fontWeight: 800,
      }}>
        {stat.value}
      </h2>
      <p style={{
        color: C.muted,
        marginTop: 8,
        fontSize: 13,
      }}>
        {stat.label}
      </p>
    </div>
  ))}
</div>   

      <div style={{ maxWidth: 1000, margin: "3rem auto", padding: "0 2rem" }}>
  <h3 style={{
    color: C.text,
    marginBottom: 16,
    fontSize: 22,
    fontWeight: 700
  }}>
    🔥 Explore Popular Roles
  </h3>

  <div style={{
    display: "grid",
    gridTemplateColumns: "repeat(3,1fr)",
    gap: 16
  }}>
    {[
      {
        role: "Frontend Developer",
        skills: "React, JavaScript, Redux",
        jd: "Frontend developer with React, JavaScript, TypeScript, Redux, REST APIs"
      },
      {
        role: "Full Stack Developer",
        skills: "React, Node.js, SQL",
        jd: "Full Stack Developer with React, Node.js, Express, MongoDB, REST APIs"
      },
      {
        role: "Backend Developer",
        skills: "Python, FastAPI, SQL",
        jd: "Backend Developer with Python, FastAPI, SQL, APIs, cloud deployment"
      }
    ].map((item, i) => (
      <div
        key={i}
        onClick={() => {
        setSelectedRole(item);
        setPage("role");
      }}
        style={{
          ...s.card,
          cursor: "pointer",
          transition: "0.2s",
        }}
      >
        <h4 style={{
          color: C.text,
          marginBottom: 8
        }}>
          {item.role}
        </h4>

        <p style={{
          color: C.muted,
          fontSize: 13
        }}>
          {item.skills}
        </p>
      </div>
    ))}
  </div>
</div>
      {/* Upload Zone */}
      <div style={{ maxWidth: 680, margin: "2rem auto", padding: "0 2rem" }}>
        <div
          onClick={() => fileRef.current?.click()}
          onDragOver={e => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={e => { e.preventDefault(); setDragOver(false); handleFile(e.dataTransfer.files[0]); }}
          style={{
            ...s.card,
            border: `2px dashed ${dragOver ? C.accent : C.border}`,
            textAlign: "center", cursor: "pointer",
            background: dragOver ? C.accentGlow : C.card,
            transition: "all 0.2s",
          }}>
          {uploading ? (
            <div>
              <div style={{ fontSize: 32, marginBottom: 8 }}>⚙️</div>
              <p style={{ color: C.accent, fontWeight: 600 }}>Analyzing with AI...</p>
            </div>
          ) : (
            <div>
              <div style={{ fontSize: 40, marginBottom: 12 }}>🚀</div>
              <p style={{ color: C.text, fontWeight: 600, marginBottom: 4 }}>Drop resume here</p>
              <p style={{ color: C.muted, fontSize: 13 }}>PDF, DOCX, or TXT · Or click to browse</p>
            </div>
          )}
        </div>
        <input ref={fileRef} type="file" accept=".txt,.pdf,.docx" style={{ display: "none" }} onChange={e => handleFile(e.target.files[0])} />
        {error && <p style={{ color: C.red, fontSize: 13, textAlign: "center", marginTop: 8 }}>{error}</p>}
      </div>

      {/* Parsed Result */}
      {analysisResult && (
        <div style={{ maxWidth: 680, margin: "0 auto 2rem", padding: "0 2rem" }}>
          <div style={s.card}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.2rem" }}>
              <span style={{ fontWeight: 700, color: C.text, fontSize: 15 }}>
                {analysisResult.name || "Resume Parsed"}
              </span>
              <span style={s.tag(C.green, C.greenSoft)}>✓ Analyzed</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
              <div>
                <p style={{ color: C.muted, fontSize: 12, fontWeight: 600, marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.06em" }}>Skills Detected</p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {(analysisResult.skills || []).map(sk => (
                    <span key={sk} style={s.tag(C.teal, C.tealSoft)}>{sk}</span>
                  ))}
                </div>
              </div>
              <div>
                <p style={{ color: C.muted, fontSize: 12, fontWeight: 600, marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.06em" }}>Gaps Identified</p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {(analysisResult.weaknesses || []).map(w => (
                    <span key={w} style={s.tag(C.amber, C.amberSoft)}>{w}</span>
                  ))}
                </div>
              </div>
            </div>
            <div style={{ marginTop: "1.2rem", paddingTop: "1.2rem", borderTop: `1px solid ${C.border}`, display: "flex", gap: 10 }}>
              <button style={s.btn(true)} onClick={() => setPage("dashboard")}>Go to Dashboard →</button>
              <button style={s.btn(false)} onClick={() => setPage("questions")}>Generate Questions</button>
            </div>
          </div>

          {/* JD Input */}
          <div style={{ ...s.card, marginTop: 16 }}>
            <p style={{ color: C.muted, fontSize: 12, fontWeight: 600, marginBottom: 10, textTransform: "uppercase", letterSpacing: "0.06em" }}>Paste Job Description</p>
            <textarea
              value={jdText}
              onChange={e => setJdText(e.target.value)}
              placeholder="Paste the full job description here..."
              rows={5}
              style={{
                width: "100%", background: C.surface, border: `1px solid ${C.border}`,
                borderRadius: 10, color: C.text, fontSize: 13, padding: "10px 14px",
                fontFamily: "inherit", resize: "vertical", boxSizing: "border-box",
              }}
            />
            <button style={{ ...s.btn(true), marginTop: 10 }} onClick={() => setPage("dashboard")}>
              Analyze Match →
            </button>
          </div>
        </div>
      )}

      {/* Feature Cards */}
      <div style={{ maxWidth: 760, margin: "3rem auto 4rem", padding: "0 2rem", display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 16 }}>
        {[
          { icon: "🔍", title: "Skill Gap Analysis", desc: "AI compares your resume to the JD and surfaces missing skills with a match score." },
          { icon: "🤖", title: "Multi-Agent Pipeline", desc: "4 specialized agents — Resume, JD, Gap, and Question Generator — work in sequence." },
          { icon: "🧠", title: "Answer Evaluation", desc: "Write your answers and get scored on confidence, clarity, and technical depth." },
        ].map(f => (
          <div key={f.title} style={{ ...s.card, textAlign: "left" }}>
            <div style={{ fontSize: 28, marginBottom: 12 }}>{f.icon}</div>
            <p style={{ fontWeight: 700, color: C.text, fontSize: 14, marginBottom: 6 }}>{f.title}</p>
            <p style={{ color: C.muted, fontSize: 13, lineHeight: 1.6 }}>{f.desc}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Dashboard ────────────────────────────────────────────────────────────────
function Dashboard({ setPage, resumeData, jdText }) {
  const [matchResult, setMatchResult] = useState(null);
  const [loading, setLoading] = useState(false);

  async function runMatch() {
  if (!resumeData) return;
  setLoading(true);
  try {
    const jdParsed = await analyzeJD(jdText, resumeData.sessionId);
    const result = await matchScore(
      resumeData.parsed?.skills || [],
      resumeData.parsed?.experience || [],
      jdParsed.requiredSkills,
      jdParsed.keywords,
      resumeData.sessionId,
    );
    setMatchResult(result);
  } catch (e) {
    console.error("Match failed:", e.message);
    setMatchResult({ matchScore: 0, missingSkills: [], strengths: [], suggestions: [e.message] });
  }
  setLoading(false);
}

  const score = matchResult?.matchScore ?? 72;
  const scoreColor = score >= 75 ? C.green : score >= 50 ? C.amber : C.red;

  return (
    <div style={{ minHeight: "100vh", background: C.bg, paddingTop: 80 }}>
      <div style={{ maxWidth: 860, margin: "0 auto", padding: "2.5rem 2rem" }}>
        <div style={{ marginBottom: "2rem" }}>
          <h2 style={{ color: C.text, fontWeight: 800, fontSize: 24, margin: 0, letterSpacing: "-0.02em" }}>Dashboard</h2>
          <p style={{ color: C.muted, fontSize: 14, marginTop: 4 }}>Your interview readiness at a glance</p>
        </div>

        {/* Metric Cards */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 14, marginBottom: 24 }}>
          {[
            [
              { label: "Match Score", value: matchResult ? `${score}%` : "—", color: scoreColor },
              { label: "Skills Found", value: resumeData?.parsed?.skills?.length ?? "—", color: C.teal },
              { label: "Skill Gaps", value: matchResult?.missingSkills?.length ?? "—", color: C.amber },
              { label: "Interview Ready", value: score >= 75 ? "Yes" : "Improving", color: C.green },
              { label: "Resume Score", value: "84%", color: C.accent },
              { label: "ATS Score", value: "88%", color: C.teal },
            ] 
          ].map(m => (
            <div key={m.label} style={{ ...s.card, textAlign: "center" }}>
              <p style={{ color: C.muted, fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", margin: "0 0 8px" }}>{m.label}</p>
              <p style={{ color: m.color, fontSize: 28, fontWeight: 800, margin: 0, letterSpacing: "-0.02em" }}>{m.value}</p>
            </div>
          ))}
        </div>

        {/* Match Analysis */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
          <div style={s.card}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.2rem" }}>
              <span style={{ fontWeight: 700, color: C.text, fontSize: 14 }}>Resume vs JD Match</span>
              {!matchResult && (
                <button style={s.btn(true)} onClick={runMatch} disabled={loading}>
                  {loading ? "Analyzing..." : "Run Analysis"}
                </button>
              )}
            </div>
            {matchResult ? (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: "1.2rem" }}>
                  <div style={{
                    width: 72, height: 72, borderRadius: "50%",
                    border: `4px solid ${scoreColor}`,
                    display: "flex", alignItems: "center", justifyContent: "center",
                    flexShrink: 0,
                  }}>
                    <span style={{ color: scoreColor, fontWeight: 800, fontSize: 20 }}>{score}%</span>
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ background: C.surface, borderRadius: 6, height: 8, marginBottom: 8 }}>
                      <div style={{ background: scoreColor, borderRadius: 6, height: 8, width: `${score}%`, transition: "width 0.6s" }} />
                    </div>
                    <p style={{ color: C.muted, fontSize: 12 }}>
                      {score >= 75 ? "Strong match — ready to apply" : score >= 50 ? "Moderate match — some prep needed" : "Needs work — focus on gaps"}
                    </p>
                  </div>
                </div>
                <div style={{ marginBottom: 12 }}>
                  <p style={{ color: C.muted, fontSize: 12, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6 }}>Missing Skills</p>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {matchResult.missingSkills?.map(s => <span key={s} style={s.tag ? s.tag(C.red, C.redSoft) : { background: C.redSoft, color: C.red, borderRadius: 20, padding: "3px 10px", fontSize: 12, fontWeight: 600 }}>{s}</span>)}
                  </div>
                </div>
              </>
            ) : (
              <p style={{ color: C.muted, fontSize: 13 }}>Upload a resume and paste a JD to see your match score.</p>
            )}
          </div>

          <div style={s.card}>
            <p style={{ fontWeight: 700, color: C.text, fontSize: 14, marginBottom: "1.2rem" }}>Strengths & Suggestions</p>
            {matchResult ? (
              <>
                <p style={{ color: C.muted, fontSize: 12, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6 }}>Strengths</p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 14 }}>
                  {matchResult.strengths?.map(s => <span key={s} style={{ background: C.greenSoft, color: C.green, borderRadius: 20, padding: "3px 10px", fontSize: 12, fontWeight: 600 }}>{s}</span>)}
                </div>
                <p style={{ color: C.muted, fontSize: 12, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6 }}>Suggestions</p>
                {matchResult.suggestions?.map((sg, i) => (
                  <div key={i} style={{ display: "flex", gap: 8, marginBottom: 6 }}>
                    <span style={{ color: C.accent, fontSize: 12, marginTop: 2 }}>›</span>
                    <span style={{ color: C.muted, fontSize: 13 }}>{sg}</span>
                  </div>
                ))}
              </>
            ) : (
              <p style={{ color: C.muted, fontSize: 13 }}>Strengths and improvement tips will appear after analysis.</p>
            )}
          </div>
        </div>

        <div style={{ display: "flex", gap: 10 }}>
          <button style={s.btn(true)} onClick={() => setPage("questions")}>View Interview Questions →</button>
          <button style={s.btn(false)} onClick={() => setPage("mock")}>Start Mock Interview</button>
        </div>
      </div>
    </div>
  );
}

// ─── Questions Page ───────────────────────────────────────────────────────────
function Questions({ resumeData, jdText }) {
  const [questions, setQuestions] = useState(null);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState("hr");

async function generate() {
  setLoading(true);
  try {
    const data = await generateQuestions(
      resumeData?.parsed?.skills || ["React", "JavaScript", "Node.js"],
      resumeData?.parsed?.projects || [],
      jdText || "Frontend Developer",
      resumeData?.sessionId,
    );
    setQuestions(data);
  } catch (e) {
    console.error("Question generation failed:", e.message);
  }
  setLoading(false);
}

  const tabs = [
    { id: "hr", label: "HR Questions", color: C.accent },
    { id: "technical", label: "Technical", color: C.teal },
    { id: "project", label: "Project-based", color: C.amber },
  ];

  return (
    <div style={{ minHeight: "100vh", background: C.bg, paddingTop: 80 }}>
      <div style={{ maxWidth: 760, margin: "0 auto", padding: "2.5rem 2rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "2rem" }}>
          <div>
            <h2 style={{ color: C.text, fontWeight: 800, fontSize: 24, margin: 0, letterSpacing: "-0.02em" }}>Interview Questions</h2>
            <p style={{ color: C.muted, fontSize: 14, marginTop: 4 }}>Personalized for your profile and target role</p>
          </div>
          <button style={s.btn(true)} onClick={generate} disabled={loading}>
            {loading ? "Generating..." : questions ? "Regenerate" : "Generate Questions"}
          </button>
        </div>

        {/* Tabs */}
        <div style={{ display: "flex", gap: 6, marginBottom: 20, borderBottom: `1px solid ${C.border}`, paddingBottom: 0 }}>
          {tabs.map(t => (
            <button key={t.id} onClick={() => setActiveTab(t.id)} style={{
              background: "transparent", border: "none",
              borderBottom: activeTab === t.id ? `2px solid ${t.color}` : "2px solid transparent",
              color: activeTab === t.id ? t.color : C.muted,
              padding: "8px 16px", fontFamily: "inherit", fontSize: 13,
              fontWeight: 600, cursor: "pointer", marginBottom: -1, transition: "all 0.15s",
            }}>{t.label}</button>
          ))}
        </div>

        {questions ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {(questions[activeTab] || []).map((q, i) => (
              <div key={i} style={{ ...s.card, display: "flex", gap: 14, alignItems: "flex-start" }}>
                <span style={{
                  background: C.accentSoft, color: C.accent,
                  borderRadius: 8, width: 28, height: 28,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 12, fontWeight: 700, flexShrink: 0,
                }}>{i + 1}</span>
                <span style={{ color: C.text, fontSize: 14, lineHeight: 1.6, paddingTop: 4 }}>{q}</span>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ ...s.card, textAlign: "center", padding: "3rem" }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>💬</div>
            <p style={{ color: C.muted, fontSize: 14 }}>Click "Generate Questions" to create AI-personalized questions.</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Mock Interview ────────────────────────────────────────────────────────────
function MockInterview({ sessionId }) {
  const [question, setQuestion] = useState("Explain the difference between useMemo and useCallback in React.");
  const [answer, setAnswer] = useState("");
  const [evaluation, setEvaluation] = useState(null);
  const [loading, setLoading] = useState(false);

 
async function evaluate() {
  if (!answer.trim()) return;
  setLoading(true);
  try {
    const data = await evaluateAnswer(question, answer, sessionId);
    setEvaluation(data);
  } catch (e) {
    console.error("Evaluation failed:", e.message);
  }
  setLoading(false);
}

  const sampleQuestions = [
    "Explain the difference between useMemo and useCallback in React.",
    "How does JavaScript's event loop work?",
    "What is the Virtual DOM and how does reconciliation work?",
    "Describe your approach to state management in large React apps.",
  ];

  return (
    <div style={{ minHeight: "100vh", background: C.bg, paddingTop: 80 }}>
      <div style={{ maxWidth: 760, margin: "0 auto", padding: "2.5rem 2rem" }}>
        <div style={{ marginBottom: "2rem" }}>
          <h2 style={{ color: C.text, fontWeight: 800, fontSize: 24, margin: 0, letterSpacing: "-0.02em" }}>Mock Interview</h2>
          <p style={{ color: C.muted, fontSize: 14, marginTop: 4 }}>Practice answering and get AI feedback</p>
        </div>

        {/* Question */}
        <div style={{ ...s.card, marginBottom: 16 }}>
          <p style={{ color: C.muted, fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 10 }}>Current Question</p>
          <p style={{ color: C.text, fontSize: 16, fontWeight: 600, lineHeight: 1.5, marginBottom: "1.2rem" }}>{question}</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {sampleQuestions.map((q, i) => (
              <button key={i} onClick={() => { setQuestion(q); setAnswer(""); setEvaluation(null); }}
                style={{
                  background: question === q ? C.accentSoft : C.surface,
                  color: question === q ? C.accent : C.muted,
                  border: `1px solid ${question === q ? C.accent : C.border}`,
                  borderRadius: 8, padding: "5px 12px", fontSize: 12,
                  cursor: "pointer", fontFamily: "inherit", fontWeight: 500,
                }}>Q{i + 1}</button>
            ))}
          </div>
        </div>

        {/* Answer Input */}
        <div style={{ ...s.card, marginBottom: 16 }}>
          <p style={{ color: C.muted, fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 10 }}>Your Answer</p>
          <textarea
            value={answer}
            onChange={e => setAnswer(e.target.value)}
            placeholder="Type your answer here..."
            rows={6}
            style={{
              width: "100%", background: C.surface, border: `1px solid ${C.border}`,
              borderRadius: 10, color: C.text, fontSize: 14, padding: "12px 14px",
              fontFamily: "inherit", resize: "vertical", lineHeight: 1.6, boxSizing: "border-box",
            }}
          />
          <button style={{ ...s.btn(true), marginTop: 12 }} onClick={evaluate} disabled={loading || !answer.trim()}>
            {loading ? "Evaluating..." : "Evaluate Answer"}
          </button>
        </div>

        {/* Evaluation */}
        {evaluation && (
          <div style={s.card}>
            <p style={{ fontWeight: 700, color: C.text, fontSize: 14, marginBottom: "1.2rem" }}>AI Evaluation</p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12, marginBottom: "1.5rem" }}>
              {[
                { label: "Confidence", value: evaluation.confidence, color: C.teal },
                { label: "Clarity", value: evaluation.clarity, color: C.accent },
                { label: "Technical Depth", value: evaluation.technicalDepth, color: C.amber },
              ].map(m => (
                <div key={m.label} style={{ background: C.surface, borderRadius: 12, padding: "1rem", textAlign: "center" }}>
                  <p style={{ color: C.muted, fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em", margin: "0 0 8px" }}>{m.label}</p>
                  <p style={{ color: m.color, fontSize: 28, fontWeight: 800, margin: "0 0 8px" }}>{m.value}<span style={{ color: C.dim, fontSize: 14, fontWeight: 400 }}>/10</span></p>
                  <div style={{ background: C.border, borderRadius: 4, height: 4 }}>
                    <div style={{ background: m.color, borderRadius: 4, height: 4, width: `${m.value * 10}%` }} />
                  </div>
                </div>
              ))}
            </div>
            <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: "1.2rem", marginBottom: "1.2rem" }}>
              <p style={{ color: C.muted, fontSize: 12, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6 }}>Feedback</p>
              <p style={{ color: C.text, fontSize: 13, lineHeight: 1.7 }}>{evaluation.feedback}</p>
            </div>
            <div>
              <p style={{ color: C.muted, fontSize: 12, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6 }}>Improved Answer</p>
              <div style={{ background: C.accentGlow, border: `1px solid ${C.accentSoft}`, borderRadius: 10, padding: "12px 14px" }}>
                <p style={{ color: C.text, fontSize: 13, lineHeight: 1.7, margin: 0 }}>{evaluation.improvedAnswer}</p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── History Page ──────────────────────────────────────────────────────────────
function History() {
  const sessions = [
    { date: "May 21, 2026", role: "Frontend Developer @ Stripe", score: 78, questions: 18, status: "strong" },
    { date: "May 19, 2026", role: "React Engineer @ Figma", score: 62, questions: 14, status: "moderate" },
    { date: "May 15, 2026", role: "UI Engineer @ Linear", score: 55, questions: 12, status: "needs-work" },
  ];
  const statusColor = { strong: C.green, moderate: C.amber, "needs-work": C.red };
  const statusBg = { strong: C.greenSoft, moderate: C.amberSoft, "needs-work": C.redSoft };

  return (
    <div style={{ minHeight: "100vh", background: C.bg, paddingTop: 80 }}>
      <div style={{ maxWidth: 760, margin: "0 auto", padding: "2.5rem 2rem" }}>
        <div style={{ marginBottom: "2rem" }}>
          <h2 style={{ color: C.text, fontWeight: 800, fontSize: 24, margin: 0, letterSpacing: "-0.02em" }}>Session History</h2>
          <p style={{ color: C.muted, fontSize: 14, marginTop: 4 }}>Stored in ChromaDB memory — AI remembers your weak spots</p>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {sessions.map((s_, i) => (
            <div key={i} style={{ ...s.card, display: "flex", alignItems: "center", gap: 16 }}>
              <div style={{
                width: 56, height: 56, borderRadius: 12,
                border: `2px solid ${statusColor[s_.status]}`,
                display: "flex", alignItems: "center", justifyContent: "center",
                flexShrink: 0,
              }}>
                <span style={{ color: statusColor[s_.status], fontWeight: 800, fontSize: 16 }}>{s_.score}%</span>
              </div>
              <div style={{ flex: 1 }}>
                <p style={{ color: C.text, fontWeight: 600, fontSize: 14, margin: "0 0 4px" }}>{s_.role}</p>
                <p style={{ color: C.muted, fontSize: 12, margin: 0 }}>{s_.date} · {s_.questions} questions practiced</p>
              </div>
              <span style={{ background: statusBg[s_.status], color: statusColor[s_.status], borderRadius: 20, padding: "4px 12px", fontSize: 12, fontWeight: 600 }}>
                {s_.status === "strong" ? "Strong" : s_.status === "moderate" ? "Moderate" : "Needs Work"}
              </span>
            </div>
          ))}
        </div>
        <div style={{ ...s.card, marginTop: 20, display: "flex", gap: 12, alignItems: "center" }}>
          <span style={{ fontSize: 24 }}>🧠</span>
          <div>
            <p style={{ color: C.text, fontWeight: 600, fontSize: 13, margin: "0 0 4px" }}>Memory Insight</p>
            <p style={{ color: C.muted, fontSize: 13, margin: 0 }}>You've struggled with React optimization questions in 2 of 3 sessions. Focus on useMemo, React.memo, and lazy loading.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

function RolePage({ role, setPage, setJdText }) {
  if (!role) return null;

  const roleData = {
    "Frontend Developer": {
      overview:
        "Frontend Developers build responsive and interactive user interfaces for websites and applications. They work closely with designers and backend teams to deliver smooth user experiences.",

      skills: [
        "React.js",
        "JavaScript",
        "HTML",
        "CSS",
        "Redux",
        "REST APIs",
        "TypeScript",
        "Git/GitHub",
      ],

      roadmap: [
        "Master HTML, CSS, JavaScript",
        "Learn React deeply",
        "Build 3–5 strong portfolio projects",
        "Learn APIs and authentication",
        "Practice DSA basics",
        "Prepare React interview questions",
      ],

      crack:
        "Focus heavily on React concepts, hooks, API integration, JavaScript fundamentals, and projects. Interviewers care more about practical implementation than theory.",

      questions: [
        "What is Virtual DOM?",
        "Difference between useMemo and useCallback?",
        "Explain React lifecycle",
        "How does state management work?",
        "Difference between let, const, and var?",
      ],
    },

    "Full Stack Developer": {
      overview:
        "Full Stack Developers build both frontend and backend systems, including APIs, databases, and UI.",

      skills: [
        "React",
        "Node.js",
        "Express.js",
        "MongoDB",
        "SQL",
        "REST APIs",
      ],

      roadmap: [
        "Master frontend basics",
        "Learn backend APIs",
        "Database design",
        "Authentication & JWT",
        "Deploy projects",
      ],

      crack:
        "Be strong in both frontend and backend. Expect questions on APIs, databases, authentication, and architecture.",

      questions: [
        "Explain JWT",
        "REST API design principles",
        "SQL vs MongoDB",
        "Authentication vs Authorization",
      ],
    },

    "Backend Developer": {
      overview:
        "Backend Developers focus on APIs, databases, authentication, scalability, and business logic.",

      skills: [
        "Python",
        "FastAPI",
        "SQL",
        "Authentication",
        "Cloud",
      ],

      roadmap: [
        "Learn Python deeply",
        "Master APIs",
        "Database optimization",
        "Authentication",
        "Cloud deployment",
      ],

      crack:
        "Focus on backend architecture, APIs, databases, and performance optimization.",

      questions: [
        "What is REST API?",
        "Database indexing",
        "Authentication methods",
        "What is middleware?",
      ],
    },
  };

  const data = roleData[role.role];

  return (
    <div
      style={{
        maxWidth: 1100,
        margin: "0 auto",
        padding: "100px 2rem 4rem",
        color: "white",
      }}
    >
      <button
        onClick={() => setPage("landing")}
        style={s.btn(false)}
      >
        ← Back
      </button>

      <h1
        style={{
          fontSize: 42,
          marginTop: 20,
          marginBottom: 12,
        }}
      >
        {role.role}
      </h1>

      <p
        style={{
          color: C.muted,
          fontSize: 18,
          lineHeight: 1.8,
          marginBottom: 30,
        }}
      >
        {data.overview}
      </p>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: 20,
        }}
      >
        <div style={s.card}>
          <h2>Required Skills</h2>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 10,
              marginTop: 20,
            }}
          >
            {data.skills.map((skill) => (
              <span
                key={skill}
                style={{
                  background: C.accentSoft,
                  color: C.accent,
                  padding: "8px 14px",
                  borderRadius: 999,
                }}
              >
                {skill}
              </span>
            ))}
          </div>
        </div>

        <div style={s.card}>
          <h2>How to Crack This Role</h2>

          <p
            style={{
              color: "#CBD5E1",
              lineHeight: 1.8,
            }}
          >
            {data.crack}
          </p>
        </div>
      </div>

      <div style={{ ...s.card, marginTop: 20 }}>
        <h2>Roadmap to Crack This Role</h2>

        <div style={{ marginTop: 20 }}>
          {data.roadmap.map((step, i) => (
            <div
              key={step}
              style={{
                display: "flex",
                gap: 12,
                marginBottom: 16,
              }}
            >
              <div
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: "50%",
                  background: C.accent,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontWeight: 700,
                }}
              >
                {i + 1}
              </div>

              <div style={{ color: C.text }}>
                {step}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div style={{ ...s.card, marginTop: 20 }}>
        <h2>Top Interview Questions</h2>

        <ul>
          {data.questions.map((q) => (
            <li
              key={q}
              style={{
                marginBottom: 12,
                color: "#CBD5E1",
                lineHeight: 1.6,
              }}
            >
              {q}
            </li>
          ))}
        </ul>
      </div>

      <button
        onClick={() => {
          setJdText(role.jd);
          setPage("dashboard");
        }}
        style={{
          ...s.btn(true),
          marginTop: 30,
        }}
      >
        Start Interview Prep →
      </button>
    </div>
  );
}
// ─── App Root ─────────────────────────────────────────────────────────────────

export default function App() {
  const [page, setPage] = useState("landing");
  const [darkMode, setDarkMode] = useState(true);
  const [resumeData, setResumeData] = useState(null);
  const [jdText, setJdText] = useState("");
  const [selectedRole, setSelectedRole] = useState(null);
  

  const pages = {
    landing: (
      <Landing
        setPage={setPage}
        resumeData={resumeData}
        setResumeData={setResumeData}
        jdText={jdText}
        setJdText={setJdText}
        setSelectedRole={setSelectedRole}
      />
    ),

    role: (
      <RolePage
        role={selectedRole}
        setPage={setPage}
        setJdText={setJdText}
      />
    ),

    dashboard: (
      <Dashboard
        setPage={setPage}
        resumeData={resumeData}
        jdText={jdText}
      />
    ),

    questions: (
      <Questions
        resumeData={resumeData}
        jdText={jdText}
      />
    ),

    mock: (
      <MockInterview
        sessionId={resumeData?.sessionId}
      />
    ),

    history: <History />,
  }; // ← THIS WAS MISSING

  return (
    <div
      style={{
        fontFamily: "'Inter', 'DM Sans', system-ui, sans-serif",
        background: C.bg,
        minHeight: "100vh",
        width: "100%",
        overflowX: "hidden",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <Nav
  page={page}
  setPage={setPage}
  darkMode={darkMode}
  setDarkMode={setDarkMode}
/>

      <div style={{ flex: 1 }}>
        {pages[page] || pages.landing}
      </div>
    </div>
  );
}