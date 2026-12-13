import { useMemo, useRef, useState } from "react";
import { recommendRoles, uploadResume } from "../api/client";
import { ROLES, ROLE_CATEGORIES, findRole } from "../data/roles";
import { Badge, Button, Card, Chips, ErrorAlert, Loading } from "../components/ui";
import { scoreTone, capitalize } from "../format";

const WORKFLOW = ["Resume", "Role", "Job match", "Skill gaps", "Prep plan", "Questions", "Mock interview", "Readiness"];

export default function Landing({ app }) {
  const { profile, setProfile, navigate, roleRecs, setRoleRecs, setTargetRole } = app;
  const fileRef = useRef(null);
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState(null);
  const [recLoading, setRecLoading] = useState(false);
  const [recError, setRecError] = useState(null);
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");

  async function handleFile(file) {
    if (!file || uploading) return;
    const ext = file.name.toLowerCase().split(".").pop();
    if (!["pdf", "docx", "txt"].includes(ext)) {
      setUploadError("Please upload a PDF, DOCX, or TXT file.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setUploadError("File too large. Maximum allowed size is 5 MB.");
      return;
    }
    setUploading(true);
    setUploadError(null);
    try {
      setProfile(await uploadResume(file));
    } catch (e) {
      setUploadError(e);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function findRoles() {
    setRecLoading(true);
    setRecError(null);
    try {
      const data = await recommendRoles(profile, ROLES, 5);
      setRoleRecs({ sessionId: profile.session_id, items: data.recommendations });
    } catch (e) {
      setRecError(e);
    } finally {
      setRecLoading(false);
    }
  }

  const visibleRoles = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ROLES.filter((r) =>
      (category === "All" || r.category === category) &&
      (!q || r.role.toLowerCase().includes(q) || r.skills.some((s) => s.toLowerCase().includes(q))),
    );
  }, [category, query]);

  const recs = profile && roleRecs?.sessionId === profile.session_id ? roleRecs.items : null;

  return (
    <div className="stack" style={{ gap: 40 }}>
      {/* ── Hero ─────────────────────────────────────────────────────── */}
      <section className="hero">
        <div>
          <Badge tone="accent">AI interview preparation & career readiness</Badge>
          <h1 className="h1 mt-16">
            Turn your resume into a <span className="gradient-text">personalized interview plan.</span>
          </h1>
          <p className="lead">
            InterviewIQ reads your resume, compares it with the job you want, shows exactly which skills are missing,
            builds a preparation plan, and runs adaptive mock interviews that get harder — or revisit
            fundamentals — based on how you answer.
          </p>
          <div className="row">
            <Button size="lg" onClick={() => fileRef.current?.click()} loading={uploading}>
              {profile ? "Upload a different resume" : "Upload your resume"}
            </Button>
            <Button size="lg" variant="secondary" onClick={() => document.getElementById("roles")?.scrollIntoView({ behavior: "smooth" })}>
              Explore roles
            </Button>
          </div>
          <div className="workflow" aria-label="Product workflow">
            {WORKFLOW.map((w, i) => (
              <span key={w} className="row" style={{ gap: 6 }}>
                <span className="step"><b>{i + 1}</b>{w}</span>
                {i < WORKFLOW.length - 1 && <span className="arrow" aria-hidden="true">→</span>}
              </span>
            ))}
          </div>
        </div>

        {/* Upload / profile panel */}
        <Card>
          <input
            ref={fileRef} type="file" accept=".pdf,.docx,.txt" hidden
            onChange={(e) => handleFile(e.target.files?.[0])}
          />
          {!profile || uploading ? (
            <>
              <div
                className={`dropzone${dragOver ? " over" : ""}`}
                role="button" tabIndex={0}
                onClick={() => !uploading && fileRef.current?.click()}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && fileRef.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => { e.preventDefault(); setDragOver(false); handleFile(e.dataTransfer.files?.[0]); }}
              >
                {uploading ? (
                  <Loading messages={["Reading your resume...", "Analyzing resume with AI...", "Extracting skills and projects..."]} />
                ) : (
                  <>
                    <div className="icon" aria-hidden="true">📄</div>
                    <p className="h3">Drop your resume here</p>
                    <p className="muted small mt-8">PDF, DOCX or TXT · max 5 MB · or click to browse</p>
                  </>
                )}
              </div>
              <ErrorAlert error={uploadError} />
              <p className="muted small mt-12">
                Your resume is parsed on your own InterviewIQ server and sent to Gemini for analysis. Nothing is shared publicly.
              </p>
            </>
          ) : (
            <ProfileSummary profile={profile} onFindRoles={findRoles} recLoading={recLoading} navigate={navigate} />
          )}
          {profile && !uploading && <ErrorAlert error={uploadError} />}
        </Card>
      </section>

      {/* ── Role recommendations (real resume data) ─────────────────── */}
      {profile && (recLoading || recError || recs) && (
        <Card title="Your best role matches" subtitle="Ranked by Gemini against the skills, experience and projects in your resume">
          {recLoading && <Loading messages={[`Comparing your resume with ${ROLES.length} roles...`, "Ranking your best matches..."]} />}
          <ErrorAlert error={recError} onRetry={findRoles} />
          {recs && !recLoading && (
            <div className="stack" style={{ gap: 12 }}>
              {recs.map((r, i) => (
                <div key={r.role} className="inset rec-item">
                  <div className="rec-score" style={{ color: `var(--${scoreTone(r.score)})` }}>{r.score}%</div>
                  <div style={{ minWidth: 0 }}>
                    <div className="row" style={{ gap: 8 }}>
                      <strong>{i + 1}. {r.role}</strong>
                      <Badge title="Share of this role's core skills found in your resume (calculated)">
                        {r.skillOverlap}% core-skill overlap
                      </Badge>
                    </div>
                    <p className="muted small mt-8">{r.reason}</p>
                    {r.missingSkills.length > 0 && (
                      <div className="row mt-8" style={{ gap: 6 }}>
                        <span className="small muted">To add:</span>
                        <Chips items={r.missingSkills} tone="warn" />
                      </div>
                    )}
                  </div>
                  <Button
                    variant="secondary" size="sm"
                    onClick={() => { const role = findRole(r.role); if (role) navigate("role", role.id); }}
                  >
                    Prepare →
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* ── Role catalog ─────────────────────────────────────────────── */}
      <section id="roles">
        <div className="row-between" style={{ marginBottom: 14 }}>
          <div>
            <h2 className="h2">Explore roles</h2>
            <p className="muted mt-8">{ROLES.length} roles · pick one to see its skills, compare with your resume and start preparing.</p>
          </div>
          <input
            className="input" style={{ maxWidth: 260 }} placeholder="Search roles or skills…"
            value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search roles"
          />
        </div>
        <div className="chips" style={{ marginBottom: 14 }}>
          {["All", ...ROLE_CATEGORIES].map((c) => (
            <button key={c} className={`chip${category === c ? " active" : ""}`} onClick={() => setCategory(c)}>{c}</button>
          ))}
        </div>
        {visibleRoles.length ? (
          <div className="role-grid">
            {visibleRoles.map((r) => (
              <button key={r.id} className="role-card" onClick={() => navigate("role", r.id)}>
                <span className="label">{r.category}</span>
                <h4 className="mt-8">{r.role}</h4>
                <p>{r.skills.slice(0, 4).join(" · ")}</p>
              </button>
            ))}
          </div>
        ) : (
          <p className="muted">No roles match “{query}”.</p>
        )}
        {app.targetRole && (
          <p className="muted small mt-12">
            Current target role: <strong>{app.targetRole}</strong>{" "}
            <button className="btn btn-ghost btn-sm" onClick={() => setTargetRole("")}>Clear</button>
          </p>
        )}
      </section>

      {/* ── What makes it different ─────────────────────────────────── */}
      <section className="grid grid-4">
        {[
          ["🎯", "Application readiness", "One score combining AI fit estimates with rule-based skill, keyword and ATS checks — each labelled."],
          ["🧩", "Skill-gap analysis", "Critical vs moderate gaps with the reason each matters and what to do about it."],
          ["🔁", "Adaptive mock interviews", "Strong answers raise the difficulty; weak ones trigger a follow-up on that topic."],
          ["📈", "Weakness tracking", "Recurring weak topics across interviews become targeted practice sets."],
        ].map(([icon, title, desc]) => (
          <div key={title} className="card card-tight">
            <div aria-hidden="true" style={{ fontSize: 20 }}>{icon}</div>
            <p className="h3 mt-8">{title}</p>
            <p className="muted small mt-8">{desc}</p>
          </div>
        ))}
      </section>
    </div>
  );
}

function ProfileSummary({ profile, onFindRoles, recLoading, navigate }) {
  const q = profile.resumeQuality;
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="row-between">
        <div>
          <p className="h3">{profile.name || "Resume analyzed"}</p>
          <p className="muted small">
            {[profile.headline, profile.experienceLevel && `${capitalize(profile.experienceLevel)} level`,
              profile.yearsOfExperience != null && `${profile.yearsOfExperience} yrs`].filter(Boolean).join(" · ")}
          </p>
        </div>
        <Badge tone="good">✓ Analyzed</Badge>
      </div>
      <div className="grid grid-3" style={{ gap: 10 }}>
        <div className="inset"><div className="stat"><span className="v">{profile.skills.length}</span><span className="k">Skills found</span></div></div>
        <div className="inset"><div className="stat"><span className="v">{profile.projects.length}</span><span className="k">Projects</span></div></div>
        <div className="inset" title="Rule-based ATS checks (calculated)">
          <div className="stat"><span className="v" style={{ color: `var(--${scoreTone(q?.score)})` }}>{q?.score ?? "—"}</span><span className="k">ATS checks</span></div>
        </div>
      </div>
      <div>
        <p className="label" style={{ marginBottom: 8 }}>Skills detected</p>
        <Chips items={profile.skills.slice(0, 14)} tone="teal" />
      </div>
      {profile.weaknesses?.length > 0 && (
        <div>
          <p className="label" style={{ marginBottom: 8 }}>Possible gaps (AI)</p>
          <Chips items={profile.weaknesses} tone="warn" />
        </div>
      )}
      <div className="row">
        <Button onClick={() => navigate("dashboard")}>Analyze a job →</Button>
        <Button variant="secondary" onClick={onFindRoles} loading={recLoading}>Find my best roles</Button>
      </div>
    </div>
  );
}
