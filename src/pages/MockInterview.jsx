import { useState } from "react";
import { candidateContext, evaluateAnswer, mockReport, nextMockQuestion, startMockInterview } from "../api/client";
import { useSessionState } from "../hooks";
import { Badge, Button, Card, Chips, EmptyState, ErrorAlert, Loading, Meter, PageHeader, ProgressBar, ScoreRing, Segmented } from "../components/ui";
import { DIFFICULTY_OPTIONS, capitalize, scoreTone } from "../format";

const TYPES = [
  { value: "technical", label: "Technical" },
  { value: "behavioral", label: "Behavioral" },
  { value: "mixed", label: "Mixed" },
  { value: "role", label: "Role-specific" },
];

const DIMENSIONS = [
  ["technicalAccuracy", "Technical accuracy"],
  ["technicalDepth", "Technical depth"],
  ["clarity", "Clarity"],
  ["structure", "Structure"],
  ["relevance", "Relevance"],
  ["confidence", "Confidence"],
];

const ADAPT_ICON = { harder: "⬆️", "follow-up": "🔁", steady: "➡️" };

export default function MockInterview({ app }) {
  const { profile, navigate, roleLabel, jdText, setPracticeFocus } = app;
  const [mock, setMock] = useSessionState("mock", null);
  const [draft, setDraft] = useSessionState("mockDraft", "");
  const [settings, setSettings] = useState({ role: roleLabel, difficulty: "intermediate", interviewType: "mixed", count: 5 });
  const [busy, setBusy] = useState(null); // "start" | "evaluate" | "next" | "report"
  const [error, setError] = useState(null);
  const [showImproved, setShowImproved] = useState(false);
  const [showWhy, setShowWhy] = useState(false);

  if (!profile) {
    return (
      <>
        <PageHeader title="Mock interview" subtitle="Adaptive, scored practice built from your resume" />
        <Card>
          <EmptyState icon="🎤" title="Upload your resume first" action={<Button onClick={() => navigate("home")}>Upload resume</Button>}>
            The interviewer asks about your actual projects and skills, so it needs your resume.
          </EmptyState>
        </Card>
      </>
    );
  }

  // Interviews belong to one resume session; a new resume starts fresh.
  const active = mock && mock.sessionId === profile.session_id ? mock : null;

  async function run(kind, fn) {
    if (busy) return;
    setBusy(kind);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  }

  const start = () => run("start", async () => {
    const context = candidateContext(profile, { role: settings.role, jdText });
    const data = await startMockInterview({ context, difficulty: settings.difficulty, interviewType: settings.interviewType, count: settings.count });
    setMock({
      sessionId: profile.session_id, interviewId: data.interview_id, settings, context,
      phase: "question", turns: [{ question: data.question, adaptation: null, evaluation: null, skipped: false }], report: null,
    });
    setDraft("");
    setShowWhy(false);
  });

  const turns = active?.turns || [];
  const turn = turns[turns.length - 1];
  const isLast = active && turns.length >= active.settings.count;

  const setLastTurn = (m, change) => ({ turns: [...m.turns.slice(0, -1), { ...m.turns[m.turns.length - 1], ...change }] });

  const submit = () => run("evaluate", async () => {
    const evaluation = await evaluateAnswer(turn.question.question, draft, profile.session_id, {
      interview_id: active.interviewId,
      question_index: turns.length - 1,
      role: active.settings.role,
      difficulty: turn.question.difficulty,
      interview_type: active.settings.interviewType,
      topics: turn.question.topics,
    });
    setMock((m) => ({ ...m, ...setLastTurn(m, { evaluation, answer: draft }), phase: "feedback" }));
    setShowImproved(false);
  });

  const finish = (currentTurns) => run("report", async () => {
    const answered = currentTurns.filter((t) => t.evaluation);
    if (!answered.length) {
      setMock((m) => ({ ...m, phase: "report", report: null }));
      return;
    }
    const report = await mockReport(active.interviewId, active.settings.role);
    setMock((m) => ({ ...m, phase: "report", report }));
  });

  const next = (currentTurns = turns) => {
    if (currentTurns.length >= active.settings.count) return finish(currentTurns);
    return run("next", async () => {
      const asked = currentTurns.map((t) => ({
        question: t.question.question,
        topics: t.question.topics,
        difficulty: t.question.difficulty,
        score: t.evaluation ? t.evaluation.overallScore : null,
        weakTopics: t.evaluation?.weakTopics || [],
      }));
      const data = await nextMockQuestion({ context: active.context, interviewType: active.settings.interviewType, asked });
      setMock((m) => ({
        ...m, phase: "question",
        turns: [...currentTurns, { question: data.question, adaptation: data.adaptation, evaluation: null, skipped: false }],
      }));
      setDraft("");
      setShowWhy(false);
    });
  };

  const skip = () => {
    const skippedTurns = [...turns.slice(0, -1), { ...turn, skipped: true }];
    setMock((m) => ({ ...m, turns: skippedTurns }));
    next(skippedTurns);
  };

  const reset = () => { setMock(null); setDraft(""); setError(null); };

  // ── Setup ──────────────────────────────────────────────────────
  if (!active) {
    return (
      <div className="stack">
        <PageHeader title="Mock interview" subtitle="Adaptive, scored practice built from your resume and target job" />
        <Card title="Interview setup" subtitle="Strong answers raise the difficulty; weak answers trigger a follow-up on that topic.">
          <div className="grid grid-2">
            <label className="field">
              <span className="label">Role</span>
              <input className="input" value={settings.role} maxLength={120} placeholder="e.g. Backend Developer"
                onChange={(e) => setSettings((s) => ({ ...s, role: e.target.value }))} />
            </label>
            <div className="field">
              <span className="label">Number of questions</span>
              <Segmented label="Question count" options={[5, 10, 15]} value={settings.count} onChange={(v) => setSettings((s) => ({ ...s, count: v }))} />
            </div>
            <div className="field">
              <span className="label">Starting difficulty</span>
              <Segmented label="Difficulty" options={DIFFICULTY_OPTIONS} value={settings.difficulty} onChange={(v) => setSettings((s) => ({ ...s, difficulty: v }))} />
            </div>
            <div className="field">
              <span className="label">Interview type</span>
              <Segmented label="Interview type" options={TYPES} value={settings.interviewType} onChange={(v) => setSettings((s) => ({ ...s, interviewType: v }))} />
            </div>
          </div>
          <div className="row-between mt-16">
            <span className="muted small">
              Personalised with {profile.skills.length} skills, {profile.projects.length} projects{jdText.trim() ? " and your job description" : " (add a JD on the dashboard for JD-specific questions)"}.
            </span>
            <Button size="lg" onClick={start} loading={busy === "start"} disabled={!settings.role.trim()}>Start mock interview</Button>
          </div>
          {busy === "start" && <Loading messages={["Reading your resume...", "Generating your first personalised question..."]} />}
          <div className="mt-8"><ErrorAlert error={error} onRetry={start} /></div>
        </Card>
      </div>
    );
  }

  // ── Report ─────────────────────────────────────────────────────
  if (active.phase === "report") {
    return <Report active={active} reset={reset} navigate={navigate} setPracticeFocus={setPracticeFocus} />;
  }

  // ── Question / feedback ────────────────────────────────────────
  const q = turn.question;
  const ev = turn.evaluation;
  const answeredCount = turns.filter((t) => t.evaluation).length;

  return (
    <div className="stack">
      <PageHeader title="Mock interview" subtitle={`${active.settings.role} · ${TYPES.find((t) => t.value === active.settings.interviewType)?.label} interview`}>
        <Button variant="ghost" size="sm" onClick={() => finish(turns)} disabled={!!busy}>
          End interview{answeredCount ? " & see report" : ""}
        </Button>
      </PageHeader>

      <Card>
        <div className="row-between">
          <strong>Question {turns.length} / {active.settings.count}</strong>
          <div className="row" style={{ gap: 6 }}>
            <Badge tone="accent">{capitalize(q.difficulty)}</Badge>
            {q.topics.map((t) => <Badge key={t}>{t}</Badge>)}
          </div>
        </div>
        <div className="mt-12"><ProgressBar value={turns.length - (active.phase === "question" ? 1 : 0)} max={active.settings.count} /></div>

        {turn.adaptation && (
          <div className="alert alert-info mt-16">
            <span aria-hidden="true">{ADAPT_ICON[turn.adaptation.action]}</span>
            <div className="alert-body small">
              <strong>Adaptive: </strong>{turn.adaptation.reason}
              {turn.adaptation.fromDifficulty !== turn.adaptation.toDifficulty &&
                ` (${capitalize(turn.adaptation.fromDifficulty)} → ${capitalize(turn.adaptation.toDifficulty)})`}
            </div>
          </div>
        )}

        <p className="question-text mt-16">{q.question}</p>
        <div className="mt-12">
          <Button variant="ghost" size="sm" onClick={() => setShowWhy((w) => !w)} aria-expanded={showWhy}>{showWhy ? "Hide" : "Why this question?"}</Button>
          {showWhy && <div className="why mt-8">{q.whyThisQuestion || "No explanation was provided."}</div>}
        </div>

        {active.phase === "question" ? (
          <>
            <textarea
              className="textarea mt-16" rows={8} value={draft} onChange={(e) => setDraft(e.target.value)} disabled={!!busy}
              placeholder="Answer as you would in the interview. For behavioral questions, use Situation → Task → Action → Result."
              aria-label="Your answer" maxLength={8000}
            />
            <div className="row-between mt-12">
              <span className="muted small">{draft.trim() ? draft.trim().split(/\s+/).length : 0} words</span>
              <div className="row">
                <Button variant="ghost" onClick={skip} disabled={!!busy}>Skip question</Button>
                <Button onClick={submit} loading={busy === "evaluate"} disabled={draft.trim().length < 3}>Submit answer</Button>
              </div>
            </div>
          </>
        ) : (
          <div className="inset mt-16">
            <p className="label" style={{ marginBottom: 6 }}>Your answer</p>
            <p className="small" style={{ whiteSpace: "pre-wrap" }}>{turn.answer}</p>
          </div>
        )}
        {busy === "evaluate" && <Loading message="Evaluating your answer..." />}
        {busy === "next" && <Loading messages={["Choosing the next question based on your answer...", "Personalising it to your resume..."]} />}
        {busy === "report" && <Loading messages={["Collecting your scores...", "Generating your interview report..."]} />}
        <div className="mt-8"><ErrorAlert error={error} /></div>
      </Card>

      {active.phase === "feedback" && ev && (
        <Card title="Answer evaluation" actions={<Badge tone={scoreTone(ev.overallScore)}>{ev.overallScore} / 100</Badge>}>
          <div className="score-grid">
            {DIMENSIONS.map(([k, label]) => <Meter key={k} label={label} value={ev[k]} max={10} suffix="/10" />)}
          </div>
          <p className="mt-16">{ev.feedback}</p>
          <div className="grid grid-2 mt-16">
            <div className="inset">
              <p className="label" style={{ marginBottom: 8, color: "var(--good)" }}>What you did well</p>
              {ev.strengths.length ? <ul className="check-list">{ev.strengths.map((s) => <li key={s}><span aria-hidden="true">✓</span>{s}</li>)}</ul>
                : <p className="muted small">Nothing stood out yet — see the improvements.</p>}
            </div>
            <div className="inset">
              <p className="label" style={{ marginBottom: 8, color: "var(--warn)" }}>What to improve</p>
              <ul className="check-list">{ev.improvements.map((s) => <li key={s}><span aria-hidden="true">›</span>{s}</li>)}</ul>
            </div>
          </div>
          {ev.improvedAnswer && (
            <div className="mt-16">
              <Button variant="ghost" size="sm" onClick={() => setShowImproved((s) => !s)} aria-expanded={showImproved}>
                {showImproved ? "Hide improved answer" : "Show improved answer"}
              </Button>
              {showImproved && <div className="why mt-8" style={{ whiteSpace: "pre-wrap" }}>{ev.improvedAnswer}</div>}
            </div>
          )}
          <hr className="divider" />
          <div className="row-between">
            <span className="muted small">
              {isLast ? "That was the last question." : ev.overallScore >= 75 ? "Strong answer — the next question will be harder."
                : ev.overallScore < 50 ? "The next question will revisit this topic from a different angle." : "The next question moves to a new topic."}
            </span>
            <Button onClick={() => next()} loading={busy === "next" || busy === "report"}>
              {isLast ? "Finish & see report" : "Next question →"}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}

function Report({ active, reset, navigate, setPracticeFocus }) {
  const r = active.report;
  if (!r) {
    return (
      <Card>
        <EmptyState icon="📝" title="No answers were evaluated"
          action={<Button onClick={reset}>Start a new interview</Button>}>
          You skipped every question, so there is nothing to score. Try again and answer at least one question.
        </EmptyState>
      </Card>
    );
  }
  const practiceWeak = () => {
    setPracticeFocus({ topics: r.weakAreas.slice(0, 5) });
    navigate("questions");
  };
  return (
    <div className="stack">
      <PageHeader title="Interview report" subtitle={`${r.role || active.settings.role} · ${r.questions.length} answered · ${capitalize(active.settings.difficulty)} start`}>
        <Button variant="secondary" onClick={() => navigate("history")}>View history</Button>
      </PageHeader>

      <div className="grid grid-3">
        <Card title="Overall score">
          <div className="row" style={{ gap: 18, flexWrap: "nowrap" }}>
            <ScoreRing value={r.overallScore} size={120} />
            <p className="muted small">Average of all six dimensions across your evaluated answers.</p>
          </div>
        </Card>
        <Card title="Breakdown" className="span-2">
          <div className="grid grid-2" style={{ gap: 14 }}>
            <Meter label="Technical knowledge" value={r.categories.technical} />
            <Meter label="Communication" value={r.categories.communication} />
            <Meter label="Confidence" value={r.categories.confidence} />
            <Meter label="Role readiness" value={r.categories.roleReadiness} />
          </div>
        </Card>
      </div>

      <div className="grid grid-2">
        <Card title="Strong areas"><Chips items={r.strongAreas} tone="good" empty={<p className="muted small">No consistently strong topics yet.</p>} /></Card>
        <Card title="Needs improvement"><Chips items={r.weakAreas} tone="bad" empty={<p className="muted small">No weak topics flagged.</p>} /></Card>
      </div>

      <Card title="Coach summary & recommended practice">
        {r.aiSummaryError ? (
          <ErrorAlert error={`Scores above are complete, but the written summary is unavailable: ${r.aiSummaryError}`} />
        ) : (
          <>
            {r.summary && <p>{r.summary}</p>}
            <div className="stack mt-16" style={{ gap: 12 }}>
              {r.recommendedPractice.map((p, i) => (
                <div key={i} className="numbered">
                  <span className="num">{i + 1}</span>
                  <div><strong>{p.title}</strong><p className="muted small" style={{ marginTop: 3 }}>{p.detail}</p></div>
                </div>
              ))}
            </div>
          </>
        )}
      </Card>

      <Card title="Question by question">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>#</th><th>Question</th><th>Topics</th><th>Score</th></tr></thead>
            <tbody>
              {r.questions.map((x) => (
                <tr key={x.index}>
                  <td>{x.index}</td>
                  <td>{x.question}<div className="muted small mt-8">{x.feedback}</div></td>
                  <td><Chips items={x.topics} /></td>
                  <td><Badge tone={scoreTone(x.score)}>{x.score ?? "—"}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="row">
        <Button onClick={practiceWeak} disabled={!r.weakAreas.length}>Practice weak areas</Button>
        <Button variant="secondary" onClick={reset}>Try another interview</Button>
        <Button variant="ghost" onClick={() => navigate("history")}>View history</Button>
      </div>
    </div>
  );
}
