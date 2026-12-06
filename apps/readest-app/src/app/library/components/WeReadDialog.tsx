'use client';

import clsx from 'clsx';
import React, { useEffect, useMemo, useState } from 'react';
import {
  MdClose,
  MdCloudSync,
  MdLogout,
  MdMenuBook,
  MdOpenInBrowser,
  MdQrCode2,
  MdSearch,
  MdTimer,
} from 'react-icons/md';
import Dialog from '@/components/Dialog';
import { isTauriAppPlatform } from '@/services/environment';
import { useEnv } from '@/context/EnvContext';
import { useTranslation } from '@/hooks/useTranslation';
import { useLibraryStore } from '@/store/libraryStore';
import { eventDispatcher } from '@/utils/event';
import { openWebBrowser } from '@/services/webBrowser/webBrowser';
import { getWebBrowserOptions } from '@/services/webBrowser/webBrowserOptions';
import {
  detectWeReadBrowserSession,
  fetchWeReadBookmarks,
  fetchWeReadShelf,
  getWeReadWebReaderUrl,
  loadWeReadSession,
  reportWeReadReadingTime,
  saveWeReadSession,
  toReadFlowWeReadBooks,
  verifyWeReadCookie,
} from '@/services/weread/wereadClient';
import {
  loadLocalWeReadNotes,
  loadPendingWeReadStats,
  mergeWeReadNotes,
  pushWeReadStats,
  saveLocalWeReadNotes,
} from '@/services/weread/wereadSync';
import type { WeReadBook, WeReadHighlight, WeReadSession } from '@/services/weread/wereadTypes';

interface WeReadDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

const WeReadDialog: React.FC<WeReadDialogProps> = ({ isOpen, onClose }) => {
  const { appService, envConfig } = useEnv();
  const { updateBooks } = useLibraryStore();
  const _ = useTranslation();

  const [session, setSession] = useState<WeReadSession | null>(() => loadWeReadSession());
  const [cookieInput, setCookieInput] = useState('');
  const [books, setBooks] = useState<WeReadBook[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [error, setError] = useState('');
  const [selectedBook, setSelectedBook] = useState<WeReadBook | null>(null);
  const [notes, setNotes] = useState<WeReadHighlight[]>([]);
  const [pendingStatsCount, setPendingStatsCount] = useState(0);

  const refreshShelf = async (activeSession: WeReadSession) => {
    setLoading(true);
    setError('');
    try {
      const list = await fetchWeReadShelf(activeSession);
      setBooks(list);
      const libraryBooks = toReadFlowWeReadBooks(list);
      await updateBooks(envConfig, libraryBooks);
      setStatusMsg(`已同步 ${list.length} 本微信读书书籍至主书架（「微信读书」分组）`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '拉取书架失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setPendingStatsCount(loadPendingWeReadStats().filter((r) => r.syncStatus === 0).length);
    const saved = loadWeReadSession();
    setSession(saved);
    if (saved) {
      void refreshShelf(saved);
    }
  }, [isOpen]);

  const filteredBooks = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return books;
    return books.filter(
      (b) => b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q),
    );
  }, [books, query]);

  const handleDetectWebViewSession = async () => {
    setLoading(true);
    setError('');
    setStatusMsg('正在同步扫码登录态并拉取书架…');
    try {
      const detected = await detectWeReadBrowserSession();
      if (!detected) {
        setStatusMsg('');
        setError(
          '未检测到有效微信读书登录态，请在弹出页完成扫码并确认能看到书架后关闭浏览器重试。',
        );
        return;
      }
      setSession(detected);
      await refreshShelf(detected);
    } catch (err) {
      setError(err instanceof Error ? err.message : '同步扫码会话失败');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenWeReadBrowserLogin = async () => {
    if (!isTauriAppPlatform()) {
      window.open('https://weread.qq.com', '_blank', 'noopener,noreferrer');
      setStatusMsg('已在新标签打开微信读书官网，扫码登录后复制浏览器 Cookie 粘贴到下方即可接入。');
      return;
    }
    try {
      const opts = getWebBrowserOptions(_, !!appService?.isEink);
      await openWebBrowser('https://weread.qq.com', opts);
      await handleDetectWebViewSession();
    } catch (err) {
      setError(err instanceof Error ? err.message : '无法启动内置浏览器');
    }
  };

  const handleVerifyCookie = async () => {
    if (!cookieInput.trim()) return;
    setLoading(true);
    setError('');
    try {
      const nextSession = await verifyWeReadCookie(cookieInput);
      setSession(nextSession);
      setCookieInput('');
      await refreshShelf(nextSession);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cookie 校验失败');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    saveWeReadSession(null);
    setSession(null);
    setBooks([]);
    setSelectedBook(null);
    setNotes([]);
    setStatusMsg('已退出当前微信读书会话，本地已缓存的划线与笔记保留不受影响。');
  };

  const handleSyncBookNotes = async (book: WeReadBook) => {
    if (!session) return;
    setSelectedBook(book);
    setLoading(true);
    setError('');
    try {
      const remote = await fetchWeReadBookmarks(session, book.bookId);
      const local = loadLocalWeReadNotes(book.bookId);
      const merged = mergeWeReadNotes(local, remote, true);
      saveLocalWeReadNotes(book.bookId, merged);
      setNotes(merged);
      setStatusMsg(`《${book.title}》划线已同步（共 ${merged.length} 条）`);
    } catch (err) {
      const local = loadLocalWeReadNotes(book.bookId);
      setNotes(local);
      setError(err instanceof Error ? err.message : '同步划线失败');
    } finally {
      setLoading(false);
    }
  };

  const handlePushStats = async () => {
    if (!session) return;
    setLoading(true);
    setError('');
    try {
      const res = await pushWeReadStats((batch) => reportWeReadReadingTime(session, batch));
      setPendingStatsCount(loadPendingWeReadStats().filter((r) => r.syncStatus === 0).length);
      if (res.status === 'empty') {
        setStatusMsg('暂无待上报的本地阅读时长记录');
      } else if (res.status === 'busy') {
        setStatusMsg('阅读时长正在同步中，已拦截并发重推防翻倍');
      } else {
        setStatusMsg(`已安全同步 ${res.confirmed} 条阅读时长会话（幂等去重）`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '阅读时长上报失败');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenBook = async (book: WeReadBook) => {
    const url = getWeReadWebReaderUrl(book.bookId);
    if (!isTauriAppPlatform()) {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    try {
      const opts = getWebBrowserOptions(_, !!appService?.isEink);
      await openWebBrowser(url, opts);
      eventDispatcher.dispatch('toast', {
        type: 'info',
        message: `已打开微信读书《${book.title}》`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '打开微信读书阅读页失败');
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      boxClassName='sm:max-w-[540px]'
      contentClassName='p-4 sm:p-5'
    >
      <div className='flex w-full flex-col gap-3'>
        <div className='border-base-200 flex items-center justify-between border-b pb-2.5'>
          <div className='flex items-center gap-2'>
            <MdMenuBook className='text-primary h-5 w-5' />
            <h2 className='text-base font-semibold'>微信读书书源（月读同步架构）</h2>
          </div>
          <button type='button' onClick={onClose} className='btn btn-ghost btn-sm btn-circle'>
            <MdClose className='h-5 w-5' />
          </button>
        </div>

        {!session ? (
          <div className='space-y-3 text-xs'>
            <p className='text-base-content/75 leading-relaxed'>
              点击下方按钮打开微信读书扫码登录，在弹出页面完成登录并看到书架后直接关闭页面，系统将自动复用内置浏览器会话拉取书架。正版书籍将在受保护页面内打开，绝不破解
              DRM。
            </p>

            <button
              type='button'
              disabled={loading}
              onClick={() => void handleOpenWeReadBrowserLogin()}
              className='btn btn-primary btn-sm w-full gap-1.5 rounded-xl'
            >
              <MdQrCode2 className='h-4 w-4' />
              <span>打开微信读书扫码登录</span>
            </button>

            {isTauriAppPlatform() && (
              <button
                type='button'
                disabled={loading}
                onClick={() => void handleDetectWebViewSession()}
                className='btn btn-outline border-base-300 btn-sm w-full gap-1.5 rounded-xl'
              >
                <MdCloudSync className='h-4 w-4' />
                <span>{loading ? '正在读取书架…' : '已扫码，直接同步书架'}</span>
              </button>
            )}

            <details className='border-base-200 rounded-xl border p-2.5'>
              <summary className='text-base-content/70 cursor-pointer select-none font-medium'>
                高级：手动粘贴 Cookie（桌面网页备用）
              </summary>
              <div className='mt-2.5 space-y-2'>
                <textarea
                  rows={3}
                  value={cookieInput}
                  onChange={(e) => setCookieInput(e.target.value)}
                  placeholder='粘贴 Cookie（需包含 wr_vid=...; wr_skey=... ）'
                  className='textarea textarea-bordered border-base-300 bg-base-100 w-full rounded-xl text-xs'
                />
                <button
                  type='button'
                  disabled={loading || !cookieInput.trim()}
                  onClick={() => void handleVerifyCookie()}
                  className='btn btn-outline border-base-300 btn-sm w-full rounded-xl'
                >
                  {loading ? '正在校验 Cookie…' : '校验并绑定微信读书书架'}
                </button>
              </div>
            </details>
          </div>
        ) : (
          <div className='space-y-3'>
            <div className='border-base-200 bg-base-200/40 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs'>
              <div>
                <span className='font-semibold'>已登录：</span>
                <span>{session.userName || session.vid || '微信读书用户'}</span>
              </div>
              <div className='flex items-center gap-1.5'>
                <button
                  type='button'
                  onClick={() => void refreshShelf(session)}
                  disabled={loading}
                  className='btn btn-ghost btn-xs gap-1 rounded-lg'
                >
                  <MdCloudSync className='h-3.5 w-3.5' />
                  <span>刷新书架</span>
                </button>
                <button
                  type='button'
                  onClick={() => void handlePushStats()}
                  disabled={loading}
                  className='btn btn-ghost btn-xs gap-1 rounded-lg'
                  title='单源在飞锁 + syncedIds 幂等确认防翻倍'
                >
                  <MdTimer className='h-3.5 w-3.5' />
                  <span>同步时长{pendingStatsCount > 0 ? ` (${pendingStatsCount})` : ''}</span>
                </button>
                <button
                  type='button'
                  onClick={handleLogout}
                  className='btn btn-ghost btn-xs text-error gap-1 rounded-lg'
                >
                  <MdLogout className='h-3.5 w-3.5' />
                  <span>退出</span>
                </button>
              </div>
            </div>

            <label className='input input-sm border-base-300 bg-base-100 flex items-center gap-2 rounded-xl border px-3'>
              <MdSearch className='text-base-content/50 h-4 w-4' />
              <input
                type='text'
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder='筛选书名或作者…'
                className='w-full bg-transparent text-xs outline-none'
              />
            </label>

            <div className='max-h-[38vh] space-y-2 overflow-y-auto pe-1'>
              {filteredBooks.map((book) => (
                <div
                  key={book.bookId}
                  className={clsx(
                    'border-base-200 bg-base-100 flex items-center justify-between gap-3 rounded-xl border p-2.5',
                    selectedBook?.bookId === book.bookId && 'border-primary/60',
                  )}
                >
                  <div className='min-w-0 flex-1'>
                    <div className='truncate text-xs font-semibold'>{book.title}</div>
                    <div className='text-base-content/60 mt-0.5 flex items-center gap-2 text-[11px]'>
                      <span className='truncate'>{book.author}</span>
                      {typeof book.progress === 'number' && <span>进度 {book.progress}%</span>}
                    </div>
                  </div>
                  <div className='flex shrink-0 items-center gap-1.5'>
                    <button
                      type='button'
                      onClick={() => void handleSyncBookNotes(book)}
                      className='btn btn-ghost btn-xs border-base-300 rounded-lg border'
                    >
                      同步划线
                    </button>
                    <button
                      type='button'
                      onClick={() => void handleOpenBook(book)}
                      className='btn btn-primary btn-xs gap-1 rounded-lg'
                    >
                      <MdOpenInBrowser className='h-3.5 w-3.5' />
                      <span>阅读</span>
                    </button>
                  </div>
                </div>
              ))}
              {!loading && filteredBooks.length === 0 && (
                <div className='text-base-content/50 py-6 text-center text-xs'>暂无匹配书籍</div>
              )}
            </div>

            {selectedBook && (
              <div className='border-base-200 bg-base-200/30 rounded-xl border p-2.5'>
                <div className='mb-1.5 text-xs font-semibold'>
                  《{selectedBook.title}》本地合并划线（{notes.length} 条）
                </div>
                <div className='max-h-28 space-y-1.5 overflow-y-auto text-[11px]'>
                  {notes.slice(0, 20).map((n) => (
                    <div key={n.id} className='border-base-300/70 border-l-2 pl-2 leading-relaxed'>
                      {n.markText}
                    </div>
                  ))}
                  {notes.length === 0 && <div className='text-base-content/50'>本书暂无划线</div>}
                </div>
              </div>
            )}
          </div>
        )}

        {statusMsg && <div className='text-primary text-[11px]'>{statusMsg}</div>}
        {error && (
          <div className='border-error/40 bg-error/10 text-error rounded-xl border px-3 py-2 text-xs'>
            {error}
          </div>
        )}
      </div>
    </Dialog>
  );
};

export default WeReadDialog;
