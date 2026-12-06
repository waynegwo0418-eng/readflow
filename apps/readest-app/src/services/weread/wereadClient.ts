import { isTauriAppPlatform } from '@/services/environment';
import type { Book } from '@/types/book';
import { md5 } from '@/utils/md5';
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
    return parsed?.authMode === 'webview' || Boolean(parsed?.cookie) ? parsed : null;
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

interface NativeBrowserResource {
  url: string;
  status: number;
  contentType: string;
  body: string;
}

export type WeReadAuthInput = string | WeReadSession;

function decodeBase64Utf8(base64: string): string {
  if (!base64) return '';
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

async function waitRequestGap(): Promise<void> {
  const now = Date.now();
  const waitMs = Math.max(0, MIN_REQUEST_GAP_MS - (now - lastRequestAt));
  if (waitMs > 0) {
    await new Promise((r) => setTimeout(r, waitMs));
  }
  lastRequestAt = Date.now();
}

async function invokeBrowserSessionRequest(
  url: string,
  method: 'GET' | 'POST' = 'GET',
  body?: string,
  extraHeaders: Record<string, string> = {},
): Promise<{ ok: boolean; status: number; text: string }> {
  await waitRequestGap();
  const { invoke } = await import('@tauri-apps/api/core');
  const headers: Record<string, string> = {
    Accept: 'application/json, text/plain, */*',
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    Referer: `${WEREAD_WEB_BASE}/`,
    ...extraHeaders,
  };
  const res =
    method === 'POST'
      ? await invoke<NativeBrowserResource>('post_web_browser_resource', {
          url,
          headers: { 'Content-Type': 'application/json', ...headers },
          body: body ?? '',
        })
      : await invoke<NativeBrowserResource>('fetch_web_browser_resource', {
          url,
          headers,
        });
  return {
    ok: res.status >= 200 && res.status < 300,
    status: res.status,
    text: decodeBase64Utf8(res.body),
  };
}

async function throttledWeReadFetch(
  url: string,
  cookie: string,
  init: RequestInit = {},
): Promise<Response> {
  await waitRequestGap();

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

function isWebViewAuth(auth: WeReadAuthInput): boolean {
  return typeof auth !== 'string' && auth.authMode === 'webview';
}

function getCookieString(auth: WeReadAuthInput): string {
  return typeof auth === 'string' ? auth : auth.cookie;
}

async function requestWeReadJson<T>(
  urls: string[],
  auth: WeReadAuthInput,
  method: 'GET' | 'POST' = 'GET',
  bodyObj?: unknown,
): Promise<{ status: number; data: T }> {
  const payload = bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined;
  let lastError: Error | null = null;

  for (const url of urls) {
    try {
      let ok = false;
      let status = 0;
      let data: T;
      if (isWebViewAuth(auth) && isTauriAppPlatform()) {
        const res = await invokeBrowserSessionRequest(url, method, payload);
        ok = res.ok;
        status = res.status;
        if (!ok) {
          lastError = new Error(`HTTP ${status}`);
          continue;
        }
        data = JSON.parse(res.text) as T;
      } else {
        const res = await throttledWeReadFetch(url, getCookieString(auth), {
          method,
          ...(payload !== undefined
            ? { headers: { 'Content-Type': 'application/json' }, body: payload }
            : {}),
        });
        ok = res.ok;
        status = res.status;
        if (!ok) {
          lastError = new Error(`HTTP ${status}`);
          continue;
        }
        data = (await res.json()) as T;
      }

      const apiErr = data as {
        errcode?: number;
        errCode?: number;
        errmsg?: string;
        errMsg?: string;
      };
      const code = apiErr.errcode ?? apiErr.errCode;
      if (code && code !== 0) {
        lastError = new Error(apiErr.errmsg || apiErr.errMsg || `微信读书接口返回错误 (${code})`);
        continue;
      }
      return { status, data };
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastError ?? new Error('请求微信读书接口失败');
}

export async function detectWeReadBrowserSession(): Promise<WeReadSession | null> {
  if (!isTauriAppPlatform()) return null;
  const webViewAuth: WeReadSession = {
    cookie: '',
    authMode: 'webview',
    userName: '微信读书已扫码账号',
    verifiedAt: Date.now(),
  };

  try {
    const { data } = await requestWeReadJson<{
      books?: unknown[];
      errcode?: number;
      errCode?: number;
    }>(
      [
        `${WEREAD_WEB_BASE}/web/shelf/sync`,
        `${WEREAD_API_BASE}/shelf/sync?synckey=0&teenmode=0&album=1`,
      ],
      webViewAuth,
    );
    if (!Array.isArray(data.books)) {
      return null;
    }
    saveWeReadSession(webViewAuth);
    return webViewAuth;
  } catch {
    return null;
  }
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

export async function fetchWeReadShelf(auth: WeReadAuthInput): Promise<WeReadBook[]> {
  const { data: json } = await requestWeReadJson<{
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
  }>(
    isWebViewAuth(auth)
      ? [
          `${WEREAD_WEB_BASE}/web/shelf/sync`,
          `${WEREAD_API_BASE}/shelf/sync?synckey=0&teenmode=0&album=1`,
        ]
      : [
          `${WEREAD_API_BASE}/shelf/sync?synckey=0&teenmode=0&album=1`,
          `${WEREAD_WEB_BASE}/web/shelf/sync`,
        ],
    auth,
  );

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
  auth: WeReadAuthInput,
  bookId: string,
): Promise<WeReadChapter[]> {
  const { data: json } = await requestWeReadJson<{
    data?: Array<{
      updated?: Array<{ chapterUid: number; chapterIdx: number; title: string; level?: number }>;
    }>;
  }>(
    [`${WEREAD_API_BASE}/book/chapterInfos?bookIds=${encodeURIComponent(bookId)}&synckeys=0`],
    auth,
  );
  const updated = json.data?.[0]?.updated ?? [];
  return updated.map((c) => ({
    chapterUid: Number(c.chapterUid),
    chapterIdx: Number(c.chapterIdx),
    title: c.title,
    level: Number(c.level ?? 1),
  }));
}

export async function fetchWeReadBookmarks(
  auth: WeReadAuthInput,
  bookId: string,
): Promise<WeReadHighlight[]> {
  const q = encodeURIComponent(bookId);
  const { data: json } = await requestWeReadJson<{
    updated?: Array<{
      bookmarkId?: string;
      chapterUid?: number;
      markText?: string;
      range?: string;
      createTime?: number;
    }>;
  }>(
    isWebViewAuth(auth)
      ? [
          `${WEREAD_WEB_BASE}/web/book/bookmarklist?bookId=${q}`,
          `${WEREAD_API_BASE}/book/bookmarklist?bookId=${q}`,
        ]
      : [
          `${WEREAD_API_BASE}/book/bookmarklist?bookId=${q}`,
          `${WEREAD_WEB_BASE}/web/book/bookmarklist?bookId=${q}`,
        ],
    auth,
  );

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
  auth: WeReadAuthInput,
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
    try {
      await requestWeReadJson([`${WEREAD_WEB_BASE}/web/book/read`], auth, 'POST', {
        bookId,
        rt: totalSec,
        ct: Math.floor(Date.now() / 1000),
      });
      syncedIds.push(...bookRows.map((r) => r.id));
    } catch {
      // Leave unconfirmed rows unsynced for idempotent retry
    }
  }
  return { syncedIds };
}

/**
 * Canonical WeRead Web Reader bookId -> bookStrId encoder (`calculate_book_str_id`).
 * Raw numeric shelf IDs return 404 at `/web/reader/<id>`; WeRead requires this MD5-checksummed hex transform.
 */
export function encodeWeReadBookId(bookId: string): string {
  const str = String(bookId).trim();
  if (!str) return '';
  const digest = md5(str);
  let result = digest.slice(0, 3);

  let code: string;
  let segments: string[];
  if (/^[0-9]+$/.test(str)) {
    code = '3';
    segments = [];
    for (let i = 0; i < str.length; i += 9) {
      const chunk = str.slice(i, Math.min(i + 9, str.length));
      segments.push(parseInt(chunk, 10).toString(16));
    }
  } else {
    code = '4';
    let hexStr = '';
    for (let i = 0; i < str.length; i++) {
      hexStr += str.charCodeAt(i).toString(16);
    }
    segments = [hexStr];
  }

  result += `${code}2${digest.slice(-2)}`;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    const hexLen = seg.length.toString(16).padStart(2, '0');
    result += hexLen + seg;
    if (i < segments.length - 1) {
      result += 'g';
    }
  }

  if (result.length < 20) {
    result += digest.slice(0, 20 - result.length);
  }
  result += md5(result).slice(0, 3);
  return result;
}

export function getWeReadWebReaderUrl(bookId: string): string {
  return `${WEREAD_WEB_BASE}/web/reader/${encodeURIComponent(encodeWeReadBookId(bookId))}`;
}

export function toReadFlowWeReadBooks(items: WeReadBook[]): Book[] {
  const now = Date.now();
  return items.map((item) => {
    const cover = item.cover?.replace('/s_', '/t6_') || null;
    const progressPct =
      typeof item.progress === 'number'
        ? Math.max(0, Math.min(100, Math.round(item.progress)))
        : null;
    return {
      hash: `weread_${item.bookId}`,
      format: 'WEREAD',
      title: item.title || '未命名书籍',
      author: item.author || '未知作者',
      url: getWeReadWebReaderUrl(item.bookId),
      coverImageUrl: cover,
      metadata: {
        title: item.title || '未命名书籍',
        author: item.author || '未知作者',
        language: 'zh-CN',
        coverImageUrl: cover || undefined,
      },
      groupId: 'weread',
      groupName: '微信读书',
      tags: ['微信读书'],
      primaryLanguage: 'zh-CN',
      progress: progressPct !== null ? [progressPct, 100] : null,
      readingStatus:
        progressPct === 100
          ? 'finished'
          : progressPct !== null && progressPct > 0
            ? 'reading'
            : 'unread',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      uploadedAt: null,
      downloadedAt: null,
    };
  });
}
