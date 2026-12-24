import type { ProofreadRule } from '@/types/book';

export interface CleanupPresetRule {
  pattern: string;
  replacement: string;
  isRegex: boolean;
  caseSensitive: boolean;
}

export interface CleanupPresetPack {
  id: string;
  name: string;
  description: string;
  category: 'webnovel' | 'punctuation' | 'whitespace' | 'watermark';
  rules: CleanupPresetRule[];
}

export const CLEANUP_PRESET_PACKS: readonly CleanupPresetPack[] = [
  {
    id: 'webnovel-ads',
    name: 'Remove Web-Novel Solicitations',
    description: 'Strip author PS lines, vote pleas, and trailing chapter prompts.',
    category: 'webnovel',
    rules: [
      {
        pattern: '^\\s*(?:PS|ps|P\\.S\\.|作者的话|作者有话说)[：:].*$',
        replacement: '',
        isRegex: true,
        caseSensitive: false,
      },
      {
        pattern: '(?:求月票|求推荐票|求订阅|求收藏|求打赏|本章完|未完待续)[！!。.~～]*',
        replacement: '',
        isRegex: true,
        caseSensitive: false,
      },
    ],
  },
  {
    id: 'chapter-watermarks',
    name: 'Remove Site Watermarks & URLs',
    description: 'Clean embedded web URLs and common pirate-site watermark brackets.',
    category: 'watermark',
    rules: [
      {
        pattern:
          '(?:https?:\\/\\/|www\\.)[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}(?:\\/[^\\s\\u4E00-\\u9FFF]*)?',
        replacement: '',
        isRegex: true,
        caseSensitive: false,
      },
      {
        pattern:
          '[（(\\[【][^（）()\\[\\]【】]{0,24}(?:笔趣阁|顶点小说|手机看书|无弹窗|最新章节|首发)[^（）()\\[\\]【】]{0,24}[）)\\]】]',
        replacement: '',
        isRegex: true,
        caseSensitive: false,
      },
    ],
  },
  {
    id: 'cjk-punctuation',
    name: 'Normalize CJK Punctuation',
    description: 'Collapse repeated exclamation/question marks and ASCII ellipses.',
    category: 'punctuation',
    rules: [
      {
        pattern: '[!！]{3,}',
        replacement: '！',
        isRegex: true,
        caseSensitive: true,
      },
      {
        pattern: '[?？]{3,}',
        replacement: '？',
        isRegex: true,
        caseSensitive: true,
      },
      {
        pattern: '\\.{6,}',
        replacement: '……',
        isRegex: true,
        caseSensitive: true,
      },
    ],
  },
  {
    id: 'whitespace-noise',
    name: 'Strip Zero-Width & Extra Spaces',
    description: 'Remove hidden zero-width characters and excessive inline spaces.',
    category: 'whitespace',
    rules: [
      {
        pattern: '[\\u200B-\\u200D\\uFEFF]+',
        replacement: '',
        isRegex: true,
        caseSensitive: true,
      },
      {
        pattern: '[ \\t]{3,}',
        replacement: ' ',
        isRegex: true,
        caseSensitive: true,
      },
    ],
  },
];

const escapeRegExp = (literal: string): string => literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function applyCleanupRulesPreview(
  sampleText: string,
  rules: CleanupPresetRule[],
): { result: string; matchCount: number; error?: string } {
  let result = sampleText;
  let matchCount = 0;

  for (const rule of rules) {
    if (!rule.pattern) continue;
    let flags = 'g';
    if (!rule.caseSensitive) flags += 'i';
    if (rule.isRegex && (rule.pattern.includes('^') || rule.pattern.includes('$'))) {
      flags += 'm';
    }

    let regex: RegExp;
    try {
      const source = rule.isRegex ? rule.pattern : escapeRegExp(rule.pattern);
      regex = new RegExp(source, flags);
    } catch (err) {
      return {
        result: sampleText,
        matchCount: 0,
        error: err instanceof Error ? err.message : String(err),
      };
    }

    result = result.replace(regex, () => {
      matchCount += 1;
      return rule.replacement;
    });
  }

  return { result, matchCount };
}

export function filterNewPresetRules(
  preset: CleanupPresetPack,
  existingRules: ProofreadRule[],
): CleanupPresetRule[] {
  return preset.rules.filter(
    (candidate) =>
      !existingRules.some(
        (existing) =>
          !existing.deletedAt &&
          existing.pattern === candidate.pattern &&
          existing.replacement === candidate.replacement &&
          Boolean(existing.isRegex) === candidate.isRegex,
      ),
  );
}
