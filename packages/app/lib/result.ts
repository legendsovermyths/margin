import type { Game } from '@margin/core/types';

/** How the game ended, as words after "won" or "drew": "by checkmate", "on time"; empty when the PGN doesn't say. */
export function endedBy(termination: string | undefined): string {
  const t = (termination ?? '').toLowerCase();
  if (!t || t === 'normal' || t === 'unterminated') return '';
  if (t.includes('time')) return 'on time';
  if (t.includes('abandon')) return 'by abandonment';
  if (t.includes('50-move') || t.includes('50 move')) return 'by the 50-move rule';
  const by = /(?:won|drawn) by ([a-z -]+)$/.exec(t);
  return by ? `by ${by[1]!.trim()}` : '';
}

/**
 * The summary's headline: "You lost to IndigoEquipment" when the library
 * owner played (how it ended goes on the line below, `resultDetail`), and
 * "IndigoEquipment won by checkmate" otherwise.
 */
export function resultHeadline(game: Pick<Game, 'result' | 'termination' | 'white' | 'black' | 'myColor'>): string {
  const how = endedBy(game.termination);
  const tail = how ? ` ${how}` : '';
  const { white, black, result, myColor } = game;
  if (result === '*') return `${white.name} against ${black.name}`;
  if (myColor) {
    const opp = (myColor === 'w' ? black : white).name;
    if (result === '1/2-1/2') return `You drew with ${opp}`;
    return (result === '1-0') === (myColor === 'w') ? `You beat ${opp}` : `You lost to ${opp}`;
  }
  if (result === '1/2-1/2') return `${white.name} and ${black.name} drew${tail}`;
  const [winner, loser] = result === '1-0' ? [white, black] : [black, white];
  return how ? `${winner.name} won${tail}` : `${winner.name} beat ${loser.name}`;
}

/** Under a "You …" headline: how and when the game ended, "By checkmate in 14 moves". Empty when the headline already says it. */
export function resultDetail(game: Pick<Game, 'result' | 'termination' | 'myColor'>, lastMoveNumber: number | undefined): string {
  if (!game.myColor || game.result === '*') return '';
  const how = endedBy(game.termination);
  const when = lastMoveNumber ? `in ${lastMoveNumber} ${lastMoveNumber === 1 ? 'move' : 'moves'}` : '';
  const text = [how, when].filter(Boolean).join(' ');
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}
