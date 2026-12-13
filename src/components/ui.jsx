/* Shared presentational components. Styling lives in index.css. */
import { useEffect, useState } from "react";
import { scoreTone } from "../format";

export function Button({ variant = "primary", size, block, loading, children, className = "", ...props }) {
  const cls = ["btn", `btn-${variant}`, size && `btn-${size}`, block && "btn-block", className].filter(Boolean).join(" ");
  return (
    <button className={cls} {...props} disabled={props.disabled || loading}>
      {loading && <span className="spinner" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function Badge({ tone, children, title }) {
  return <span className={`badge${tone ? ` badge-${tone}` : ""}`} title={title}>{children}</span>;
}

/** Marks a number as an AI estimate or a rule-based calculation. */
export function MethodBadge({ method }) {
  return method === "ai"
    ? <Badge tone="accent" title="Estimated by Gemini from your resume and the JD">AI estimate</Badge>
    : <Badge title="Calculated with deterministic rules — no AI involved">Calculated</Badge>;
}

export function PageHeader({ title, subtitle, children }) {
  return (
    <div className="page-header">
      <div>
        <h1 className="h2">{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {children && <div className="row">{children}</div>}
    </div>
  );
}

export function Card({ title, subtitle, actions, children, className = "", ...props }) {
  return (
    <section className={`card ${className}`} {...props}>
      {(title || actions) && (
        <div className="card-header">
          <div>
            {title && <h3 className="h3">{title}</h3>}
            {subtitle && <p className="sub">{subtitle}</p>}
          </div>
          {actions && <div className="row">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Segmented({ options, value, onChange, disabled, label }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => {
        const opt = typeof o === "object" ? o : { value: o, label: String(o) };
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={value === opt.value}
            className={value === opt.value ? "active" : ""}
            onClick={() => onChange(opt.value)}
            disabled={disabled}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

const toneVar = (tone) => (tone === "muted" ? "var(--muted)" : `var(--${tone})`);

export function ScoreRing({ value, size = 104, stroke = 9, label = "/ 100" }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value ?? 0));
  const color = toneVar(scoreTone(value));
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface)" strokeWidth={stroke} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke}
          strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)}
          style={{ transition: "stroke-dashoffset 0.6s ease" }}
        />
      </svg>
      <div className="ring-value">
        <strong style={{ color }}>{value ?? "—"}</strong>
        <span>{label}</span>
      </div>
    </div>
  );
}

export function Meter({ label, value, max = 100, suffix = "", method, hint }) {
  const pct = value == null ? 0 : Math.round((value / max) * 100);
  const tone = scoreTone(pct);
  return (
    <div className="meter" title={hint}>
      <div className="meter-top">
        <span className="row" style={{ gap: 6 }}>{label}{method && <MethodBadge method={method} />}</span>
        <span className="value">{value ?? "—"}{value != null && suffix}</span>
      </div>
      <div className="bar"><span style={{ width: `${pct}%`, background: toneVar(tone) }} /></div>
    </div>
  );
}

export function ProgressBar({ value, max }) {
  return (
    <div className="progress" role="progressbar" aria-valuenow={value} aria-valuemax={max}>
      <span style={{ width: `${max ? (value / max) * 100 : 0}%` }} />
    </div>
  );
}

/** Loading state that can step through several messages for multi-stage AI work. */
export function Loading({ messages, message }) {
  const list = messages || [message || "Loading..."];
  const [i, setI] = useState(0);
  useEffect(() => {
    if (list.length < 2) return undefined;
    const t = setInterval(() => setI((n) => Math.min(n + 1, list.length - 1)), 2600);
    return () => clearInterval(t);
  }, [list.length]);
  return (
    <div className="loading-state" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span>{list[i]}</span>
    </div>
  );
}

export function ErrorAlert({ error, onRetry }) {
  if (!error) return null;
  const message = typeof error === "string" ? error : error.message;
  const quota = typeof error === "object" && error.code === "ai_quota";
  return (
    <div className={`alert ${quota ? "alert-warn" : "alert-error"}`} role="alert">
      <span aria-hidden="true">{quota ? "⏳" : "⚠️"}</span>
      <div className="alert-body">{message}</div>
      {onRetry && <Button variant="secondary" size="sm" onClick={onRetry}>Try again</Button>}
    </div>
  );
}

export function EmptyState({ icon, title, children, action }) {
  return (
    <div className="empty-state">
      {icon && <div className="icon" aria-hidden="true">{icon}</div>}
      <h3 className="h3">{title}</h3>
      {children && <p>{children}</p>}
      {action && <div className="mt-16">{action}</div>}
    </div>
  );
}

export function Chips({ items, tone, empty = null }) {
  if (!items?.length) return empty;
  return (
    <div className="chips">
      {items.map((t) => <Badge key={t} tone={tone}>{t}</Badge>)}
    </div>
  );
}

