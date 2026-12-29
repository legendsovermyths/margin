import { useMemo, useState } from 'react';
import { curveMonotoneX, line } from 'd3-shape';
import { formatDate } from '../../lib/format';

const W = 720;
const H = 200;
const PAD = 14;

/** Your rating game by game; point at it for the game, click to open its review. */
export function RatingLine({ points, peak, onOpen }: { points: { at: number; rating: number; gameId: string }[]; peak?: number; onOpen(gameId: string): void }) {
  const [hover, setHover] = useState<number>();
  const rs = points.map((p) => p.rating);
  const lo = Math.floor((Math.min(...rs) - 20) / 100) * 100;
  const hi = Math.ceil((Math.max(...rs) + 20) / 100) * 100;
  const x = (i: number) => 40 + (i / Math.max(1, points.length - 1)) * (W - 52);
  const y = (r: number) => PAD + (H - 2 * PAD) * (1 - (r - lo) / (hi - lo));
  const d = useMemo(
    () => line<number>().x((_, i) => x(i)).y((r) => y(r)).curve(curveMonotoneX)(rs) ?? '',
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [points],
  );
  const step = Math.max(100, Math.ceil((hi - lo) / 400) * 100);
  const ticks = Array.from({ length: Math.floor((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
  const at = hover === undefined ? points.length - 1 : hover;
  const index = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    return Math.max(0, Math.min(points.length - 1, Math.round(((px - 40) / (W - 52)) * (points.length - 1))));
  };
  return (
    <figure className="you-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Your rating, game by game" onMouseMove={(e) => setHover(index(e))} onMouseLeave={() => setHover(undefined)} onClick={(e) => onOpen(points[index(e)]!.gameId)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={40} x2={W} y1={y(t)} y2={y(t)} stroke="var(--rule)" />
            <text x={0} y={y(t) + 4} className="you-tick">
              {t}
            </text>
          </g>
        ))}
        <path d={d} fill="none" stroke="var(--text-2)" strokeWidth={1.75} />
        {peak !== undefined && <circle cx={x(peak)} cy={y(rs[peak]!)} r={4} fill="var(--bg)" stroke="var(--text)" strokeWidth={1.5} />}
        <circle cx={x(at)} cy={y(rs[at]!)} r={4.5} fill="var(--accent)" stroke="var(--bg)" strokeWidth={1.5} />
      </svg>
      <figcaption className="t-3 mono">
        {points[at]!.rating} · {formatDate(points[at]!.at)}
      </figcaption>
    </figure>
  );
}
