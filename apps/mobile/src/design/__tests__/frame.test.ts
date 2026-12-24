import { describe, expect, it } from 'vitest';
import { FRAME, frameLayout, isSide } from '../frame';

const iphone15 = { width: 393, height: 852, insets: { top: 59, bottom: 34, left: 0, right: 0 } };
const proMax = { width: 430, height: 932, insets: { top: 59, bottom: 34, left: 0, right: 0 } };
const se = { width: 375, height: 667, insets: { top: 20, bottom: 0, left: 0, right: 0 } };
const ipadPortrait = { width: 820, height: 1180, insets: { top: 24, bottom: 20, left: 0, right: 0 } };
const ipadLandscape = { width: 1180, height: 820, insets: { top: 24, bottom: 20, left: 0, right: 0 } };

describe('the board frame', () => {
  it('puts the board edge to edge on an iPhone 15, under the header and strip', () => {
    expect(frameLayout(iphone15)).toMatchObject({ mode: 'stack', board: 384, marginX: 0, boardX: 9, headerY: 59, boardY: 135 });
  });

  it('shares the points the 8-pt rounding leaves either side', () => {
    // 430 − 9 (margin) − 416 (board) = 5 points over: 2 before the margin, 3 after the board.
    expect(frameLayout(proMax)).toMatchObject({ board: 416, marginX: 2, boardX: 11 });
  });

  it('shrinks the board on a small phone so the dock keeps its minimum above a tab bar', () => {
    const f = frameLayout(se);
    expect(f.board).toBe(328);
    const dock = se.height - se.insets.bottom - FRAME.tabBar - (f.boardY + f.board + FRAME.strip);
    expect(dock).toBeGreaterThanOrEqual(FRAME.minDock);
  });

  it('gives every phone a whole-point board on the 8-pt grid that fits the screen', () => {
    for (const s of [iphone15, proMax, se, ipadPortrait]) {
      const f = frameLayout(s);
      expect(f.board % 8).toBe(0);
      expect(f.marginX).toBeGreaterThanOrEqual(0);
      expect(f.boardX + f.board).toBeLessThanOrEqual(s.width);
    }
  });

  it('puts the dock beside the board in landscape', () => {
    expect(isSide(ipadLandscape)).toBe(true);
    expect(isSide(ipadPortrait)).toBe(false);
    const f = frameLayout(ipadLandscape);
    expect(f.mode).toBe('side');
    expect(f.board).toBe(656);
    expect(f.sideX).toBeGreaterThan(f.boardX + f.board);
    expect(f.sideX + f.sideWidth).toBeLessThanOrEqual(1180);
    expect(f.boardY + f.board + FRAME.strip).toBeLessThanOrEqual(820 - ipadLandscape.insets.bottom - FRAME.tabBar);
  });

  it('gives a squarer iPad a bigger board, both ways up', () => {
    // As iPadOS 26 reports them on an iPad with a home button.
    const insets = { top: 32, bottom: 20, left: 0, right: 0 };
    expect(frameLayout({ width: 810, height: 1080, insets })).toMatchObject({ board: 800, actionsBeside: true });
    const side = frameLayout({ width: 1080, height: 810, insets });
    expect(side.board).toBe(640);
    expect(side.sideWidth).toBeGreaterThanOrEqual(FRAME.minSide);
  });

  it('keeps the board and both strips on screen on a small phone on its side', () => {
    const seLandscape = { width: 667, height: 375, insets: { top: 20, bottom: 0, left: 0, right: 0 } };
    const f = frameLayout(seLandscape);
    expect(f.mode).toBe('side');
    expect(f.boardY + f.board + FRAME.strip).toBeLessThanOrEqual(seLandscape.height);
  });
});
