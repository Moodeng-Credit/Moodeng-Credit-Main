/**
 * Holds every article in src/content/guides and src/content/posts to the rules written in src/content/types.ts.
 *
 * Each article file has its own `describe`, so a writer can check one file while others are still being written:
 *   pnpm exec vitest run src/test/contentArticles.test.ts -t <slug>
 * It passes with no articles at all.
 */
import { createElement } from 'react';

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { articleJsonLd } from '@/content/articleSeo';
import { sectionAnchors } from '@/content/format';
import { inlineLinks, stripInlineMarks } from '@/content/inline';
import { linkKind, normalizeInternalPath, STATIC_LANDING_PATHS } from '@/content/links';
import {
   articlePath,
   GUIDE_ARTICLES,
   GUIDE_CATEGORY_ORDER,
   isArticle,
   LEGACY_GUIDE_CATEGORIES,
   POST_ARTICLES,
   POST_CATEGORY_ORDER,
   resolveInternalLink,
   STATIC_PAGE_TITLES
} from '@/content/registry';
import { RichText } from '@/content/RichText';
import type { Article, Block } from '@/content/types';
import { blogPosts, getBlogPostIsoDate } from '@/views/blogs/blogPosts';
import { GUIDES } from '@/views/support/data/guides';

import { HAND_OFF_SCRIPT, snapshotDocument, STATIC_COPY_CSS, STATIC_COPY_ID } from '../../scripts/prerender-seo.mjs';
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
      // The scripts find theirs in vercel.json; the app's is written by hand in src/content/links.ts.
      expect([...STATIC_LANDING_PAGES].sort()).toEqual([...STATIC_LANDING_PATHS].sort());
      expect(STATIC_LANDING_PATHS.filter((path) => !STATIC_PAGE_TITLES[path])).toEqual([]);
   });

   it('lists each landing page under its own address only, and none that is not for search', () => {
      const learnMore = [
         '/the-loan',
         '/payday-gap',
         '/safe',
         '/credit-record',
         '/funded',
         '/stories',
         '/loan-app-check',
         '/sideline',
         '/how-we-use-ai'
      ];
      expect(learnMore.filter((path) => !sitemapPaths.includes(path))).toEqual([]);
      // Second addresses of a listed page, and pages for one event, for bookings and for investors.
      const left = ['/your-record', '/for-companies', '/agencies', '/investors', '/token2049', '/book', '/investor-relations'];
      expect(left.filter((path) => sitemapPaths.includes(path))).toEqual([]);
   });

   it('robots.txt blocks no page the sitemap lists, nor sign-in, and names the sitemap', () => {
      const robots = readFileSync('public/robots.txt', 'utf8');
      const blocked = [...robots.matchAll(/^Disallow: *(\S+)/gm)].map((match) => match[1]);
      expect(blocked.length).toBeGreaterThan(0);
      expect([...sitemapPaths, '/sign-in'].filter((path) => blocked.some((prefix) => path.startsWith(prefix)))).toEqual([]);
      expect(robots).toMatch(/^Sitemap: https:\/\/moodeng\.app\/sitemap\.xml$/m);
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

describe('the prerendered page hands over to the app', () => {
   const page = '<main><h1>Repaying</h1><p id="fees">Text</p><a href="/learn">Guides</a></main>';
   const loading = '<div class="loading"></div>';
   const copy = () => document.getElementById(STATIC_COPY_ID);
   const root = () => document.getElementById('root') as HTMLElement;
   const settle = () => vi.advanceTimersByTimeAsync(0);
   const scrollTo = vi.fn();

   beforeEach(() => {
      vi.useFakeTimers();
      vi.stubGlobal('scrollTo', scrollTo);
      scrollTo.mockClear();
      window.history.replaceState(null, '', '/learn/repaying');
      document.body.innerHTML = `<div id="${STATIC_COPY_ID}">${page}</div><div id="root"></div>`;
      new Function(HAND_OFF_SCRIPT)();
   });
   afterEach(() => {
      document.body.innerHTML = '';
      window.history.replaceState(null, '', '/');
      vi.unstubAllGlobals();
      vi.useRealTimers();
   });

   it('stays while the app loads the page, and goes when the page is there', async () => {
      root().innerHTML = loading;
      await vi.advanceTimersByTimeAsync(5000);
      expect(copy()).not.toBeNull();
      root().innerHTML = page;
      await settle();
      expect(copy()).toBeNull();
      expect(document.querySelectorAll('h1')).toHaveLength(1);
      expect(document.querySelectorAll('#fees')).toHaveLength(1);
   });

   it('stays, for good, when the app never starts or the page file does not load', async () => {
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
      expect(copy()).not.toBeNull();
      // What PageLoadBoundary (src/lib/lazyPage.tsx) shows. The hand-off knows it by these two things.
      const boundary = readFileSync('src/lib/lazyPage.tsx', 'utf8');
      expect(boundary).toContain('role="alert"');
      expect(boundary).toContain('src="/hippos/loadstory/');
      root().innerHTML = '<div role="alert"><img src="/hippos/loadstory/frame-a.webp"><button>Try again</button></div>';
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
      expect(copy()).not.toBeNull();
   });

   it('goes at once when the reader is sent to another page', async () => {
      window.history.replaceState(null, '', '/account-restricted');
      root().innerHTML = loading;
      await settle();
      expect(copy()).toBeNull();
   });

   it('never covers the app for long, whatever the app shows', async () => {
      root().innerHTML = '<div>A page without a headline</div>';
      await vi.advanceTimersByTimeAsync(16000);
      expect(copy()).toBeNull();
   });

   it('gives up on an endless loading picture too', async () => {
      root().innerHTML = loading;
      await vi.advanceTimersByTimeAsync(61000);
      expect(copy()).toBeNull();
   });

   it('keeps the place of someone who is already reading', async () => {
      vi.stubGlobal('scrollY', 640);
      window.dispatchEvent(new Event('scroll'));
      // The article page scrolls to its top as it opens.
      vi.stubGlobal('scrollY', 0);
      root().innerHTML = page;
      await settle();
      expect(scrollTo).toHaveBeenCalledWith({ top: 640, left: 0, behavior: 'instant' });
   });

   it('the snapshot has the text once, outside an empty #root, and only the scripts index.html has', () => {
      document.body.innerHTML = `<div id="root">${page}</div><script src="/meta-pixel.js"></script><script src="https://chat.example/widget.js"></script>`;
      const snap = snapshotDocument({
         id: STATIC_COPY_ID,
         css: STATIC_COPY_CSS,
         script: HAND_OFF_SCRIPT,
         ownScripts: ['/meta-pixel.js']
      });
      const written = new DOMParser().parseFromString(snap.html, 'text/html');
      expect(snap).toMatchObject({ path: '/learn/repaying', loading: false });
      expect(written.getElementById('root')?.childNodes).toHaveLength(0);
      expect(written.querySelector(`#${STATIC_COPY_ID} + #root`)).not.toBeNull();
      expect(written.querySelectorAll('h1')).toHaveLength(1);
      expect([...written.querySelectorAll('script[src]')].map((script) => script.getAttribute('src'))).toEqual(['/meta-pixel.js']);
      expect([...written.scripts].map((script) => script.textContent)).toContain(HAND_OFF_SCRIPT);
      // The running page is left as it was.
      expect(root().querySelector('h1')).not.toBeNull();
      expect(copy()).toBeNull();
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
      const refused = [
         'javascript:alert(1)',
         'JavaScript:alert(1)',
         ' javascript:alert(1)',
         'java\tscript:alert(1)',
         'data:text/html,x',
         '//evil.example',
         '/\\evil.example',
         '/\t/evil.example',
         'http://example.com',
         'learn'
      ];
      expect(refused.filter((href) => linkKind(href) !== 'unsupported')).toEqual([]);
   });

   it('an article text cannot make any other kind of link, whatever it says', () => {
      const hrefs = ['javascript:alert(1)', 'data:text/html,<b>x</b>', 'vbscript:x', '/\\evil.example', '//evil.example'];
      const text = `${hrefs.map((href) => `[a](${href}) **[b](${href})**`).join(' ')} <img src=x onerror=alert(1)>`;
      const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(RichText, { text })));
      expect(html).not.toMatch(/<a\b|<img|href=/);
   });

   it('leaves out an article with a part missing, so that it cannot take the lists down', () => {
      const [whole] = GUIDE_ARTICLES;
      if (!whole) return;
      expect(isArticle(whole)).toBe(true);
      for (const field of ['title', 'publishedAt', 'category', 'sections', 'related'] as const) {
         expect(isArticle({ ...whole, [field]: undefined } as unknown as Article), field).toBe(false);
      }
   });

   it('reads the two inline marks', () => {
      const text = 'See [**the** guide](/learn/x), **today** or [a page](https://en.wikipedia.org/wiki/Credit_(money)).';
      expect(stripInlineMarks(text)).toBe('See the guide, today or a page.');
      expect(inlineLinks(text)).toEqual(['/learn/x', 'https://en.wikipedia.org/wiki/Credit_(money)']);
   });
});
