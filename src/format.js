/* Small formatting helpers shared across pages (kept out of ui.jsx so Fast Refresh works). */

export function scoreTone(score) {
  if (score == null) return "muted";
  return score >= 75 ? "good" : score >= 50 ? "warn" : "bad";
}

export const DIFFICULTY_OPTIONS = [
  { value: "beginner", label: "Beginner" },
  { value: "intermediate", label: "Intermediate" },
  { value: "advanced", label: "Advanced" },
];

export const capitalize = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");

export function formatDate(value) {
  if (!value) return "Unknown date";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
