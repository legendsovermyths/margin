import type { Color, EngineEval, EngineLimits, EngineLine } from '@shared/types';

export interface UciInfo {
  depth?: number;
  seldepth?: number;
  multipv: number;
  /** Score from the side to move's point of view. */
  cp?: number;
  mate?: number;
  bound?: 'lower' | 'upper';
  /** W/D/L permille from the side to move's point of view. */
  wdl?: [number, number, number];
  nodes?: number;
  nps?: number;
  timeMs?: number;
  pv: string[];
}

/** Centipawn sentinel for an already-mated side (beyond any real evaluation). */
export const MATED_CP = 100_000;

const INT_KEYS = new Set(['depth', 'seldepth', 'multipv', 'nodes', 'nps', 'time', 'hashfull', 'tbhits', 'currmovenumber', 'cpuload']);

/**
 * Parse a UCI `info` line. Returns null for lines that carry no score
 * (e.g. `info string …`, `info currmove …`).
 */
export function parseInfoLine(line: string): UciInfo | null {
  const t = line.trim().split(/\s+/);
  if (t[0] !== 'info') return null;
  const info: UciInfo = { multipv: 1, pv: [] };
  let hasScore = false;
  for (let i = 1; i < t.length; i++) {
    const k = t[i]!;
    if (k === 'string') return null;
    if (k === 'pv') {
      info.pv = t.slice(i + 1);
      break;
    }
    if (k === 'score') {
      const kind = t[i + 1];
      const v = Number(t[i + 2]);
      if (!Number.isFinite(v)) return null;
      if (kind === 'cp') info.cp = v;
      else if (kind === 'mate') info.mate = v;
      else return null;
      hasScore = true;
      i += 2;
      const nxt = t[i + 1];
      if (nxt === 'lowerbound' || nxt === 'upperbound') {
        info.bound = nxt === 'lowerbound' ? 'lower' : 'upper';
        i += 1;
      }
      continue;
    }
    if (k === 'wdl') {
      const w = Number(t[i + 1]);
      const d = Number(t[i + 2]);
      const l = Number(t[i + 3]);
      if ([w, d, l].every(Number.isFinite)) info.wdl = [w, d, l];
      i += 3;
      continue;
    }
    if (INT_KEYS.has(k)) {
      const v = Number(t[i + 1]);
      i += 1;
      if (!Number.isFinite(v)) continue;
      if (k === 'depth') info.depth = v;
      else if (k === 'seldepth') info.seldepth = v;
      else if (k === 'multipv') info.multipv = v;
      else if (k === 'nodes') info.nodes = v;
      else if (k === 'nps') info.nps = v;
      else if (k === 'time') info.timeMs = v;
      continue;
    }
    if (k === 'currmove') i += 1;
  }
  return hasScore ? info : null;
}

/** Convert a side-to-move-relative info into a White-relative engine line. */
export function toWhiteLine(info: UciInfo, sideToMove: Color, rank = info.multipv): EngineLine {
  const sign = sideToMove === 'w' ? 1 : -1;
  const line: EngineLine = { rank, pvUci: info.pv };
  if (info.mate !== undefined && info.mate !== 0) {
    line.mateWhite = sign * info.mate;
  } else if (info.mate === 0) {
    // "mate 0": the side to move is already mated. Terminal positions are normally
    // evaluated without the engine; represent this as a decisive score for safety.
    line.cpWhite = -sign * MATED_CP;
  } else if (info.cp !== undefined) {
    line.cpWhite = sign * info.cp;
  }
  if (info.wdl) line.wdlWhite = sideToMove === 'w' ? info.wdl : [info.wdl[2], info.wdl[1], info.wdl[0]];
  return line;
}

/**
 * Accumulates `info` lines for one search; the last exact-score line per
 * multipv wins. Lines from a shallower depth never overwrite deeper ones.
 */
export class SearchCollector {
  private readonly byPv = new Map<number, UciInfo>();
  private lastNps: number | undefined;

  constructor(private readonly sideToMove: Color) {}

  push(line: string): UciInfo | null {
    const info = parseInfoLine(line);
    if (!info) return null;
    if (info.nps !== undefined) this.lastNps = info.nps;
    if (info.bound) return null;
    if (info.pv.length === 0) return null;
    const prev = this.byPv.get(info.multipv);
    if (prev && (prev.depth ?? 0) > (info.depth ?? 0)) return null;
    this.byPv.set(info.multipv, info);
    return info;
  }

  get nps(): number | undefined {
    return this.lastNps;
  }

  finish(meta: { engine: string; version: string; limits: EngineLimits; multipv: number }): EngineEval {
    const infos = [...this.byPv.values()].sort((a, b) => a.multipv - b.multipv);
    // Only keep lines from the deepest completed iteration of line 1 and lines
    // that reached at least that depth minus 2 (MultiPV lines finish together).
    const top = infos[0];
    const depth = top?.depth ?? 0;
    const kept = infos.filter((i) => (i.depth ?? 0) >= depth - 2);
    return {
      engine: meta.engine,
      version: meta.version,
      limits: meta.limits,
      multipv: meta.multipv,
      depth,
      seldepth: top?.seldepth,
      nodes: top?.nodes,
      lines: kept.map((i, idx) => toWhiteLine(i, this.sideToMove, idx + 1)),
    };
  }
}

/** Parse `bestmove e2e4 ponder e7e5`. */
export function parseBestMove(line: string): { best: string | null; ponder?: string } | null {
  const t = line.trim().split(/\s+/);
  if (t[0] !== 'bestmove') return null;
  const best = t[1] && t[1] !== '(none)' ? t[1] : null;
  return { best, ponder: t[2] === 'ponder' ? t[3] : undefined };
}

/** Parse `id name Stockfish 17.1` → { name, version }. */
export function parseIdName(line: string): { name: string; version: string } | null {
  const m = /^id name\s+(.+)$/.exec(line.trim());
  if (!m) return null;
  const full = m[1]!.trim();
  const v = /(\d+(?:\.\d+)*)/.exec(full);
  return { name: full, version: v?.[1] ?? 'unknown' };
}
