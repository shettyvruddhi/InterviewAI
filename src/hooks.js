import { useEffect, useState } from "react";

/**
 * useState that survives page refreshes for the current browser tab.
 * sessionStorage is used on purpose: resume-derived data is cleared when the
 * tab closes. Storage failures (private mode, quota) fall back to memory.
 */
export function useSessionState(key, initial) {
  const storageKey = `iq:${key}`;
  const [value, setValue] = useState(() => {
    try {
      const raw = sessionStorage.getItem(storageKey);
      return raw != null ? JSON.parse(raw) : initial;
    } catch {
      return initial;
    }
  });

  useEffect(() => {
    try {
      if (value === null || value === undefined) sessionStorage.removeItem(storageKey);
      else sessionStorage.setItem(storageKey, JSON.stringify(value));
    } catch {
      /* storage unavailable — keep in memory only */
    }
  }, [storageKey, value]);

  return [value, setValue];
}

/** Normalised skill comparison shared by role pages and recommendations (mirrors Backend/utils/validation.py). */
const norm = (s) => {
  const n = s.toLowerCase().replace(".js", "js").replace(/[^a-z0-9+#]/g, "");
  return n.length > 3 ? n.replace(/(\.js|js)$/, "") : n;
};
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function hasSkill(skill, resumeSkills = []) {
  const n = norm(skill);
  if (!n) return false;
  // Whole-term match, one direction only: "React Native" covers "React", but "React"
  // doesn't cover "React Testing Library" and "JavaScript" doesn't cover "Java".
  const term = new RegExp(`(?<![a-z0-9+#])${escapeRe(skill.toLowerCase().trim())}(?:s|es)?(?![a-z0-9+#])`);
  return resumeSkills.some((r) => r && (norm(r) === n || term.test(r.toLowerCase())));
}
