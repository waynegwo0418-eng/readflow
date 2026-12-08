export type ComicReadingMode = 'ltr' | 'rtl' | 'webtoon';
export type ComicPageLayout = 'single' | 'double';
export type ComicBackground = 'dark' | 'light' | 'sepia';

export interface ComicSpread {
  pages: number[];
  isSpread: boolean;
}

export interface ComicSpreadOptions {
  layout: ComicPageLayout;
  aloneFirstPage: boolean;
  widePageIndices?: ReadonlySet<number>;
}

const WIDE_PAGE_ASPECT_THRESHOLD = 1.15;

export function isWideComicPage(width: number, height: number): boolean {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return false;
  }
  return width / height > WIDE_PAGE_ASPECT_THRESHOLD;
}

/**
 * Plan single/double spreads following Lumi_Books' CbzSpreadPlanner rules:
 * - Single layout displays 1 page per spread.
 * - Double layout leaves page 0 alone when `aloneFirstPage` is true.
 * - Wide landscape scans (e.g. pre-joined double-page spreads) always stay solo.
 * - Adjacent non-wide pages pair into 2-page spreads.
 */
export function planComicSpreads(pageCount: number, options: ComicSpreadOptions): ComicSpread[] {
  if (pageCount <= 0) return [];
  const { layout, aloneFirstPage, widePageIndices } = options;
  if (layout === 'single') {
    return Array.from({ length: pageCount }, (_, i) => ({
      pages: [i],
      isSpread: false,
    }));
  }

  const spreads: ComicSpread[] = [];
  let cursor = 0;

  if (aloneFirstPage) {
    spreads.push({ pages: [0], isSpread: false });
    cursor = 1;
  }

  while (cursor < pageCount) {
    if (widePageIndices?.has(cursor)) {
      spreads.push({ pages: [cursor], isSpread: false });
      cursor += 1;
      continue;
    }

    const next = cursor + 1;
    if (next < pageCount && !widePageIndices?.has(next)) {
      spreads.push({ pages: [cursor, next], isSpread: true });
      cursor += 2;
    } else {
      spreads.push({ pages: [cursor], isSpread: false });
      cursor += 1;
    }
  }

  return spreads;
}

export function findSpreadIndexForPage(spreads: ComicSpread[], pageIndex: number): number {
  if (spreads.length === 0) return 0;
  const clamped = Math.max(0, pageIndex);
  const found = spreads.findIndex((spread) => spread.pages.includes(clamped));
  return found >= 0 ? found : spreads.length - 1;
}

export function pageIndexToFraction(pageIndex: number, pageCount: number): number {
  if (pageCount <= 1) return pageCount === 1 ? 1 : 0;
  const clamped = Math.max(0, Math.min(pageCount - 1, pageIndex));
  return (clamped + 1) / pageCount;
}

export function fractionToPageIndex(fraction: number, pageCount: number): number {
  if (pageCount <= 1 || !Number.isFinite(fraction)) return 0;
  const clamped = Math.max(0, Math.min(1, fraction));
  return Math.max(0, Math.min(pageCount - 1, Math.round(clamped * (pageCount - 1))));
}
