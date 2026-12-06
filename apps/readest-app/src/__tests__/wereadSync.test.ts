import { beforeEach, describe, expect, test } from 'vitest';
import {
  absorbSetCookies,
  encodeWeReadBookId,
  getWeReadWebReaderUrl,
  loadWeReadSession,
  normalizeCookieHeader,
  saveWeReadSession,
  toReadFlowWeReadBooks,
} from '@/services/weread/wereadClient';
import {
  loadPendingWeReadStats,
  localizeWeReadHighlightToRange,
  mergeWeReadNotes,
  nextNoteRevision,
  pushWeReadStats,
  recordWeReadSessionSegment,
  resetWeReadAccountSyncIds,
} from '@/services/weread/wereadSync';
import type { WeReadHighlight } from '@/services/weread/wereadTypes';

describe('wereadClient cookie helpers (Moon cookie_login port)', () => {
  test('normalizes cookie pairs and absorbs Set-Cookie updates cleanly', () => {
    const base = normalizeCookieHeader('wr_vid=12345; bad token=x; wr_skey=abc;\nwr_name=Alex');
    expect(base).toBe('wr_name=Alex; wr_skey=abc; wr_vid=12345');

    const updated = absorbSetCookies(base, [
      'wr_skey=xyz; Path=/; HttpOnly',
      'wr_name=; Max-Age=0',
    ]);
    expect(updated).toBe('wr_skey=xyz; wr_vid=12345');
  });

  test('persists and loads webview-mode WeRead session with empty raw cookie', () => {
    saveWeReadSession({
      cookie: '',
      authMode: 'webview',
      userName: '微信读书已扫码账号',
      verifiedAt: 1700000000000,
    });
    const loaded = loadWeReadSession();
    expect(loaded?.authMode).toBe('webview');
    expect(loaded?.userName).toBe('微信读书已扫码账号');
  });

  test('encodes WeRead bookId into web reader strId and maps shelf books into library Book rows', () => {
    const numEncoded = encodeWeReadBookId('3300012345');
    expect(numEncoded).not.toBe('3300012345');
    expect(numEncoded.length).toBeGreaterThanOrEqual(23);
    expect(numEncoded).toMatch(/^[0-9a-z]+$/);
    expect(getWeReadWebReaderUrl('3300012345')).toBe(
      `https://weread.qq.com/web/reader/${numEncoded}`,
    );

    const cbEncoded = encodeWeReadBookId('CB_12345');
    expect(cbEncoded.length).toBeGreaterThanOrEqual(23);

    const shelfBooks = toReadFlowWeReadBooks([
      {
        bookId: '3300012345',
        title: '三体',
        author: '刘慈欣',
        cover: 'https://wfqqreader-1252317822.image.myqcloud.com/cover/t6_1.jpg',
        progress: 42,
      },
    ]);
    expect(shelfBooks).toHaveLength(1);
    expect(shelfBooks[0]!.hash).toBe('weread_3300012345');
    expect(shelfBooks[0]!.format).toBe('WEREAD');
    expect(shelfBooks[0]!.groupName).toBe('微信读书');
    expect(shelfBooks[0]!.url).toBe(`https://weread.qq.com/web/reader/${numEncoded}`);
    expect(shelfBooks[0]!.progress).toEqual([42, 100]);
  });
});

describe('wereadSync — stats concurrency mutex & partial confirmation (Moon stats.lua port)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test('discards <1s noise and retains unconfirmed rows on partial failure', async () => {
    expect(recordWeReadSessionSegment('book1', 1, 0)).toBeNull();
    const row1 = recordWeReadSessionSegment('book1', 1, 45, 1000)!;
    const row2 = recordWeReadSessionSegment('book1', 2, 60, 1050)!;
    expect(loadPendingWeReadStats()).toHaveLength(2);

    // Partial confirmation: only row1 accepted -> row2 stays queued for retry without doubling row1
    const res = await pushWeReadStats(async () => ({ syncedIds: [row1.id] }));
    expect(res).toEqual({ status: 'done', confirmed: 1 });

    const remaining = loadPendingWeReadStats();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]!.id).toBe(row2.id);
  });

  test('blocks overlapping in-flight stats pushes with busy status', async () => {
    recordWeReadSessionSegment('book2', 1, 90, 2000);
    let releaseUpload!: () => void;
    const firstPush = pushWeReadStats(
      () =>
        new Promise((resolve) => {
          releaseUpload = () => resolve({ syncedIds: [] });
        }),
    );

    const concurrentPush = await pushWeReadStats(async () => ({ syncedIds: [] }));
    expect(concurrentPush).toEqual({ status: 'busy', confirmed: 0 });

    releaseUpload();
    await firstPush;
  });
});

describe('wereadSync — defensive sharded notes merge & DOM localization (Moon note.lua port)', () => {
  test('never wipes local highlights when non-authoritative remote returns empty', () => {
    const rev1 = nextNoteRevision(1700000000);
    const rev2 = nextNoteRevision(1700000000);
    expect(rev2).toBeGreaterThan(rev1);

    const local: WeReadHighlight[] = [
      {
        id: 'n1',
        bookId: 'b1',
        chapterIdx: 3,
        markText: '真正重要的句子应当保留。',
        revision: rev1,
        updatedAt: 1700000000000,
        synced: true,
      },
    ];

    expect(mergeWeReadNotes(local, [], false)).toHaveLength(1);
    expect(mergeWeReadNotes(local, [], true)).toHaveLength(0);

    const reset = resetWeReadAccountSyncIds(local);
    expect(reset[0]!.synced).toBe(false);
    expect(reset[0]!.markText).toBe('真正重要的句子应当保留。');
  });

  test('localizes a remote WeRead highlight across inline markup to a live Range', () => {
    const doc = new DOMParser().parseFromString(
      `<html><body><p>前文内容，这是一段包含<em>强调样式</em>的金色笔记，末尾继续。</p></body></html>`,
      'text/html',
    );
    const range = localizeWeReadHighlightToRange(doc, '这是一段包含强调样式的金色笔记');
    expect(range).not.toBeNull();
    expect(range!.toString()).toBe('这是一段包含强调样式的金色笔记');
  });
});
