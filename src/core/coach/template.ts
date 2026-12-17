import type { CoachFacts, CoachMoment } from './facts';
import type { StorySentence } from './validate';

const article = (w: string) => (/^[aeiou]/i.test(w) ? 'an' : 'a');

const IMPORTANCE: Record<CoachMoment['kind'], number> = {
  blunder: 6,
  'missed-win': 5,
  'turning-point': 4,
  brilliant: 3,
  'only-move': 2,
  tablebase: 2,
  critical: 1,
};

/**
 * A plain synopsis built only from facts: the opening, the (up to three)
 * biggest moments in game order, and how it ended. Shown when the coach's
 * own story does not pass validation.
 */
export function templateStory(f: CoachFacts): StorySentence[] {
  const out: StorySentence[] = [];
  if (f.opening) out.push({ ref: 'opening', text: `The game opened with the ${f.opening.name}.` });
  const top = [...f.moments]
    .filter((m) => m.kind !== 'critical' && m.kind !== 'only-move')
    .sort((a, b) => IMPORTANCE[b.kind] - IMPORTANCE[a.kind])
    .slice(0, 3)
    .sort((a, b) => a.ply - b.ply);
  for (const m of top) {
    const w = m.classWord.toLowerCase();
    out.push({
      ref: `moment:${m.ply}`,
      text: `${m.player} played ${m.label}, ${article(w)} ${w}, and the evaluation went from ${m.evalBefore} to ${m.evalAfter}.`,
    });
  }
  const ending = f.termination ? `${f.termination.replace(/\.$/, '')}.` : f.winner ? `${f.winner === 'White' ? f.white.name : f.black.name} won.` : 'The game was drawn.';
  out.push({ ref: 'result', text: ending });
  return out;
}
