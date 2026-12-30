import { t } from '@/lib/i18n';
import Link from 'next/link';
import { LAND } from '@/lib/world';
import { locate, project } from '@/lib/cities';
import type { DealerPin } from '@/lib/market';

interface Spot { x: number; y: number; city: string; dealers: DealerPin[]; pieces: number }

/** Groups dealers that would sit on top of each other at world scale. */
function spots(dealers: DealerPin[]) {
  const out: Spot[] = [];
  for (const d of dealers) {
    const at = locate(d.city);
    if (!at) continue;
    const { x, y } = project(at.lat, at.lon);
    const near = out.find((s) => Math.hypot(s.x - x, s.y - y) < 9);
    if (near) {
      near.dealers.push(d);
      near.pieces += d.pieces;
      if (!near.city.split(' · ').includes(at.name)) near.city += ` · ${at.name}`;
    } else out.push({ x, y, city: at.name, dealers: [d], pieces: d.pieces });
  }
  return out;
}

export default function WorldMap({ dealers, compact = false }: { dealers: DealerPin[]; compact?: boolean }) {
  const all = spots(dealers);
  const unplaced = dealers.filter((d) => !locate(d.city));
  return (
    <figure className="worldmap">
      <svg viewBox="0 0 1000 400" role="img" aria-label={`World map with ${dealers.length} dealers`}>
        <defs>
          <pattern id="wm-grid" width="27.78" height="27.78" patternUnits="userSpaceOnUse">
            <path d="M27.78 0H0V27.78" fill="none" stroke="var(--line)" strokeWidth=".5" />
          </pattern>
        </defs>
        <rect width="1000" height="400" fill="url(#wm-grid)" />
        <path d={LAND} fill="var(--raise)" stroke="var(--line-2)" strokeWidth=".6" />
        {all.map((s) => {
          const r = Math.min(4 + Math.sqrt(s.pieces) * 2.2, 14);
          const href = s.dealers.length === 1 ? `/dealers#${s.dealers[0].handle}` : `/dealers#city-${s.dealers[0].handle}`;
          const label = `${s.city}: ${s.dealers.length} dealer${s.dealers.length > 1 ? 's' : ''}, ${s.pieces} piece${s.pieces > 1 ? 's' : ''}`;
          return (
            <a key={`${s.x}-${s.y}`} href={href} aria-label={label}>
              <title>{`${label}\n${s.dealers.map((d) => d.shop).join('\n')}`}</title>
              <circle cx={s.x} cy={s.y} r={r + 7} className="wm-pulse" />
              <circle cx={s.x} cy={s.y} r={r} className="wm-dot" />
              <text x={s.x} y={s.y + 0.5} className="wm-n">{s.dealers.length}</text>
              {!compact && <text x={s.x + r + 5} y={s.y + 4} className="wm-label">{s.city}</text>}
            </a>
          );
        })}
      </svg>
      <figcaption className="row between small muted">
        <span>{all.length} {all.length === 1 ? 'city' : 'cities'} · {dealers.length} {dealers.length === 1 ? 'dealer' : 'dealers'}{t(" · the number on each mark is how many dealers are there")}</span>
        {compact ? <Link href="/dealers">{t("All dealers →")}</Link> : unplaced.length > 0 && <span>{unplaced.length}{t(" not on the map (city not recognised)")}</span>}
      </figcaption>
    </figure>
  );
}
