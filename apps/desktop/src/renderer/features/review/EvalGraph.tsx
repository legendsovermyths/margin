import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { area, curveMonotoneX, line } from 'd3-shape';
import type { MoveClass } from '@margin/core/types';
import { formatEval } from '@margin/core/maths/winprob';
import { CLASS_COLOR } from '../../design/glyphs/glyphs';
import { formatClock, moveLabel } from '../../lib/format';
import type { ReviewData } from './useReviewData';

export type GraphMode = 'eval' | 'clock' | 'material';

const H = 136;
const PAD_TOP = 20;
const MARKED: ReadonlySet<MoveClass> = new Set(['brilliant', 'great', 'miss', 'inaccuracy', 'mistake', 'blunder']);

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(800);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => e && setW(Math.max(200, Math.floor(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function EvalGraph({
  data,
  cursor,
  onJump,
  mode,
  header,
}: {
  data: ReviewData;
  cursor: number;
  onJump(i: number): void;
  mode: GraphMode;
  header?: ReactNode;
}) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number>();
  const N = data.plies.length;
  const plotH = H - PAD_TOP;
  const x = (i: number) => (N === 0 ? 0 : (i / N) * W);
  const yWin = (w: number) => PAD_TOP + plotH - (w / 100) * plotH;

  const evalPaths = useMemo(() => {
    const pts = data.winsWhite.map((w, i) => [i, w] as const);
    const a = area<(typeof pts)[number]>()
      .defined((p) => p[1] !== undefined)
      .x((p) => x(p[0]))
      .y0(PAD_TOP + plotH)
      .y1((p) => yWin(p[1]!))
      .curve(curveMonotoneX);
    const l = line<(typeof pts)[number]>()
      .defined((p) => p[1] !== undefined)
      .x((p) => x(p[0]))
      .y((p) => yWin(p[1]!))
      .curve(curveMonotoneX);
    return { area: a(pts) ?? '', line: l(pts) ?? '' };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.winsWhite, W, N]);

  const clockPaths = useMemo(() => {
    if (mode !== 'clock' || !data.time?.hasClocks) return null;
    const base = data.game.timeControl.baseSec * 1000;
    const after = data.time.clockAfterMs;
    const max = Math.max(base, ...after.filter((c): c is number => c !== undefined), 1);
    const y = (ms: number) => PAD_TOP + plotH - (ms / max) * plotH;
    const series = (c: 'w' | 'b') => {
      const pts: [number, number][] = base ? [[0, base]] : [];
      data.plies.forEach((p, i) => {
        if (p.color === c && after[i] !== undefined) pts.push([i + 1, after[i]!]);
      });
      return line<[number, number]>()
        .x((p) => x(p[0]))
        .y((p) => y(p[1]))
        .curve(curveMonotoneX)(pts) ?? '';
    };
    return { w: series('w'), b: series('b'), max };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, data.time, W, N]);

  const materialPaths = useMemo(() => {
    if (mode !== 'material' || !data.material) return null;
    const s = data.material.series;
    const m = Math.max(5, ...s.map((p) => Math.abs(p.balance)));
    const mid = PAD_TOP + plotH / 2;
    const y = (b: number) => mid - (b / m) * (plotH / 2 - 4);
    const pts = s.map((p, i) => [i, p.balance] as [number, number]);
    const stepped = line<[number, number]>()
      .x((p) => x(p[0]))
      .y((p) => y(p[1]))(pts.flatMap((p, i) => (i ? [[p[0], pts[i - 1]![1]] as [number, number], p] : [p])));
    const fill = area<[number, number]>()
      .x((p) => x(p[0]))
      .y0(mid)
      .y1((p) => y(p[1]))(pts.flatMap((p, i) => (i ? [[p[0], pts[i - 1]![1]] as [number, number], p] : [p])));
    return { line: stepped ?? '', area: fill ?? '', max: m };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, data.material, W, N]);

  const markers = useMemo(() => {
    if (!data.classify) return [];
    return data.classify.moves
      .map((m, i) => ({ i: i + 1, cls: m.cls, w: data.winsWhite[i + 1] }))
      .filter((m) => MARKED.has(m.cls) && m.w !== undefined);
  }, [data.classify, data.winsWhite]);

  const indexAt = (clientX: number, rect: DOMRect) => Math.max(0, Math.min(N, Math.round(((clientX - rect.left) / rect.width) * N)));
  const label = (i: number) => {
    const p = data.plies[i - 1];
    const head = p ? `${moveLabel(p.moveNumber, p.color)} ${p.san}` : 'Start';
    if (mode === 'clock') return p ? `${head}  ${formatClock(data.time?.clockAfterMs[i - 1])}` : head;
    if (mode === 'material') {
      const b = data.material?.series[i]?.balance;
      return `${head}  ${b === undefined ? '' : b === 0 ? 'Even' : `${b > 0 ? '+' : '−'}${Math.abs(b)}`}`;
    }
    const ev = data.evals[i];
    return `${head}  ${ev ? formatEval(ev.lines[0]) : ''}`;
  };

  const phaseMarks: [number, string][] = [[0, 'Opening']];
  if (data.phase?.middlegameStart !== undefined && data.phase.middlegameStart !== data.phase.endgameStart) phaseMarks.push([data.phase.middlegameStart, 'Middlegame']);
  if (data.phase?.endgameStart !== undefined) phaseMarks.push([data.phase.endgameStart, 'Endgame']);

  const shown = hover ?? cursor;

  return (
    <div className="graph" ref={ref}>
      <div className="graph-head">
        {header}
        <span className={`graph-readout mono ${hover !== undefined ? '' : 't-3'}`}>{label(shown)}</span>
      </div>
      <svg
        width={W}
        height={H}
        className="graph-svg"
        onMouseMove={(e) => setHover(indexAt(e.clientX, e.currentTarget.getBoundingClientRect()))}
        onMouseLeave={() => setHover(undefined)}
        onClick={(e) => onJump(indexAt(e.clientX, e.currentTarget.getBoundingClientRect()))}
        role="img"
        aria-label="Evaluation over the game"
      >
        <rect x={0} y={PAD_TOP} width={W} height={plotH} fill={mode === 'eval' ? 'var(--eval-black)' : 'transparent'} />
        {mode === 'eval' && (
          <>
            <path d={evalPaths.area} fill="var(--eval-white)" />
            <line x1={0} x2={W} y1={yWin(50)} y2={yWin(50)} stroke="var(--accent)" strokeOpacity={0.35} strokeWidth={1} />
          </>
        )}
        {mode !== 'eval' && (
          <>
            {[0.25, 0.5, 0.75].map((f) => (
              <line key={f} x1={0} x2={W} y1={PAD_TOP + plotH * f} y2={PAD_TOP + plotH * f} stroke="var(--graph-grid)" />
            ))}
            <line x1={0} x2={W} y1={PAD_TOP + plotH} y2={PAD_TOP + plotH} stroke="var(--rule-strong)" />
          </>
        )}
        {phaseMarks.map(([i, name]) => (
          <g key={name}>
            {i > 0 && <line x1={x(i)} x2={x(i)} y1={PAD_TOP} y2={H} stroke="var(--text-3)" strokeOpacity={0.5} strokeDasharray="2 3" />}
            <text x={x(i) + (i > 0 ? 6 : 0)} y={12} className="graph-phase">
              {name}
            </text>
          </g>
        ))}
        {clockPaths && (
          <>
            <path d={clockPaths.w} fill="none" stroke="var(--clock-white)" strokeWidth={1.5} />
            <path d={clockPaths.b} fill="none" stroke="var(--clock-black)" strokeWidth={1.5} strokeDasharray="4 3" />
          </>
        )}
        {mode === 'clock' && !clockPaths && (
          <text x={W / 2} y={PAD_TOP + plotH / 2} textAnchor="middle" className="graph-phase">
            No clock data in this game
          </text>
        )}
        {materialPaths && (
          <>
            <line x1={0} x2={W} y1={PAD_TOP + plotH / 2} y2={PAD_TOP + plotH / 2} stroke="var(--rule-strong)" />
            <path d={materialPaths.area} fill="var(--text)" fillOpacity={0.08} />
            <path d={materialPaths.line} fill="none" stroke="var(--text-2)" strokeWidth={1.5} />
          </>
        )}
        {mode === 'eval' &&
          markers.map((m) => (
            <circle key={m.i} cx={x(m.i)} cy={yWin(m.w!)} r={3.5} fill={CLASS_COLOR[m.cls]} stroke="var(--bg)" strokeWidth={1.5} />
          ))}
        {hover !== undefined && hover !== cursor && <line x1={x(hover)} x2={x(hover)} y1={PAD_TOP} y2={H} stroke="var(--text-2)" strokeOpacity={0.6} />}
        <g className="graph-cursor" style={{ transform: `translateX(${x(cursor)}px)` }}>
          <line x1={0} x2={0} y1={PAD_TOP} y2={H} stroke="var(--accent)" strokeWidth={1.5} />
          {mode === 'eval' && data.winsWhite[cursor] !== undefined && (
            <circle cx={0} cy={yWin(data.winsWhite[cursor]!)} r={4} fill="var(--accent)" stroke="var(--bg)" strokeWidth={1.5} />
          )}
        </g>
      </svg>
      {mode === 'clock' && clockPaths && (
        <div className="graph-legend">
          <span>
            <i className="legend-line legend-w" /> White
          </span>
          <span>
            <i className="legend-line legend-b" /> Black
          </span>
        </div>
      )}
    </div>
  );
}
