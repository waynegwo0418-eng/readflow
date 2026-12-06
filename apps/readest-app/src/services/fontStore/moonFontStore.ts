import { isTauriAppPlatform } from '@/services/environment';

export interface MoonFontItem {
  uid: string;
  name: string;
  filename: string;
  size_bytes?: number;
  size_label: string;
  note?: string;
  category: string;
  category_name: string;
  preview_url?: string;
  download_url: string;
  name_preview_url?: string;
}

export const DEFAULT_FONT_STORE_URL = 'https://moon-store.ankio.net';
export const FONT_STORE_URL_KEY = 'readflow_font_store_url';
export const FONT_STORE_CACHE_KEY = 'readflow_moon_fonts_cache_v1';
export const FONT_STORE_CACHE_TTL_MS = 6 * 3600 * 1000;

export const FONT_STORE_CATEGORIES: Array<{ code: string; label: string }> = [
  { code: 'all', label: '全部' },
  { code: 'song', label: '宋体' },
  { code: 'kai', label: '楷体' },
  { code: 'hei', label: '黑体' },
  { code: 'yuan', label: '圆体' },
  { code: 'vertical', label: '伪直排' },
  { code: 'other', label: '其他' },
];

export function getFontStoreBaseUrl(): string {
  if (typeof localStorage === 'undefined') return DEFAULT_FONT_STORE_URL;
  const saved = localStorage.getItem(FONT_STORE_URL_KEY)?.trim();
  return (saved || DEFAULT_FONT_STORE_URL).replace(/\/+$/, '');
}

export function setFontStoreBaseUrl(url: string): string {
  const normalized = (url.trim() || DEFAULT_FONT_STORE_URL).replace(/\/+$/, '');
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(FONT_STORE_URL_KEY, normalized);
    localStorage.removeItem(FONT_STORE_CACHE_KEY);
  }
  return normalized;
}

async function platformFetch(url: string, init?: RequestInit): Promise<Response> {
  if (isTauriAppPlatform()) {
    try {
      const { fetch: tauriFetch } = await import('@tauri-apps/plugin-http');
      return await tauriFetch(url, init);
    } catch {
      // Fallback to browser fetch if plugin not active in test/web context
    }
  }
  return await fetch(url, init);
}

interface CatalogCachePayload {
  baseUrl: string;
  fetchedAt: number;
  items: MoonFontItem[];
}

export function readCachedMoonCatalog(baseUrl: string): MoonFontItem[] | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(FONT_STORE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CatalogCachePayload;
    if (
      parsed.baseUrl !== baseUrl ||
      !Array.isArray(parsed.items) ||
      Date.now() - parsed.fetchedAt > FONT_STORE_CACHE_TTL_MS
    ) {
      return null;
    }
    return parsed.items;
  } catch {
    return null;
  }
}

function writeCachedMoonCatalog(baseUrl: string, items: MoonFontItem[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const payload: CatalogCachePayload = {
      baseUrl,
      fetchedAt: Date.now(),
      items,
    };
    localStorage.setItem(FONT_STORE_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore quota failures cleanly
  }
}

export async function fetchMoonFontCatalog(forceRefresh = false): Promise<MoonFontItem[]> {
  const baseUrl = getFontStoreBaseUrl();
  if (!forceRefresh) {
    const cached = readCachedMoonCatalog(baseUrl);
    if (cached && cached.length > 0) return cached;
  }

  const byUid = new Map<string, MoonFontItem>();
  let page = 1;
  const pageSize = 100;
  let expectedTotal = Infinity;

  while (page <= 10 && byUid.size < expectedTotal) {
    const res = await platformFetch(
      `${baseUrl}/api/v1/store/fonts?page=${page}&pageSize=${pageSize}`,
      {
        headers: { Accept: 'application/json' },
      },
    );
    if (!res.ok) {
      throw new Error(`Font store HTTP ${res.status}`);
    }
    const json = (await res.json()) as { data?: MoonFontItem[]; count?: number };
    const batch = Array.isArray(json.data) ? json.data : [];
    if (typeof json.count === 'number' && json.count > 0) {
      expectedTotal = json.count;
    }
    if (batch.length === 0) break;
    for (const item of batch) {
      if (item && item.uid && item.download_url) {
        byUid.set(item.uid, item);
      }
    }
    if (batch.length < pageSize) break;
    page += 1;
  }

  const list = Array.from(byUid.values());
  writeCachedMoonCatalog(baseUrl, list);
  return list;
}

export function filterMoonFonts(
  items: MoonFontItem[],
  category: string,
  query: string,
): MoonFontItem[] {
  const q = query.trim().toLowerCase();
  return items.filter((item) => {
    if (category && category !== 'all' && item.category !== category) {
      return false;
    }
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.filename.toLowerCase().includes(q) ||
      (item.category_name || '').toLowerCase().includes(q)
    );
  });
}

export const CLOUD_CJK_FONT_ALIASES: Record<string, string[]> = {
  'GuanKiapTsingKhai-T': ['原侠正楷', '原俠正楷', 'GuanKiap', 'TsingKhai'],
  KingHwa_OldSong: ['京华老宋体', '京華老宋', 'KingHwa'],
  'Huiwen-MinchoGBK': ['汇文明朝', '匯文明朝', 'Huiwen'],
  'Source Han Serif CN': ['思源宋体', '思源宋體', 'Source Han Serif'],
};

export function isOnDemandCloudCJKFont(fontName: string): boolean {
  return Object.prototype.hasOwnProperty.call(CLOUD_CJK_FONT_ALIASES, fontName);
}

export function findMoonFontForAlias(
  fontName: string,
  catalog: MoonFontItem[],
): MoonFontItem | null {
  const keywords = CLOUD_CJK_FONT_ALIASES[fontName] ?? [fontName];
  const lowerKeywords = keywords.map((k) => k.toLowerCase());
  const matches = catalog.filter((item) => {
    const name = (item.name || '').toLowerCase();
    const filename = (item.filename || '').toLowerCase();
    const note = (item.note || '').toLowerCase();
    return lowerKeywords.some(
      (kw) => name.includes(kw) || filename.includes(kw) || note.includes(kw),
    );
  });
  if (matches.length === 0) return null;
  const preferred = matches.find(
    (item) =>
      /regular|normal|常规|标准|书刻|oldsong|mincho/i.test(`${item.name} ${item.filename}`) ||
      /\.(woff2|ttf|otf)$/i.test(item.filename),
  );
  return preferred || matches[0]!;
}

export async function downloadMoonFontFile(item: MoonFontItem): Promise<File> {
  const res = await platformFetch(item.download_url);
  if (!res.ok) {
    throw new Error(`Font download failed (${res.status})`);
  }
  const buffer = await res.arrayBuffer();
  const filename = item.filename || `${item.uid}.ttf`;
  const lower = filename.toLowerCase();
  const mime = lower.endsWith('.woff2')
    ? 'font/woff2'
    : lower.endsWith('.woff')
      ? 'font/woff'
      : lower.endsWith('.otf')
        ? 'font/otf'
        : 'font/ttf';
  return new File([buffer], filename, { type: mime });
}
