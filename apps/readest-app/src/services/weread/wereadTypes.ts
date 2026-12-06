export interface WeReadSession {
  cookie: string;
  authMode?: 'cookie' | 'webview';
  vid?: string;
  userName?: string;
  verifiedAt: number;
}

export interface WeReadBook {
  bookId: string;
  title: string;
  author: string;
  cover?: string;
  progress?: number;
  chapterIdx?: number;
  readingTimeSec?: number;
  isPersonalUpload?: boolean;
}

export interface WeReadChapter {
  chapterUid: number;
  chapterIdx: number;
  title: string;
  level: number;
}

export interface WeReadHighlight {
  id: string;
  bookId: string;
  chapterIdx: number;
  markText: string;
  noteContent?: string;
  range?: string;
  revision: number;
  updatedAt: number;
  deletedAt?: number;
  synced?: boolean;
  remoteBookmarkId?: string;
}

export interface WeReadStatsRow {
  id: string;
  bookId: string;
  chapterIdx: number;
  startTimeSec: number;
  durationSec: number;
  syncStatus: 0 | 1;
}

export interface WeReadStatsPushResult {
  syncedIds?: string[];
}
