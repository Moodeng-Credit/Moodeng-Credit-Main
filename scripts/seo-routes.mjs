/**
 * Single source of truth for which PUBLIC routes get prerendered for SEO, and what the sitemap and feed list.
 *
 * Everything is read from the in-repo data files as text (regex, no TS compile needed), so adding a blog post, a
 * guide or a money topic is picked up automatically on the next build:
 *  - src/content/guides/<slug>.ts and src/content/posts/<slug>.ts: one article per file (see src/content/types.ts)
 *  - src/views/blogs/blogPosts.ts: the older blog posts
 *  - src/views/support/data/guides.ts: the older guides
 *  - vercel.json: the static landing pages
 * Auth-gated routes (/support, /support/guides, /support/updates, /dashboard, …) are intentionally excluded — they
 * redirect anonymous visitors to sign-in and must not be indexed.
 *
 * Consumed by scripts/prerender-seo.mjs, scripts/build-sitemap.mjs and src/test/contentArticles.test.ts (which
 * fails when what is read here differs from the real articles).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function readText(relPath) {
   try {
      return readFileSync(join(ROOT, relPath), 'utf8');
   } catch (err) {
      console.warn(`[seo-routes] could not read ${relPath}: ${err?.message}`);
      return '';
   }
}

// --- Reading string values out of a TypeScript file as text ---------------------------------------------------

const ESCAPES = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0' };

/**
 * The value of the JS string literal that starts at src[start] ('…', "…" or `…` with no ${}), with its escapes
 * resolved; undefined when there is no plain literal there. Prettier writes a string that holds an apostrophe in
 * double quotes, so all three kinds turn up.
 */
export function readStringLiteral(src, start) {
   const quote = src[start];
   if (quote !== "'" && quote !== '"' && quote !== '`') return undefined;
   let out = '';
   for (let i = start + 1; i < src.length; i += 1) {
      const ch = src[i];
      if (ch === quote) return out;
      if (quote === '`' && ch === '$' && src[i + 1] === '{') return undefined;
      if (quote !== '`' && ch === '\n') return undefined;
      if (ch !== '\\') {
         out += ch;
         continue;
      }
      const next = src[i + 1];
      if (next === 'u' && src[i + 2] === '{') {
         const end = src.indexOf('}', i);
         if (end < 0) return undefined;
         out += String.fromCodePoint(parseInt(src.slice(i + 3, end), 16));
         i = end;
      } else if (next === 'u') {
         out += String.fromCharCode(parseInt(src.slice(i + 2, i + 6), 16));
         i += 5;
      } else if (next === 'x') {
         out += String.fromCharCode(parseInt(src.slice(i + 2, i + 4), 16));
         i += 3;
      } else if (next === '\n') {
         i += 1; // a backslash at the end of a line joins the lines
      } else {
         out += ESCAPES[next] ?? next;
         i += 1;
      }
   }
   return undefined;
}

/**
 * The string value of `key:` written at exactly this indentation. The indentation is what keeps a block's own
 * `title:` (deeper in) from being read as the article's. The value may start on the next line, as Prettier wraps it.
 */
export function readStringProp(src, key, indent) {
   const match = new RegExp(`^${indent}${key}:\\s*(?=['"\`])`, 'm').exec(src);
   return match ? readStringLiteral(src, match.index + match[0].length) : undefined;
}

const isIsoDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

// --- New articles: one file each ------------------------------------------------------------------------------

/**
 * The articles in src/content/<folder>, read as text: { slug, path, title, description, category, publishedAt,
 * updatedAt }. The slug is the file name. A value that cannot be read is undefined (the article test reports it).
 */
function readArticles(folder, routeBase) {
   let files = [];
   try {
      files = readdirSync(join(ROOT, 'src/content', folder));
   } catch {
      return []; // the folder may not exist yet
   }
   return files
      .filter((file) => /^[^.].*\.ts$/.test(file) && !/\.(test|spec|d)\.ts$/.test(file))
      .sort()
      .map((file) => {
         const slug = file.replace(/\.ts$/, '');
         const src = readText(`src/content/${folder}/${file}`);
         // Only an article has `slug:`, so its line gives the indentation of the article's own fields.
         const indent = /^([ \t]+)slug:/m.exec(src)?.[1] ?? '   ';
         const prop = (key) => readStringProp(src, key, indent);
         const publishedAt = prop('publishedAt');
         const updatedAt = prop('updatedAt');
         return {
            slug,
            path: `${routeBase}/${slug}`,
            title: prop('title'),
            description: prop('metaDescription') ?? prop('dek'),
            category: prop('category'),
            publishedAt: isIsoDate(publishedAt) ? publishedAt : undefined,
            updatedAt: isIsoDate(updatedAt) ? updatedAt : undefined
         };
      });
}

/** Guides and money lessons in src/content/guides (`/learn/<slug>`). */
export const CONTENT_GUIDES = readArticles('guides', '/learn');
/** Blog posts in src/content/posts (`/blogs/<slug>`). */
export const CONTENT_POSTS = readArticles('posts', '/blogs');

// --- Older blog posts (blogPosts.ts) ---------------------------------------------------------------------------

function readLegacyPosts() {
   const src = readText('src/views/blogs/blogPosts.ts');
   const isoDates = {};
   const datesBlock = /const BLOG_ISO_DATES[^=]*=\s*\{([\s\S]*?)\n\};/.exec(src)?.[1] ?? '';
   for (const [, slug, date] of datesBlock.matchAll(/'([^']+)':\s*'(\d{4}-\d{2}-\d{2})'/g)) isoDates[slug] = date;

   // Each post starts at its `slug:` line (six spaces in) and runs to the next one.
   const starts = [...src.matchAll(/^ {6}slug:\s*'([^']+)'/gm)];
   return starts.map((match, position) => {
      const chunk = src.slice(match.index, starts[position + 1]?.index ?? src.length);
      const prop = (key) => readStringProp(chunk, key, ' {6}');
      const slug = match[1];
      return {
         slug,
         path: `/blogs/${slug}`,
         title: prop('title'),
         description: prop('metaDescription') ?? prop('dek'),
         category: prop('category'),
         publishedAt: isoDates[slug],
         updatedAt: isoDates[slug]
      };
   });
}

/** The older blog posts, in the order of blogPosts.ts. */
export const LEGACY_POSTS = readLegacyPosts();

// --- Older guides (guides.ts) ----------------------------------------------------------------------------------

const MONTHS = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };

/** "Jun 9, 2026" -> "2026-06-09" (undefined when it is not written that way). */
export function isoFromGuideDate(text) {
   const match = /^([A-Z][a-z]{2})[a-z]*\.? (\d{1,2}), (\d{4})$/.exec(text ?? '');
   const month = match ? MONTHS[match[1]] : undefined;
   return month ? `${match[3]}-${String(month).padStart(2, '0')}-${match[2].padStart(2, '0')}` : undefined;
}

function readLegacyGuides() {
   const src = readText('src/views/support/data/guides.ts');
   // Only the English list: the translated tables below it are keyed by slug and have their own date wording.
   const english = /export const GUIDES[^=]*=\s*\[([\s\S]*?)\n\];/.exec(src)?.[1] ?? '';
   const starts = [...english.matchAll(/^ {6}slug:\s*'([^']+)'/gm)];
   return starts.map((match, position) => {
      const chunk = english.slice(match.index, starts[position + 1]?.index ?? english.length);
      const updatedAt = isoFromGuideDate(readStringProp(chunk, 'lastUpdated', ' {6}'));
      return {
         slug: match[1],
         path: `/learn/${match[1]}`,
         title: readStringProp(chunk, 'title', ' {6}'),
         publishedAt: updatedAt,
         updatedAt
      };
   });
}

/** The older plain-text guides, in the order of guides.ts. */
export const LEGACY_GUIDES = readLegacyGuides();

// --- Routes ----------------------------------------------------------------------------------------------------

const blogSlugs = LEGACY_POSTS.map((post) => post.slug);
const guideSlugs = LEGACY_GUIDES.map((guide) => guide.slug);

// Money-guide topic ids are a small, stable set; keep explicit to avoid matching
// unrelated `id:` fields in that module.
const moneyTopics = ['verify', 'add-funds', 'withdraw', 'repay'];

// Public content routes with no dynamic segment (includes /learn/why-we-use-usdc,
// which is a dedicated route, NOT a GUIDES slug).
const STATIC_ROUTES = [
   '/blogs',
   '/learn',
   '/learn/why-we-use-usdc',
   '/academy',
   '/academy/money',
   '/benefits',
   '/whylend',
   '/credit-leveling-guide',
   '/support/faq',
   '/support/getting-started',
   '/privacy',
   '/privacy-policy',
   '/terms',
   '/data-deletion'
];

const dynamicRoutes = [
   ...blogSlugs.map((s) => `/blogs/${s}`),
   ...guideSlugs.map((s) => `/learn/${s}`),
   ...moneyTopics.map((t) => `/academy/money/${t}`),
   ...CONTENT_GUIDES.map((article) => article.path),
   ...CONTENT_POSTS.map((article) => article.path)
];

// De-dupe (a dedicated route may also appear as a slug, and a new article may take an older guide's or post's
// slug) and sort for stable output.
export const PRERENDER_ROUTES = [...new Set([...STATIC_ROUTES, ...dynamicRoutes])].sort();

export const ROUTE_COUNTS = {
   blogs: blogSlugs.length,
   guides: guideSlugs.length,
   moneyTopics: moneyTopics.length,
   contentGuides: CONTENT_GUIDES.length,
   contentPosts: CONTENT_POSTS.length,
   total: PRERENDER_ROUTES.length
};

// --- Sitemap ---------------------------------------------------------------------------------------------------

const ORIGIN = 'https://moodeng.app';

/** Landing pages that are live but not for search: one event's page, a booking form and the investors' page. */
const UNLISTED_LANDING_PAGES = ['/token2049', '/book', '/investor-relations'];

/** The tags of one kind in a page's HTML, comments left out (a comment may show an example tag). */
const htmlTags = (html, name) => html.replace(/<!--[\s\S]*?-->/g, '').match(new RegExp(`<${name}\\b[^>]*>`, 'gi')) ?? [];

function routeMatches(route, path) {
   try {
      return Boolean(route.src) && new RegExp(route.src).test(path);
   } catch {
      return false; // a pattern only Vercel understands
   }
}

/** The repay steps with pictures: public like the landing pages, but outside public/landing. */
const PICTURE_GUIDES = ['/gcrypto-guide.html', '/pdax-guide.html'];

/**
 * The landing pages to list, read from vercel.json: each route that serves a public/landing/*.html file (or the
 * GCrypto or PDAX guide) whose own canonical address is that route. One file often answers to several addresses
 * (/companies, /for-companies, /agencies): only the one the page itself calls canonical is listed, so /your-record,
 * whose canonical is /credit-record, is not. Never throws: a page that cannot be read is left out, with a warning.
 */
function readLandingPages() {
   let routes = [];
   try {
      routes = JSON.parse(readText('vercel.json')).routes ?? [];
   } catch (err) {
      console.warn(`[seo-routes] no landing pages: vercel.json could not be read (${err?.message})`);
      return [];
   }
   const files = new Set(
      routes.map((route) => route.dest).filter((dest) => /^\/landing\/[^/]+\.html$/.test(dest ?? '') || PICTURE_GUIDES.includes(dest))
   );
   const pages = [];
   for (const file of files) {
      const html = readText(`public${file}`);
      const canonicalTag = htmlTags(html, 'link').find((tag) => /\brel=["']canonical["']/i.test(tag));
      const canonical = /\bhref=["']([^"']+)["']/i.exec(canonicalTag ?? '')?.[1] ?? '';
      if (!canonical.startsWith(`${ORIGIN}/`)) {
         console.warn(`[seo-routes] public${file} left out: no canonical address on ${ORIGIN}`);
         continue;
      }
      const path = canonical.slice(ORIGIN.length);
      // Every rule for this address: the ones with `continue` only add headers, the first other one serves the page.
      const matching = routes.filter((route) => routeMatches(route, path));
      if (matching.find((route) => !route.continue)?.dest !== file) continue;
      const noindex =
         htmlTags(html, 'meta').some((tag) => /\bname=["'](?:robots|googlebot)["']/i.test(tag) && /noindex/i.test(tag)) ||
         matching.some((route) => /noindex/i.test(route.headers?.['X-Robots-Tag'] ?? ''));
      if (!noindex && !UNLISTED_LANDING_PAGES.includes(path)) pages.push(path);
   }
   return pages.sort();
}

/**
 * Landing pages vercel.json serves as their own static HTML (public/landing/*.html and the two picture guides).
 * They are not prerendered (they are already static) but they belong in the sitemap. The app has the same list by
 * hand in src/content/links.ts (it must not read files); the article test holds the two together.
 */
export const STATIC_LANDING_PAGES = readLandingPages();

/**
 * Prerendered routes the sitemap must NOT list. /privacy shows the same page as /privacy-policy and names that as
 * its canonical; listing both would submit a duplicate.
 */
export const SITEMAP_EXCLUDED_ROUTES = ['/privacy'];

const LEGAL = ['/privacy-policy', '/terms', '/data-deletion'];
const TOP_PAGES = { '/': 1.0, '/how-it-works': 0.9, '/credit-levels': 0.9, '/academy': 0.9, '/learn': 0.9, '/learn/why-we-use-usdc': 0.9 };
const MINOR_PAGES = { '/about': 0.6, '/gcrypto': 0.7, '/pdax': 0.7, '/support/getting-started': 0.7, '/blogs': 0.7 };
const WEEKLY = ['/', '/blogs', '/learn', '/stocks'];

const newest = (dates) => dates.filter(isIsoDate).sort().at(-1);

function sitemapEntry(path, lastmodByPath) {
   const isLegal = LEGAL.includes(path);
   const isPost = path.startsWith('/blogs/');
   const isMoneyTopic = path.startsWith('/academy/money/');
   const priority = isLegal ? 0.3 : (TOP_PAGES[path] ?? MINOR_PAGES[path] ?? (isPost || isMoneyTopic ? 0.7 : 0.8));
   const entry = { path, changefreq: isLegal ? 'yearly' : WEEKLY.includes(path) ? 'weekly' : 'monthly', priority };
   const lastmod = lastmodByPath.get(path);
   return lastmod ? { ...entry, lastmod } : entry;
}

function buildSitemapEntries() {
   // Later lines win: a new article that takes an older guide's or post's slug brings its own date.
   const lastmodByPath = new Map();
   for (const item of [...LEGACY_GUIDES, ...LEGACY_POSTS, ...CONTENT_GUIDES, ...CONTENT_POSTS]) {
      const date = item.updatedAt ?? item.publishedAt;
      if (date) lastmodByPath.set(item.path, date);
      else lastmodByPath.delete(item.path);
   }
   // The two lists changed when their newest item did.
   const blogsDate = newest([...lastmodByPath].filter(([path]) => path.startsWith('/blogs/')).map(([, date]) => date));
   const learnDate = newest([...lastmodByPath].filter(([path]) => path.startsWith('/learn/')).map(([, date]) => date));
   if (blogsDate) lastmodByPath.set('/blogs', blogsDate);
   if (learnDate) lastmodByPath.set('/learn', learnDate);

   const paths = [...new Set([...STATIC_LANDING_PAGES, ...PRERENDER_ROUTES])]
      .filter((path) => !SITEMAP_EXCLUDED_ROUTES.includes(path))
      .sort();
   return paths.map((path) => sitemapEntry(path, lastmodByPath));
}

/**
 * Everything the sitemap lists: every prerendered route (except SITEMAP_EXCLUDED_ROUTES) plus the static landing
 * pages. Each entry: { path, lastmod?, changefreq, priority }. `lastmod` is the article's `updatedAt`, an older
 * post's date in BLOG_ISO_DATES, or an older guide's `lastUpdated`; pages with no date of their own get none.
 */
export const SITEMAP_ENTRIES = buildSitemapEntries();

// --- Feed ------------------------------------------------------------------------------------------------------

/**
 * What rss.xml lists, newest first: every blog post (older and new) and the new guides and lessons. An older post
 * whose slug a new post has taken is left out. Each item: { path, title, description, category, publishedAt }.
 */
export const FEED_ITEMS = (() => {
   const taken = new Set(CONTENT_POSTS.map((article) => article.slug));
   const items = [...CONTENT_POSTS, ...CONTENT_GUIDES, ...LEGACY_POSTS.filter((post) => !taken.has(post.slug))];
   return items
      .filter((item) => item.title && item.publishedAt)
      .map((item, position) => ({ item, position }))
      .sort((a, b) => b.item.publishedAt.localeCompare(a.item.publishedAt) || a.position - b.position)
      .map(({ item }) => item);
})();
