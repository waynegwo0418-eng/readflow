// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { BlobWriter, TextReader, Uint8ArrayReader, ZipWriter } from '@zip.js/zip.js';
import {
  inspectEpubComicImages,
  isImageFilename,
  naturalSortCompare,
  openCbzComicArchive,
  openEpubComicArchive,
  resolveZipRelativePath,
} from '@/app/reader/comic/comicArchive';

async function buildZipFile(
  filename: string,
  entries: Array<{ name: string; content: string | Uint8Array }>,
): Promise<File> {
  const writer = new ZipWriter(new BlobWriter('application/zip'));
  for (const entry of entries) {
    const reader =
      typeof entry.content === 'string'
        ? new TextReader(entry.content)
        : new Uint8ArrayReader(entry.content);
    await writer.add(entry.name, reader);
  }
  const blob = await writer.close();
  return new File([blob], filename, { type: 'application/zip' });
}

describe('comicArchive helpers & extractors', () => {
  it('filters valid image filenames and ignores macOS artifacts and hidden files', () => {
    expect(isImageFilename('001.jpg')).toBe(true);
    expect(isImageFilename('chapter/page_10.PNG')).toBe(true);
    expect(isImageFilename('images/spread.webp')).toBe(true);
    expect(isImageFilename('__MACOSX/._001.jpg')).toBe(false);
    expect(isImageFilename('.DS_Store')).toBe(false);
    expect(isImageFilename('ComicInfo.xml')).toBe(false);
  });

  it('sorts filenames in natural numeric order', () => {
    const sorted = ['page10.jpg', 'page2.jpg', 'page1.jpg'].sort(naturalSortCompare);
    expect(sorted).toEqual(['page1.jpg', 'page2.jpg', 'page10.jpg']);
  });

  it('resolves relative paths inside zip archives cleanly', () => {
    expect(resolveZipRelativePath('OEBPS/Text/ch1.xhtml', '../Images/001.jpg')).toBe(
      'OEBPS/Images/001.jpg',
    );
    expect(resolveZipRelativePath('OEBPS/content.opf', 'Text/page1.xhtml#top')).toBe(
      'OEBPS/Text/page1.xhtml',
    );
  });

  it('reads CBZ image pages in natural order lazily', async () => {
    const file = await buildZipFile('manga.cbz', [
      { name: '__MACOSX/._1.jpg', content: new Uint8Array([1, 2]) },
      { name: '010.png', content: new Uint8Array([10]) },
      { name: '002.jpg', content: new Uint8Array([2]) },
      { name: '001.jpg', content: new Uint8Array([1]) },
    ]);

    const archive = await openCbzComicArchive(file);
    expect(archive.kind).toBe('cbz');
    expect(archive.pageCount).toBe(3);
    expect(archive.getPageLabel(0)).toBe('001.jpg');
    expect(archive.getPageLabel(1)).toBe('002.jpg');
    expect(archive.getPageLabel(2)).toBe('010.png');

    const firstBlob = await archive.loadBlob(0);
    expect(new Uint8Array(await firstBlob.arrayBuffer())).toEqual(new Uint8Array([1]));
    await archive.dispose();
  });

  it('extracts EPUB comic images following spine reading order', async () => {
    const epub = await buildZipFile('comic.epub', [
      {
        name: 'META-INF/container.xml',
        content: `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
      },
      {
        name: 'OEBPS/content.opf',
        content: `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><manifest><item id="p2" href="Text/p2.xhtml" media-type="application/xhtml+xml"/><item id="p1" href="Text/p1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="p1"/><itemref idref="p2"/></spine></package>`,
      },
      {
        name: 'OEBPS/Text/p1.xhtml',
        content: `<html><body><img src="../Images/b_second_name_first.jpg"/></body></html>`,
      },
      {
        name: 'OEBPS/Text/p2.xhtml',
        content: `<html><body><img src="../Images/a_first_name_second.png"/></body></html>`,
      },
      { name: 'OEBPS/Images/a_first_name_second.png', content: new Uint8Array([99]) },
      { name: 'OEBPS/Images/b_second_name_first.jpg', content: new Uint8Array([11]) },
    ]);

    const summary = await inspectEpubComicImages(epub);
    expect(summary).toEqual({ pageCount: 2, isLikelyComic: true });

    const archive = await openEpubComicArchive(epub);
    expect(archive.kind).toBe('epub');
    expect(archive.pageCount).toBe(2);
    expect(archive.getPageLabel(0)).toBe('b_second_name_first.jpg');
    expect(archive.getPageLabel(1)).toBe('a_first_name_second.png');
    await archive.dispose();
  });
});
