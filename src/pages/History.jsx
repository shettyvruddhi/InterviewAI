import { useCallback, useEffect, useState } from "react";
import { getInterview, getSessions, getWeaknesses, mockReport } from "../api/client";
import { Badge, Button, Card, Chips, EmptyState, ErrorAlert, Loading, Meter, PageHeader, ScoreRing } from "../components/ui";
import { capitalize, formatDate, scoreTone } from "../format";

export default function History({ app }) {
  const { navigate, setPracticeFocus } = app;
  const [data, setData] = useState({ sessions: [], weak: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(null);

  const fetchAll = useCallback(() =>
    Promise.all([getSessions(), getWeaknesses()])
      .then(([s, w]) => { setData({ sessions: s.sessions || [], weak: w }); setError(null); })
      .catch(setError)
      .finally(() => setLoading(false)), []);

  const load = () => { setLoading(true); setError(null); fetchAll(); };

  useEffect(() => { fetchAll(); }, [fetchAll]);

  if (selected) {
    return <InterviewDetail id={selected} onBack={() => setSelected(null)} />;
  }

  const sessions = data.sessions;
  const scored = sessions.filter((s) => s.score != null);
  const answers = sessions.reduce((n, s) => n + s.questions, 0);
  const avg = scored.length ? Math.round(scored.reduce((n, s) => n + s.score, 0) / scored.length) : null;
  const best = scored.length ? Math.max(...scored.map((s) => s.score)) : null;

  const practiceWeak = () => {
    setPracticeFocus({ topics: data.weak.topics.slice(0, 5).map((t) => t.topic) });
    navigate("questions");
  };

  return (
    <div className="stack">
      <PageHeader title="History & progress" subtitle="Your real interview results, progress over time and recurring weaknesses">
        <Button variant="secondary" size="sm" onClick={load} loading={loading}>↻ Refresh</Button>
      </PageHeader>

      {loading && <Card><Loading message="Loading your interview history..." /></Card>}
      <ErrorAlert error={error} onRetry={load} />

      {!loading && !error && sessions.length === 0 && (
        <Card>
          <EmptyState icon="🎤" title="No interviews yet" action={<Button onClick={() => navigate("mock")}>Start a mock interview</Button>}>
            Complete a mock interview — every evaluated answer is saved here with scores, strengths and weaknesses.
          </EmptyState>
        </Card>
      )}

      {!loading && !error && sessions.length > 0 && (
        <>
          <div className="grid grid-4">
            {[["Interviews", sessions.length], ["Answers evaluated", answers], ["Average score", avg ?? "—"], ["Best score", best ?? "—"]].map(([k, v]) => (
              <div key={k} className="card card-tight stat"><span className="v">{v}</span><span className="k">{k}</span></div>
            ))}
          </div>

          <div className="grid grid-3">
            <Card title="Interview progress" subtitle="Average score per interview, oldest → newest" className="span-2">
              <ProgressChart sessions={scored} />
            </Card>
            <WeaknessTracker weak={data.weak} onPractice={practiceWeak} />
          </div>

          <Card title="Sessions" subtitle="Newest first">
            <div className="stack" style={{ gap: 10 }}>
              {sessions.map((s) => <SessionRow key={s.id} s={s} onOpen={() => setSelected(s.id)} />)}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

function SessionRow({ s, onOpen }) {
  return (
    <div className="inset session-card">
      <div style={{ minWidth: 0 }}>
        <strong>{s.role || (s.kind === "legacy" ? "Practice session" : "Mock interview")}</strong>
        <p className="muted small">
          {formatDate(s.stored_at)} · {s.questions} answer{s.questions === 1 ? "" : "s"}
          {s.difficulty && ` · ${capitalize(s.difficulty)}`}{s.interview_type && ` · ${capitalize(s.interview_type)}`}
        </p>
        {(s.strongTopics.length > 0 || s.weakTopics.length > 0) && (
          <div className="row mt-8" style={{ gap: 4 }}>
            {s.strongTopics.slice(0, 2).map((t) => <Badge key={`s-${t}`} tone="good">{t}</Badge>)}
            {s.weakTopics.slice(0, 2).map((t) => <Badge key={`w-${t}`} tone="bad">{t}</Badge>)}
          </div>
        )}
      </div>
      <Stat label="Mock score" value={s.score} />
      <Stat label="Match score" value={s.matchScore} suffix="%" />
      <Stat label="Technical" value={s.categories.technical} className="hide-md" />
      <Stat label="Communication" value={s.categories.communication} className="hide-md" />
      <Button variant="secondary" size="sm" onClick={onOpen}>View report</Button>
    </div>
  );
}

function Stat({ label, value, suffix = "", className = "" }) {
  return (
    <div className={`stat ${className}`}>
      <span className="v" style={{ fontSize: 17, color: value == null ? "var(--muted)" : `var(--${scoreTone(value)})` }}>
        {value == null ? "—" : `${value}${suffix}`}
      </span>
      <span className="k">{label}</span>
    </div>
  );
}

/** Single-series line chart (inline SVG) with a hover readout and a table fallback. */
function ProgressChart({ sessions }) {
  const [hover, setHover] = useState(null);
  const points = [...sessions].sort((a, b) => a.stored_at.localeCompare(b.stored_at)).slice(-12);

  if (points.length < 2) {
    return (
      <EmptyState icon="📈" title="Not enough data yet">
        Progress appears after at least two scored interviews. You have {points.length}.
      </EmptyState>
    );
  }

  const W = 640, H = 220, padL = 34, padR = 16, padT = 14, padB = 30;
  const x = (i) => padL + (i * (W - padL - padR)) / (points.length - 1);
  const y = (v) => padT + ((100 - v) * (H - padT - padB)) / 100;
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.score)}`).join(" ");
  const delta = points[points.length - 1].score - points[0].score;

  return (
    <div>
      <p className="small" style={{ marginBottom: 8 }}>
        <strong style={{ color: delta >= 0 ? "var(--good)" : "var(--bad)" }}>{delta >= 0 ? "▲" : "▼"} {Math.abs(delta)} points</strong>
        <span className="muted"> from your first to your latest interview shown</span>
      </p>
      <div className="chart-wrap">
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Interview score over time" onMouseLeave={() => setHover(null)}>
          {[0, 25, 50, 75, 100].map((v) => (
            <g key={v}>
              <line x1={padL} x2={W - padR} y1={y(v)} y2={y(v)} stroke="var(--border)" strokeWidth="1" />
              <text x={padL - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{v}</text>
            </g>
          ))}
          <path d={path} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" />
          {points.map((p, i) => (
            <g key={p.id}>
              {hover === i && <line x1={x(i)} x2={x(i)} y1={padT} y2={H - padB} stroke="var(--border-strong)" strokeDasharray="3 3" />}
              <circle cx={x(i)} cy={y(p.score)} r={hover === i ? 6 : 4.5} fill="var(--accent)" stroke="var(--card)" strokeWidth="2" />
              <text x={x(i)} y={H - 10} textAnchor="middle" fontSize="10.5" fill="var(--muted)">
                {new Date(p.stored_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
              </text>
              {/* generous invisible hit target */}
              <rect x={x(i) - 18} y={padT} width="36" height={H - padT - padB} fill="transparent"
                onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={0} aria-label={`${formatDate(p.stored_at)}: ${p.score}`} />
            </g>
          ))}
        </svg>
        {hover != null && (
          <div className="chart-tip" style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(points[hover].score) / H) * 100}%` }}>
            <strong>{points[hover].score}</strong> / 100 · {formatDate(points[hover].stored_at)}
            <div className="muted">{points[hover].role || "Interview"} · {points[hover].questions} answers</div>
          </div>
        )}
      </div>
    </div>
  );
}

function WeaknessTracker({ weak, onPractice }) {
  const topics = weak?.topics || [];
  const dims = weak?.dimensions || [];
  const color = (n) => (n >= 3 ? "var(--bad)" : n === 2 ? "var(--warn)" : "var(--muted)");
  return (
    <Card title="Your interview weaknesses" subtitle={`Across ${weak?.evaluatedAnswers ?? 0} evaluated answers`}>
      {topics.length === 0 && dims.length === 0 ? (
        <p className="muted small">No recurring weaknesses recorded yet.</p>
      ) : (
        <>
          {topics.slice(0, 6).map((t) => (
            <div key={t.topic} className="weak-row">
              <span className="dot" style={{ background: color(t.count) }} aria-hidden="true" />
              <span>{t.topic}</span>
              <span className="muted small">{t.count} weak answer{t.count === 1 ? "" : "s"}</span>
            </div>
          ))}
          {dims.length > 0 && (
            <>
              <p className="label mt-16" style={{ marginBottom: 4 }}>Low-scoring skills (≤5/10)</p>
              {dims.slice(0, 4).map((d) => (
                <div key={d.dimension} className="weak-row">
                  <span className="dot" style={{ background: color(d.count) }} aria-hidden="true" />
                  <span>{d.dimension}</span>
                  <span className="muted small">{d.count}×</span>
                </div>
              ))}
            </>
          )}
          <Button className="mt-16" block onClick={onPractice} disabled={!topics.length}>Practice my weak areas</Button>
        </>
      )}
    </Card>
  );
}

function InterviewDetail({ id, onBack }) {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [summarizing, setSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState(null);

  useEffect(() => {
    let alive = true;
    getInterview(id)
      .then((r) => alive && setReport(r))
      .catch((e) => alive && setError(e))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [id]);

  async function summarize() {
    setSummarizing(true);
    setSummaryError(null);
    try {
      const r = await mockReport(id, report.role);
      if (r.aiSummaryError) setSummaryError(r.aiSummaryError);
      setReport((prev) => ({ ...prev, summary: r.summary, recommendedPractice: r.recommendedPractice }));
    } catch (e) {
      setSummaryError(e);
    } finally {
      setSummarizing(false);
    }
  }

  return (
    <div className="stack">
      <div><Button variant="ghost" size="sm" onClick={onBack}>← Back to history</Button></div>
      {loading && <Card><Loading message="Loading interview report..." /></Card>}
      <ErrorAlert error={error} />
      {report && (
        <>
          <PageHeader
            title={report.role || "Interview report"}
            subtitle={[formatDate(report.date), report.difficulty && capitalize(report.difficulty), report.interview_type && `${capitalize(report.interview_type)} interview`,
              `${report.questions.length} answers`].filter(Boolean).join(" · ")}
          />
          <div className="grid grid-3">
            <Card title="Overall score"><ScoreRing value={report.overallScore} size={120} /></Card>
            <Card title="Breakdown" className="span-2">
              <div className="grid grid-2" style={{ gap: 14 }}>
                <Meter label="Technical knowledge" value={report.categories.technical} />
                <Meter label="Communication" value={report.categories.communication} />
                <Meter label="Confidence" value={report.categories.confidence} />
                <Meter label="Role readiness" value={report.categories.roleReadiness} />
              </div>
            </Card>
          </div>
          <div className="grid grid-2">
            <Card title="Strengths"><Chips items={report.strongAreas} tone="good" empty={<p className="muted small">None flagged.</p>} /></Card>
            <Card title="Weaknesses"><Chips items={report.weakAreas} tone="bad" empty={<p className="muted small">None flagged.</p>} /></Card>
          </div>
          <Card title="Feedback & recommendations"
            actions={!report.summary && <Button size="sm" onClick={summarize} loading={summarizing}>Generate summary</Button>}>
            <ErrorAlert error={summaryError} />
            {report.summary ? (
              <>
                <p>{report.summary}</p>
                <div className="stack mt-16" style={{ gap: 12 }}>
                  {report.recommendedPractice.map((p, i) => (
                    <div key={i} className="numbered"><span className="num">{i + 1}</span>
                      <div><strong>{p.title}</strong><p className="muted small" style={{ marginTop: 3 }}>{p.detail}</p></div></div>
                  ))}
                </div>
              </>
            ) : !summarizing && <p className="muted small">No written summary was saved for this interview.</p>}
          </Card>
          <Card title="Questions practiced">
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>#</th><th>Question & feedback</th><th>Topics</th><th>Score</th></tr></thead>
                <tbody>
                  {report.questions.map((q) => (
                    <tr key={q.index}>
                      <td>{q.index}</td>
                      <td>{q.question}{q.feedback && <div className="muted small mt-8">{q.feedback}</div>}</td>
                      <td><Chips items={q.topics} /></td>
                      <td><Badge tone={scoreTone(q.score)}>{q.score ?? "—"}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
