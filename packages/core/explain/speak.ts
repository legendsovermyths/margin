import { SAN_RE } from './validate';

const PIECE: Record<string, string> = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight' };

/** "Qxd5+" as it is read out: "queen takes d5, check". */
function sayMove(san: string): string {
  const end = san.endsWith('#') ? ', checkmate' : san.endsWith('+') ? ' with check' : '';
  const s = san.replace(/[+#]$/, '');
  if (/^(O-O-O|0-0-0)$/.test(s)) return `castles queenside${end}`;
  if (/^(O-O|0-0)$/.test(s)) return `castles kingside${end}`;
  const [move, promo] = s.split('=');
  const to = move!.slice(-2);
  const takes = move!.includes('x');
  const piece = PIECE[move![0]!];
  // The file or rank that tells two pieces apart, and a pawn's own file when it captures.
  const from = move!.slice(piece ? 1 : 0, -2).replace('x', '');
  const who = [piece, from].filter(Boolean).join(' ');
  return `${who}${who ? ' ' : ''}${takes ? 'takes ' : ''}${to}${promo ? `, promotes to a ${PIECE[promo]}` : ''}${end}`;
}

/** A move number in front of a move, never the number that ends a sentence. */
const NUMBERED = new RegExp(`\\b(\\d+)(?:\\.{3}|\\.|…)\\s*(?=${SAN_RE.source})`, 'g');

/** An explanation as text for a speech synthesiser: moves in words, no symbols. */
export function speakable(text: string): string {
  return text
    .replace(NUMBERED, 'move $1, ')
    .replace(SAN_RE, (m) => (/^[a-h][1-8]$/.test(m) ? m : sayMove(m)))
    .replace(/\s+/g, ' ')
    .trim();
}
