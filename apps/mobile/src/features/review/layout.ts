import { space } from '../../design/tokens';

/** Heights of the fixed rows around the board on a phone. */
export interface Chrome {
  /** Player strip, above and below the board. */
  strip: number;
  /** The thin eval bar over the board. */
  bar: number;
  /** The eval graph strip under the board. */
  graph: number;
  /** The scrolling line of moves. */
  moves: number;
  /** The control bar. */
  controls: number;
}

export const CHROME: Chrome = { strip: 36, bar: 20, graph: 32, moves: 44, controls: 48 };
/** Short phones (iPhone SE): every row gives up a little before the board does. */
export const CHROME_COMPACT: Chrome = { strip: 28, bar: 16, graph: 24, moves: 36, controls: 44 };

export interface TextType {
  fontSize: number;
  lineHeight: number;
}

/** The move panel's rows on a phone. Its sentence region takes whatever is left. */
export interface PanelMetrics {
  padTop: number;
  padBottom: number;
  head: number;
  gap: number;
  /** One engine line under the explanation. */
  best: number;
  actionsGap: number;
  actions: number;
  /** The explanation's type. */
  type: TextType;
  /** Lines of the explanation the panel always has room for, with the best line shown. */
  lines: number;
}

export interface PhoneLayout {
  size: number;
  compact: boolean;
  chrome: Chrome;
  panel: PanelMetrics;
}

/** Content heights below this use the compact rows. */
const COMPACT_BELOW = 700;
/** A long realistic explanation, in characters; anything longer gives up the best line, then shrinks. */
export const LONG_SENTENCE = 140;
/** Newsreader's average advance per character of English text, in ems, with a little for wrapping. */
const AVG_EM = 0.45;
const PAD_X = space(4);

export const floor8 = (n: number) => Math.max(160, Math.floor(n / 8) * 8);

/** Lines a text of `chars` characters takes at `width` in the given type, estimated. */
export function estimateLines(chars: number, width: number, fontSize: number): number {
  const perLine = Math.max(1, Math.floor(width / (fontSize * AVG_EM)));
  return Math.ceil(chars / perLine);
}

function panelMetrics(compact: boolean, width: number, bottomInset: number): PanelMetrics {
  const type: TextType = compact ? { fontSize: 16, lineHeight: 22 } : { fontSize: 17, lineHeight: 24 };
  const base = compact
    ? { padTop: space(2), head: 20, gap: space(1), best: 20, actionsGap: space(2), actions: 32 }
    : { padTop: space(3), head: 24, gap: space(2), best: 20, actionsGap: space(3), actions: 36 };
  // A long explanation may use the best line's row, so the reserve is one line short of it.
  // Short phones keep two lines and give the best line up more often: the board needs the room more.
  const need = estimateLines(LONG_SENTENCE, width - PAD_X * 2, type.fontSize);
  const lines = Math.max(compact ? 2 : 3, need - 1);
  // The actions may sit a little into the home indicator's inset.
  const padBottom = Math.max(space(2), bottomInset - space(2));
  return { ...base, padBottom, type, lines };
}

/** Height of the phone's move panel: head, the reserved lines, the best line and the actions. */
export function panelHeight(p: PanelMetrics): number {
  return p.padTop + p.head + p.gap + p.lines * p.type.lineHeight + p.gap + p.best + p.actionsGap + p.actions + p.padBottom;
}

/**
 * The board's size on a phone held upright: everything else is fixed, the
 * panel keeps room for a long explanation, and the board takes what's left.
 * Depends only on the screen, so the board never changes size between moves.
 */
export function phoneLayout(w: number, h: number, bottomInset: number): PhoneLayout {
  const compact = h < COMPACT_BELOW;
  const chrome = compact ? CHROME_COMPACT : CHROME;
  const panel = panelMetrics(compact, w, bottomInset);
  const fixed = chrome.strip * 2 + chrome.bar + chrome.graph + chrome.moves + chrome.controls;
  const size = floor8(Math.min(w, h - fixed - panelHeight(panel)));
  return { size, compact, chrome, panel };
}

/** The board's size beside the panel, on a tablet or a phone on its side. */
export function wideBoardSize(w: number, h: number, insets: { left: number; right: number; bottom: number }): number {
  const fixed = CHROME.strip * 2 + CHROME.bar + CHROME.moves + CHROME.controls;
  return floor8(Math.min(h - fixed - insets.bottom, (w - insets.left - insets.right) * 0.56));
}
