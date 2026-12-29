import { resolve } from 'node:path';
import { combinations } from '@margin/core/tactics/combinations';
import { matePattern } from '@margin/core/tactics/matePatterns';
import { tagMove } from '@margin/core/tactics/motifs';
import { fenOf, pvPositions } from '@margin/core/chess/position';
import { capturedRole } from '@margin/core/chess/line';
import { nodeSqlDb } from '../db/nodeSql';
import { SqlPuzzleBank } from '../puzzles/sqlBank';

/**
 * The tactics Margin names, against the labels Lichess gives the same
 * positions: `npx vite-node packages/app/bench/tactics.ts -- [puzzles] [--show=kind] [--missed=kind]`.
 * "Agree" is how often Lichess has the label when Margin names the tactic;
 * "found" how often Margin names it when Lichess has the label.
 */
const LABEL: Record<string, string | string[]> = {
  fork: 'fork', pin: 'pin', skewer: 'skewer', 'discovered-attack': ['discoveredAttack', 'discoveredCheck'], 'discovered-check': 'discoveredCheck', 'double-check': 'doubleCheck',
  hanging: 'hangingPiece', promotion: 'promotion', underpromotion: 'underPromotion',
  'removes-defender': 'capturingDefender', deflection: 'deflection', attraction: 'attraction', interference: 'interference', clearance: 'clearance', 'in-between': 'intermezzo',
  'x-ray': 'xRayAttack', trapped: 'trappedPiece', 'en-passant': 'enPassant', queening: ['promotion', 'advancedPawn'], sacrifice: 'sacrifice',
  smothered: 'smotheredMate', 'back-rank': 'backRankMate', anastasia: 'anastasiaMate', arabian: 'arabianMate', hook: 'hookMate', opera: 'operaMate', 
  epaulette: 'epauletteMate',
};
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const n = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? 60_000);
const [show, missed] = [arg('show'), arg('missed')];

const db = nodeSqlDb(resolve(import.meta.dirname, '../../../apps/mobile/assets/puzzles/puzzles.db'), { readOnly: true });
const bank = new SqlPuzzleBank(db);
const { count } = await bank.info();
const at = (bank as unknown as { puzzleAt(pos: number): Promise<{ id: string; fen: string; moves: string[]; themes: string[] }> }).puzzleAt.bind(bank);
const s: Record<string, { fired: number; agree: number; labelled: number; found: number }> = Object.fromEntries(Object.keys(LABEL).map((k) => [k, { fired: 0, agree: 0, labelled: 0, found: 0 }]));
let shown = 0;
// The same puzzles every time.
const step = count / n;
for (let i = 0; i < n; i++) {
  const p = await at(1 + Math.floor(i * step));
  if (!p) continue;
  const ps = pvPositions(p.fen, p.moves);
  const got = new Set<string>();
  const first: string[] = [];
  for (let j = 1; j < p.moves.length; j += 2) {
    const fen = fenOf(ps[j]!);
    const rest = p.moves.slice(j);
    const prev = p.moves[j - 1]!;
    for (const m of tagMove(fen, rest[0]!, rest.slice(1), { prevUci: prev, prevCaptured: capturedRole(fenOf(ps[j - 1]!), prev) })) got.add(m.kind);
    for (const c of combinations(fen, rest, prev)) {
      if (!got.has(c.kind)) first.push(`${c.kind}@${j}: ${JSON.stringify(c)}`);
      got.add(c.kind);
    }
  }
  const mate = matePattern(ps.at(-1)!);
  if (mate) got.add(mate);
  for (const [k, l] of Object.entries(LABEL)) {
    const has = [l].flat().some((x) => p.themes.includes(x));
    const g = got.has(k);
    const c = s[k]!;
    c.fired += +g;
    c.labelled += +has;
    c.agree += +(g && has);
    c.found += +(g && has);
    if (((k === show && g && !has) || (k === missed && has && !g)) && shown++ < 14) console.log(p.id, p.fen, p.moves.join(' '), '|', p.themes.join(','), '|', first.filter((x) => x.startsWith(k)).join(' '));
  }
}
const pc = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : '–');
console.log('tactic'.padEnd(20), 'named'.padStart(7), 'agree'.padStart(8), 'labelled'.padStart(9), 'found'.padStart(8));
for (const [k, c] of Object.entries(s)) console.log(k.padEnd(20), String(c.fired).padStart(7), pc(c.agree, c.fired).padStart(8), String(c.labelled).padStart(9), pc(c.found, c.labelled).padStart(8));
