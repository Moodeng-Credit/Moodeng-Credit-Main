/**
 * Holds every article in src/content/guides and src/content/posts to the rules written in src/content/types.ts.
 *
 * Each article file has its own `describe`, so a writer can check one file while others are still being written:
 *   pnpm exec vitest run src/test/contentArticles.test.ts -t <slug>
 * It passes with no articles at all.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { articleJsonLd } from '@/content/articleSeo';
import { sectionAnchors } from '@/content/format';
import { inlineLinks, stripInlineMarks } from '@/content/inline';
import { linkKind, normalizeInternalPath, STATIC_LANDING_PATHS } from '@/content/links';
import {
   articlePath,
   GUIDE_ARTICLES,
   GUIDE_CATEGORY_ORDER,
   LEGACY_GUIDE_CATEGORIES,
   POST_ARTICLES,
   POST_CATEGORY_ORDER,
   resolveInternalLink,
   STATIC_PAGE_TITLES
} from '@/content/registry';
import type { Article, Block } from '@/content/types';
import { blogPosts, getBlogPostIsoDate } from '@/views/blogs/blogPosts';
import { GUIDES } from '@/views/support/data/guides';

import {
   CONTENT_GUIDES,
   CONTENT_POSTS,
   FEED_ITEMS,
   LEGACY_GUIDES,
   LEGACY_POSTS,
   PRERENDER_ROUTES,
   SITEMAP_ENTRIES,
   SITEMAP_EXCLUDED_ROUTES,
   STATIC_LANDING_PAGES
} from '../../scripts/seo-routes.mjs';

const TITLE_SUFFIX = ' | Moodeng Credit';
const BANNED_PHRASES = ['loan shark', 'not a loan', 'guaranteed approval', 'kyc'];
// These two addresses have pages of their own in the app: an article with the same slug would never be shown.
const TAKEN_GUIDE_SLUGS = ['why-we-use-usdc', 'how-credit-levels-work'];

interface ArticleFile {
   folder: 'guides' | 'posts';
   slug: string;
   file: string;
   source: string;
   article: Article | undefined;
}

// The files are listed from the disk, not from the registry: the registry leaves out a file without a proper default
// export, and that is one of the mistakes to catch.
function articleFiles(folder: ArticleFile['folder'], articles: Record<string, Article | undefined>): ArticleFile[] {
   return readdirSync(join('src/content', folder))
      .filter((name) => name.endsWith('.ts'))
      .sort()
      .map((name) => {
         const file = `src/content/${folder}/${name}`;
         return {
            folder,
            slug: name.replace(/\.ts$/, ''),
            file,
            source: readFileSync(file, 'utf8'),
            article: articles[`../content/${folder}/${name}`]
         };
      });
}

const FILES: ArticleFile[] = [
   ...articleFiles('guides', import.meta.glob<Article | undefined>('../content/guides/*.ts', { eager: true, import: 'default' })),
   ...articleFiles('posts', import.meta.glob<Article | undefined>('../content/posts/*.ts', { eager: true, import: 'default' }))
];

/** Every text of a block. `inline` texts may use the two marks, `plain` ones may not. */
function blockTexts(block: Block): { inline: string[]; plain: string[] } {
   switch (block.type) {
      case 'p':
         return { inline: [block.text], plain: [] };
      case 'h3':
         return { inline: [], plain: [block.text] };
      case 'ul':
      case 'ol':
         return { inline: block.items, plain: [] };
      case 'steps':
         return { inline: block.items.map((step) => step.text), plain: block.items.map((step) => step.title) };
      case 'callout':
         return { inline: [block.text], plain: block.title ? [block.title] : [] };
      case 'table':
         return { inline: block.rows.flat(), plain: [...(block.caption ? [block.caption] : []), ...block.head] };
      case 'image':
         return { inline: [], plain: [block.alt, ...(block.caption ? [block.caption] : [])] };
      case 'quote':
         return { inline: [], plain: [block.text, ...(block.cite ? [block.cite] : [])] };
   }
}

const allBlocks = (article: Article): Block[] => article.sections.flatMap((section) => section.blocks);

const inlineTexts = (article: Article): string[] => [
   ...article.quickAnswer,
   ...allBlocks(article).flatMap((block) => blockTexts(block).inline),
   ...article.faq.map((item) => item.answer)
];

const plainTexts = (article: Article): string[] => [
   article.title,
   article.dek,
   ...article.sections.map((section) => section.heading),
   ...allBlocks(article).flatMap((block) => blockTexts(block).plain),
   ...article.faq.map((item) => item.question)
];

/** The words on the page (headline, dek, quick answer, sections, FAQ), without the inline marks. */
function wordCount(article: Article): number {
   const text = [...plainTexts(article), ...inlineTexts(article).map(stripInlineMarks)].join(' ');
   return text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

function isRealDate(iso: string): boolean {
   const parsed = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00Z`) : null;
   return parsed !== null && !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso;
}

const pictureExists = (src: string): boolean =>
   src.startsWith('/') && existsSync(join('public', src)) && statSync(join('public', src)).isFile();

const repeated = (values: string[]): string[] => [...new Set(values.filter((value, position) => values.indexOf(value) !== position))];

for (const { folder, slug, file, source, article } of FILES) {
   describe(`article ${file}`, () => {
      if (!article || typeof article.slug !== 'string') {
         it('default-exports defineArticle({ ... })', () => {
            expect.fail(`${file} has no article as its default export`);
         });
         return;
      }

      it('has a slug equal to its file name, and a kind and category that match its folder', () => {
         expect(slug, 'file name: lower-case letters, digits and hyphens').toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
         expect(article.slug).toBe(slug);
         expect(folder === 'posts' ? ['post'] : ['guide', 'lesson']).toContain(article.kind);
         expect(folder === 'posts' ? POST_CATEGORY_ORDER : GUIDE_CATEGORY_ORDER).toContain(article.category);
         if (folder === 'guides') expect(TAKEN_GUIDE_SLUGS, 'this address has a page of its own').not.toContain(slug);
      });

      it('stands on its own: the only import is defineArticle from @/content/types', () => {
         const imports = source.match(/^\s*import\b.*$/gm) ?? [];
         expect(imports.map((line) => line.trim())).toEqual(["import { defineArticle } from '@/content/types';"]);
      });

      it('has a search title and description of the right length', () => {
         expect(article.seoTitle.endsWith(TITLE_SUFFIX), `seoTitle must end with "${TITLE_SUFFIX}"`).toBe(true);
         expect(article.seoTitle.length, 'seoTitle: at most 65 characters').toBeLessThanOrEqual(65);
         expect(article.metaDescription.length, 'metaDescription: 110–160 characters').toBeGreaterThanOrEqual(110);
         expect(article.metaDescription.length, 'metaDescription: 110–160 characters').toBeLessThanOrEqual(160);
      });

      it('has real dates, in order', () => {
         expect(isRealDate(article.publishedAt), `publishedAt ${article.publishedAt}`).toBe(true);
         expect(isRealDate(article.updatedAt), `updatedAt ${article.updatedAt}`).toBe(true);
         expect(article.updatedAt >= article.publishedAt, 'updatedAt is before publishedAt').toBe(true);
      });

      it('is complete: quick answer, sections, questions, keywords and enough words', () => {
         expect(article.quickAnswer.length, 'quickAnswer: 2–4 bullets').toBeGreaterThanOrEqual(2);
         expect(article.quickAnswer.length, 'quickAnswer: 2–4 bullets').toBeLessThanOrEqual(4);
         expect(article.sections.length, 'sections: at least 4').toBeGreaterThanOrEqual(4);
         expect(article.faq.length, 'faq: at least 3').toBeGreaterThanOrEqual(3);
         expect(article.keywords.length, 'keywords: at least 1').toBeGreaterThanOrEqual(1);
         expect(Number.isInteger(article.readMinutes) && article.readMinutes > 0, 'readMinutes: whole minutes').toBe(true);
         expect(article.sections.filter((section) => section.blocks.length === 0).map((section) => section.heading)).toEqual([]);
         expect(wordCount(article), 'words').toBeGreaterThanOrEqual(article.kind === 'post' ? 900 : 700);
      });

      it('has no empty text, and tables whose rows match their head', () => {
         expect([...plainTexts(article), ...inlineTexts(article)].filter((text) => text.trim() === '')).toEqual([]);
         for (const block of allBlocks(article)) {
            if (block.type === 'table') {
               expect(
                  block.rows.filter((row) => row.length !== block.head.length),
                  `rows without ${block.head.length} cells`
               ).toEqual([]);
            }
         }
      });

      it('uses the inline marks only where they work, and no HTML', () => {
         // A mark in a plain-text field, or one left open, would show its brackets or stars to the reader.
         expect(
            plainTexts(article).filter((text) => stripInlineMarks(text) !== text || text.includes('**')),
            'plain text only'
         ).toEqual([]);
         const leftovers = inlineTexts(article)
            .map(stripInlineMarks)
            .filter((text) => /\*\*|\]\(|<\/?[a-z][^>]*>/i.test(text));
         expect(leftovers, 'broken mark or HTML').toEqual([]);
      });

      it('links only to pages that exist', () => {
         const inline = inlineTexts(article).flatMap(inlineLinks);
         const sources = (article.sources ?? []).flatMap((item) => (item.href === undefined ? [] : [item.href]));

         expect(
            inline.filter((href) => !['static', 'router', 'external'].includes(linkKind(href))),
            'an inline link starts with / or https://'
         ).toEqual([]);
         expect(
            sources.filter((href) => linkKind(href) !== 'external'),
            'a source link starts with https://'
         ).toEqual([]);
         const internal = [...article.related, ...inline.filter((href) => href.startsWith('/'))];
         expect(
            internal.filter((href) => !resolveInternalLink(href)),
            'no such page'
         ).toEqual([]);
         expect(article.related.length, 'related: at least 1').toBeGreaterThanOrEqual(1);
         expect(article.related.map(normalizeInternalPath), 'related points at the article itself').not.toContain(articlePath(article));
      });

      it('uses pictures that exist under public/, each with an alt text', () => {
         const pictures = [
            ...(article.image === undefined ? [] : [{ src: article.image, alt: article.imageAlt ?? '' }]),
            ...allBlocks(article).flatMap((block) => (block.type === 'image' ? [{ src: block.src, alt: block.alt }] : []))
         ];
         expect(pictures.filter(({ src }) => !pictureExists(src)).map(({ src }) => src)).toEqual([]);
         expect(pictures.filter(({ alt }) => alt.trim() === '').map(({ src }) => src)).toEqual([]);
      });

      it('has none of the words we never use', () => {
         const text = [
            article.seoTitle,
            article.metaDescription,
            article.imageAlt ?? '',
            ...article.keywords,
            ...(article.sources ?? []).map((item) => item.label),
            ...plainTexts(article),
            ...inlineTexts(article).map(stripInlineMarks)
         ]
            .join('\n')
            .toLowerCase();
         expect(BANNED_PHRASES.filter((phrase) => text.includes(phrase))).toEqual([]);
      });

      it('reads the same as text, which is how the sitemap and feed are built', () => {
         const read = [...CONTENT_GUIDES, ...CONTENT_POSTS].find((item) => item.path === articlePath(article));
         expect(read, 'write every value as a plain string literal, without ${} or +').toEqual({
            slug,
            path: articlePath(article),
            title: article.title,
            description: article.metaDescription,
            category: article.category,
            publishedAt: article.publishedAt,
            updatedAt: article.updatedAt
         });
      });

      it('has one anchor per section and complete structured data', () => {
         const anchors = sectionAnchors(article.sections);
         expect(new Set(anchors).size).toBe(article.sections.length);
         const [{ '@graph': graph }] = JSON.parse(JSON.stringify(articleJsonLd(article))) as [{ '@graph': { '@type': string }[] }];
         expect(graph.map((item) => item['@type'])).toEqual([
            article.kind === 'post' ? 'BlogPosting' : 'Article',
            'BreadcrumbList',
            'FAQPage'
         ]);
      });
   });
}

describe('all articles together', () => {
   it('every file is in the registry once', () => {
      const listed = [...GUIDE_ARTICLES, ...POST_ARTICLES].map(articlePath).sort();
      const onDisk = FILES.map(({ folder, slug }) => `${folder === 'posts' ? '/blogs' : '/learn'}/${slug}`).sort();
      expect(listed).toEqual(onDisk);
   });

   it('no title, search title or description is used twice, the older posts included', () => {
      const articles = [...GUIDE_ARTICLES, ...POST_ARTICLES];
      // An older post whose slug a new post has taken is no longer shown, so the new one may keep its words.
      const replaced = new Set(POST_ARTICLES.map((article) => article.slug));
      const older = blogPosts.filter((post) => !replaced.has(post.slug));
      expect(repeated([...articles, ...older].map((item) => item.title.toLowerCase()))).toEqual([]);
      expect(repeated([...articles, ...older].flatMap((item) => (item.seoTitle ? [item.seoTitle.toLowerCase()] : [])))).toEqual([]);
      expect(
         repeated([...articles, ...older].flatMap((item) => (item.metaDescription ? [item.metaDescription.toLowerCase()] : [])))
      ).toEqual([]);
   });
});

describe('routes, sitemap and feed', () => {
   const sitemapPaths = SITEMAP_ENTRIES.map((entry) => entry.path);

   it('every article is prerendered', () => {
      const paths = [...GUIDE_ARTICLES, ...POST_ARTICLES].map(articlePath);
      expect(paths.filter((path) => !PRERENDER_ROUTES.includes(path))).toEqual([]);
   });

   it('the sitemap lists every prerendered route and every landing page', () => {
      // Only /privacy stays out: it shows the same page as /privacy-policy, which is its canonical address.
      expect(SITEMAP_EXCLUDED_ROUTES).toEqual(['/privacy']);
      const wanted = [...PRERENDER_ROUTES, ...STATIC_LANDING_PAGES].filter((path) => !SITEMAP_EXCLUDED_ROUTES.includes(path));
      expect(wanted.filter((path) => !sitemapPaths.includes(path))).toEqual([]);
      expect(sitemapPaths).not.toContain('/privacy');
      expect(repeated(sitemapPaths)).toEqual([]);
   });

   it('the landing pages are the same list in the app and in the scripts', () => {
      expect([...STATIC_LANDING_PAGES].sort()).toEqual([...STATIC_LANDING_PATHS].sort());
      expect(STATIC_LANDING_PATHS.filter((path) => !STATIC_PAGE_TITLES[path])).toEqual([]);
   });

   it('the older posts and guides are read from their files as they really are', () => {
      expect(LEGACY_POSTS.map(({ slug, title, publishedAt }) => ({ slug, title, publishedAt }))).toEqual(
         blogPosts.map(({ slug, title }) => ({ slug, title, publishedAt: getBlogPostIsoDate(slug) }))
      );
      expect(LEGACY_GUIDES.map(({ slug, title }) => ({ slug, title }))).toEqual(GUIDES.map(({ slug, title }) => ({ slug, title })));
      expect(LEGACY_GUIDES.filter((guide) => !guide.updatedAt)).toEqual([]);
      expect(GUIDES.filter((guide) => !LEGACY_GUIDE_CATEGORIES[guide.slug]).map((guide) => guide.slug)).toEqual([]);
   });

   it('the feed has every post and new guide, newest first', () => {
      const replaced = new Set(POST_ARTICLES.map((article) => article.slug));
      const older = blogPosts.filter((post) => !replaced.has(post.slug)).map((post) => `/blogs/${post.slug}`);
      expect(FEED_ITEMS.map((item) => item.path).sort()).toEqual(
         [...[...GUIDE_ARTICLES, ...POST_ARTICLES].map(articlePath), ...older].sort()
      );
      const dates = FEED_ITEMS.map((item) => item.publishedAt ?? '');
      expect(dates).toEqual([...dates].sort().reverse());
   });
});

describe('internal links', () => {
   it('knows the older pages and the static ones, and no others', () => {
      expect(resolveInternalLink('/learn/repaying-your-loan')?.title).toBeTruthy();
      expect(resolveInternalLink('/blogs/how-to-build-credit-with-no-credit-history')?.title).toBeTruthy();
      expect(resolveInternalLink('/how-to-repay#gcash')?.title).toBe(STATIC_PAGE_TITLES['/how-to-repay']);
      expect(resolveInternalLink('/learn/no-such-guide')).toBeUndefined();
      expect(resolveInternalLink('/dashboard')).toBeUndefined();
      expect(resolveInternalLink('https://moodeng.app/learn')).toBeUndefined();
   });

   it('sends landing pages, app pages and other sites their own way', () => {
      expect(linkKind('/how-to-repay')).toBe('static');
      expect(linkKind('/learn/repaying-your-loan')).toBe('router');
      expect(linkKind('https://www.sec.gov.ph')).toBe('external');
      expect(['javascript:alert(1)', '//evil.example', 'http://example.com', 'learn'].map(linkKind)).toEqual(Array(4).fill('unsupported'));
   });

   it('reads the two inline marks', () => {
      const text = 'See [**the** guide](/learn/x), **today** or [a page](https://en.wikipedia.org/wiki/Credit_(money)).';
      expect(stripInlineMarks(text)).toBe('See the guide, today or a page.');
      expect(inlineLinks(text)).toEqual(['/learn/x', 'https://en.wikipedia.org/wiki/Credit_(money)']);
   });
});
