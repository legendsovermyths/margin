import { pvToSan } from '@margin/core/chess/position';

/** "16. Qg3 Nh5 17. Qg4" from a position's FEN and a UCI line. */
export function numberedLine(fen: string, pv: readonly string[], max = 10): string {
  const sans = pvToSan(fen, pv, max);
  const parts = fen.split(' ');
  let n = Number(parts[5] ?? '1') || 1;
  let white = parts[1] !== 'b';
  const out: string[] = [];
  sans.forEach((san, i) => {
    if (white) out.push(`${n}. ${san}`);
    else out.push(i === 0 ? `${n}… ${san}` : san);
    if (!white) n++;
    white = !white;
  });
  return out.join(' ');
}
