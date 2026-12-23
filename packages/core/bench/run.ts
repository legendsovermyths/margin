/**
 * Scores the review. See README.md.
 *   npm run bench                 every section on the tuning games
 *   npm run bench -- --heldout    the grades and claims on the held-out games instead
 *   npm run bench -- --fresh      the same on a second set of unseen games
 *   npm run bench -- --only=claims,repetition
 *   npm run bench -- --failures   list what went wrong
 *   npm run bench -- --preset=fast    another depth (default: balanced)
 *   npm run bench -- --single     as it was before doubtful moves were searched twice: one look at 1M
 *   npm run bench -- --save=name  write the numbers to bench/results/name.json
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pointsLost } from '../classify/agreement';
import { isError, type Classification } from '../classify/classify';
import { gradeGame } from '../classify/judge';
import { sanOfUci } from '../chess/position';
import { composeBubble, explainText } from '../explain/bubble';
import { validateExplanation } from '../explain/validate';
import type { EngineEval, MoveClass, TablebaseCategory } from '../types';
import { findThreat } from '../explain/threat';
import { passTurn } from '../pipeline/passes/threatcheck';
import { lineMaterial } from '../chess/line';
import { terminalEval } from '../uci/terminal';
import { auditClaims } from './claims';
import { auditPanel } from './panel';
import { games, hasData, readData, unpackRef, type GameSet, type RefEntry } from './data';
import { BenchEngine, HERE, fenSearch, positionSearch, type Search } from './engine';
import { engineEvaluate, ratio, review, type Evaluate, type Reviewed } from './review';

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(`--${n}`);
const value = (n: string) => args.find((a) => a.startsWith(`--${n}=`))?.split('=')[1];
const only = value('only')?.split(',');
const wants = (s: string) => !only || only.includes(s);
const set: GameSet = flag('fresh') ? 'fresh' : flag('heldout') ? 'heldout' : 'tuning';
const engine = new BenchEngine();
const results: Record<string, unknown> = {};
const failures: string[] = [];

const section = (title: string) => console.log(`\n${title}`);
const row = (name: string, text: string | number) => console.log(`  ${name.padEnd(52)} ${text}`);
const GOOD = new Set<MoveClass>(['brilliant', 'great', 'best', 'excellent', 'good']);
const moveName = (r: Reviewed, i: number) => `${r.plies[i]!.moveNumber}${r.plies[i]!.color === 'w' ? '.' : '...'}${r.plies[i]!.san}`;

async function reviewAll(which: GameSet): Promise<Reviewed[]> {
  const out: Reviewed[] = [];
  for (const g of games(which)) out.push(await review(g, engineEvaluate(engine)));
  return out;
}

function referenceFor(which: GameSet): (fen: string) => EngineEval {
  const ref = readData<Record<string, RefEntry>>(`reference-${which}`);
  return (fen) => {
    const e = ref[fen];
    if (!e) throw new Error(`No reference for ${fen}`);
    return unpackRef(e);
  };
}

// ---- Accuracy and phases against Lichess's own numbers ----

interface LichessGame {
  id: string;
  moves: string;
  evals: (number | string)[];
  white: [number, Record<string, number> | null];
  black: [number, Record<string, number> | null];
  division: { middle?: number; end?: number } | null;
}

async function accuracy() {
  const set = readData<LichessGame[]>('lichess-accuracy');
  const off: number[] = [];
  const phaseOff: number[] = [];
  let middle = 0;
  let end = 0;
  for (const g of set) {
    // Lichess has no evaluation after the last move of some drawn games.
    const san = g.moves.split(' ').slice(0, g.evals.length);
    const pgn = `[White "a"]\n[Black "b"]\n\n${san.map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${m}` : m)).join(' ')} *`;
    const evaluate: Evaluate = async (ps, _onEach, _signal, opts) =>
      ps.map((p, k) => {
        // Lichess's evaluations stand in for every look at a position; there are none for a duel.
        if (opts?.extra) return { engine: 'stockfish', version: '19', limits: {}, multipv: 1, depth: 0, lines: [] };
        const i = opts?.at?.[k] ?? k;
        const t = terminalEval(p.fen);
        if (t) return t;
        // The export has no evaluation of the starting position; Lichess's own fallback is +0.15.
        const e = i === 0 ? 15 : g.evals[i - 1]!;
        const line = typeof e === 'string' ? { mateWhite: Number(e.slice(1)) } : { cpWhite: e };
        return { engine: 'stockfish', version: '19', limits: {}, multipv: 1, depth: 20, lines: [{ rank: 1, ...line, pvUci: [] }] };
      });
    const r = await review({ id: g.id, band: '', pgn }, evaluate, { targets: ['accuracy'] });
    for (const [side, theirs] of [['w', g.white], ['b', g.black]] as const) {
      const ours = side === 'w' ? r.accuracy.white : r.accuracy.black;
      if (ours === undefined) continue;
      off.push(ours - theirs[0]);
      if (Math.abs(ours - theirs[0]) > 0.6) failures.push(`accuracy ${g.id} ${side}: ours ${ours.toFixed(2)}, Lichess ${theirs[0]}`);
      for (const [ph, v] of Object.entries(theirs[1] ?? {})) {
        const o = r.accuracy.byPhase[ph as 'opening']?.[side];
        if (o === undefined) phaseOff.push(Infinity);
        else phaseOff.push(o - v);
        if (o === undefined || Math.abs(o - v) > 0.6) failures.push(`phase accuracy ${g.id} ${side} ${ph}: ours ${o?.toFixed(2)}, Lichess ${v}`);
      }
    }
    if (r.phase.middlegameStart === g.division?.middle) middle++;
    else failures.push(`middlegame ${g.id}: ours ${r.phase.middlegameStart}, Lichess ${g.division?.middle}`);
    if (r.phase.endgameStart === g.division?.end) end++;
  }
  const n = off.length / 2;
  const within = (xs: number[]) => ratio(xs.filter((d) => Math.abs(d) <= 0.6).length, xs.length);
  section(`Accuracy against Lichess (${n} games)`);
  row('Matches to within rounding', within(off));
  row('Mean difference', (off.reduce((a, b) => a + b, 0) / off.length).toFixed(2));
  row('Largest difference', Math.max(...off.map(Math.abs)).toFixed(1));
  row('Accuracy by phase matches', within(phaseOff));
  row('Middlegame starts on the same move', ratio(middle, n));
  row('Endgame starts on the same move', ratio(end, n));
  results.accuracy = { matches: within(off), phases: within(phaseOff), middle: ratio(middle, n), end: ratio(end, n) };
}

// ---- Grades against a deeper search ----

/** What the grades would be if every position had the reference's evaluation: same rules, same rating. */
function referenceGrades(r: Reviewed, deep: (fen: string) => EngineEval): Classification[] {
  return gradeGame({ game: r.game, plies: r.plies, evals: r.fens.map(deep), level: 'auto', inBook: r.opening.inBook });
}

function grades(rs: Reviewed[], ref: (fen: string) => EngineEval) {
  const deep = (fen: string) => terminalEval(fen) ?? ref(fen);
  const c = { moves: 0, flagged: 0, falseErrors: 0, clearlyFalse: 0, real: 0, missed: 0, missedSilently: 0, serious: 0, seriousFalse: 0, close: 0, finer: 0, brilliant: 0, great: 0, miss: 0, positions: 0, megaNodes: 0 };
  for (const r of rs) {
    const truth = referenceGrades(r, deep);
    c.positions += r.fens.length;
    c.megaNodes += r.nodes / 1e6;
    r.moves.forEach((m, i) => {
      if (m.cls === 'brilliant') c.brilliant++;
      if (m.cls === 'great') c.great++;
      if (m.cls === 'miss') c.miss++;
      if (r.opening.inBook[i] || r.plies[i]!.legalMoveCount === 1) return;
      const t = truth[i]!;
      const error = isError(m.cls);
      const lost = pointsLost(t);
      const where = `${r.source.id} ${moveName(r, i)}`;
      c.moves++;
      if (m.closeCall) c.close++;
      if (error) {
        c.flagged++;
        if (!isError(t.cls)) {
          c.falseErrors++;
          if (lost <= 3) c.clearlyFalse++;
          if (m.cls !== 'inaccuracy') c.seriousFalse++;
          failures.push(`grade ${where} ${m.cls} (loses ${pointsLost(m).toFixed(1)}), deeper ${t.cls} (${lost.toFixed(1)})  ${r.plies[i]!.fenBefore}`);
        }
        if (m.cls !== 'inaccuracy') c.serious++;
      }
      if (isError(t.cls) && m.was) c.finer++;
      // An error the player's level lets off is a finer point, on purpose. One the engine side didn't see is missed.
      else if (isError(t.cls)) {
        c.real++;
        if (!error) {
          c.missed++;
          if (!m.closeCall) {
            c.missedSilently++;
            failures.push(`missed ${where} ${m.cls} (loses ${pointsLost(m).toFixed(1)}), deeper ${t.cls} (${lost.toFixed(1)})  ${r.plies[i]!.fenBefore}`);
          }
        }
      }
    });
  }
  section(`Grades against ${set} reference (${rs.length} games, ${c.moves} moves)`);
  row('Called an error, but not in the deeper search', ratio(c.falseErrors, c.flagged));
  row('  of those, clearly fine (3 points or less)', ratio(c.clearlyFalse, c.flagged));
  row('Mistake, Miss or Blunder, but fine in the deeper search', ratio(c.seriousFalse, c.serious));
  row('Real errors not called one', ratio(c.missed, c.real));
  row('  of those, not marked as a close call either', ratio(c.missedSilently, c.real));
  row('Real errors shown as finer points for this level', c.finer);
  row('Close calls', ratio(c.close, c.moves));
  row('Brilliant / Great / Miss', `${c.brilliant} / ${c.great} / ${c.miss}`);
  row('Search per position', `${(c.megaNodes / c.positions).toFixed(2)}M nodes`);
  results.grades = { ...c, megaNodes: Math.round(c.megaNodes) };
}

// ---- Explanations ----

const GENERIC = /where the pieces go|would have taken advantage|engine's plan|engine prefers/;
const ENGINE_SAYS = /engine's top move|engine agrees|engine's first choice|what the engine wanted|as strong as|^Playable, though|holds steady|stays balanced/i;
const TOP_MOVE = /That's the engine's top move|engine agrees with this one|^The engine's first choice|what the engine wanted/;

async function claims(rs: Reviewed[], ref: (fen: string) => EngineEval) {
  const cs = await auditClaims(rs, ref, engine);
  const kinds = [...new Set(cs.map((c) => c.kind))].sort((a, b) => cs.filter((c) => c.kind === b).length - cs.filter((c) => c.kind === a).length);
  section(`Claims in explanations of errors, checked at 4M–8M nodes`);
  const table: Record<string, string> = {};
  for (const k of kinds) {
    const xs = cs.filter((c) => c.kind === k);
    table[k] = ratio(xs.filter((c) => c.holds).length, xs.length);
    row(k, table[k]!);
  }
  const facts = cs.filter((c) => !/threat/.test(c.kind));
  row('All claims (the threat row is a judgement, not counted)', ratio(facts.filter((c) => c.holds).length, facts.length));
  for (const c of cs.filter((x) => !x.holds)) failures.push(`claim [${c.kind}] ${c.game} ${c.move} "${c.text}" (${c.note})  ${c.fen}`);
  results.claims = { ...table, all: ratio(facts.filter((c) => c.holds).length, facts.length) };
}

function wording(rs: Reviewed[], title: string) {
  let flagged = 0;
  let generic = 0;
  let good = 0;
  let says = 0;
  let falseTop = 0;
  let rejected = 0;
  let mine = 0;
  const groups = { work: 0, finer: 0, habit: 0, credit: 0 };
  const cls: Record<string, number> = {};
  const levels = [1200, 1600, 2000, Infinity].map((below) => ({ below, flagged: 0, generic: 0 }));
  for (const r of rs) {
    r.moves.forEach((m, i) => {
      const t = r.text[i]!;
      if (TOP_MOVE.test(t) && !m.isTopMove) {
        falseTop++;
        failures.push(`top move ${r.source.id} ${moveName(r, i)}: "${t}"`);
      }
      const v = validateExplanation(explainText(r.facts[i]!), r.facts[i]!);
      if (!v.ok) {
        rejected++;
        failures.push(`checker ${r.source.id} ${moveName(r, i)}: ${v.reason}: "${explainText(r.facts[i]!)}"`);
      }
      if (r.source.me && r.plies[i]!.color !== r.source.me) return;
      mine++;
      if (m.group) groups[m.group]++;
      cls[m.cls] = (cls[m.cls] ?? 0) + 1;
      if (flag('list')) console.log(`${r.source.id} ${moveName(r, i).padEnd(10)} ${(m.was ? `${m.was}→${m.cls}` : m.cls).padEnd(18)} ${(m.group ?? '').padEnd(7)} peers ${m.peers ? `${Math.round(m.peers.share * 100)}%${m.peers.atLeast ? '+' : ''}` : '–'} lost ${pointsLost(m).toFixed(1)} | ${t} ‖ ${composeBubble(r.facts[i]!, { perspective: r.source.me ? "you" : "neutral" }).note ?? ""}`);
      if (isError(m.cls)) {
        flagged++;
        const rating = (r.plies[i]!.color === 'w' ? r.game.white : r.game.black).rating ?? 0;
        const level = levels.find((l) => rating < l.below)!;
        level.flagged++;
        if (GENERIC.test(t)) {
          generic++;
          level.generic++;
          failures.push(`no concrete reason ${r.source.id} ${moveName(r, i)} (${rating}): "${t}"`);
        }
      } else if (GOOD.has(m.cls)) {
        good++;
        if (ENGINE_SAYS.test(t)) says++;
      }
    });
  }
  section(title);
  row('Moves flagged', `${ratio(flagged, mine)}, ${(flagged / rs.length).toFixed(1)} per game`);
  row('Finer points / habits / credit, per game', [groups.finer, groups.habit, groups.credit].map((n) => (n / rs.length).toFixed(1)).join(' / '));
  row('Grades', Object.entries(cls).map(([k, n]) => `${k} ${n}`).join(', '));
  row('Flagged with no concrete reason', ratio(generic, flagged));
  if (rs.length > 12) row('  rated under 1200 / 1600 / 2000 / above', levels.map((l) => ratio(l.generic, l.flagged)).join(' / '));
  row('Good moves explained only by what the engine thinks', ratio(says, good));
  row("Called the engine's top move when it wasn't", falseTop);
  row('Explanations the word checker rejects', rejected);
  return { flagged: ratio(flagged, mine), groups, cls, generic: ratio(generic, flagged), genericByRating: levels.map((l) => ratio(l.generic, l.flagged)), engineSays: ratio(says, good), falseTop, rejected };
}

// ---- Exact results: repetitions and tablebases ----

async function repetition() {
  const set = readData<{ id: string; w: number; b: number; uci: string[] }[]>('repetition');
  const real = engineEvaluate(engine);
  const by: Partial<Record<MoveClass, number>> = {};
  let fine = 0;
  let silent = 0;
  for (const g of set) {
    let fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const { legalMoveFromUci, positionFromFen, fenOf } = await import('../chess/position');
    const pos = positionFromFen(fen);
    const sans = g.uci.map((u) => {
      const san = sanOfUci(fen, u)!;
      pos.play(legalMoveFromUci(pos, u)!);
      fen = fenOf(pos);
      return san;
    });
    const pgn = `[White "a"]\n[Black "b"]\n[WhiteElo "${g.w}"]\n[BlackElo "${g.b}"]\n[Result "1/2-1/2"]\n\n${sans.map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${m}` : m)).join(' ')} 1/2-1/2`;
    // Only the last move matters here; earlier positions get a placeholder.
    const evaluate: Evaluate = async (ps, onEach, signal, extra) => {
      if (extra) return real(ps, onEach, signal, extra);
      const tail = await real(ps.slice(-3));
      const stub: EngineEval = { engine: 'stockfish', version: '19', limits: {}, multipv: 1, depth: 1, lines: [{ rank: 1, cpWhite: 0, pvUci: [] }] };
      return ps.map((_, i) => tail[i - (ps.length - 3)] ?? stub);
    };
    const r = await review({ id: g.id, band: '', pgn }, evaluate);
    const last = r.moves.length - 1;
    const cls = r.moves[last]!.cls;
    by[cls] = (by[cls] ?? 0) + 1;
    if (!isError(cls)) {
      fine++;
      failures.push(`repetition ${g.id} ${moveName(r, last)}: ${cls}`);
    } else if (!/draw/i.test(r.text[last]!)) {
      silent++;
      failures.push(`repetition ${g.id} ${moveName(r, last)}: "${r.text[last]}"`);
    }
  }
  section(`Winning side repeats into a draw (${set.length} games)`);
  row('Drawing move graded as fine', ratio(fine, set.length));
  row('Flagged, but the explanation never mentions the draw', ratio(silent, set.length));
  row('Grades', JSON.stringify(by));
  results.repetition = { fine, silent, by };
}

const RANK: Partial<Record<TablebaseCategory, number>> = { win: 2, 'cursed-win': 1, draw: 1, 'blessed-loss': 1, loss: 0 };

async function tablebase() {
  const set = readData<{ fen: string; uci: string; fenAfter: string; before: TablebaseCategory; after: TablebaseCategory }[]>('tablebase');
  const cat = new Map(set.flatMap((s) => [[s.fen, s.before], [s.fenAfter, s.after]] as const));
  let keptButError = 0;
  let thrownButFine = 0;
  let kept = 0;
  let thrown = 0;
  for (const s of set) {
    const pgn = `[White "a"]\n[Black "b"]\n[SetUp "1"]\n[FEN "${s.fen}"]\n\n${s.fen.split(' ')[1] === 'w' ? '1.' : '1...'} ${sanOfUci(s.fen, s.uci)} *`;
    const r = await review({ id: s.fen, band: '', pgn }, engineEvaluate(engine), { probe: async (f) => (cat.has(f) ? { category: cat.get(f)! } : null) });
    const m = r.moves[0]!;
    const before = RANK[s.before];
    const after = RANK[s.after];
    if (before === undefined || after === undefined || m.cls === 'forced') continue;
    const mover = 2 - after;
    if (mover < before) {
      thrown++;
      if (!isError(m.cls)) {
        thrownButFine++;
        failures.push(`tablebase threw a result but ${m.cls}: ${sanOfUci(s.fen, s.uci)}  ${s.fen}`);
      }
    } else {
      kept++;
      if (isError(m.cls)) {
        keptButError++;
        failures.push(`tablebase kept the result but ${m.cls}: ${sanOfUci(s.fen, s.uci)} "${r.text[0]}"  ${s.fen}`);
      }
    }
  }
  section(`Endgames with exact results (${kept + thrown} moves)`);
  row('Result unchanged, but graded as an error', ratio(keptButError, kept));
  row('Result thrown away, but graded as fine', ratio(thrownButFine, thrown));
  results.tablebase = { keptButError, kept, thrownButFine, thrown };
}

// ---- "Why is White better?" ----

function panel(rs: Reviewed[]) {
  const by: Record<string, [number, number]> = {};
  let shown = 0;
  for (const r of rs) {
    r.fens.forEach((f, i) => {
      const a = auditPanel(f, r.evals[i]);
      if (a.shown) shown++;
      for (const s of a.statements) {
        const c = (by[s.what] ??= [0, 0]);
        c[0] += s.ok ? 1 : 0;
        c[1]++;
        if (!s.ok) failures.push(`panel, ${s.what}: ${s.text}`);
      }
    });
  }
  section(`"Why is this side better?", checked against the board (${shown} positions)`);
  for (const [k, [ok, n]] of Object.entries(by)) row(k, ratio(ok, n));
  const all = Object.values(by).reduce((s, [ok, n]) => [s[0] + ok, s[1] + n] as [number, number], [0, 0] as [number, number]);
  row('All statements', ratio(...all));
  results.panel = { ok: all[0], of: all[1] };
}

// ---- "What's the threat?" ----

/** Every tenth position, searched as the apps do, then the threatening move on its own at 4M nodes. */
async function threats(rs: Reviewed[]) {
  const fens = [...new Set(rs.flatMap((r) => r.fens))].filter((f, i) => i % 10 === 3 && passTurn(f));
  // Each answer needs up to three searches, one after the other: ask for all positions' next search together.
  let said: { fen: string; t: Awaited<ReturnType<typeof findThreat>> }[] = [];
  for (;;) {
    const missing: Search[] = [];
    said = [];
    for (const f of fens) {
      const t = await findThreat(f, (p, nodes) => {
        const s = positionSearch(p, nodes);
        const e = engine.peek(s);
        if (!e) missing.push(s);
        return e ? Promise.resolve(e) : Promise.reject(new Error('later'));
      }).catch(() => undefined);
      said.push({ fen: passTurn(f)!, t });
    }
    if (!missing.length) break;
    await engine.run(missing, 'threats');
  }
  const unsure = said.filter((s) => /certain/.test(s.t?.text ?? ''));
  const real = said.filter((s) => s.t?.uci && !unsure.includes(s));
  const none = said.filter((s) => s.t && !s.t.uci);
  const deep = await engine.run([...real.map((s) => ({ ...fenSearch(s.fen, 4_000_000, 1), searchmoves: [s.t!.uci!] })), ...none.map((s) => fenSearch(s.fen, 4_000_000, 1))]);
  const holds = (fen: string, l: EngineEval['lines'][number] | undefined, need: number, mate: boolean) => {
    if (!l) return false;
    const mine = fen.split(' ')[1] === 'w' ? 1 : -1;
    if (l.mateWhite !== undefined) return l.mateWhite * mine > 0;
    return !mate && lineMaterial(fen, l.pvUci, 8).net >= need;
  };
  let ok = 0;
  let quiet = 0;
  real.forEach((s, i) => {
    const need = /at least a pawn|wins (a|the) pawn/.test(s.t!.text) ? 1 : 2;
    const h = holds(s.fen, deep[i]!.lines[0], need, /checkmate|mate in/.test(s.t!.text));
    if (h) ok++;
    else failures.push(`threat: "${s.t!.text}"  ${s.fen}`);
  });
  none.forEach((s, i) => {
    if (!holds(s.fen, deep[real.length + i]!.lines[0], 1, false)) quiet++;
    else failures.push(`threat missed: deeper ${deep[real.length + i]!.lines[0]!.pvUci.slice(0, 6).join(' ')}  ${s.fen}`);
  });
  section(`"What's the threat?", checked at 4M nodes (${said.length} positions)`);
  row('A named threat is real', ratio(ok, real.length));
  row('"No threat" is right', ratio(quiet, none.length));
  row('Says it is not sure', ratio(unsure.length, said.length));
  results.threats = { real: ratio(ok, real.length), none: ratio(quiet, none.length) };
}

const t0 = Date.now();
if (wants('accuracy')) await accuracy();
if (wants('repetition')) await repetition();
if (wants('tablebase')) await tablebase();
if (wants('grades') || wants('claims') || wants('wording') || wants('panel') || wants('threats')) {
  const rs = await reviewAll(set);
  const ref = referenceFor(set);
  if (wants('grades')) grades(rs, ref);
  if (wants('claims')) await claims(rs, ref);
  if (wants('wording')) results.wording = wording(rs, `Explanations, ${set} games`);
  if (wants('panel')) panel(rs);
  if (wants('threats')) await threats(rs);
}
if (wants('mine') && set === 'tuning') {
  const rs = await reviewAll('mine');
  results.mine = wording(rs, "Explanations, the owner's 12 games (their moves)");
  if (hasData('reference-mine')) results.mineRefs = true;
}
engine.quit();
console.log(`\n${engine.searched} new searches, ${Math.round((Date.now() - t0) / 1000)}s`);
if (flag('failures')) console.log(`\n${failures.length} failures\n${failures.join('\n')}`);
const save = value('save');
if (save) {
  mkdirSync(resolve(HERE, 'results'), { recursive: true });
  writeFileSync(resolve(HERE, 'results', `${save}.json`), `${JSON.stringify(results, null, 2)}\n`);
}
