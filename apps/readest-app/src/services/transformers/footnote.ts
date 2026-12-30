import type { Transformer } from './types';

export const footnoteTransformer: Transformer = {
  name: 'footnote',

  transform: async (ctx) => {
    return ctx.content.replace(/<aside\b([^>]*)>/gi, (full, attrs: string) => {
      if (!/\bepub:type\s*=\s*["'](footnote|endnote|note|rearnote)["']/i.test(attrs)) {
        return full;
      }
      if (/\bclass\s*=\s*(["'])(.*?)\1/i.test(attrs)) {
        const merged = attrs.replace(
          /\bclass\s*=\s*(["'])(.*?)\1/i,
          (_m, q: string, cls: string) => {
            const classes = cls.split(/\s+/).filter(Boolean);
            if (!classes.includes('epubtype-footnote')) classes.unshift('epubtype-footnote');
            return `class=${q}${classes.join(' ')}${q}`;
          },
        );
        return `<aside${merged}>`;
      }
      return `<aside class="epubtype-footnote"${attrs}>`;
    });
  },
};
