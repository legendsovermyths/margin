/**
 * What a game's web address says it is, so the same game brought in two ways
 * (from chess.com by username, and as a pasted PGN) is recognised. Undefined
 * for anything that isn't a link to one game.
 */
export function gameKey(url: string | undefined): string | undefined {
  const chesscom = /^https?:\/\/(?:www\.)?chess\.com\/(?:analysis\/)?game\/(?:(live|daily)\/)?(\d+)(?:[/?#]|$)/i.exec(url ?? '');
  if (chesscom) return `chesscom:${chesscom[1]?.toLowerCase() ?? 'live'}:${chesscom[2]}`;
  const lichess = /^https?:\/\/lichess\.org\/([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?:[/?#]|$)/.exec(url ?? '');
  return lichess ? `lichess:${lichess[1]}` : undefined;
}
