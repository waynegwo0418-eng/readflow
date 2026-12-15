// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  checkConnection,
  listDirectory,
  type WebDAVConfig,
} from '@/services/sync/providers/webdav/client';

/**
 * Tests for the PROPFIND listing parser, focused on the metadata fields
 * that drive the browser's sort/search. `getcontentlength` /
 * `getlastmodified` were already parsed; `creationdate` was added so the
 * browser can offer "sort by date created". Servers that omit the
 * property must still produce a valid entry with `created === undefined`.
 */

const ORIGINAL_FETCH = globalThis.fetch;

const config: WebDAVConfig = {
  serverUrl: 'https://dav.example.com',
  username: 'alice',
  password: 'secret',
};

const multistatus = (inner: string): string =>
  `<?xml version="1.0" encoding="utf-8"?>
<D:multistatus xmlns:D="DAV:">
  <D:response>
    <D:href>/books/</D:href>
    <D:propstat>
      <D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop>
      <D:status>HTTP/1.1 200 OK</D:status>
    </D:propstat>
  </D:response>
  ${inner}
</D:multistatus>`;

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH;
  vi.restoreAllMocks();
});

describe('listDirectory metadata parsing', () => {
  test('requests creationdate in the PROPFIND body', async () => {
    fetchMock.mockResolvedValueOnce(new Response(multistatus(''), { status: 207 }));
    await listDirectory(config, '/books');
    const [, init] = fetchMock.mock.calls[0]!;
    expect(init?.method).toBe('PROPFIND');
    expect(String(init?.body)).toContain('creationdate');
  });

  test('parses creationdate, getlastmodified and getcontentlength for a file', async () => {
    const fileResponse = `
      <D:response>
        <D:href>/books/novel.epub</D:href>
        <D:propstat>
          <D:prop>
            <D:resourcetype/>
            <D:getcontentlength>1234</D:getcontentlength>
            <D:getlastmodified>Mon, 15 Jan 2024 10:30:00 GMT</D:getlastmodified>
            <D:creationdate>2023-12-01T08:00:00Z</D:creationdate>
          </D:prop>
          <D:status>HTTP/1.1 200 OK</D:status>
        </D:propstat>
      </D:response>`;
    fetchMock.mockResolvedValueOnce(new Response(multistatus(fileResponse), { status: 207 }));

    const entries = await listDirectory(config, '/books');
    expect(entries).toHaveLength(1);
    const entry = entries[0]!;
    expect(entry.name).toBe('novel.epub');
    expect(entry.isDirectory).toBe(false);
    expect(entry.size).toBe(1234);
    expect(entry.lastModified).toBe('Mon, 15 Jan 2024 10:30:00 GMT');
    expect(entry.created).toBe('2023-12-01T08:00:00Z');
  });

  test('leaves created undefined when the server omits creationdate', async () => {
    const dirResponse = `
      <D:response>
        <D:href>/books/sub/</D:href>
        <D:propstat>
          <D:prop>
            <D:resourcetype><D:collection/></D:resourcetype>
            <D:getlastmodified>Mon, 15 Jan 2024 10:30:00 GMT</D:getlastmodified>
          </D:prop>
          <D:status>HTTP/1.1 200 OK</D:status>
        </D:propstat>
      </D:response>`;
    fetchMock.mockResolvedValueOnce(new Response(multistatus(dirResponse), { status: 207 }));

    const entries = await listDirectory(config, '/books');
    expect(entries).toHaveLength(1);
    const entry = entries[0]!;
    expect(entry.name).toBe('sub');
    expect(entry.isDirectory).toBe(true);
    expect(entry.created).toBeUndefined();
  });
});

describe('listDirectory href decoding', () => {
  test('decodes XML entities in an rclone-style href', async () => {
    const fileResponse = `
      <D:response>
        <D:href>/books/Health%20&amp;%20Life.epub</D:href>
        <D:propstat>
          <D:prop><D:resourcetype/></D:prop>
          <D:status>HTTP/1.1 200 OK</D:status>
        </D:propstat>
      </D:response>`;
    fetchMock.mockResolvedValueOnce(new Response(multistatus(fileResponse), { status: 207 }));

    const entries = await listDirectory(config, '/books');
    expect(entries).toHaveLength(1);
    expect(entries[0]!.name).toBe('Health & Life.epub');
    expect(entries[0]!.path).toBe('/books/Health & Life.epub');
  });
});

describe('checkConnection with autoCreateRoot', () => {
  test('returns ROOT_NOT_FOUND on 404 by default without MKCOL', async () => {
    fetchMock.mockResolvedValueOnce(new Response('', { status: 404 }));
    const res = await checkConnection(config, '/ReadFlow');
    expect(res.success).toBe(false);
    expect(res.code).toBe('ROOT_NOT_FOUND');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('creates missing nested directory via MKCOL and succeeds when autoCreateRoot is true', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(new Response('', { status: 201 }))
      .mockResolvedValueOnce(new Response('', { status: 201 }))
      .mockResolvedValueOnce(new Response(multistatus(''), { status: 207 }));

    const res = await checkConnection(config, '/apps/ReadFlow', { autoCreateRoot: true });
    expect(res.success).toBe(true);
    expect(fetchMock.mock.calls.map((c) => [c[0], c[1]?.method])).toEqual([
      ['https://dav.example.com/apps/ReadFlow', 'PROPFIND'],
      ['https://dav.example.com/apps', 'MKCOL'],
      ['https://dav.example.com/apps/ReadFlow', 'MKCOL'],
      ['https://dav.example.com/apps/ReadFlow', 'PROPFIND'],
    ]);
  });

  test('surfaces AUTH_FAILED when credentials are rejected', async () => {
    fetchMock.mockResolvedValueOnce(new Response('', { status: 401 }));
    const res = await checkConnection(config, '/ReadFlow', { autoCreateRoot: true });
    expect(res.success).toBe(false);
    expect(res.code).toBe('AUTH_FAILED');
  });
});

describe('listDirectory percent-encoded serverUrl base path', () => {
  test('strips percent-encoded UTF-8 server base path cleanly without duplication', async () => {
    const encodedBaseConfig: WebDAVConfig = {
      ...config,
      serverUrl: 'https://dav.example.com/dav/%E6%88%91%E7%9A%84%E4%B9%A6',
    };
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<D:multistatus xmlns:D="DAV:">
  <D:response>
    <D:href>/dav/%E6%88%91%E7%9A%84%E4%B9%A6/ReadFlow/</D:href>
    <D:propstat>
      <D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop>
      <D:status>HTTP/1.1 200 OK</D:status>
    </D:propstat>
  </D:response>
  <D:response>
    <D:href>/dav/%E6%88%91%E7%9A%84%E4%B9%A6/ReadFlow/book.epub</D:href>
    <D:propstat>
      <D:prop><D:resourcetype/></D:prop>
      <D:status>HTTP/1.1 200 OK</D:status>
    </D:propstat>
  </D:response>
</D:multistatus>`;
    fetchMock.mockResolvedValueOnce(new Response(xml, { status: 207 }));

    const entries = await listDirectory(encodedBaseConfig, '/ReadFlow');
    expect(entries).toHaveLength(1);
    expect(entries[0]!.path).toBe('/ReadFlow/book.epub');
  });

  test('normalizes Windows backslashes and decodes numeric XML entities with dashed prefixes', async () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<dav-1:multistatus xmlns:dav-1="DAV:">
  <dav-1:response>
    <dav-1:href>/Books/Novels/</dav-1:href>
    <dav-1:propstat>
      <dav-1:prop><dav-1:resourcetype><dav-1:collection/></dav-1:resourcetype></dav-1:prop>
      <dav-1:status>HTTP/1.1 200 OK</dav-1:status>
    </dav-1:propstat>
  </dav-1:response>
  <dav-1:response>
    <dav-1:href>/Books/Novels/Tom&#32;&#38;&#32;Jerry&#x27;s.epub</dav-1:href>
    <dav-1:propstat>
      <dav-1:prop><dav-1:resourcetype/></dav-1:prop>
      <dav-1:status>HTTP/1.1 200 OK</dav-1:status>
    </dav-1:propstat>
  </dav-1:response>
</dav-1:multistatus>`;
    fetchMock.mockResolvedValueOnce(new Response(xml, { status: 207 }));

    const entries = await listDirectory(config, '\\Books\\Novels');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://dav.example.com/Books/Novels/');
    expect(entries).toHaveLength(1);
    expect(entries[0]!.name).toBe("Tom & Jerry's.epub");
    expect(entries[0]!.path).toBe("/Books/Novels/Tom & Jerry's.epub");
  });
});
