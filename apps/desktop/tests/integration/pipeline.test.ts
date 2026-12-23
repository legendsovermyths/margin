import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EngineEval } from '@margin/core/types';
import { UciProcess } from '../../src/main/engine/process';
import { REVIEW_ENGINE_OPTIONS } from '@margin/core/engine/jobs';
import { buildGame, parsePgnGames } from '@margin/core/chess/pgn';
import { PassRegistry } from '@margin/core/pipeline/registry';
import { runPipeline } from '@margin/core/pipeline/runner';
import {
  corePasses,
  type AccuracyOutput,
  type ClassifyOutput,
  type ExplainOutput,
  type KeyMomentsOutput,
  type MaterialOutput,
  type OpeningOutput,
  type PhaseOutput,
  type TimeOutput,
} from '@margin/core/pipeline/passes';
import type { AnnotationStore, PassServices, StoredPassOutput } from '@margin/core/pipeline/types';
import { terminalEval } from '@margin/core/uci/terminal';
import { validateExplanation } from '@margin/core/explain/validate';
import { explainTexts } from '@margin/core/explain/bubble';

const BIN = process.env.STOCKFISH_PATH ?? '/opt/homebrew/bin/stockfish';
const hasEngine = existsSync(BIN);

describe.skipIf(!hasEngine)('full pipeline with Stockfish', () => {
  // Mirrors the app's EngineService: single-threaded workers, hash cleared per position.
  const pool = Array.from({ length: 6 }, () => new UciProcess(BIN));
  const proc = pool[0]!;
  const meta = () => ({ engine: 'stockfish', version: proc.id.version });
  const searchOn = async (w: UciProcess, fen: string, nodes: number, only?: string[]) => {
    await w.newGame();
    return w.search(fen, { nodes }, 3, meta(), undefined, { only });
  };
  beforeAll(async () => {
    for (const w of pool) {
      await w.start();
      await w.setOptions({ ...REVIEW_ENGINE_OPTIONS, MultiPV: 3 });
    }
  });
  afterAll(() => pool.forEach((w) => w.quit()));

  it('evaluations are reproducible', async () => {
    const fen = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
    const a = await searchOn(pool[1]!, fen, 120_000);
    await searchOn(pool[1]!, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 50_000);
    const b = await searchOn(pool[2]!, fen, 120_000);
    expect(b.lines).toEqual(a.lines);
    expect(a.lines[0]).toMatchObject({ mateWhite: 1, pvUci: ['h5f7'] });
  });

  it('mate in one is reported as mate', async () => {
    const ev = await searchOn(proc, '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 50_000);
    expect(ev.lines[0]).toMatchObject({ mateWhite: 1, pvUci: ['a1a8'] });
    expect(ev.lines.length).toBe(3);
  });

  const review = async (file: string | { pgn: string }, nodes: number, ratingAware: boolean) => {
    const fixture = typeof file === 'string' ? JSON.parse(readFileSync(resolve(__dirname, '../../../../packages/core/fixtures', file), 'utf8')) : file;
    const [parsed] = parsePgnGames(fixture.pgn);
    const { game, plies } = buildGame(parsed!, { source: 'chesscom', pgn: fixture.pgn });
    const store = new Map<string, StoredPassOutput>();
    const annotations: AnnotationStore = {
      load: async (g, p) => store.get(`${g}/${p}`),
      save: async (g, p, _v, stamp, data) => void store.set(`${g}/${p}`, { stamp, data }),
    };
    const services: PassServices = {
      settings: { preset: 'fast', quick: { nodes: Math.round(nodes / 10) }, limits: { nodes }, duel: { nodes }, multipv: 3, level: ratingAware ? 'auto' : 'strict' },
      probeTablebase: async () => null,
      async evaluate(positions, onEach, _signal, o) {
        const out: EngineEval[] = new Array(positions.length);
        let next = 0;
        await Promise.all(
          pool.map(async (w) => {
            for (let i = next++; i < positions.length; i = next++) {
              const fen = positions[i]!.fen;
              const ev = terminalEval(fen) ?? (await searchOn(w, fen, o?.limits?.nodes ?? nodes, positions[i]!.only));
              out[i] = ev;
              onEach?.(i, ev);
            }
          }),
        );
        return out;
      },
    };
    const registry = new PassRegistry().register(...corePasses);
    const t0 = Date.now();
    const res = await runPipeline(registry, annotations, game, plies, services);
    return { fixture, game, plies, res, registry, annotations, services, ms: Date.now() - t0 };
  };

  it('analyses a real chess.com game end to end', async () => {
    const { fixture, plies, res, registry, annotations, game, services, ms } = await review('chesscom-game.json', 150_000, false);
    const acc = res.outputs.accuracy as AccuracyOutput;
    const cls = res.outputs.classify as ClassifyOutput;
    const ex = res.outputs.explain as ExplainOutput;
    const km = res.outputs.keyMoments as KeyMomentsOutput;
    console.log(
      `plies=${plies.length} time=${ms}ms accuracy w=${acc.white?.toFixed(1)} b=${acc.black?.toFixed(1)} (chess.com: ${fixture.accuracies.white}/${fixture.accuracies.black})`,
    );
    console.log('counts', JSON.stringify(acc.counts));
    console.log('moments', km.moments.map((m) => `${m.ply}:${m.kind}`).join(' '));
    for (const [i, t] of explainTexts(ex.facts).entries()) if (cls.moves[i]!.cls !== 'book') console.log(`${plies[i]!.moveNumber}${plies[i]!.color === 'w' ? '.' : '...'} ${t}`);
    expect(acc.white).toBeGreaterThan(0);
    expect(acc.black).toBeGreaterThan(0);
    expect(cls.moves).toHaveLength(plies.length);
    // Every generated explanation must pass the same validator used for LLM output.
    explainTexts(ex.facts).forEach((t, i) => expect(validateExplanation(t, ex.facts[i]!), `${i}: ${t}`).toEqual({ ok: true }));
    // Second run is fully cached.
    const again = await runPipeline(registry, annotations, game, plies, services);
    expect(again.ran).toEqual([]);
  }, 300_000);

  // Regression: a 400–500 rated game whose review exposed four bugs
  // (checkmate scored as +10, missed mates in one called Excellent, a pawn
  // "sacrifice" at +7 called Brilliant, and Miss hiding a losing Blunder).
  it('grades mates, sacrifices and misses correctly in a low-rated game', async () => {
    const { plies, res } = await review('chesscom-lowrated.json', 1_000_000, true);
    const cls = res.outputs.classify as ClassifyOutput;
    const ex = res.outputs.explain as ExplainOutput;
    const at = (n: number, c: 'w' | 'b') => {
      const i = plies.findIndex((p) => p.moveNumber === n && p.color === c);
      return { san: plies[i]!.san, cls: cls.moves[i]!.cls, text: explainTexts(ex.facts)[i]! };
    };
    const acc = res.outputs.accuracy as AccuracyOutput;
    console.log(`accuracy w=${acc.white?.toFixed(1)} b=${acc.black?.toFixed(1)} counts`, JSON.stringify(acc.counts));
    if (process.env.MARGIN_VERBOSE) plies.forEach((p, i) => console.log(`${p.moveNumber}${p.color === 'w' ? '.' : '...'} ${p.san} [${cls.moves[i]!.cls}] ${explainTexts(ex.facts)[i]}`));
    const last = plies.length - 1;
    expect(plies[last]!.san).toBe('g8=Q#');
    expect(cls.moves[last]!.cls).toBe('best');
    expect(cls.moves[last]!.afterWin).toBe(100);
    for (const n of [44, 49, 50]) {
      const m = at(n, 'w');
      expect(m.cls, `${n}. ${m.san}`).toBe('miss');
      expect(m.text).toMatch(/misses mate in 1|was mate in 1/);
    }
    expect(at(14, 'w').cls).not.toBe('brilliant');
    expect(at(16, 'w').cls).toBe('blunder');
    expect(at(16, 'b').cls).toBe('blunder');
    // A bishop left on h5 when the engine values it at under two pawns (chess.com doesn't flag it)…
    expect(at(19, 'b')).toMatchObject({ san: 'Bh5' });
    expect(['inaccuracy', 'mistake', 'blunder']).not.toContain(at(19, 'b').cls);
    // …and one it values at nearly five (chess.com: Mistake).
    expect(at(36, 'b')).toMatchObject({ san: 'Bh5', cls: 'mistake' });
    explainTexts(ex.facts).forEach((t, i) => expect(validateExplanation(t, ex.facts[i]!), `${i}: ${t}`).toEqual({ ok: true }));
  }, 600_000);

  // Regression: a trade described as losing a piece, and walking into mate in
  // one from a lost (not mated) position graded as an Inaccuracy.
  it('describes trades and allowed mates correctly in a second low-rated game', async () => {
    const { plies, res } = await review('chesscom-lowrated-2.json', 1_000_000, true);
    const cls = res.outputs.classify as ClassifyOutput;
    const ex = res.outputs.explain as ExplainOutput;
    const at = (n: number, c: 'w' | 'b') => {
      const i = plies.findIndex((p) => p.moveNumber === n && p.color === c);
      return { san: plies[i]!.san, cls: cls.moves[i]!.cls, text: explainTexts(ex.facts)[i]! };
    };
    if (process.env.MARGIN_VERBOSE) plies.forEach((p, i) => console.log(`${p.moveNumber}${p.color === 'w' ? '.' : '...'} ${p.san} [${cls.moves[i]!.cls}] ${explainTexts(ex.facts)[i]}`));
    expect(at(15, 'b').san).toBe('Nxe2+');
    expect(at(15, 'b').text).not.toMatch(/win the knight/);
    expect(at(18, 'b').cls).toBe('blunder');
    expect(at(18, 'b').text).toContain('allows mate in 1');
    for (const n of [19, 20, 21, 22]) expect(at(n, 'w').cls, `${n}. ${at(n, 'w').san}`).toBe('miss');
    expect(cls.moves[plies.length - 1]!.cls).toBe('best');
    explainTexts(ex.facts).forEach((t, i) => expect(validateExplanation(t, ex.facts[i]!), `${i}: ${t}`).toEqual({ ok: true }));
  }, 900_000);

  // Regression: a missed free queen explained without the queen, slower-mate
  // text that read as equal, and a capture-then-lose described one-sidedly.
  it('explains missed pieces, captures and slower mates in a third low-rated game', async () => {
    const { plies, res } = await review('chesscom-lowrated-3.json', 1_000_000, true);
    const cls = res.outputs.classify as ClassifyOutput;
    const ex = res.outputs.explain as ExplainOutput;
    const at = (n: number, c: 'w' | 'b') => {
      const i = plies.findIndex((p) => p.moveNumber === n && p.color === c);
      return { san: plies[i]!.san, cls: cls.moves[i]!.cls, text: explainTexts(ex.facts)[i]! };
    };
    if (process.env.MARGIN_VERBOSE) plies.forEach((p, i) => console.log(`${p.moveNumber}${p.color === 'w' ? '.' : '...'} ${p.san} [${cls.moves[i]!.cls}] ${explainTexts(ex.facts)[i]}`));
    expect(at(4, 'b').text).toContain('Black takes the bishop, but Qxc1 takes back, and a queen is worth more than a bishop.');
    expect(at(14, 'b').san).toBe('Rf8');
    expect(at(14, 'b').text).toMatch(/Nxe5.*queen/);
    expect(at(31, 'w').text).toMatch(/^Re1\+ is excellent\. \S+ was mate in 5; this still mates, but in 6\.$/);
    expect(at(30, 'w').cls).toBe('miss');
    explainTexts(ex.facts).forEach((t, i) => expect(validateExplanation(t, ex.facts[i]!), `${i}: ${t}`).toEqual({ ok: true }));
  }, 900_000);

  // Regression: pieces left to be taken in a lost position read as Excellent or Good,
  // because win% hardly moves there; and a piece lost either way read as "almost best".
  it('grades giving away material in a lost position', async () => {
    const { plies, res } = await review('chesscom-lowrated-5.json', 1_000_000, true);
    const cls = res.outputs.classify as ClassifyOutput;
    const ex = res.outputs.explain as ExplainOutput;
    const at = (n: number, c: 'w' | 'b') => {
      const i = plies.findIndex((p) => p.moveNumber === n && p.color === c);
      return { san: plies[i]!.san, cls: cls.moves[i]!.cls, text: explainTexts(ex.facts)[i]!, facts: ex.facts[i]! };
    };
    if (process.env.MARGIN_VERBOSE) plies.forEach((p, i) => console.log(`${p.moveNumber}${p.color === 'w' ? '.' : '...'} ${p.san} [${cls.moves[i]!.cls}] ${explainTexts(ex.facts)[i]}`));
    expect(at(15, 'w')).toMatchObject({ san: 'Rd1', cls: 'mistake' });
    expect(at(15, 'w').text).toMatch(/Be6 attacked the bishop on c4, and Rd1 doesn't deal with it: Bxc4 wins it\./);
    expect(at(19, 'w')).toMatchObject({ san: 'Qg4', cls: 'blunder' });
    expect(at(19, 'w').text).toMatch(/This puts the queen on g4, where Nxg4 wins it for the knight\./);
    expect(at(6, 'w').san).toBe('Bc4');
    expect(['excellent', 'good']).toContain(at(6, 'w').cls);
    expect(at(6, 'w').facts.lostEitherWay).toBe(true);
    expect(at(6, 'w').text).toMatch(/knight on f3, but material was going to be lost either way/);
    explainTexts(ex.facts).forEach((t, i) => expect(validateExplanation(t, ex.facts[i]!), `${i}: ${t}`).toEqual({ ok: true }));
  }, 900_000);

  // The coach bubble on every move of every fixture, in every voice, passes the checker;
  // and the game from the chess.com screenshots reads the same way chess.com's coach did.
  it('writes a checked coach bubble for every move', async () => {
    const { composeBubble } = await import('@margin/core/explain/bubble');
    const { validateBubble } = await import('@margin/core/explain/validate');
    const games: [string, 'w' | 'b' | undefined][] = [
      ['chesscom-lowrated-4.json', 'b'],
      ['chesscom-lowrated.json', 'w'],
      ['chesscom-lowrated-2.json', 'b'],
      ['chesscom-lowrated-3.json', 'b'],
      ['chesscom-lowrated-5.json', 'w'],
      ['chesscom-game.json', undefined],
    ];
    for (const [file, me] of games) {
      const { plies, res } = await review(file, file === 'chesscom-game.json' ? 150_000 : 1_000_000, true);
      const ex = res.outputs.explain as ExplainOutput;
      const persp = (c: 'w' | 'b') => (!me ? 'neutral' : c === me ? 'you' : 'opponent') as 'you' | 'opponent' | 'neutral';
      for (const [k, f] of ex.facts.entries()) {
        for (const persona of ['warm', 'wit', 'strict', 'commentator'] as const) {
          const b = composeBubble(f, { perspective: persp(plies[k]!.color), persona });
          expect(validateBubble(b.sentence, f, persp(plies[k]!.color)), `${file} ${k} ${persona}: ${b.sentence}`).toEqual({ ok: true });
        }
      }
      if (file !== 'chesscom-lowrated-4.json') continue;
      const at = (n: number, c: 'w' | 'b') => {
        const k = plies.findIndex((p) => p.moveNumber === n && p.color === c);
        const f = ex.facts[k]!;
        return { f, b: composeBubble(f, { perspective: persp(c), persona: 'warm' }) };
      };
      if (process.env.MARGIN_VERBOSE) plies.forEach((p, k) => console.log(`${p.moveNumber}${p.color === 'w' ? '.' : '...'}`, composeBubble(ex.facts[k]!, { perspective: persp(p.color), persona: 'warm' })));
      const bd6 = at(3, 'b');
      expect(bd6.f.ideas?.map((x) => x.kind)).toEqual(expect.arrayContaining(['develops', 'blocks-centre-pawn']));
      expect(bd6.b.sentence).toMatch(/d-pawn/);
      expect(at(5, 'b').b.sentence).toMatch(/castl|king/i);
      expect(at(6, 'w').b.sentence).toMatch(/^Your opponent .*bishop/);
    }
  }, 1_800_000);

  // Twelve recent rapid games: every error says why, every sentence in every voice passes the
  // checker, and the explanations that motivated each kind of reason read exactly like this.
  it('explains why every error in twelve real games went wrong', async () => {
    const { composeBubble } = await import('@margin/core/explain/bubble');
    const { validateBubble } = await import('@margin/core/explain/validate');
    const games = JSON.parse(readFileSync(resolve(__dirname, '../../../../packages/core/fixtures/chesscom-recent-12.json'), 'utf8')) as { url: string; me: 'w' | 'b'; pgn: string }[];
    const said = new Map<string, string>();
    for (const g of games) {
      const { plies, res } = await review({ pgn: g.pgn }, 1_000_000, true);
      const ex = res.outputs.explain as ExplainOutput;
      for (const [k, f] of ex.facts.entries()) {
        const p = plies[k]!;
        const persp = p.color === g.me ? 'you' : 'opponent';
        for (const persona of ['warm', 'wit', 'strict', 'commentator'] as const) {
          for (const side of [persp, 'neutral'] as const) {
            const b = composeBubble(f, { perspective: side, persona });
            expect(validateBubble(b.sentence, f, side), `${g.url} ${k} ${persona}/${side}: ${b.sentence}`).toEqual({ ok: true });
            expect(b.sentence).not.toMatch(/evaluation goes from/);
          }
        }
        said.set(`${g.url.slice(-4)} ${p.moveNumber}${p.color === 'w' ? '.' : '...'}${p.san}`, composeBubble(f, { perspective: persp }).sentence);
      }
    }
    if (process.env.MARGIN_VERBOSE) for (const [k, v] of said) console.log(k, '::', v);
    expect.soft(said.get('4712 15...a5')).toBe("Qf3 attacked the pawn on d5, and a5 doesn't deal with it: Qxd5+ wins it with check. Better was c6, which protects it.");
    expect.soft(said.get('8398 6.d3')).toBe('Moving the d-pawn opens the diagonal to their king, and Bb4 pins the queen to it. Better was Bd5.');
    // One line wins the pawn straight back, so what it cost is only said when the searches agree.
    expect.soft(said.get('1774 33.Kd4')).toContain('Be4');
    expect.soft(said.get('0742 22.d3')).toBe('After Bf3, the threat is mate, starting with Rh5. Better was f4, which attacks the rook on e5.');
    expect.soft(said.get('3274 27.Kc3')).toBe('This misses Ke3, which attacks the rook on f2, and nothing defends it.');
    expect.soft(said.get('3274 32...Rf3')).toBe('This takes a defender away from the rook on c2, and Kxc2 wins it. Better was Rcd2, which moves the rook to safety.');
    expect.soft(said.get('3674 4.g4')).toBe('Ne2 was better: it develops the knight and clears the way to castle kingside.');
    expect.soft(said.get('6978 5.Bd3')).toMatch(/^This (?:lets dxe4 win the pawn on e4|allows dxe4, which forks the bishop and the knight)\. Better was exd5, which /);
    expect.soft(said.get('8244 8...b5')).toBe('This puts the pawn on b5, where Bxb5 wins it. Better was Nxd4, which trades knights.');
  }, 1_800_000);

  // Live: the coach on real games with the real model. Needs VERTEX_AI_SERVICE_ACCOUNT.
  it.runIf(!!process.env.VERTEX_AI_SERVICE_ACCOUNT)('coach writes validated stories on real games', async () => {
    const { coach } = await import('../../src/main/llm/coach');
    const { buildCoachFacts } = await import('@margin/core/coach');
    const { phaseOf } = await import('@margin/core/phase/divider');
    const personas = (process.env.MARGIN_PERSONAS ?? 'warm').split(',');
    let storiesFromCoach = 0;
    let total = 0;
    for (const file of (process.env.MARGIN_COACH_GAMES ?? 'chesscom-lowrated.json,chesscom-lowrated-2.json,chesscom-lowrated-3.json').split(',')) {
      const { game, plies, res } = await review(file, 300_000, true);
      const o = res.outputs as unknown as {
        engine: { evals: EngineEval[] };
        classify: ClassifyOutput;
        explain: ExplainOutput;
        keyMoments: KeyMomentsOutput;
        accuracy: AccuracyOutput;
        opening: OpeningOutput;
        phase: PhaseOutput;
        time: TimeOutput;
        material: MaterialOutput;
      };
      const facts = buildCoachFacts({
        game: { ...game, myColor: game.black.name === 'anibitte' ? 'b' : 'w' },
        plies,
        evals: o.engine.evals,
        classes: o.classify.moves,
        facts: o.explain.facts,
        texts: explainTexts(o.explain.facts),
        moments: o.keyMoments.moments,
        accuracy: { white: o.accuracy.white, black: o.accuracy.black },
        opening: o.opening.opening ? { name: o.opening.opening.name, lastBookPly: o.opening.lastBookPly } : undefined,
        phases: plies.map((_, i) => phaseOf(i, o.phase)),
        time: o.time,
        material: o.material,
      });
      for (const persona of personas) {
        const settings = {
          get: () => ({ coachPersona: persona, llm: { enabled: true, provider: 'vertex', model: process.env.MARGIN_LLM_MODEL ?? 'gemini-4-hydrogen', hasKey: true } }),
          getApiKey: () => process.env.VERTEX_AI_SERVICE_ACCOUNT,
        } as unknown as Parameters<typeof coach>[1];
        const r = await coach({ facts: facts as unknown as Record<string, unknown> }, settings);
        expect(r.status, JSON.stringify(r)).toBe('ok');
        if (r.status !== 'ok') continue;
        total++;
        if (r.storySource === 'coach') storiesFromCoach++;
        console.log(`\n=== ${file} · ${persona} · story from ${r.storySource} · ${r.rejected} rejected · principles ${facts.principles.map((p) => `${p.side}:${p.id}`).join(',')}`);
        console.log(r.story.map((x) => x.text).join(' '));
        for (const m of facts.moments) console.log(`  ${m.label} [${m.classWord}] ${r.moments[m.ply]?.text ?? '(no comment)'}${r.moments[m.ply]?.principle ? ` <${r.moments[m.ply]!.principle}>` : ''}`);
      }
    }
    console.log(`coach stories accepted: ${storiesFromCoach}/${total}`);
  }, 1_800_000);

  // Live: the coach rewords every move's bubble. Needs VERTEX_AI_SERVICE_ACCOUNT.
  it.runIf(!!process.env.VERTEX_AI_SERVICE_ACCOUNT)('coach rewords every bubble, each one checked', async () => {
    const { coachBubbles } = await import('../../src/main/llm/coach');
    const { composeBubble } = await import('@margin/core/explain/bubble');
    const { plies, res } = await review('chesscom-lowrated-4.json', 300_000, true);
    const ex = res.outputs.explain as ExplainOutput;
    for (const persona of (process.env.MARGIN_PERSONAS ?? 'warm').split(',')) {
      const persp = (c: 'w' | 'b') => (c === 'b' ? 'you' : 'opponent') as 'you' | 'opponent';
      const items = ex.facts.map((f, k) => ({
        ply: k,
        perspective: persp(plies[k]!.color),
        sentence: composeBubble(f, { perspective: persp(plies[k]!.color), persona: persona as 'warm' }).sentence,
        facts: f as unknown as Record<string, unknown>,
      }));
      const settings = {
        get: () => ({ coachPersona: persona, llm: { enabled: true, provider: 'vertex', model: process.env.MARGIN_LLM_MODEL ?? 'gemini-4-hydrogen', hasKey: true } }),
        getApiKey: () => process.env.VERTEX_AI_SERVICE_ACCOUNT,
      } as unknown as Parameters<typeof coachBubbles>[1];
      const r = await coachBubbles({ items }, settings);
      expect(r.status, JSON.stringify(r)).toBe('ok');
      if (r.status !== 'ok') continue;
      console.log(`\n=== ${persona}: ${Object.keys(r.bubbles).length}/${items.length} accepted, ${r.rejected} rejected`);
      for (const it of items.slice(0, 24)) console.log(`${plies[it.ply]!.moveNumber}${plies[it.ply]!.color === 'w' ? '.' : '...'}${plies[it.ply]!.san}  template: ${it.sentence}\n        coach: ${r.bubbles[it.ply] ?? '(kept template)'}`);
      expect(Object.keys(r.bubbles).length).toBeGreaterThan(items.length / 2);
    }
  }, 900_000);

  it.runIf(!!process.env.MARGIN_GAME)('ad-hoc review', async () => {
    const { plies, res } = await review(process.env.MARGIN_GAME!, 1_000_000, true);
    const cls = res.outputs.classify as ClassifyOutput;
    const ex = res.outputs.explain as ExplainOutput;
    const acc = res.outputs.accuracy as AccuracyOutput;
    console.log(`accuracy w=${acc.white?.toFixed(1)} b=${acc.black?.toFixed(1)} counts`, JSON.stringify(acc.counts));
    plies.forEach((p, i) => console.log(`${p.moveNumber}${p.color === 'w' ? '.' : '...'} ${p.san} [${cls.moves[i]!.cls}] ${explainTexts(ex.facts)[i]}`));
  }, 900_000);
});
