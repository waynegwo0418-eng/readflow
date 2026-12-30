import type { BooknoteGroup, NoteExportFormat } from '@/types/book';

export type NoteExportPresetId = 'default' | 'obsidian' | 'siyuan' | 'notion' | 'anki';

export interface NoteExportPreset {
  id: NoteExportPresetId;
  label: string;
  description: string;
  format: NoteExportFormat;
  template?: string;
}

const OBSIDIAN_TEMPLATE = `---
title: {{ title | json }}
author: {{ author | json }}
tags:
  - readflow
  - reading-notes
exported: {{ exportDate | date('%Y-%m-%d') }}
---
{% if coverImageUrl %}![cover|300]({{ coverImageUrl }})

{% endif %}# {{ title }}

{% for chapter in chapters %}
## {{ chapter.title }}
{% for annotation in chapter.annotations %}
> [!quote]
{{ annotation.text | blockquote }}
{% if annotation.note %}
> [!note]
{{ annotation.note | blockquote }}
{% endif %}
*{% if annotation.link %}[p.{{ annotation.page }}]({{ annotation.link }}){% else %}p.{{ annotation.page }}{% endif %} · {{ annotation.timestamp | date('%Y-%m-%d %H:%M') }}*

{% endfor %}
{% endfor %}`;

const SIYUAN_TEMPLATE = `# {{ title }}

#读书笔记#

- **作者**：{{ author }}
- **导出时间**：{{ exportDate | date('%Y-%m-%d') }}

---

{% for chapter in chapters %}
## {{ chapter.title }}
{% for annotation in chapter.annotations %}
{{ annotation.text | blockquote }}
{% if annotation.note %}
- **批注**：{{ annotation.note }}
{% endif %}
- *{% if annotation.link %}[第 {{ annotation.page }} 页]({{ annotation.link }}){% else %}第 {{ annotation.page }} 页{% endif %} · {{ annotation.timestamp | date('%Y-%m-%d %H:%M') }}*

{% endfor %}
{% endfor %}`;

const NOTION_TEMPLATE = `# {{ title }}

**Author:** {{ author }}
**Exported:** {{ exportDate | date('%Y-%m-%d') }}

---

{% for chapter in chapters %}
### {{ chapter.title }}
{% for annotation in chapter.annotations %}
{{ annotation.text | blockquote }}
{% if annotation.note %}
**Note:** {{ annotation.note }}
{% endif %}
*{% if annotation.link %}[Page {{ annotation.page }}]({{ annotation.link }}){% else %}Page {{ annotation.page }}{% endif %} · {{ annotation.timestamp | date('%Y-%m-%d %H:%M') }}*

{% endfor %}
{% endfor %}`;

export const NOTE_EXPORT_PRESETS: readonly NoteExportPreset[] = [
  {
    id: 'default',
    label: 'Default',
    description: 'Standard customizable Markdown export',
    format: 'markdown',
  },
  {
    id: 'obsidian',
    label: 'Obsidian',
    description: 'YAML frontmatter with quote & note callouts',
    format: 'markdown',
    template: OBSIDIAN_TEMPLATE,
  },
  {
    id: 'siyuan',
    label: 'SiYuan',
    description: 'SiYuan-friendly tags and blockquotes',
    format: 'markdown',
    template: SIYUAN_TEMPLATE,
  },
  {
    id: 'notion',
    label: 'Notion',
    description: 'Clean nested bullets and H3 chapter headers',
    format: 'markdown',
    template: NOTION_TEMPLATE,
  },
  {
    id: 'anki',
    label: 'Anki (TSV)',
    description: 'Tab-separated Front/Back/Tags flashcard rows',
    format: 'text',
  },
];

const escapeHtmlForAnki = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const escapeTsvCell = (value: string): string =>
  escapeHtmlForAnki(value).replace(/\t+/g, ' ').replace(/\r?\n/g, '<br>').trim();

const sanitizeTagSegment = (value: string): string =>
  value
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^\p{L}\p{N}_-]/gu, '');

export function buildAnkiTsvExport({
  bookTitle,
  bookAuthor,
  groups,
}: {
  bookTitle: string;
  bookAuthor: string;
  groups: BooknoteGroup[];
}): string {
  const titleTag = sanitizeTagSegment(bookTitle);
  const tags = titleTag ? `readflow ${titleTag}` : 'readflow';
  const rows: string[] = [];

  for (const group of groups) {
    const chapterTitle = group.label || '';
    for (const note of group.booknotes) {
      const highlight = note.text?.trim() || '';
      const comment = note.note?.trim() || '';
      const frontRaw = highlight || comment;
      if (!frontRaw) continue;

      const metaParts = [bookTitle, chapterTitle].filter(Boolean).join(' — ');
      const pageSuffix = note.page ? ` (p.${note.page})` : '';
      const authorSuffix = bookAuthor && !metaParts ? bookAuthor : '';
      const citation = `<small>${escapeTsvCell(metaParts || authorSuffix)}${pageSuffix}</small>`;
      const backRaw = comment ? `${escapeTsvCell(comment)}<br>${citation}` : citation;

      rows.push(`${escapeTsvCell(frontRaw)}\t${backRaw}\t${tags}`);
    }
  }

  return rows.join('\n');
}
