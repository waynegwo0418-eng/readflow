import { beforeEach, describe, expect, test, vi } from 'vitest';
import {
  DEFAULT_FONT_STORE_URL,
  type MoonFontItem,
  downloadMoonFontFile,
  fetchMoonFontCatalog,
  filterMoonFonts,
  findMoonFontForAlias,
  getFontStoreBaseUrl,
  isOnDemandCloudCJKFont,
  setFontStoreBaseUrl,
} from '@/services/fontStore/moonFontStore';

const SAMPLE_ITEMS: MoonFontItem[] = [
  {
    uid: 'f_001',
    name: '演示秋鸿楷',
    filename: 'QiuHongKai.ttf',
    size_label: '14.23 MB',
    category: 'kai',
    category_name: '楷体',
    download_url: 'https://assets.ankio.net/moon-store/fonts/f_001.ttf',
  },
  {
    uid: 'f_002',
    name: '源流明體 Medium R03',
    filename: 'GenRyuMinTW-Medium-R03.ttf',
    size_label: '15.12 MB',
    category: 'vertical',
    category_name: '伪直排',
    download_url: 'https://assets.ankio.net/moon-store/fonts/f_002.ttf',
  },
];

describe('moonFontStore', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  test('supports configurable font store base URL', () => {
    expect(getFontStoreBaseUrl()).toBe(DEFAULT_FONT_STORE_URL);
    setFontStoreBaseUrl('https://custom-mirror.example.com/');
    expect(getFontStoreBaseUrl()).toBe('https://custom-mirror.example.com');
  });

  test('filters catalog by category and search query', () => {
    expect(filterMoonFonts(SAMPLE_ITEMS, 'kai', '')).toHaveLength(1);
    expect(filterMoonFonts(SAMPLE_ITEMS, 'all', 'genryu')).toHaveLength(1);
    expect(filterMoonFonts(SAMPLE_ITEMS, 'song', '')).toHaveLength(0);
  });

  test('fetches catalog and serves 6h cached entries on subsequent calls', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ data: SAMPLE_ITEMS, count: 2 }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const first = await fetchMoonFontCatalog(false);
    expect(first).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const second = await fetchMoonFontCatalog(false);
    expect(second).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await fetchMoonFontCatalog(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test('downloads a font asset as a typed File ready for importFont', async () => {
    const bytes = new Uint8Array([0x00, 0x01, 0x00, 0x00]).buffer;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        arrayBuffer: async () => bytes,
      })),
    );

    const file = await downloadMoonFontFile(SAMPLE_ITEMS[0]!);
    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe('QiuHongKai.ttf');
    expect(file.type).toBe('font/ttf');
    expect(file.size).toBe(4);
  });

  test('resolves built-in cloud CJK aliases cleanly against Moon store items', () => {
    expect(isOnDemandCloudCJKFont('KingHwa_OldSong')).toBe(true);
    expect(isOnDemandCloudCJKFont('GuanKiapTsingKhai-T')).toBe(true);
    expect(isOnDemandCloudCJKFont('Roboto')).toBe(false);

    const items: MoonFontItem[] = [
      ...SAMPLE_ITEMS,
      {
        uid: 'f_kinghwa',
        name: '京华老宋体 v2.0',
        filename: 'KingHwaOldSong.ttf',
        size_label: '16.5 MB',
        category: 'song',
        category_name: '宋体',
        download_url: 'https://assets.ankio.net/moon-store/fonts/f_kinghwa.ttf',
      },
      {
        uid: 'f_yuanxia',
        name: '原侠正楷 Regular',
        filename: 'GuanKiapTsingKhai.ttf',
        size_label: '14.0 MB',
        category: 'kai',
        category_name: '楷体',
        download_url: 'https://assets.ankio.net/moon-store/fonts/f_yuanxia.ttf',
      },
    ];

    expect(findMoonFontForAlias('KingHwa_OldSong', items)?.uid).toBe('f_kinghwa');
    expect(findMoonFontForAlias('GuanKiapTsingKhai-T', items)?.uid).toBe('f_yuanxia');
  });
});
