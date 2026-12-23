import { explainNotes, explainTexts } from '@margin/core/explain/bubble';
import { annotatedPgn } from '@margin/core/export/annotatedPgn';
import { ENGINE_PRESETS } from '@margin/core/types';
import type { ReviewData } from './useReviewData';

export async function exportAnnotatedPgn(data: ReviewData): Promise<void> {
  const status = await window.margin.engine.status();
  const preset = data.game.analysedWith as keyof typeof ENGINE_PRESETS | undefined;
  const nodes = preset ? ENGINE_PRESETS[preset]?.nodes : undefined;
  const text = annotatedPgn({
    game: data.game,
    plies: data.plies,
    evals: data.evals,
    classes: data.classify?.moves.map((m) => m.cls),
    texts: data.explain ? explainTexts(data.explain.facts, data.opening?.lastBookPly) : undefined,
    notes: data.explain ? explainNotes(data.explain.facts) : undefined,
    annotator: `Margin (${status.name ?? 'Stockfish'}${nodes ? `, ${nodes / 1e6}M nodes per close move` : ''})`,
  });
  const safe = `${data.game.white.name}-${data.game.black.name}`.replace(/[^\w.-]+/g, '_');
  await window.margin.app.saveFile({ defaultName: `${safe}.pgn`, content: text, filters: [{ name: 'PGN', extensions: ['pgn'] }] });
}
