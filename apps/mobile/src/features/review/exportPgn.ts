import { explainNotes, explainTexts } from '@margin/core/explain/bubble';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Share } from 'react-native';
import { annotatedPgn } from '@margin/core/export/annotatedPgn';
import { ENGINE_PRESETS } from '@margin/core/types';
import type { ReviewData } from './useReviewData';

/** The review as annotated PGN (evals, clocks, NAGs, explanations, best lines), written to the cache and shared. */
export async function shareAnnotatedPgn(data: ReviewData): Promise<void> {
  const preset = data.game.analysedWith as keyof typeof ENGINE_PRESETS | undefined;
  const nodes = preset ? ENGINE_PRESETS[preset]?.nodes : undefined;
  const text = annotatedPgn({
    game: data.game,
    plies: data.plies,
    evals: data.evals,
    classes: data.classify?.moves.map((m) => m.cls),
    texts: data.explain ? explainTexts(data.explain.facts, data.opening?.lastBookPly) : undefined,
    notes: data.explain ? explainNotes(data.explain.facts) : undefined,
    annotator: `Margin (Stockfish${nodes ? `, ${nodes / 1e6}M nodes per close move` : ''})`,
  });
  const safe = `${data.game.white.name}-${data.game.black.name}`.replace(/[^\w.-]+/g, '_');
  if (await Sharing.isAvailableAsync()) {
    const file = new File(Paths.cache, `${safe}.pgn`);
    file.create({ overwrite: true });
    await file.write(text);
    await Sharing.shareAsync(file.uri, { dialogTitle: 'Share annotated PGN' });
    return;
  }
  await Share.share({ message: text, title: `${safe}.pgn` });
}
