import { isTauriAppPlatform } from '@/services/environment';
import type {
  WeReadBook,
  WeReadChapter,
  WeReadHighlight,
  WeReadSession,
  WeReadStatsPushResult,
  WeReadStatsRow,
} from './wereadTypes';

export const WEREAD_SESSION_STORAGE_KEY = 'readflow_weread_session_v1';

const WEREAD_WEB_BASE = 'https://weread.qq.com';
const WEREAD_API_BASE = 'https://i.weread.qq.com';
const MIN_REQUEST_GAP_MS = 450;

let lastRequestAt = 0;

/**
 * Port of Moon `cookie_login.lua`: parse pasted/header cookies into a clean jar,
 * stripping control characters and empty invalid entries.
 */
export function parseCookieJar(input: string): Record<string, string> {
  const jar: Record<string, string> = {};
  if (!input) return jar;
  const parts = input.split(';');
  for (const raw of parts) {
    const idx = raw.indexOf('=');
    if (idx <= 0) continue;
    const name = raw.slice(0, idx).trim();
    const val = raw
      .slice(idx + 1)
      .replace(/[\r\n]/g, '')
      .trim();
    if (!name || !val) continue;
    if (/^[a-zA-Z0-9_.-]+$/.test(name)) {
      jar[name] = val;
    }
  }
  return jar;
}

export function serializeCookieJar(jar: Record<string, string>): string {
  return Object.keys(jar)
    .sort()
    .map((k) => `${k}=${jar[k]}`)
    .join('; ');
}

export function normalizeCookieHeader(raw: string): string {
  return serializeCookieJar(parseCookieJar(raw));
}

/**
 * Port of Moon `CookieLogin.absorb`: merge incoming Set-Cookie headers cleanly.
 */
export function absorbSetCookies(existingCookie: string, setCookies: string[]): string {
  const jar = parseCookieJar(existingCookie);
  for (const line of setCookies) {
    const semi = line.indexOf(';');
    const pair = (semi >= 0 ? line.slice(0, semi) : line).trim();
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    const val = pair
      .slice(eq + 1)
      .replace(/[\r\n]/g, '')
      .trim();
    if (!name) continue;
    if (val === '') {
      delete jar[name];
    } else {
      jar[name] = val;
    }
  }
  return serializeCookieJar(jar);
}

export function loadWeReadSession(): WeReadSession | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(WEREAD_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WeReadSession;
    return parsed?.cookie ? parsed : null;
  } catch {
    return null;
  }
}

export function saveWeReadSession(session: WeReadSession | null): void {
  if (typeof localStorage === 'undefined') return;
  if (!session) {
    localStorage.removeItem(WEREAD_SESSION_STORAGE_KEY);
    return;
  }
  localStorage.setItem(WEREAD_SESSION_STORAGE_KEY, JSON.stringify(session));
}

async function throttledWeReadFetch(
  url: string,
  cookie: string,
  init: RequestInit = {},
): Promise<Response> {
  const now = Date.now();
  const waitMs = Math.max(0, MIN_REQUEST_GAP_MS - (now - lastRequestAt));
  if (waitMs > 0) {
    await new Promise((r) => setTimeout(r, waitMs));
  }
  lastRequestAt = Date.now();

  const headers: Record<string, string> = {
    Accept: 'application/json, text/plain, */*',
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    Cookie: cookie,
    Referer: `${WEREAD_WEB_BASE}/`,
    ...(init.headers as Record<string, string> | undefined),
  };

  if (isTauriAppPlatform()) {
    try {
      const { fetch: tauriFetch } = await import('@tauri-apps/plugin-http');
      return await tauriFetch(url, { ...init, headers });
    } catch {
      // Fallback in test/web context
    }
  }
  return await fetch(url, { ...init, headers });
}

export async function verifyWeReadCookie(rawCookie: string): Promise<WeReadSession> {
  const cookie = normalizeCookieHeader(rawCookie);
  if (!cookie) {
    throw new Error('Cookie 不能为空');
  }
  const jar = parseCookieJar(cookie);
  const res = await throttledWeReadFetch(
    `${WEREAD_API_BASE}/shelf/sync?synckey=0&teenmode=0&album=1`,
    cookie,
  );
  if (!res.ok) {
    throw new Error(`微信读书校验失败 (HTTP ${res.status})`);
  }
  const data = (await res.json()) as {
    errcode?: number;
    errCode?: number;
    errmsg?: string;
    books?: unknown[];
  };
  const errCode = data.errcode ?? data.errCode;
  if (errCode && errCode !== 0) {
    throw new Error(data.errmsg || `Cookie 已失效 (${errCode})`);
  }

  const session: WeReadSession = {
    cookie,
    vid: jar['wr_vid'],
    userName: jar['wr_name'] ? decodeURIComponent(jar['wr_name']) : jar['wr_vid'],
    verifiedAt: Date.now(),
  };
  saveWeReadSession(session);
  return session;
}

export async function fetchWeReadShelf(cookie: string): Promise<WeReadBook[]> {
  const res = await throttledWeReadFetch(
    `${WEREAD_API_BASE}/shelf/sync?synckey=0&teenmode=0&album=1`,
    cookie,
  );
  if (!res.ok) throw new Error(`拉取微信读书书架失败 (HTTP ${res.status})`);

  const json = (await res.json()) as {
    books?: Array<{
      bookId: string;
      title: string;
      author: string;
      cover?: string;
    }>;
    bookProgress?: Array<{
      bookId: string;
      progress?: number;
      chapterIdx?: number;
      readingTime?: number;
    }>;
  };

  const progressByBook = new Map<
    string,
    { progress?: number; chapterIdx?: number; readingTime?: number }
  >();
  for (const p of json.bookProgress ?? []) {
    progressByBook.set(String(p.bookId), p);
  }

  return (json.books ?? []).map((b) => {
    const p = progressByBook.get(String(b.bookId));
    return {
      bookId: String(b.bookId),
      title: b.title || '未命名书籍',
      author: b.author || '未知作者',
      cover: b.cover?.replace('/s_', '/t6_'),
      progress: p?.progress,
      chapterIdx: p?.chapterIdx,
      readingTimeSec: p?.readingTime,
      isPersonalUpload: String(b.bookId).startsWith('CB_'),
    };
  });
}

export async function fetchWeReadChapters(
  cookie: string,
  bookId: string,
): Promise<WeReadChapter[]> {
  const res = await throttledWeReadFetch(
    `${WEREAD_API_BASE}/book/chapterInfos?bookIds=${encodeURIComponent(bookId)}&synckeys=0`,
    cookie,
  );
  if (!res.ok) throw new Error(`拉取目录失败 (HTTP ${res.status})`);
  const json = (await res.json()) as {
    data?: Array<{
      updated?: Array<{ chapterUid: number; chapterIdx: number; title: string; level?: number }>;
    }>;
  };
  const updated = json.data?.[0]?.updated ?? [];
  return updated.map((c) => ({
    chapterUid: Number(c.chapterUid),
    chapterIdx: Number(c.chapterIdx),
    title: c.title,
    level: Number(c.level ?? 1),
  }));
}

export async function fetchWeReadBookmarks(
  cookie: string,
  bookId: string,
): Promise<WeReadHighlight[]> {
  const res = await throttledWeReadFetch(
    `${WEREAD_API_BASE}/book/bookmarklist?bookId=${encodeURIComponent(bookId)}`,
    cookie,
  );
  if (!res.ok) throw new Error(`拉取划线失败 (HTTP ${res.status})`);
  const json = (await res.json()) as {
    updated?: Array<{
      bookmarkId?: string;
      chapterUid?: number;
      markText?: string;
      range?: string;
      createTime?: number;
    }>;
  };

  return (json.updated ?? [])
    .filter((item) => !!item.markText?.trim())
    .map((item, idx) => ({
      id: item.bookmarkId || `wr-bm-${bookId}-${idx}`,
      bookId,
      chapterIdx: Number(item.chapterUid ?? 0),
      markText: (item.markText || '').trim(),
      range: item.range,
      revision: Number(item.createTime ?? Math.floor(Date.now() / 1000)),
      updatedAt: Number(item.createTime ?? Math.floor(Date.now() / 1000)) * 1000,
      synced: true,
      remoteBookmarkId: item.bookmarkId,
    }));
}

export async function reportWeReadReadingTime(
  cookie: string,
  rows: WeReadStatsRow[],
): Promise<WeReadStatsPushResult> {
  if (rows.length === 0) return { syncedIds: [] };
  // Group real user reading duration by book and post once per book sequentially
  const byBook = new Map<string, WeReadStatsRow[]>();
  for (const r of rows) {
    const list = byBook.get(r.bookId) ?? [];
    list.push(r);
    byBook.set(r.bookId, list);
  }

  const syncedIds: string[] = [];
  for (const [bookId, bookRows] of byBook.entries()) {
    const totalSec = Math.max(
      1,
      Math.round(bookRows.reduce((sum, row) => sum + row.durationSec, 0)),
    );
    const res = await throttledWeReadFetch(`${WEREAD_WEB_BASE}/web/book/read`, cookie, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookId,
        rt: totalSec,
        ct: Math.floor(Date.now() / 1000),
      }),
    });
    if (res.ok) {
      syncedIds.push(...bookRows.map((r) => r.id));
    }
  }
  return { syncedIds };
}

export function getWeReadWebReaderUrl(bookId: string): string {
  return `${WEREAD_WEB_BASE}/web/reader/${encodeURIComponent(bookId)}`;
}
