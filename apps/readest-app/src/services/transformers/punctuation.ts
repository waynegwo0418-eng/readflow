import type { Transformer } from './types';

const verticalQuotationsMapHans: Record<string, string> = {
  '“': '﹃',
  '”': '﹄',
  '‘': '﹁',
  '’': '﹂',
  '「': '﹁',
  '」': '﹂',
  '『': '﹃',
  '』': '﹄',
};

const verticalQuotationsMapHant: Record<string, string> = {
  '“': '﹁',
  '”': '﹂',
  '‘': '﹃',
  '’': '﹄',
  '「': '﹁',
  '」': '﹂',
  '『': '﹃',
  '』': '﹄',
};

const quotationsMapHans2Hant = {
  '“': '「',
  '”': '」',
  '‘': '『',
  '’': '』',
  '﹃': '﹁',
  '﹄': '﹂',
  '﹁': '﹃',
  '﹂': '﹄',
};

export const punctuationTransformer: Transformer = {
  name: 'punctuation',

  transform: async (ctx) => {
    if (!ctx.viewSettings.replaceQuotationMarks) return ctx.content;

    let result = ctx.content;

    const convertChineseVariant = ctx.viewSettings.convertChineseVariant;
    const reversePunctuationTransform = ctx.reversePunctuationTransform || false;
    const shouldConvertChineseVariants = convertChineseVariant && convertChineseVariant !== 'none';
    if (shouldConvertChineseVariants) {
      const shouldReverse = reversePunctuationTransform !== convertChineseVariant.includes('2s');
      const swapMap: Record<string, string> = {};
      for (const [s, t] of Object.entries(quotationsMapHans2Hant)) {
        if (shouldReverse) swapMap[t] = s;
        else swapMap[s] = t;
      }
      // Single-pass replacement avoids double-swapping symmetric vertical quotes (﹃↔﹁, ﹄↔﹂).
      const pattern = new RegExp(
        Object.keys(swapMap)
          .map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('|'),
        'g',
      );
      result = result.replace(pattern, (m) => swapMap[m] ?? m);
    }

    const shouldTransformVertical = ctx.viewSettings.vertical;
    if (shouldTransformVertical) {
      const traditionalChineseLocales = [
        'zh-Hant',
        'zh-TW',
        'zh_TW',
        'zh-HK',
        'zh_HK',
        'zh-MO',
        'zh_MO',
      ];
      let punctuationMap: Record<string, string> = verticalQuotationsMapHans;
      if (
        traditionalChineseLocales.includes(ctx.primaryLanguage || '') ||
        traditionalChineseLocales.includes(ctx.userLocale)
      ) {
        punctuationMap = verticalQuotationsMapHant;
      }
      for (const [original, vertical] of Object.entries(punctuationMap)) {
        if (ctx.reversePunctuationTransform) {
          result = result.replace(new RegExp(vertical, 'g'), original);
        } else {
          result = result.replace(new RegExp(original, 'g'), vertical);
        }
      }
    }

    return result;
  },
};
