import type { CSSProperties, ReactNode } from "react";
import { useEffect, useState } from "react";
import { Icon } from "./icons";
import { initials, hueFrom, scoreLabel, scoreTone } from "../lib/format";

export function Panel({
  title,
  subtitle,
  action,
  children,
  className = "",
  padded = true,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <section className={`panel ${className}`}>
      {(title || action) && (
        <header className="panel-head">
          <div>
            {title && <h2 className="panel-title">{title}</h2>}
            {subtitle && <p className="panel-sub">{subtitle}</p>}
          </div>
          {action && <div className="panel-action">{action}</div>}
        </header>
      )}
      <div className={padded ? "panel-body" : ""}>{children}</div>
    </section>
  );
}

export function Stat({
  label,
  value,
  sub,
  trend,
  icon,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  trend?: number;
  icon?: string;
}) {
  return (
    <div className="stat">
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        {icon && <Icon name={icon} size={15} className="stat-icon" />}
      </div>
      <div className="stat-value">{value}</div>
      <div className="stat-foot">
        {typeof trend === "number" && Number.isFinite(trend) && (
          <span className={`stat-trend ${trend >= 0 ? "up" : "down"}`}>
            <Icon name={trend >= 0 ? "up" : "down"} size={12} />
            {Math.abs(trend).toFixed(1)}%
          </span>
        )}
        {sub && <span className="stat-sub">{sub}</span>}
      </div>
    </div>
  );
}

export function ScoreRing({
  score,
  size = 76,
  label,
  caption,
}: {
  score: number;
  size?: number;
  label?: string;
  caption?: string;
}) {
  const clamped = Math.max(0, Math.min(100, score));
  const stroke = size > 60 ? 7 : 5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const tone = scoreTone(clamped);
  return (
    <div className={`ring tone-${tone}`} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} className="ring-track" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          className="ring-value"
          strokeWidth={stroke}
          strokeDasharray={`${(clamped / 100) * c} ${c}`}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="ring-inner">
        <strong>{Math.round(clamped)}</strong>
        <span>{label ?? scoreLabel(clamped)}</span>
      </div>
      {caption && <div className="ring-caption">{caption}</div>}
    </div>
  );
}

export function Badge({
  children,
  tone = "muted",
  dot,
}: {
  children: ReactNode;
  tone?: "muted" | "good" | "ok" | "bad" | "accent" | "violet";
  dot?: boolean;
}) {
  return (
    <span className={`badge badge-${tone}`}>
      {dot && <i className="badge-dot" />}
      {children}
    </span>
  );
}

export function Avatar({
  name,
  src,
  size = 44,
}: {
  name: string;
  src?: string;
  size?: number;
}) {
  const hue = hueFrom(name || "x");
  const style: CSSProperties = {
    width: size,
    height: size,
    background: src
      ? undefined
      : `linear-gradient(140deg, hsl(${hue} 70% 42%), hsl(${(hue + 55) % 360} 72% 30%))`,
    fontSize: size * 0.36,
  };
  return (
    <div className="avatar" style={style}>
      {src ? <img src={src} alt="" loading="lazy" /> : initials(name)}
    </div>
  );
}

export function Thumb({
  src,
  id,
  title,
  duration,
  badge,
  wide = false,
}: {
  src?: string;
  id: string;
  title: string;
  duration?: string;
  badge?: string;
  wide?: boolean;
}) {
  const hue = hueFrom(id || title);
  return (
    <div className={`thumb ${wide ? "thumb-wide" : ""}`}>
      {src ? (
        <img src={src} alt="" loading="lazy" />
      ) : (
        <div
          className="thumb-fallback"
          style={{
            background: `linear-gradient(135deg, hsl(${hue} 55% 22%), hsl(${(hue + 70) % 360} 60% 12%))`,
          }}
        >
          <span>{initials(title)}</span>
        </div>
      )}
      {duration && <span className="thumb-duration">{duration}</span>}
      {badge && <span className="thumb-badge">{badge}</span>}
    </div>
  );
}

export function Bar({
  value,
  max = 100,
  tone,
}: {
  value: number;
  max?: number;
  tone?: "good" | "ok" | "bad" | "accent" | "violet";
}) {
  const pctWidth = Math.max(2, Math.min(100, (value / max) * 100));
  return (
    <div className="bar">
      <div
        className={`bar-fill ${tone ? `bar-${tone}` : ""}`}
        style={{ width: `${pctWidth}%` }}
      />
    </div>
  );
}

export function Empty({
  title,
  body,
  action,
  icon = "spark",
}: {
  title: string;
  body?: string;
  action?: ReactNode;
  icon?: string;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Icon name={icon} size={22} />
      </div>
      <h3>{title}</h3>
      {body && <p>{body}</p>}
      {action}
    </div>
  );
}

export function LoadingBlock({ rows = 3 }: { rows?: number }) {
  return (
    <div className="loading-block">
      {Array.from({ length: rows }).map((_, i) => (
        <div className="skeleton" key={i} style={{ height: 16 + (i % 2) * 6 }} />
      ))}
    </div>
  );
}

export function Spinner({ size = 16 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} />;
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1600);
    return () => clearTimeout(t);
  }, [done]);

  return (
    <button
      type="button"
      className="btn btn-ghost btn-sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          const el = document.createElement("textarea");
          el.value = text;
          document.body.appendChild(el);
          el.select();
          document.execCommand("copy");
          el.remove();
        }
        setDone(true);
      }}
    >
      <Icon name={done ? "check" : "copy"} size={14} />
      {done ? "Copied" : label}
    </button>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={o.value === value ? "active" : ""}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Hint({ children }: { children: ReactNode }) {
  return (
    <p className="hint">
      <Icon name="info" size={13} /> <span>{children}</span>
    </p>
  );
}
