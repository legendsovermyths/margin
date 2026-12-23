import { useMemo, useState } from 'react';
import { area, curveMonotoneX, line } from 'd3-shape';
import type { Path } from '@margin/core/analysis/tree';
import type { LineGraph as Graph } from '@margin/app/analysis/tools';

const W = 300;
const H = 56;

/** White's chances along the line, end to end. Click to go to a move. */
export function LineGraph({ graph, onJump }: { graph: Graph; onJump(path: Path): void }) {
  const { points, at, busy } = graph;
  const [hover, setHover] = useState<number>();
  const last = points.length - 1;
  const x = (i: number) => 1 + (i / last) * (W - 2);
  const y = (win: number) => H - (win / 100) * H;
  const paths = useMemo(() => {
    const pts = points.map((p, i) => [i, p.win] as const);
    const base = { defined: (p: (typeof pts)[number]) => p[1] !== undefined, x: (p: (typeof pts)[number]) => x(p[0]), y: (p: (typeof pts)[number]) => y(p[1]!) };
    return {
      area: area<(typeof pts)[number]>().defined(base.defined).x(base.x).y0(H).y1(base.y).curve(curveMonotoneX)(pts) ?? '',
      line: line<(typeof pts)[number]>().defined(base.defined).x(base.x).y(base.y).curve(curveMonotoneX)(pts) ?? '',
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points]);
  const shown = points[Math.min(hover ?? at, last)]!;
  const indexAt = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(last, Math.round(((e.clientX - r.left) / r.width) * last)));
  };
  return (
    <section className="ap-section">
      <div className="lg-head">
        <span className="mono">{shown.label}</span>
        <span className="mono t-2">{shown.evalText ?? (busy ? 'evaluating' : '')}</span>
      </div>
      <svg className="lg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Evaluation along this line" onMouseMove={(e) => setHover(indexAt(e))} onMouseLeave={() => setHover(undefined)} onClick={(e) => onJump(points[indexAt(e)]!.path)}>
        <path d={paths.area} fill="var(--eval-white)" />
        <path d={paths.line} fill="none" stroke="var(--eval-line)" strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
        <line x1={0} x2={W} y1={H / 2} y2={H / 2} stroke="var(--text-3)" strokeOpacity={0.5} vectorEffect="non-scaling-stroke" />
        {hover !== undefined && <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} stroke="var(--text-3)" vectorEffect="non-scaling-stroke" />}
        <line x1={x(at)} x2={x(at)} y1={0} y2={H} stroke="var(--accent)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </svg>
    </section>
  );
}
