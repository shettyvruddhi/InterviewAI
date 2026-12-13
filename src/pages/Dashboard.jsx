import { useEffect, useState } from "react";
import { analyzeJD, getSessions, matchScore, preparationPlan } from "../api/client";
import { Badge, Button, Card, Chips, EmptyState, ErrorAlert, Loading, Meter, MethodBadge, PageHeader, ScoreRing, Segmented } from "../components/ui";
import { capitalize, scoreTone } from "../format";

const PLAN_DAYS = [3, 5, 7, 10, 14];

export default function Dashboard({ app }) {
  const { profile, jdText, setJdText, analysis, setAnalysis, plan, setPlan, navigate, roleLabel } = app;
  const [step, setStep] = useState(null); // "jd" | "match" | null
  const [error, setError] = useState(null);

  const key = profile ? `${profile.session_id}::${jdText.trim()}` : null;
  const upToDate = analysis?.key === key;
  const match = analysis?.match;
  const jd = analysis?.jd;

  async function runAnalysis() {
    if (!profile || !jdText.trim() || step) return;
    setError(null);
    try {
      setStep("jd");
      const jdParsed = await analyzeJD(jdText, profile.session_id);
      setStep("match");
      const result = await matchScore(profile, jdParsed);
      setAnalysis({ key, jd: jdParsed, match: result, at: new Date().toISOString() });
      if (plan?.key !== key) setPlan(null);
    } catch (e) {
      setError(e);
    } finally {
      setStep(null);
    }
  }

  if (!profile) {
    return (
      <>
        <PageHeader title="Dashboard" subtitle="Your AI career readiness overview" />
        <Card>
          <EmptyState icon="📄" title="Upload your resume to get started"
            action={<Button onClick={() => navigate("home")}>Upload resume</Button>}>
            The dashboard compares your resume with a job description, scores your readiness and shows exactly what to fix first.
          </EmptyState>
        </Card>
      </>
    );
  }

  return (
    <div className="stack">
      <PageHeader title="Dashboard" subtitle="Your AI career readiness overview">
        {roleLabel && <Badge tone="accent">🎯 {roleLabel}</Badge>}
      </PageHeader>

      {/* ── Inputs ─────────────────────────────────────────────────── */}
      <div className="grid grid-3">
        <Card title="Resume" actions={<Button variant="ghost" size="sm" onClick={() => navigate("home")}>Replace</Button>}>
          <p className="h3">{profile.name || "Resume loaded"}</p>
          <p className="muted small">
            {[profile.headline, profile.experienceLevel && `${capitalize(profile.experienceLevel)} level`].filter(Boolean).join(" · ")}
          </p>
          <div className="mt-12"><Chips items={profile.skills.slice(0, 10)} tone="teal" /></div>
          {profile.skills.length > 10 && <p className="muted small mt-8">+{profile.skills.length - 10} more skills</p>}
        </Card>

        <Card title="Job description" className="span-2"
          subtitle="Paste the real JD for the most accurate analysis"
          actions={<span className="muted small">{jdText.length.toLocaleString()} chars</span>}>
          <textarea
            className="textarea" rows={5} value={jdText} onChange={(e) => setJdText(e.target.value)}
            placeholder="Paste the full job description here (responsibilities, requirements, nice-to-haves)…"
            aria-label="Job description" maxLength={20000}
          />
          <div className="row-between mt-12">
            <span className="muted small">
              {upToDate ? `Analysis is up to date${jd?.roleTitle ? ` · ${jd.roleTitle}` : ""}` : match ? "Inputs changed — re-run to refresh" : "AI compares this JD with your resume"}
            </span>
            <Button onClick={runAnalysis} loading={!!step} disabled={!jdText.trim() || upToDate}>
              {upToDate ? "✓ Analyzed" : match ? "Re-analyze" : "Analyze my profile"}
            </Button>
          </div>
          {step && <Loading message={step === "jd" ? "Analyzing job description..." : "Calculating match and skill gaps..."} />}
          <div className="mt-8"><ErrorAlert error={error} onRetry={runAnalysis} /></div>
        </Card>
      </div>

      {!match && !step && (
        <Card>
          <EmptyState icon="🎯" title="No analysis yet">
            Paste a job description above (or pick a role on the home page) and click “Analyze my profile” to see your match,
            skill gaps, readiness score and a personalised preparation plan.
          </EmptyState>
        </Card>
      )}

      {match && (
        <>
          {!upToDate && (
            <div className="alert alert-info">
              <span aria-hidden="true">ℹ️</span>
              <div className="alert-body">These results are for a previous version of the job description. Re-analyze to update them.</div>
            </div>
          )}
          <MatchOverview match={match} jd={jd} />
          <SkillGaps match={match} />
          <div className="grid grid-2">
            <TopImprovements match={match} />
            <InterviewReadiness profile={profile} navigate={navigate} />
          </div>
          <PrepPlan app={app} analysisKey={analysis.key} />
          <ResumeChecks quality={profile.resumeQuality} />
          <Card title="Recommended next steps">
            <div className="row">
              <Button onClick={() => navigate("questions")}>Generate interview questions →</Button>
              <Button variant="secondary" onClick={() => navigate("mock")}>Start mock interview</Button>
              <Button variant="ghost" onClick={() => document.getElementById("prep-plan")?.scrollIntoView({ behavior: "smooth" })}>
                View preparation plan
              </Button>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

function MatchOverview({ match, jd }) {
  const r = match.readiness;
  const det = match.deterministic;
  return (
    <div className="grid grid-3">
      <Card title="Overall match" subtitle={jd?.roleTitle}>
        <div className="row" style={{ gap: 18, flexWrap: "nowrap", alignItems: "center" }}>
          <ScoreRing value={match.matchScore} />
          <div className="stack-sm" style={{ minWidth: 0 }}>
            <Badge tone={scoreTone(match.matchScore)}>
              {match.matchScore >= 75 ? "Strong match" : match.matchScore >= 50 ? "Moderate match" : "Weak match"}
            </Badge>
            <MethodBadge method="ai" />
            {match.verdict && <p className="muted small">{match.verdict}</p>}
          </div>
        </div>
        <div className="stack mt-16" style={{ gap: 12 }}>
          <Meter label="Skills match" value={match.skillsMatch} method="ai" />
          <Meter label="Experience match" value={match.experienceMatch} method="ai" />
          {det.keywordCoverage != null ? (
            <Meter label="Keyword match" value={det.keywordCoverage}
              method="deterministic" hint="Share of JD keywords found in your resume text" />
          ) : (
            <Meter label="Required skills found" value={det.requiredSkillsCoverage}
              method="deterministic" hint="Share of the JD's required skills found in your resume" />
          )}
        </div>
      </Card>

      <Card title="Application readiness" className="span-2"
        subtitle="Weighted blend of AI estimates and rule-based checks — each component is labelled">
        <div className="row" style={{ gap: 24, alignItems: "flex-start" }}>
          <div className="stack-sm" style={{ alignItems: "center" }}>
            <ScoreRing value={r.score} size={120} />
            <Badge tone={scoreTone(r.score)}>{r.label}</Badge>
          </div>
          <div className="stack" style={{ flex: 1, minWidth: 240, gap: 12 }}>
            {r.components.map((c) => (
              <Meter key={c.key} label={c.label} value={c.value} method={c.method} hint={c.description} />
            ))}
            {!r.components.some((c) => c.key === "interview") && (
              <p className="muted small">Complete a mock interview to add interview performance to this score.</p>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}

function GapItem({ gap }) {
  return (
    <details className="gap-item">
      <summary>{gap.skill}</summary>
      <div className="gap-body">
        {gap.reason && <span><strong>Why:</strong> {gap.reason}</span>}
        {gap.recommendation && <span><strong>Do this:</strong> {gap.recommendation}</span>}
      </div>
    </details>
  );
}

function SkillGaps({ match }) {
  const critical = match.skillGaps.filter((g) => g.importance === "critical");
  const moderate = match.skillGaps.filter((g) => g.importance !== "critical");
  const det = match.deterministic;
  return (
    <Card title="Skill gap analysis"
      subtitle={`${match.missingSkills.length} gap${match.missingSkills.length === 1 ? "" : "s"} found · ${det.requiredSkillsCoverage ?? "—"}% of required skills detected in your resume`}>
      <div className="grid grid-3">
        <div className="gap-col">
          <h4><span className="dot" style={{ background: "var(--bad)" }} />Critical gaps <Badge tone="bad">{critical.length}</Badge></h4>
          {critical.length ? critical.map((g) => <GapItem key={g.skill} gap={g} />) : <p className="muted small">No critical gaps — every required skill is covered.</p>}
        </div>
        <div className="gap-col">
          <h4><span className="dot" style={{ background: "var(--warn)" }} />Moderate gaps <Badge tone="warn">{moderate.length}</Badge></h4>
          {moderate.length ? moderate.map((g) => <GapItem key={g.skill} gap={g} />) : <p className="muted small">No moderate gaps found.</p>}
        </div>
        <div className="gap-col">
          <h4><span className="dot" style={{ background: "var(--good)" }} />Strong areas <Badge tone="good">{match.strongAreas.length}</Badge></h4>
          {match.strongAreas.length ? match.strongAreas.map((a) => (
            <details key={a.skill} className="gap-item">
              <summary>{a.skill}</summary>
              {a.evidence && <div className="gap-body">{a.evidence}</div>}
            </details>
          )) : <p className="muted small">No strong overlaps identified for this job.</p>}
        </div>
      </div>
    </Card>
  );
}

function TopImprovements({ match }) {
  const items = match.topImprovements.length
    ? match.topImprovements
    : match.suggestions.slice(0, 3).map((s) => ({ title: s, detail: "" }));
  return (
    <Card title="What should I fix first?" subtitle="Ordered by impact on getting this job">
      {items.length ? (
        <div className="stack" style={{ gap: 14 }}>
          {items.map((it, i) => (
            <div key={i} className="numbered">
              <span className="num">{i + 1}</span>
              <div><strong>{it.title}</strong>{it.detail && <p className="muted small mt-8" style={{ marginTop: 3 }}>{it.detail}</p>}</div>
            </div>
          ))}
        </div>
      ) : <p className="muted">No improvements were suggested.</p>}
      {match.suggestions.length > 0 && match.topImprovements.length > 0 && (
        <>
          <hr className="divider" />
          <p className="label" style={{ marginBottom: 8 }}>More suggestions</p>
          <ul className="check-list">{match.suggestions.map((s) => <li key={s}><span aria-hidden="true">›</span>{s}</li>)}</ul>
        </>
      )}
    </Card>
  );
}

/** Real interview metrics for this resume session, from stored mock evaluations. */
function InterviewReadiness({ profile, navigate }) {
  const [state, setState] = useState({ loading: true, error: null, session: null });

  useEffect(() => {
    let alive = true;
    getSessions()
      .then((d) => {
        const mine = (d.sessions || []).filter((s) => s.session_id === profile.session_id && s.score != null);
        if (alive) setState({ loading: false, error: null, session: mine[0] || null });
      })
      .catch((e) => alive && setState({ loading: false, error: e, session: null }));
    return () => { alive = false; };
  }, [profile.session_id]);

  const s = state.session;
  return (
    <Card title="Interview readiness" subtitle={s ? `From your latest mock interview (${s.questions} answers)` : "Measured from your mock interview answers"}>
      {state.loading && <Loading message="Loading interview results..." />}
      <ErrorAlert error={state.error} />
      {!state.loading && !state.error && (s ? (
        <div className="stack" style={{ gap: 12 }}>
          <Meter label="Technical" value={s.categories.technical} />
          <Meter label="Communication" value={s.categories.communication} />
          <Meter label="Confidence" value={s.categories.confidence} />
          <Meter label="Role readiness" value={s.categories.roleReadiness} />
          <Button variant="ghost" size="sm" onClick={() => navigate("history")}>View full history →</Button>
        </div>
      ) : (
        <EmptyState icon="🎤" title="No interview data yet"
          action={<Button size="sm" onClick={() => navigate("mock")}>Start mock interview</Button>}>
          Technical, communication and confidence scores appear here after you complete a mock interview.
        </EmptyState>
      ))}
    </Card>
  );
}

function PrepPlan({ app, analysisKey }) {
  const { profile, analysis, plan, setPlan, roleLabel } = app;
  const [days, setDays] = useState(plan?.days || 7);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const current = plan?.key === analysisKey ? plan : null;

  async function generate(regenerate = false) {
    setLoading(true);
    setError(null);
    try {
      const data = await preparationPlan({
        profile, role: roleLabel || analysis.jd.roleTitle, jd: analysis.jd,
        gaps: analysis.match.skillGaps, days, regenerate,
      });
      setPlan({ key: analysisKey, days, data });
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card id="prep-plan" title="Personalized preparation plan"
      subtitle="Built from your skill gaps, projects, experience level and the job requirements"
      actions={
        <>
          <Segmented label="Plan length" options={PLAN_DAYS.map((d) => ({ value: d, label: `${d}d` }))} value={days} onChange={setDays} disabled={loading} />
          <Button size="sm" onClick={() => generate(!!current && current.days === days)} loading={loading}>
            {current ? (current.days === days ? "Regenerate" : `Generate ${days}-day plan`) : "Generate plan"}
          </Button>
        </>
      }>
      {loading && <Loading messages={["Prioritising your skill gaps...", "Building your day-by-day plan..."]} />}
      <ErrorAlert error={error} onRetry={() => generate(false)} />
      {!loading && current && (
        <>
          <p className="h3">{current.data.title}</p>
          {current.data.summary && <p className="muted small mt-8">{current.data.summary}</p>}
          <div className="plan-grid mt-16">
            {current.data.days.map((d) => (
              <div key={d.day} className="inset plan-day">
                <div className="row-between"><span className="label">Day {d.day}</span></div>
                <p className="h3 mt-8">{d.focus}</p>
                {d.tasks.length > 0 && <ul>{d.tasks.map((t) => <li key={t}>{t}</li>)}</ul>}
                {d.practiceQuestion && <p className="small mt-8"><strong>Check yourself:</strong> <span className="muted">{d.practiceQuestion}</span></p>}
              </div>
            ))}
          </div>
        </>
      )}
      {!loading && !current && !error && <p className="muted">Choose a length and generate a plan tailored to this job.</p>}
    </Card>
  );
}

function ResumeChecks({ quality }) {
  if (!quality) return null;
  return (
    <Card title="ATS compatibility checks" subtitle="Rule-based checks on your resume text — no AI involved"
      actions={<><MethodBadge method="deterministic" /><Badge tone={scoreTone(quality.score)}>{quality.score}/100</Badge></>}>
      <ul className="check-list" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 10 }}>
        {quality.checks.map((c) => (
          <li key={c.id}>
            <span aria-hidden="true" style={{ color: c.passed ? "var(--good)" : "var(--warn)" }}>{c.passed ? "✓" : "!"}</span>
            <span>{c.label}{!c.passed && <span className="muted small" style={{ display: "block" }}>{c.tip}</span>}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
