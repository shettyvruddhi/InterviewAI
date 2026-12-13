import { useState } from "react";
import { generateQuestions } from "../api/client";
import { useSessionState } from "../hooks";
import { Badge, Button, Card, Chips, EmptyState, ErrorAlert, Loading, PageHeader, ProgressBar, Segmented } from "../components/ui";
import { DIFFICULTY_OPTIONS, capitalize } from "../format";

const CATEGORIES = [
  { value: "mixed", label: "Mixed" },
  { value: "technical", label: "Technical" },
  { value: "resume", label: "Resume-based" },
  { value: "project", label: "Project-based" },
  { value: "role", label: "Role-specific" },
  { value: "scenario", label: "Scenario-based" },
  { value: "system-design", label: "System design" },
  { value: "problem-solving", label: "Problem solving" },
  { value: "behavioral", label: "HR / Behavioral" },
];
const categoryLabel = (v) => (v === "weak-areas" ? "Weak areas" : CATEGORIES.find((c) => c.value === v)?.label || v);
const SOURCE_LABEL = { resume: "From your resume", project: "From your projects", jd: "From the JD", role: "Role-specific", weakness: "Targets a weak area" };

export default function Questions({ app }) {
  const { profile, navigate, roleLabel, jdText, askedQuestions, rememberQuestions, practiceFocus, setPracticeFocus } = app;
  const focusTopics = practiceFocus?.topics || [];

  const [role, setRole] = useState(roleLabel);
  const [difficulty, setDifficulty] = useState("intermediate");
  const [category, setCategory] = useState(focusTopics.length ? "weak-areas" : "mixed");
  const [count, setCount] = useState(5);
  const [storedSet, setSet] = useSessionState("questionSet", null); // { sessionId, questions, index, status, warning }
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [showWhy, setShowWhy] = useState(false);
  const [view, setView] = useState("practice");

  if (!profile) {
    return (
      <>
        <PageHeader title="Interview questions" subtitle="Personalised to your resume, target role and job description" />
        <Card>
          <EmptyState icon="💬" title="Upload your resume first" action={<Button onClick={() => navigate("home")}>Upload resume</Button>}>
            Questions are generated from your actual skills, projects and experience — not a generic question bank.
          </EmptyState>
        </Card>
      </>
    );
  }

  // A set belongs to the resume it was generated from; a new resume starts empty.
  const set = storedSet?.sessionId === profile.session_id ? storedSet : null;

  async function generate() {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const data = await generateQuestions({
        profile, role, jdText, difficulty, category, count,
        previousQuestions: askedQuestions,
        focusTopics: category === "weak-areas" ? focusTopics : [],
      });
      rememberQuestions(data.questions.map((q) => q.question));
      setSet({ sessionId: profile.session_id, questions: data.questions, index: 0, status: {}, warning: data.warning });
      setShowWhy(false);
      setView("practice");
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }

  const questions = set?.questions || [];
  const index = Math.min(set?.index || 0, Math.max(questions.length - 1, 0));
  const q = questions[index];
  const status = set?.status || {};
  const reviewed = Object.values(status).filter((s) => s === "reviewed").length;
  const skipped = Object.values(status).filter((s) => s === "skipped").length;
  const done = questions.length > 0 && Object.keys(status).length === questions.length;

  function move(delta, mark) {
    setSet((s) => {
      const nextStatus = mark ? { ...s.status, [s.questions[s.index].id]: mark } : s.status;
      return { ...s, status: nextStatus, index: Math.max(0, Math.min(s.questions.length - 1, s.index + delta)) };
    });
    setShowWhy(false);
  }

  return (
    <div className="stack">
      <PageHeader title="Interview questions" subtitle="Personalised to your resume, target role and job description">
        {jdText.trim() ? <Badge tone="good">✓ Using your JD</Badge> : <Badge title="Add a JD on the dashboard for JD-specific questions">No JD — resume only</Badge>}
      </PageHeader>

      {/* ── Settings ─────────────────────────────────────────────── */}
      <Card>
        <div className="controls">
          <label className="field">
            <span className="label">Target role</span>
            <input className="input" value={role} onChange={(e) => setRole(e.target.value)} placeholder="e.g. Frontend Developer" maxLength={120} />
          </label>
          <div className="field">
            <span className="label">Difficulty</span>
            <Segmented label="Difficulty" options={DIFFICULTY_OPTIONS} value={difficulty} onChange={setDifficulty} disabled={loading} />
          </div>
          <div className="field">
            <span className="label">Questions</span>
            <Segmented label="Question count" options={[5, 10, 15]} value={count} onChange={setCount} disabled={loading} />
          </div>
        </div>
        <div className="field mt-16">
          <span className="label">Category</span>
          <div className="chips">
            {focusTopics.length > 0 && (
              <button className={`chip${category === "weak-areas" ? " active" : ""}`} onClick={() => setCategory("weak-areas")}>🎯 My weak areas</button>
            )}
            {CATEGORIES.map((c) => (
              <button key={c.value} className={`chip${category === c.value ? " active" : ""}`} onClick={() => setCategory(c.value)} disabled={loading}>
                {c.label}
              </button>
            ))}
          </div>
        </div>
        {category === "weak-areas" && focusTopics.length > 0 && (
          <div className="alert alert-info mt-12">
            <span aria-hidden="true">🎯</span>
            <div className="alert-body">
              Targeting your recurring weak topics: <strong>{focusTopics.join(", ")}</strong>
            </div>
            <Button variant="ghost" size="sm" onClick={() => { setPracticeFocus(null); setCategory("mixed"); }}>Clear</Button>
          </div>
        )}
        <div className="row-between mt-16">
          <span className="muted small">
            {askedQuestions.length > 0 ? `${askedQuestions.length} earlier questions will be avoided.` : "Each generation avoids questions you've already seen."}
          </span>
          <Button onClick={generate} loading={loading} disabled={!role.trim()}>
            {questions.length ? "Generate new set" : "Generate questions"}
          </Button>
        </div>
      </Card>

      {loading && <Card><Loading messages={["Reading your resume and projects...", "Generating personalised questions...", "Removing duplicates..."]} /></Card>}
      <ErrorAlert error={error} onRetry={generate} />

      {!loading && !questions.length && !error && (
        <Card>
          <EmptyState icon="💬" title="No questions yet">
            Choose a difficulty, category and count, then generate. Every question explains why it was asked.
          </EmptyState>
        </Card>
      )}

      {!loading && questions.length > 0 && (
        <>
          {set.warning && <div className="alert alert-warn"><span aria-hidden="true">⚠️</span><div className="alert-body">{set.warning}</div></div>}
          <div className="row-between">
            <Segmented label="View" options={[{ value: "practice", label: "One at a time" }, { value: "list", label: "All questions" }]} value={view} onChange={setView} />
            <span className="muted small">{reviewed} reviewed · {skipped} skipped</span>
          </div>

          {view === "practice" && q && (
            <Card>
              <div className="row-between">
                <strong>Question {index + 1} / {questions.length}</strong>
                <div className="row" style={{ gap: 6 }}>
                  <Badge tone="accent">{capitalize(q.difficulty)}</Badge>
                  <Badge>{categoryLabel(q.category)}</Badge>
                  {SOURCE_LABEL[q.source] && <Badge tone="teal">{SOURCE_LABEL[q.source]}</Badge>}
                </div>
              </div>
              <div className="mt-12"><ProgressBar value={index + 1} max={questions.length} /></div>
              <p className="question-text mt-24">{q.question}</p>
              {q.topics.length > 0 && <div className="row mt-12" style={{ gap: 6 }}><span className="muted small">Topics:</span><Chips items={q.topics} /></div>}
              <div className="mt-16">
                <Button variant="ghost" size="sm" onClick={() => setShowWhy((w) => !w)} aria-expanded={showWhy}>
                  {showWhy ? "Hide" : "Why this question?"}
                </Button>
                {showWhy && <div className="why mt-8">{q.whyThisQuestion || "No explanation was provided for this question."}</div>}
              </div>
              <hr className="divider" />
              <div className="row-between">
                <Button variant="secondary" onClick={() => move(-1)} disabled={index === 0}>← Previous</Button>
                <div className="row">
                  <Button variant="ghost" onClick={() => move(1, "skipped")}>Skip</Button>
                  <Button onClick={() => move(1, "reviewed")}>{index === questions.length - 1 ? "Mark reviewed" : "Next →"}</Button>
                </div>
              </div>
            </Card>
          )}

          {view === "list" && (
            <Card>
              <div className="q-list">
                {questions.map((item, i) => (
                  <button key={item.id} className={i === index ? "current" : ""} onClick={() => { setSet((s) => ({ ...s, index: i })); setView("practice"); }}>
                    <span className="muted">{i + 1}.</span>
                    <span>{item.question}</span>
                    <span className="small muted">{status[item.id] || ""}</span>
                  </button>
                ))}
              </div>
            </Card>
          )}

          {done && (
            <Card title="Set complete" subtitle={`${reviewed} reviewed, ${skipped} skipped`}>
              <p className="muted">Ready to answer out loud and get scored? The mock interview evaluates each answer and adapts the next question.</p>
              <div className="row mt-12">
                <Button onClick={() => navigate("mock")}>Start mock interview →</Button>
                <Button variant="secondary" onClick={generate}>Generate new set</Button>
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
