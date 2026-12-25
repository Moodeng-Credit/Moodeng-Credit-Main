/** Small pure helpers for showing articles: dates and heading anchors. */
import type { ArticleSection } from '@/content/types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** '2026-12-25' -> '25 Dec 2026'. Read from the text itself, so no time zone can move the day. */
export function formatIsoDate(iso: string): string {
   const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
   if (!match) return iso;
   const month = MONTHS[Number(match[2]) - 1];
   return month ? `${Number(match[3])} ${month} ${match[1]}` : iso;
}

/** 'How much does it cost?' -> 'how-much-does-it-cost'. */
export function slugifyHeading(heading: string): string {
   const slug = heading
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
   return slug || 'section';
}

/** Anchors the article page uses for its own fixed parts; a section with the same heading gets "-2". */
export const RESERVED_ANCHORS = ['quick-answer', 'on-this-page', 'common-questions', 'sources', 'keep-reading'] as const;

/** One anchor per section, in order, each used once on the page (a repeated heading gets "-2", "-3", ...). */
export function sectionAnchors(sections: Pick<ArticleSection, 'heading'>[]): string[] {
   const used = new Set<string>(RESERVED_ANCHORS);
   return sections.map((section) => {
      const base = slugifyHeading(section.heading);
      let anchor = base;
      for (let n = 2; used.has(anchor); n += 1) anchor = `${base}-${n}`;
      used.add(anchor);
      return anchor;
   });
}
