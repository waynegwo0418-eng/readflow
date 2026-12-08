import { configureZip } from '@/utils/zip';

export interface ComicArchive {
  kind: 'cbz' | 'epub';
  pageCount: number;
  getPageLabel: (index: number) => string;
  loadBlob: (index: number) => Promise<Blob>;
  dispose: () => Promise<void>;
}

const IMAGE_EXTENSIONS = /\.(avif|bmp|gif|jpe?g|png|webp)$/i;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function isImageFilename(filename: string): boolean {
  const normalized = filename.replace(/\\/g, '/');
  if (!normalized || normalized.endsWith('/')) return false;
  const segments = normalized.split('/');
  if (segments.some((seg) => seg === '__MACOSX' || seg.startsWith('.'))) {
    return false;
  }
  return IMAGE_EXTENSIONS.test(normalized);
}

export function naturalSortCompare(a: string, b: string): number {
  return collator.compare(a, b);
}

export function resolveZipRelativePath(baseHref: string, relHref: string): string {
  const cleanRel = relHref.split('#')[0]?.split('?')[0]?.trim() ?? '';
  if (!cleanRel) return '';
  if (cleanRel.startsWith('/')) {
    return cleanRel.replace(/^\/+/, '');
  }
  const baseParts = baseHref.replace(/\\/g, '/').split('/');
  baseParts.pop();
  const segments = [...baseParts, ...cleanRel.replace(/\\/g, '/').split('/')];
  const resolved: string[] = [];
  for (const seg of segments) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      resolved.pop();
    } else {
      resolved.push(seg);
    }
  }
  return resolved.join('/');
}

type ZipEntry = import('@zip.js/zip.js').Entry;

const buildEntryMap = (entries: ZipEntry[]) => {
  const exact = new Map<string, ZipEntry>();
  const lower = new Map<string, ZipEntry>();
  for (const entry of entries) {
    if (entry.directory) continue;
    const key = entry.filename.replace(/\\/g, '/');
    exact.set(key, entry);
    lower.set(key.toLowerCase(), entry);
  }
  return {
    get: (path: string): ZipEntry | undefined => {
      const normalized = path.replace(/\\/g, '/');
      const direct = exact.get(normalized) ?? lower.get(normalized.toLowerCase());
      if (direct) return direct;
      try {
        const decoded = decodeURIComponent(normalized);
        return exact.get(decoded) ?? lower.get(decoded.toLowerCase());
      } catch {
        return undefined;
      }
    },
  };
};

const mimeFromFilename = (filename: string): string => {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.avif')) return 'image/avif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  return 'image/jpeg';
};

async function openZip(file: File) {
  const { ZipReader, BlobReader, BlobWriter, TextWriter } = await import('@zip.js/zip.js');
  await configureZip();
  const reader = new ZipReader(new BlobReader(file));
  const entries = await reader.getEntries();
  return { reader, entries, BlobWriter, TextWriter };
}

function createArchiveFromEntries(
  kind: 'cbz' | 'epub',
  imageEntries: ZipEntry[],
  dispose: () => Promise<void>,
  BlobWriter: typeof import('@zip.js/zip.js').BlobWriter,
): ComicArchive {
  return {
    kind,
    pageCount: imageEntries.length,
    getPageLabel: (index) => {
      const name = imageEntries[index]?.filename ?? '';
      return name.split('/').pop() || `${index + 1}`;
    },
    loadBlob: async (index) => {
      const entry = imageEntries[index];
      if (!entry || entry.directory || !('getData' in entry)) {
        throw new Error(`Comic page ${index} not found`);
      }
      return entry.getData(new BlobWriter(mimeFromFilename(entry.filename)));
    },
    dispose,
  };
}

export async function openCbzComicArchive(file: File): Promise<ComicArchive> {
  const { reader, entries, BlobWriter } = await openZip(file);
  const imageEntries = entries
    .filter((e) => !e.directory && isImageFilename(e.filename))
    .sort((a, b) => naturalSortCompare(a.filename, b.filename));
  return createArchiveFromEntries('cbz', imageEntries, () => reader.close(), BlobWriter);
}

const parseXmlSafe = (xml: string, mime: 'application/xml' | 'text/html' = 'application/xml') => {
  if (typeof DOMParser === 'undefined') return null;
  try {
    return new DOMParser().parseFromString(xml, mime);
  } catch {
    return null;
  }
};

async function resolveEpubOrderedEntries(
  entries: ZipEntry[],
  TextWriter: typeof import('@zip.js/zip.js').TextWriter,
): Promise<ZipEntry[]> {
  const lookup = buildEntryMap(entries);
  const fallbackImages = () =>
    entries
      .filter((e) => !e.directory && isImageFilename(e.filename))
      .sort((a, b) => naturalSortCompare(a.filename, b.filename));

  const containerEntry = lookup.get('META-INF/container.xml');
  if (!containerEntry || containerEntry.directory || !('getData' in containerEntry)) {
    return fallbackImages();
  }

  const containerXml = await containerEntry.getData(new TextWriter());
  const containerDoc = parseXmlSafe(containerXml, 'application/xml');
  const rootfilePath =
    containerDoc?.querySelector('rootfile')?.getAttribute('full-path') ||
    containerXml.match(/full-path=["']([^"']+)["']/i)?.[1];
  if (!rootfilePath) return fallbackImages();

  const opfEntry = lookup.get(rootfilePath);
  if (!opfEntry || opfEntry.directory || !('getData' in opfEntry)) {
    return fallbackImages();
  }

  const opfXml = await opfEntry.getData(new TextWriter());
  const opfDoc = parseXmlSafe(opfXml, 'application/xml');
  if (!opfDoc) return fallbackImages();

  const manifestById = new Map<string, { href: string; mediaType: string }>();
  const itemEls = Array.from(opfDoc.getElementsByTagName('item'));
  for (const el of itemEls) {
    const id = el.getAttribute('id');
    const href = el.getAttribute('href');
    if (id && href) {
      manifestById.set(id, {
        href,
        mediaType: el.getAttribute('media-type') || '',
      });
    }
  }

  const spineHrefs: string[] = [];
  const itemrefEls = Array.from(opfDoc.getElementsByTagName('itemref'));
  for (const ref of itemrefEls) {
    const idref = ref.getAttribute('idref');
    if (!idref) continue;
    const item = manifestById.get(idref);
    if (!item) continue;
    spineHrefs.push(resolveZipRelativePath(rootfilePath, item.href));
  }

  const ordered: ZipEntry[] = [];
  let lastPath = '';

  for (const spinePath of spineHrefs) {
    const spineEntry = lookup.get(spinePath);
    if (!spineEntry || spineEntry.directory || !('getData' in spineEntry)) continue;
    const html = await spineEntry.getData(new TextWriter());
    const doc = parseXmlSafe(html, 'text/html');
    const candidateSrcs: string[] = [];

    if (doc) {
      const nodes = doc.querySelectorAll('img, image');
      nodes.forEach((node) => {
        const src =
          node.getAttribute('src') || node.getAttribute('href') || node.getAttribute('xlink:href');
        if (src && !src.startsWith('data:') && !/^https?:/i.test(src)) {
          candidateSrcs.push(src);
        }
      });
    } else {
      const regex = /(?:src|xlink:href|href)=["']([^"']+)["']/gi;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(html)) !== null) {
        if (match[1]) candidateSrcs.push(match[1]);
      }
    }

    for (const rawSrc of candidateSrcs) {
      const resolved = resolveZipRelativePath(spinePath, rawSrc);
      if (!resolved || !isImageFilename(resolved)) continue;
      const imageEntry = lookup.get(resolved);
      if (imageEntry && imageEntry.filename !== lastPath) {
        ordered.push(imageEntry);
        lastPath = imageEntry.filename;
      }
    }
  }

  return ordered.length > 0 ? ordered : fallbackImages();
}

export async function openEpubComicArchive(file: File): Promise<ComicArchive> {
  const { reader, entries, BlobWriter, TextWriter } = await openZip(file);
  try {
    const ordered = await resolveEpubOrderedEntries(entries, TextWriter);
    return createArchiveFromEntries('epub', ordered, () => reader.close(), BlobWriter);
  } catch (error) {
    await reader.close().catch(() => {});
    throw error;
  }
}

export async function inspectEpubComicImages(
  file: File,
): Promise<{ pageCount: number; isLikelyComic: boolean }> {
  const archive = await openEpubComicArchive(file);
  try {
    return {
      pageCount: archive.pageCount,
      isLikelyComic: archive.pageCount > 0,
    };
  } finally {
    await archive.dispose();
  }
}
