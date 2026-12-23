/**
 * Compares the ported Stockfish 11 terms with the original program, term by
 * term, on the bench's own games. SF11 is a Stockfish 11 built with its lazy
 * evaluation switched off (LazyThreshold in evaluate.cpp), or it skips terms.
 *   SF11=/path/to/stockfish npx vite-node packages/core/bench/positional.ts
 */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { positionFromFen } from '../chess/position';
import { PAWN, positional, type Score, type Term } from '../positional/sf11';
import { games, load } from './data';

const NAME: Record<string, Term | 'material' | 'imbalance' | 'initiative'> = {
  Material: 'material', Imbalance: 'imbalance', Pawns: 'pawns', Knights: 'knights', Bishops: 'bishops', Rooks: 'rooks', Queens: 'queens',
  Mobility: 'mobility', 'King safety': 'king', Threats: 'threats', Passed: 'passed', Space: 'space', Initiative: 'initiative',
};

const fens = [...new Set((['tuning', 'heldout', 'mine'] as const).flatMap((s) => games(s).flatMap((g) => load(g.pgn).fens)))].filter((f) => positional(positionFromFen(f)));
const child = spawn(process.env.SF11!, [], { stdio: 'pipe' });
const wrong: Record<string, number> = {};
const example: Record<string, string> = {};
let checked = 0;
let skipped = 0;
let at = 0;
let special = true;
let ours = positional(positionFromFen(fens[0]!))!;
const ask = () => child.stdin.write(`position fen ${fens[at]}\neval\nisready\n`);
const cp = (v: number) => (v / PAWN).toFixed(2).replace('-0.00', '0.00');

createInterface({ input: child.stdout }).on('line', (l) => {
  if (l.startsWith('readyok')) {
    if (special) skipped++;
    else checked++;
    if (++at >= fens.length) {
      console.log(`${checked} positions compared (${skipped} have a special endgame evaluation instead)`);
      for (const n of Object.values(NAME)) console.log(`  ${n.padEnd(11)} ${wrong[n] ? `${wrong[n]} differ, e.g. ${example[n]}` : 'identical'}`);
      child.stdin.write('quit\n');
      return;
    }
    special = true;
    ours = positional(positionFromFen(fens[at]!))!;
    ask();
    return;
  }
  const m = /^\s*([A-Z][\w ]+?)\s*\|(.*)\|(.*)\|(.*)$/.exec(l);
  const name = m && NAME[m[1]!];
  if (!m || !name) return;
  const theirs = [m[2]!, m[3]!, m[4]!].map((c) => c.trim().split(/\s+/).map((x) => x.replace('-0.00', '0.00')));
  const show = (s: Score) => [cp(s[0]), cp(s[1])];
  const mine = name === 'material' || name === 'imbalance' || name === 'initiative' ? [undefined, undefined, show(ours[name])] : (() => {
    const t = ours.terms[name];
    return [show(t.white), show(t.black), show([t.white[0] - t.black[0], t.white[1] - t.black[1]])];
  })();
  // The original prints zeros for everything when it has a formula for that exact ending.
  if (name === 'material' && !theirs[2]!.every((v) => v === '0.00')) special = false;
  if (name === 'king' && !theirs[0]!.every((v) => v === '0.00')) special = false;
  if (special && name !== 'material') return;
  if (mine.some((v, i) => v && v.join() !== theirs[i]!.join())) {
    wrong[name] = (wrong[name] ?? 0) + 1;
    example[name] ??= `${fens[at]}: ours ${mine.map((v) => v?.join('/')).join(' ')}, theirs ${theirs.map((v) => v.join('/')).join(' ')}`;
  }
});
ask();
