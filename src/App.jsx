import { useCallback, useEffect, useMemo, useState } from "react";
import { useSessionState } from "./hooks";
import Landing from "./pages/Landing";
import RoleDetail from "./pages/RoleDetail";
import Dashboard from "./pages/Dashboard";
import Questions from "./pages/Questions";
import MockInterview from "./pages/MockInterview";
import History from "./pages/History";

const NAV = [
  { id: "home", label: "Home" },
  { id: "dashboard", label: "Dashboard" },
  { id: "questions", label: "Questions" },
  { id: "mock", label: "Mock Interview" },
  { id: "history", label: "History" },
];

// ── Hash routing (#/dashboard, #/role/frontend-developer) so Back works ───────
function readRoute() {
  const [page = "home", param = ""] = window.location.hash.replace(/^#\/?/, "").split("/");
  return { page: page || "home", param: decodeURIComponent(param) };
}

function useTheme() {
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem("iq:theme") || "dark"; } catch { return "dark"; }
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem("iq:theme", theme); } catch { /* ignore */ }
  }, [theme]);
  return [theme, setTheme];
}

function Nav({ page, navigate, theme, setTheme }) {
  const [open, setOpen] = useState(false);
  const go = (id) => { setOpen(false); navigate(id); };
  return (
    <header className="nav">
      <div className="container nav-inner">
        <button className="brand" onClick={() => go("home")} aria-label="InterviewIQ AI home">
          <span className="brand-mark">IQ</span>
          <span className="brand-name">Interview<span>IQ AI</span></span>
        </button>
        <div className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
          <nav className={`nav-links${open ? " open" : ""}`}>
            {NAV.map((n) => (
              <button
                key={n.id}
                className={`nav-link${page === n.id || (n.id === "home" && page === "role") ? " active" : ""}`}
                onClick={() => go(n.id)}
                aria-current={page === n.id ? "page" : undefined}
              >
                {n.label}
              </button>
            ))}
          </nav>
          <button
            className="icon-btn"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            title="Toggle theme"
          >
            {theme === "dark" ? "☀️" : "🌙"}
          </button>
          <button className="icon-btn menu-btn" onClick={() => setOpen((o) => !o)} aria-label="Menu" aria-expanded={open}>☰</button>
        </div>
      </div>
    </header>
  );
}

export default function App() {
  const [route, setRoute] = useState(readRoute);
  const [theme, setTheme] = useTheme();

  // Shared product state — one connected workflow across pages.
  const [profile, setProfileState] = useSessionState("profile", null);   // parsed resume + session_id
  const [jdText, setJdText] = useSessionState("jdText", "");
  const [targetRole, setTargetRole] = useSessionState("targetRole", ""); // role name
  const [analysis, setAnalysis] = useSessionState("analysis", null);     // { key, jd, match }
  const [plan, setPlan] = useSessionState("plan", null);
  const [roleRecs, setRoleRecs] = useSessionState("roleRecs", null);
  const [askedQuestions, setAskedQuestions] = useSessionState("asked", []);
  const [practiceFocus, setPracticeFocus] = useSessionState("focus", null); // { topics: [] }

  useEffect(() => {
    const onHash = () => { setRoute(readRoute()); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const navigate = useCallback((page, param) => {
    window.location.hash = `/${page}${param ? `/${encodeURIComponent(param)}` : ""}`;
  }, []);

  // A new resume invalidates everything derived from the previous one.
  const setProfile = useCallback((p) => {
    setProfileState(p);
    setAnalysis(null);
    setPlan(null);
    setRoleRecs(null);
    setAskedQuestions([]);
  }, [setProfileState, setAnalysis, setPlan, setRoleRecs, setAskedQuestions]);

  const rememberQuestions = useCallback(
    (qs) => setAskedQuestions((prev) => [...prev, ...qs].slice(-150)),
    [setAskedQuestions],
  );

  const app = useMemo(() => ({
    navigate, profile, setProfile, jdText, setJdText, targetRole, setTargetRole,
    analysis, setAnalysis, plan, setPlan, roleRecs, setRoleRecs,
    askedQuestions, rememberQuestions, practiceFocus, setPracticeFocus,
    // Best available role label: explicit choice → JD title → resume headline.
    roleLabel: targetRole || analysis?.jd?.roleTitle || profile?.headline || "",
  }), [navigate, profile, setProfile, jdText, setJdText, targetRole, setTargetRole, analysis, setAnalysis,
    plan, setPlan, roleRecs, setRoleRecs, askedQuestions, rememberQuestions, practiceFocus, setPracticeFocus]);

  const pages = {
    home: <Landing app={app} />,
    role: <RoleDetail app={app} roleId={route.param} />,
    dashboard: <Dashboard app={app} />,
    questions: <Questions app={app} />,
    mock: <MockInterview app={app} />,
    history: <History app={app} />,
  };

  return (
    <>
      <Nav page={route.page} navigate={navigate} theme={theme} setTheme={setTheme} />
      <main className="page">
        <div className="container">{pages[route.page] || pages.home}</div>
      </main>
    </>
  );
}
