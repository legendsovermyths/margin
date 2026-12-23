import type { PieceSet } from '@margin/core/types';
import { tryPositionFromFen } from '@margin/core/chess/position';
import { pieceUrl } from '../../design/pieces';

/**
 * A moment as a picture to paste anywhere: the board after the move, what was
 * played and what was better, and the explanation. Drawn on a canvas, so it
 * looks the same whatever the window's size.
 */
const W = 1080;
const PAD = 60;
const BOARD = W - 2 * PAD;
const SQ = BOARD / 8;

export interface Moment {
  fen: string;
  orientation: 'white' | 'black';
  /** The move just played, and a better one to draw as an arrow (UCI). */
  played: string;
  better?: string;
  headline: string;
  text: string;
  /** "FritoBandito – anibitte · 20 Dec 2026". */
  caption: string;
  pieceSet: PieceSet;
}

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function image(url: string): Promise<HTMLImageElement> {
  return new Promise((ok, no) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => no(new Error(`Could not load ${url}`));
    i.src = url;
  });
}

function wrap(c: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && c.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  return line ? [...lines, line] : lines;
}

export async function drawMoment(m: Moment): Promise<Blob> {
  await document.fonts.ready;
  const pos = tryPositionFromFen(m.fen);
  if (!pos) throw new Error('No position to draw');
  const serif = css('--font-serif') || 'serif';
  const sans = css('--font-sans') || 'sans-serif';
  const canvas = document.createElement('canvas');
  const c = canvas.getContext('2d')!;
  // Measure the words first: the picture is as tall as they need.
  c.font = `30px ${sans}`;
  const body = wrap(c, m.text, BOARD);
  canvas.width = W;
  canvas.height = PAD + BOARD + 84 + body.length * 42 + 70 + PAD;
  c.fillStyle = css('--bg') || '#16171b';
  c.fillRect(0, 0, W, canvas.height);

  const at = (sq: string): [number, number] => {
    const [f, r] = [sq.charCodeAt(0) - 97, Number(sq[1]) - 1];
    return m.orientation === 'white' ? [PAD + f * SQ, PAD + (7 - r) * SQ] : [PAD + (7 - f) * SQ, PAD + r * SQ];
  };
  const marked = new Set([m.played.slice(0, 2), m.played.slice(2, 4)]);
  for (let i = 0; i < 64; i++) {
    const name = `${'abcdefgh'[i % 8]}${Math.floor(i / 8) + 1}`;
    const [x, y] = at(name);
    c.fillStyle = (i + Math.floor(i / 8)) % 2 ? css('--board-light') : css('--board-dark');
    c.fillRect(x, y, SQ, SQ);
    if (marked.has(name)) {
      c.fillStyle = css('--board-highlight') || 'rgb(255 255 51 / 0.42)';
      c.fillRect(x, y, SQ, SQ);
    }
  }
  const pieces = [...pos.board].map(([sq, p]) => ({ name: `${'abcdefgh'[sq % 8]}${Math.floor(sq / 8) + 1}`, id: `${p.color === 'white' ? 'w' : 'b'}${p.role === 'knight' ? 'N' : p.role[0]!.toUpperCase()}` }));
  const art = new Map(await Promise.all([...new Set(pieces.map((p) => p.id))].map(async (id) => [id, await image(pieceUrl(m.pieceSet, id) ?? '')] as const)));
  for (const p of pieces) c.drawImage(art.get(p.id)!, ...at(p.name), SQ, SQ);

  if (m.better) {
    const [a, b] = [at(m.better.slice(0, 2)), at(m.better.slice(2, 4))].map(([x, y]) => [x + SQ / 2, y + SQ / 2] as const) as [readonly [number, number], readonly [number, number]];
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const head = SQ * 0.36;
    c.strokeStyle = c.fillStyle = 'rgb(21 120 27 / 0.85)';
    c.lineWidth = SQ * 0.16;
    c.beginPath();
    c.moveTo(...a);
    c.lineTo(b[0] - Math.cos(angle) * head, b[1] - Math.sin(angle) * head);
    c.stroke();
    c.beginPath();
    c.moveTo(...b);
    for (const s of [0.5, -0.5]) c.lineTo(b[0] - Math.cos(angle + s) * head * 1.2, b[1] - Math.sin(angle + s) * head * 1.2);
    c.fill();
  }

  let y = PAD + BOARD + 62;
  c.fillStyle = css('--text') || '#e7e5df';
  c.font = `40px ${serif}`;
  c.fillText(m.headline, PAD, y);
  y += 22;
  c.font = `30px ${sans}`;
  for (const l of body) c.fillText(l, PAD, (y += 42));
  c.fillStyle = css('--text-3') || '#8a8980';
  c.font = `24px ${sans}`;
  c.fillText(m.caption, PAD, y + 70);
  c.textAlign = 'right';
  c.font = `26px ${serif}`;
  c.fillText('Margin', W - PAD, y + 70);
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('Could not make the image'))), 'image/png'));
}

/** Copy a moment to the clipboard as a picture. */
export async function copyMoment(m: Moment): Promise<void> {
  await window.margin.app.copyImage(new Uint8Array(await (await drawMoment(m)).arrayBuffer()));
}
