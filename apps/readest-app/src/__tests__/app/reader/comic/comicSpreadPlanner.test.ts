import { describe, expect, it } from 'vitest';
import {
  findSpreadIndexForPage,
  fractionToPageIndex,
  isWideComicPage,
  pageIndexToFraction,
  planComicSpreads,
} from '@/app/reader/comic/comicSpreadPlanner';

describe('comicSpreadPlanner', () => {
  it('plans single-page spreads sequentially', () => {
    expect(
      planComicSpreads(3, {
        layout: 'single',
        aloneFirstPage: true,
      }),
    ).toEqual([
      { pages: [0], isSpread: false },
      { pages: [1], isSpread: false },
      { pages: [2], isSpread: false },
    ]);
  });

  it('keeps page 0 solo when aloneFirstPage is true in double layout', () => {
    expect(
      planComicSpreads(5, {
        layout: 'double',
        aloneFirstPage: true,
      }),
    ).toEqual([
      { pages: [0], isSpread: false },
      { pages: [1, 2], isSpread: true },
      { pages: [3, 4], isSpread: true },
    ]);
  });

  it('pairs from page 0 when aloneFirstPage is false', () => {
    expect(
      planComicSpreads(5, {
        layout: 'double',
        aloneFirstPage: false,
      }),
    ).toEqual([
      { pages: [0, 1], isSpread: true },
      { pages: [2, 3], isSpread: true },
      { pages: [4], isSpread: false },
    ]);
  });

  it('forces wide double-page scans to stay solo and re-pairs remaining portrait pages', () => {
    expect(
      planComicSpreads(6, {
        layout: 'double',
        aloneFirstPage: true,
        widePageIndices: new Set([2]),
      }),
    ).toEqual([
      { pages: [0], isSpread: false },
      { pages: [1], isSpread: false },
      { pages: [2], isSpread: false },
      { pages: [3, 4], isSpread: true },
      { pages: [5], isSpread: false },
    ]);
  });

  it('detects wide pages and maps spread index and bidirectional fractions accurately', () => {
    expect(isWideComicPage(1600, 1000)).toBe(true);
    expect(isWideComicPage(1000, 1400)).toBe(false);

    const spreads = planComicSpreads(5, { layout: 'double', aloneFirstPage: true });
    expect(findSpreadIndexForPage(spreads, 0)).toBe(0);
    expect(findSpreadIndexForPage(spreads, 2)).toBe(1);
    expect(findSpreadIndexForPage(spreads, 4)).toBe(2);

    expect(pageIndexToFraction(0, 5)).toBeCloseTo(0.2);
    expect(pageIndexToFraction(4, 5)).toBeCloseTo(1);
    expect(fractionToPageIndex(0, 5)).toBe(0);
    expect(fractionToPageIndex(0.5, 5)).toBe(2);
    expect(fractionToPageIndex(1, 5)).toBe(4);
  });
});
