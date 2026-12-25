/**
 * Writes sitemap.xml and rss.xml from the route and article lists in scripts/seo-routes.mjs, so neither file is
 * kept by hand any more (the hand-written ones drifted: whole sections were never submitted to Google).
 *
 * Runs between `vite build` and the prerender, and writes into dist/ (over the copies Vite took from public/).
 * It NEVER fails the build: on any error it warns and exits 0, which leaves the committed public/ copies in place.
 *
 * Usage: node scripts/build-sitemap.mjs [distDir]    write into dist/ (default) or another build folder
 *        node scripts/build-sitemap.mjs --public     refresh the committed copies in public/
 */
import { existsSync, realpathSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'https://moodeng.app';
const FEED_LIMIT = 40;
const FEED_TITLE = 'Moodeng Blog';
const FEED_DESCRIPTION =
   'Posts, guides and money lessons from Moodeng Credit: fair small-loan credit, borrower-owned trust, and building a credit record from zero.';

export const xmlEscape = (value) =>
   String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/** Plain text for the feed: the two inline marks articles may use ([label](href), **bold**) are taken out. */
const plain = (text) =>
   String(text ?? '')
      .replace(/\[([^\]\n]+)\]\((?:[^()\s]|\([^()\s]*\))+\)/g, '$1')
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();

const url = (path) => `${ORIGIN}${path === '/' ? '/' : path}`;

/** 2026-12-25 -> "Fri, 25 Dec 2026 09:00:00 GMT" (the feed's date format; 09:00 UTC as the feed always used). */
const rssDate = (isoDate) => new Date(`${isoDate}T09:00:00Z`).toUTCString();

/** @param {{ path: string, lastmod?: string, changefreq: string, priority: number }[]} entries */
export function buildSitemapXml(entries) {
   const rows = entries.map((entry) => {
      const lastmod = entry.lastmod ? `<lastmod>${xmlEscape(entry.lastmod)}</lastmod>` : '';
      return `  <url><loc>${xmlEscape(url(entry.path))}</loc>${lastmod}<changefreq>${xmlEscape(entry.changefreq)}</changefreq><priority>${entry.priority.toFixed(1)}</priority></url>`;
   });
   return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...rows,
      '</urlset>',
      ''
   ].join('\n');
}

/** @param {{ path: string, title: string, description?: string, category?: string, publishedAt: string }[]} items newest first */
export function buildRssXml(items) {
   const listed = items.slice(0, FEED_LIMIT);
   const rows = listed.map((item) => {
      const link = xmlEscape(url(item.path));
      const category = item.category ? `\n      <category>${xmlEscape(plain(item.category))}</category>` : '';
      return [
         '    <item>',
         `      <title>${xmlEscape(plain(item.title))}</title>`,
         `      <link>${link}</link>`,
         `      <guid isPermaLink="true">${link}</guid>`,
         `      <pubDate>${rssDate(item.publishedAt)}</pubDate>`,
         `      <description>${xmlEscape(plain(item.description))}</description>${category}`,
         '    </item>'
      ].join('\n');
   });
   // The newest item's date, not "now": running this twice on the same articles writes the same file.
   const lastBuild = listed.length > 0 ? `\n    <lastBuildDate>${rssDate(listed[0].publishedAt)}</lastBuildDate>` : '';
   return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
      '  <channel>',
      `    <title>${xmlEscape(FEED_TITLE)}</title>`,
      `    <link>${ORIGIN}/blogs</link>`,
      `    <atom:link href="${ORIGIN}/rss.xml" rel="self" type="application/rss+xml" />`,
      `    <description>${xmlEscape(FEED_DESCRIPTION)}</description>`,
      `    <language>en</language>${lastBuild}`,
      ...rows,
      '  </channel>',
      '</rss>',
      ''
   ].join('\n');
}

async function main() {
   const args = process.argv.slice(2);
   const toPublic = args.includes('--public');
   const outDir = join(ROOT, toPublic ? 'public' : (args.find((arg) => !arg.startsWith('--')) ?? 'dist'));
   if (!existsSync(outDir)) {
      console.warn(`[sitemap] ${outDir} not found — did vite build run? Skipping.`);
      return;
   }
   // Imported here, inside the try below, so a mistake in the route list cannot fail the build either.
   const { SITEMAP_ENTRIES, FEED_ITEMS } = await import('./seo-routes.mjs');
   if (SITEMAP_ENTRIES.length < 20) throw new Error(`only ${SITEMAP_ENTRIES.length} sitemap entries: the route list looks broken`);

   // Both files are built before either is written: an error leaves both as they were.
   const sitemap = buildSitemapXml(SITEMAP_ENTRIES);
   const rss = buildRssXml(FEED_ITEMS);
   await writeFile(join(outDir, 'sitemap.xml'), sitemap, 'utf8');
   await writeFile(join(outDir, 'rss.xml'), rss, 'utf8');
   console.log(
      `[sitemap] wrote ${SITEMAP_ENTRIES.length} URLs to sitemap.xml and ${Math.min(FEED_ITEMS.length, FEED_LIMIT)} items to rss.xml in ${outDir}`
   );
}

// Only when run as a script (a test may import the builders above). Real paths: in a folder reached through a link the
// two would differ, and the script would do nothing without a word.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
   main()
      .catch((err) => {
         console.warn('[sitemap] could not write sitemap.xml / rss.xml (keeping the existing files, build continues):', err?.message);
      })
      .finally(() => {
         process.exitCode = 0;
      });
}
