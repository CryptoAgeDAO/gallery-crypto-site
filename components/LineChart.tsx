import { t } from '@/lib/i18n';
// Server-rendered SVG line chart. No library: one scale for marks and labels.

export interface Pt { label: string; value: number }

function niceTicks(min: number, max: number, count = 4) {
  if (min === max) { min = min * 0.9; max = max * 1.1 || 1; }
  const span = max - min;
  const step0 = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) ?? 10 * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

export default function LineChart({
  points, height = 260, fmt = (v: number) => String(v), base, step = false, ariaLabel,
}: { points: Pt[]; height?: number; fmt?: (v: number) => string; base?: number; step?: boolean; ariaLabel: string }) {
  const W = 760, H = height, L = 64, R = 20, T = 16, B = 30;
  if (points.length === 0) return <div className="empty small">{t("No trades yet.")}</div>;
  const vals = points.map((p) => p.value).concat(base != null ? [base] : []);
  const ticks = niceTicks(Math.min(...vals), Math.max(...vals));
  const y0 = ticks[0], y1 = ticks[ticks.length - 1];
  const X = (i: number) => (points.length === 1 ? L + (W - L - R) / 2 : L + (i / (points.length - 1)) * (W - L - R));
  const Y = (v: number) => T + (1 - (v - y0) / (y1 - y0 || 1)) * (H - T - B);
  let d = '';
  points.forEach((p, i) => {
    if (i === 0) d += `M${X(i)} ${Y(p.value)}`;
    else if (step) d += `H${X(i)}V${Y(p.value)}`;
    else d += `L${X(i)} ${Y(p.value)}`;
  });
  const area = `${d}V${Y(y0)}H${X(0)}Z`;
  const last = points[points.length - 1];
  const first = points[0];
  const up = last.value >= first.value;
  const color = up ? 'var(--up)' : 'var(--down)';
  const every = Math.max(1, Math.ceil(points.length / 6));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel} style={{ width: '100%', height: 'auto', display: 'block' }}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={L} x2={W - R} y1={Y(t)} y2={Y(t)} stroke="var(--line)" />
          <text x={L - 10} y={Y(t) + 4} textAnchor="end" fontSize="11" fill="var(--faint)" fontFamily="var(--mono)">{fmt(t)}</text>
        </g>
      ))}
      {base != null && <line x1={L} x2={W - R} y1={Y(base)} y2={Y(base)} stroke="var(--line-2)" strokeDasharray="3 4" />}
      <path d={area} fill={color} opacity="0.08" />
      <path d={d} fill="none" stroke={color} strokeWidth="1.75" strokeLinejoin="round" />
      {points.map((p, i) =>
        i % every === 0 || i === points.length - 1 ? (
          <text key={i} x={X(i)} y={H - 8} textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'} fontSize="11" fill="var(--faint)" fontFamily="var(--mono)">{p.label}</text>
        ) : null,
      )}
      {points.length <= 24 && points.map((p, i) => <circle key={`c${i}`} cx={X(i)} cy={Y(p.value)} r="2.5" fill={color} />)}
      <circle cx={X(points.length - 1)} cy={Y(last.value)} r="4.5" fill={color} />
    </svg>
  );
}
