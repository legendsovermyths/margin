import type { CoachFacts, CoachMoment } from './facts';
import type { StorySentence } from './validate';

const article = (w: string) => (/^[aeiou]/i.test(w) ? 'an' : 'a');

const IMPORTANCE: Record<CoachMoment['kind'], number> = {
  blunder: 6,
  'missed-win': 5,
  'turning-point': 4,
  mistake: 3,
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
  const arc = arcSentence(f);
  if (arc) out.push({ ref: 'arc', text: arc });
  const top = [...f.moments]
    .filter((m) => m.kind !== 'critical' && m.kind !== 'only-move')
    .sort((a, b) => IMPORTANCE[b.kind] - IMPORTANCE[a.kind])
    .slice(0, 3)
    .sort((a, b) => a.ply - b.ply);
  for (const m of top) {
    const w = m.classWord.toLowerCase();
    out.push({
      ref: `moment:${m.ply}`,
      text: momentSentence(m, w),
    });
  }
  const ending = f.termination ? `${f.termination.replace(/\.$/, '')}.` : f.winner ? `${f.winner === 'White' ? f.white.name : f.black.name} won.` : 'The game was drawn.';
  out.push({ ref: 'result', text: ending });
  return out;
}

const PHASE_NAME = { opening: 'opening', middlegame: 'middlegame', endgame: 'endgame' } as const;

/** "The opening was level, then the middlegame went Black's way. The lead changed hands 3 times." */
function arcSentence(f: CoachFacts): string | undefined {
  const parts = (Object.entries(f.arc.phases) as [keyof typeof PHASE_NAME, CoachFacts['arc']['phases'][keyof typeof PHASE_NAME]][]).map(([ph, v]) =>
    v === 'level' ? `the ${PHASE_NAME[ph]} was level` : `the ${PHASE_NAME[ph]} went ${v}'s way`,
  );
  const lines: string[] = [];
  if (parts.length > 1) lines.push(`${parts.slice(0, -1).join(', ')}, then ${parts[parts.length - 1]}.`);
  if (f.arc.leadChanges >= 2) lines.push(`The lead changed hands ${f.arc.leadChanges} times.`);
  if (f.arc.comeback) lines.push(`${f.arc.comeback === 'White' ? f.white.name : f.black.name} fought back to win.`);
  if (!lines.length) return undefined;
  return lines
    .slice(0, 2)
    .map((l) => l.charAt(0).toUpperCase() + l.slice(1))
    .join(' ');
}

function momentSentence(m: CoachMoment, w: string): string {
  const swing = `${m.evalBefore} to ${m.evalAfter}`;
  switch (m.kind) {
    case 'blunder':
    case 'mistake':
      return `Then ${m.player} went wrong with ${m.label}, ${article(w)} ${w} that took the evaluation from ${swing}.`;
    case 'missed-win':
      return `${m.player} had a chance at ${m.label} but let it go, ${article(w)} ${w} (${swing}).`;
    case 'turning-point':
      return `${m.label} turned the game, ${article(w)} ${w} from ${m.player} (${swing}).`;
    case 'brilliant':
      return `${m.player} found ${m.label}, ${article(w)} ${w} move (${m.evalAfter}).`;
    default:
      return `${m.player} played ${m.label}, ${article(w)} ${w}, and the evaluation went from ${swing}.`;
  }
}
