import { findRole } from "../data/roles";
import { hasSkill } from "../hooks";
import { Badge, Button, Card, EmptyState, Meter } from "../components/ui";

export default function RoleDetail({ app, roleId }) {
  const { navigate, profile, setTargetRole, setJdText, jdText, roleRecs } = app;
  const role = findRole(roleId);

  if (!role) {
    return (
      <Card>
        <EmptyState icon="🔍" title="Role not found" action={<Button onClick={() => navigate("home")}>Back to roles</Button>} />
      </Card>
    );
  }

  const skills = profile?.skills || [];
  const have = role.skills.filter((s) => hasSkill(s, skills));
  const coverage = profile ? Math.round((100 * have.length) / role.skills.length) : null;
  const rec = profile && roleRecs?.sessionId === profile.session_id
    ? roleRecs?.items?.find((r) => r.role === role.role) : null;

  function chooseRole(next, withTemplate) {
    setTargetRole(role.role);
    if (withTemplate) setJdText(role.jd);
    navigate(next);
  }

  return (
    <div className="stack">
      <div>
        <Button variant="ghost" size="sm" onClick={() => navigate("home")}>← All roles</Button>
      </div>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <span className="label">{role.category}</span>
          <h1 className="h2 mt-8">{role.role}</h1>
          <p className="lead" style={{ marginTop: 6 }}>{role.summary}</p>
        </div>
      </div>

      <div className="grid grid-3">
        <Card title="Core skills" subtitle={profile ? "✓ = found in your resume" : "Upload a resume to compare"} className="span-2">
          <div className="chips">
            {role.skills.map((s) => {
              const ok = profile && have.includes(s);
              return <Badge key={s} tone={profile ? (ok ? "good" : "warn") : undefined}>{profile ? (ok ? "✓ " : "+ ") : ""}{s}</Badge>;
            })}
          </div>
          <hr className="divider" />
          <p className="label" style={{ marginBottom: 8 }}>What interviews focus on</p>
          <ul className="check-list">
            {role.focus.map((f) => <li key={f}><span aria-hidden="true">›</span>{f}</li>)}
          </ul>
        </Card>

        <Card title="Your fit">
          {profile ? (
            <div className="stack">
              <Meter label="Core-skill coverage" value={coverage} suffix="%" method="deterministic"
                hint="Share of this role's core skills found in your resume skills" />
              {rec ? (
                <>
                  <Meter label="AI role fit" value={rec.score} suffix="%" method="ai" />
                  <p className="muted small">{rec.reason}</p>
                </>
              ) : (
                <p className="muted small">Use “Find my best roles” on the home page for an AI fit estimate.</p>
              )}
            </div>
          ) : (
            <EmptyState title="No resume yet" action={<Button size="sm" onClick={() => navigate("home")}>Upload resume</Button>}>
              Upload your resume to see how you compare.
            </EmptyState>
          )}
        </Card>
      </div>

      <Card title="Start preparing for this role">
        <div className="grid grid-3">
          <div className="inset stack-sm">
            <strong>Analyze against this role</strong>
            <p className="muted small">
              Uses a representative {role.role} job template. For the most accurate result, paste the real job
              description on the dashboard.
            </p>
            <Button size="sm" onClick={() => chooseRole("dashboard", true)} disabled={!profile}>
              {jdText ? "Replace JD with role template →" : "Use role template →"}
            </Button>
          </div>
          <div className="inset stack-sm">
            <strong>Practice questions</strong>
            <p className="muted small">Questions generated from your resume for a {role.role} interview.</p>
            <Button size="sm" variant="secondary" onClick={() => chooseRole("questions", false)} disabled={!profile}>Generate questions →</Button>
          </div>
          <div className="inset stack-sm">
            <strong>Mock interview</strong>
            <p className="muted small">An adaptive interview for this role with scored feedback and a final report.</p>
            <Button size="sm" variant="secondary" onClick={() => chooseRole("mock", false)} disabled={!profile}>Start mock interview →</Button>
          </div>
        </div>
        {!profile && <p className="muted small mt-12">Upload your resume first — all preparation is personalised to it.</p>}
      </Card>
    </div>
  );
}
