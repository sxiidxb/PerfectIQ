import { useMemo, useState } from "react";

export interface ChartPoint {
  label: string;
  value: number;
}

export function AreaChart({
  data,
  height = 200,
  accent = "#2fe3a4",
  format,
  id,
}: {
  data: ChartPoint[];
  height?: number;
  accent?: string;
  format?: (n: number) => string;
  id: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 720;
  const H = height;
  const pad = { top: 14, right: 8, bottom: 22, left: 8 };

  const { line, area, points, min, max } = useMemo(() => {
    const values = data.length ? data.map((d) => d.value) : [0];
    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values, rawMin + 1);
    const span = rawMax - rawMin || 1;
    const min = rawMin - span * 0.08;
    const max = rawMax + span * 0.08;
    const innerW = W - pad.left - pad.right;
    const innerH = H - pad.top - pad.bottom;

    const pts = data.map((d, i) => {
      const x = pad.left + (data.length <= 1 ? innerW / 2 : (i / (data.length - 1)) * innerW);
      const y = pad.top + innerH - ((d.value - min) / (max - min)) * innerH;
      return { x, y, ...d };
    });

    const line = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    const area = pts.length
      ? `${line} L${pts[pts.length - 1]!.x.toFixed(1)},${H - pad.bottom} L${pts[0]!.x.toFixed(1)},${H - pad.bottom} Z`
      : "";
    return { line, area, points: pts, min, max };
  }, [data, H]);

  const fmt = format ?? ((n: number) => String(Math.round(n)));
  const gradientId = `grad-${id}`;
  const active = hover != null ? points[hover] : null;

  return (
    <div className="chart-wrap" style={{ height }}>
      <svg
        className="chart"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = (e.clientX - rect.left) / rect.width;
          const idx = Math.round(ratio * (points.length - 1));
          setHover(Math.max(0, Math.min(points.length - 1, idx)));
        }}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accent} stopOpacity="0.35" />
            <stop offset="100%" stopColor={accent} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((f) => (
          <line
            key={f}
            x1={0}
            x2={W}
            y1={pad.top + (H - pad.top - pad.bottom) * f}
            y2={pad.top + (H - pad.top - pad.bottom) * f}
            className="chart-grid"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {area && <path d={area} fill={`url(#${gradientId})`} />}
        {line && (
          <path
            d={line}
            fill="none"
            stroke={accent}
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}
        {active && (
          <>
            <line
              x1={active.x}
              x2={active.x}
              y1={pad.top}
              y2={H - pad.bottom}
              className="chart-guide"
              vectorEffect="non-scaling-stroke"
            />
            <circle cx={active.x} cy={active.y} r={3.5} fill={accent} />
          </>
        )}
      </svg>

      {active && (
        <div
          className="chart-tip"
          style={{ left: `${(active.x / W) * 100}%` }}
        >
          <strong>{fmt(active.value)}</strong>
          <span>{active.label}</span>
        </div>
      )}

      <div className="chart-axis">
        <span>{data[0]?.label}</span>
        <span>{fmt(min)} — {fmt(max)}</span>
        <span>{data[data.length - 1]?.label}</span>
      </div>
    </div>
  );
}

export function Sparkline({
  values,
  width = 96,
  height = 28,
  accent = "#2fe3a4",
}: {
  values: number[];
  width?: number;
  height?: number;
  accent?: string;
}) {
  if (values.length < 2) return <div style={{ width, height }} />;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const d = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * width;
      const y = height - ((v - min) / span) * (height - 4) - 2;
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg width={width} height={height} className="sparkline" aria-hidden="true">
      <path d={d} fill="none" stroke={accent} strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function MiniBars({
  items,
  format,
}: {
  items: { label: string; value: number }[];
  format?: (n: number) => string;
}) {
  const max = Math.max(...items.map((i) => i.value), 1);
  const fmt = format ?? ((n: number) => String(n));
  return (
    <div className="mini-bars">
      {items.map((item) => (
        <div className="mini-bar-row" key={item.label}>
          <span className="mini-bar-label">{item.label}</span>
          <div className="mini-bar-track">
            <div className="mini-bar-fill" style={{ width: `${(item.value / max) * 100}%` }} />
          </div>
          <span className="mini-bar-value">{fmt(item.value)}</span>
        </div>
      ))}
    </div>
  );
}
