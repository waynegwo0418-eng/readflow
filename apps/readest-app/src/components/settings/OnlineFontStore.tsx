import clsx from 'clsx';
import React, { useEffect, useMemo, useState } from 'react';
import { MdCheck, MdDownload, MdRefresh, MdSearch, MdSettings } from 'react-icons/md';
import {
  FONT_STORE_CATEGORIES,
  MoonFontItem,
  downloadMoonFontFile,
  fetchMoonFontCatalog,
  filterMoonFonts,
  getFontStoreBaseUrl,
  setFontStoreBaseUrl,
} from '@/services/fontStore/moonFontStore';
import { CustomFont } from '@/styles/fonts';

interface OnlineFontStoreProps {
  installedFonts: CustomFont[];
  onInstallFontFile: (file: File) => Promise<void>;
}

const OnlineFontStore: React.FC<OnlineFontStoreProps> = ({ installedFonts, onInstallFontFile }) => {
  const [items, setItems] = useState<MoonFontItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [downloadingUid, setDownloadingUid] = useState<string | null>(null);
  const [showStoreConfig, setShowStoreConfig] = useState(false);
  const [storeUrlInput, setStoreUrlInput] = useState(() => getFontStoreBaseUrl());

  const installedKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const f of installedFonts) {
      if (f.deletedAt) continue;
      if (f.name) keys.add(f.name.toLowerCase());
      if (f.family) keys.add(f.family.toLowerCase());
      if (f.path) {
        const stem = f.path
          .split('/')
          .pop()
          ?.replace(/\.[^.]+$/, '')
          .toLowerCase();
        if (stem) keys.add(stem);
      }
    }
    return keys;
  }, [installedFonts]);

  const loadCatalog = async (forceRefresh = false) => {
    setLoading(true);
    setError('');
    try {
      const list = await fetchMoonFontCatalog(forceRefresh);
      setItems(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载在线字体目录失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCatalog(false);
  }, []);

  const filtered = useMemo(() => filterMoonFonts(items, category, query), [items, category, query]);

  const handleDownload = async (item: MoonFontItem) => {
    if (downloadingUid) return;
    setDownloadingUid(item.uid);
    setError('');
    try {
      const file = await downloadMoonFontFile(item);
      await onInstallFontFile(file);
    } catch (err) {
      setError(`下载「${item.name}」失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setDownloadingUid(null);
    }
  };

  const handleSaveStoreUrl = () => {
    const saved = setFontStoreBaseUrl(storeUrlInput);
    setStoreUrlInput(saved);
    setShowStoreConfig(false);
    void loadCatalog(true);
  };

  return (
    <div className='space-y-3'>
      <div className='flex items-center gap-2'>
        <label className='input input-sm border-base-300 bg-base-100 flex flex-1 items-center gap-2 rounded-xl border px-3'>
          <MdSearch className='text-base-content/50 h-4 w-4 shrink-0' />
          <input
            type='text'
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder='搜索 154 套字体（名称 / 分类）...'
            className='w-full bg-transparent text-xs outline-none'
          />
        </label>
        <button
          type='button'
          onClick={() => void loadCatalog(true)}
          disabled={loading}
          className='btn btn-ghost btn-sm btn-square border-base-300 rounded-xl border'
          title='刷新字体目录'
        >
          <MdRefresh className={clsx('h-4 w-4', loading && 'animate-spin')} />
        </button>
        <button
          type='button'
          onClick={() => setShowStoreConfig((v) => !v)}
          className='btn btn-ghost btn-sm btn-square border-base-300 rounded-xl border'
          title='配置字体源地址'
        >
          <MdSettings className='h-4 w-4' />
        </button>
      </div>

      {showStoreConfig && (
        <div className='border-base-300 bg-base-200/50 flex items-center gap-2 rounded-xl border p-2.5'>
          <input
            type='url'
            value={storeUrlInput}
            onChange={(e) => setStoreUrlInput(e.target.value)}
            placeholder='https://moon-store.ankio.net'
            className='input input-xs border-base-300 bg-base-100 flex-1 rounded-lg border px-2'
          />
          <button
            type='button'
            onClick={handleSaveStoreUrl}
            className='btn btn-primary btn-xs rounded-lg'
          >
            保存并刷新
          </button>
        </div>
      )}

      <div className='flex flex-wrap gap-1.5'>
        {FONT_STORE_CATEGORIES.map((cat) => (
          <button
            key={cat.code}
            type='button'
            onClick={() => setCategory(cat.code)}
            className={clsx(
              'rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
              category === cat.code
                ? 'border-primary bg-primary/15 text-primary'
                : 'border-base-300 text-base-content/75 hover:bg-base-200',
            )}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {error && (
        <div className='border-error/40 bg-error/10 text-error rounded-xl border px-3 py-2 text-xs'>
          {error}
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className='text-base-content/60 flex items-center justify-center gap-2 py-8 text-xs'>
          <span className='loading loading-spinner loading-xs' />
          <span>正在加载在线字体库…</span>
        </div>
      ) : (
        <div className='max-h-[46vh] space-y-2 overflow-y-auto pe-1'>
          {filtered.map((item) => {
            const stem = item.filename.replace(/\.[^.]+$/, '').toLowerCase();
            const isInstalled =
              installedKeys.has(item.name.toLowerCase()) || installedKeys.has(stem);
            const isBusy = downloadingUid === item.uid;
            return (
              <div
                key={item.uid}
                className='border-base-200 bg-base-100 flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5'
              >
                <div className='min-w-0 flex-1'>
                  <div className='text-base-content truncate text-sm font-medium'>{item.name}</div>
                  <div className='text-base-content/60 mt-0.5 flex items-center gap-2 text-[11px]'>
                    <span className='bg-base-200 rounded px-1.5 py-0.5'>
                      {item.category_name || '其他'}
                    </span>
                    <span className='tabular-nums'>{item.size_label}</span>
                  </div>
                </div>
                <button
                  type='button'
                  disabled={isInstalled || !!downloadingUid}
                  onClick={() => void handleDownload(item)}
                  className={clsx(
                    'btn btn-xs shrink-0 gap-1 rounded-lg',
                    isInstalled ? 'btn-ghost text-success' : 'btn-outline border-base-300',
                  )}
                >
                  {isBusy ? (
                    <>
                      <span className='loading loading-spinner loading-xs' />
                      <span>安装中</span>
                    </>
                  ) : isInstalled ? (
                    <>
                      <MdCheck className='h-3.5 w-3.5' />
                      <span>已安装</span>
                    </>
                  ) : (
                    <>
                      <MdDownload className='h-3.5 w-3.5' />
                      <span>下载</span>
                    </>
                  )}
                </button>
              </div>
            );
          })}
          {!loading && filtered.length === 0 && (
            <div className='text-base-content/50 py-6 text-center text-xs'>未找到匹配的字体</div>
          )}
        </div>
      )}
    </div>
  );
};

export default OnlineFontStore;
