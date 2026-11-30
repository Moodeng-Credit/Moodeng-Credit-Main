#!/usr/bin/env node
/**
 * check-bundle-no-tiers.mjs
 *
 * The five income tiers (their names NO LOAN / STARTER / CORE / GROWTH / PRIME, the tier table and its peso
 * edges) are for the team only. This checks the BUILT website: nothing a borrower's browser can load may
 * contain them. They may only sit in the team pages, which load as their own files.
 *
 *   pnpm run build && pnpm run check:bundle          (or: node scripts/check-bundle-no-tiers.mjs [dist dir])
 *
 * Exit 0 = clean. Exit 1 = found (each finding is printed with its file and a snippet), or the build could
 * not be checked honestly (see "blind" below).
 *
 * HOW IT TELLS BORROWER FILES FROM TEAM FILES (by what loads what, never by a file's name alone):
 *   1. Start from dist/index.html: its module scripts and modulepreload links are what every visitor loads.
 *   2. Follow every import in those files, again and again:
 *        - a static import (`import … from "./x.js"`, `import "./x.js"`, `export … from "./x.js"`) always;
 *        - a lazy import (`import("./x.js")`) too, EXCEPT into a team route root.
 *      Everything reached is "borrower-reachable" and must be clean.
 *   3. A team route root is a file the build itself named `admin-…` (vite.config.ts names a chunk that way
 *      only when its entry module is one of the guarded /admin route pages, which App.tsx loads with lazy()).
 *      If borrower code imports such a file statically it IS reached in step 2 and is checked like any other.
 *      A shared file that both a team page and a borrower page import is reached too, so it must be clean.
 *   Files only a team route root leads to are not checked: that is where the tier table lives.
 *
 * WHAT COUNTS AS TIER DATA (findTierData; a bare word such as "CORE" or "Prime" in a library is not enough):
 *   - a table row:        name:"STARTER" (any of the five names as the value of a `name` key)
 *   - a label:            Tier 3 · CORE   (Tier 1..5, a separator, a name in any letter case)
 *   - the table's shape:  minPhp: next to tier / earlyMax keys
 *   - the names as a set: two or more DIFFERENT names as exact quoted strings close together
 *   - the peso edges next to tier ids:  …14e3?…g2…2e4?…g3 (the function that turns a proven income into a
 *     tier), or the caps by tier id (g2:25,g3:35,g4:60,g5:80)
 *   The income questions' own answer bands ("₱10,000 – 14,000", and their ids u10 / b10 / b14 …) are what
 *   the applicant picks from and are allowed.
 *
 * KNOWN GAP, REPORTED BUT NOT FAILING YET (open, 2026-11-30): the income questions work out the applicant's
 * result on the phone. src/lib/intake/evaluate.ts is the same text as the server's copy, team wording
 * included, so the borrower files still hold (findKnownGaps):
 *   - which answer band leads to which tier ID (u10 → g1 … b25 → g4) and the first limit by tier id (10 / 15);
 *   - the team's notes of that evaluator, which name tier NUMBERS with a peso edge ("Tier 1 (under ₱10,000
 *     proven) …", "… move them to tier 5").
 * No tier names and no caps. Closing it means the end screen gets its result from the server and the team
 * wording leaves the phone's copy. Every run prints what it found; `--strict` (pnpm run check:bundle --
 * --strict) makes it fail, for the day the gap is closed.
 *
 * BLIND CHECK: if the tier table is found NOWHERE in the build (not even in the team files), the patterns no
 * longer match what the minifier writes, so "clean" would mean nothing: that is a failure too. The same when
 * the build has no team route root at all (the team pages were not split out).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const NAMES = 'NO LOAN|STARTER|CORE|GROWTH|PRIME';
const QUOTED_NAME = new RegExp(`(["'\`])(${NAMES})\\1`, 'g');
const PESO = { e10: '(?:1e4|10000|10_000)', e14: '(?:14e3|14000|14_000)', e20: '(?:2e4|20000|20_000)', e25: '(?:25e3|25000|25_000)' };

/** The patterns, each with a name for the report. Exported for the unit test. */
export const TIER_PATTERNS = [
   { name: 'tier table row (name:"…")', re: new RegExp(`\\bname\\s*:\\s*(["'\`])(?:${NAMES})\\1`) },
   { name: 'tier label (Tier N · NAME)', re: new RegExp(`\\bTier\\s*[1-5]\\s*[·:\\-–(]\\s*(?:${NAMES})\\b`, 'i') },
   {
      name: 'tier table shape (minPhp next to tier keys)',
      re: /\btier\s*:\s*\d[^{}]{0,120}\bminPhp\s*:|\bminPhp\s*:[^{}]{0,160}\bearlyMax\s*:/
   },
   {
      name: 'peso edges next to tier ids',
      re: new RegExp(
         `${PESO.e14}[^{}]{0,60}\\bg2\\b[^{}]{0,80}${PESO.e20}[^{}]{0,60}\\bg3\\b|${PESO.e20}[^{}]{0,60}\\bg3\\b[^{}]{0,80}${PESO.e25}[^{}]{0,60}\\bg4\\b`
      )
   },
   { name: 'caps by tier id', re: /\bg2\s*:\s*25\s*,\s*g3\s*:\s*35\s*,\s*g4\s*:\s*60\s*,\s*g5\s*:\s*80\b/ }
];

const snippet = (text, index, length = 0) =>
   text
      .slice(Math.max(0, index - 50), index + length + 70)
      .replace(/\s+/g, ' ')
      .trim();

/** Tier data in one file's text: [{ name, snippet }]. Empty = clean. */
export const findTierData = (text) => {
   const found = [];
   for (const pattern of TIER_PATTERNS) {
      const match = pattern.re.exec(text);
      if (match) found.push({ name: pattern.name, snippet: snippet(text, match.index, match[0].length) });
   }
   // Two or more different names as exact quoted strings within 300 characters: the names as a set.
   const quoted = [...text.matchAll(QUOTED_NAME)].map((match) => ({ name: match[2], index: match.index }));
   for (let i = 0; i < quoted.length; i += 1) {
      const near = quoted.slice(i + 1).find((other) => other.index - quoted[i].index <= 300 && other.name !== quoted[i].name);
      if (near) {
         found.push({
            name: 'tier names as a set',
            snippet: snippet(text, quoted[i].index, near.index - quoted[i].index + near.name.length)
         });
         break;
      }
   }
   return found;
};

/** The open gap described at the top: tier ids and tier numbers from the income questions' evaluator. */
export const KNOWN_GAP_PATTERNS = [
   { name: 'answer band → tier id', re: /\bu10\s*:\s*["']g1["']\s*,\s*b10\s*:\s*["']g2["']/ },
   { name: 'first limit by tier id', re: /\bg1\s*:\s*null\s*,\s*g2\s*:\s*10\s*,\s*g3\s*:\s*15\b/ },
   { name: 'team note with a tier number and a peso edge', re: /\bTier [1-5] \((?:under|over) ₱[\d,]+|₱[\d,]+[^"'`]{0,40}\btier [1-5]\b/ }
];
export const findKnownGaps = (text) =>
   KNOWN_GAP_PATTERNS.flatMap((pattern) => {
      const match = pattern.re.exec(text);
      return match ? [{ name: pattern.name, snippet: snippet(text, match.index, match[0].length) }] : [];
   });

const STATIC_IMPORT = /\bfrom\s*["'](\.{1,2}\/[^"']+?\.js)["']|\bimport\s*["'](\.{1,2}\/[^"']+?\.js)["']/g;
const LAZY_IMPORT = /\bimport\(\s*["'](\.{1,2}\/[^"']+?\.js)["']\s*\)/g;

/** The files one built file imports: { static: [names], lazy: [names] } (names inside dist/assets). */
export const importsOf = (text) => {
   const names = (re) => [...new Set([...text.matchAll(re)].map((match) => basename(match[1] ?? match[2])))];
   return { static: names(STATIC_IMPORT), lazy: names(LAZY_IMPORT) };
};

/** A team route root, by the name the build gave it (vite.config.ts chunkFileNames). */
export const isAdminRoot = (name) => /^admin-.+\.js$/.test(name);

/** The module scripts and modulepreload links of the built index.html, as file names inside dist/assets. */
export const entriesOf = (html) => {
   const out = new Set();
   for (const tag of html.match(/<(?:script|link)\b[^>]*>/gi) ?? []) {
      const isModule = /^<script/i.test(tag) && /\btype\s*=\s*["']module["']/i.test(tag);
      const isPreload = /^<link/i.test(tag) && /\brel\s*=\s*["']modulepreload["']/i.test(tag);
      const src = /\b(?:src|href)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
      if ((isModule || isPreload) && src && posix.dirname(src.replace(/^https?:\/\/[^/]+/, '')).endsWith('/assets'))
         out.add(basename(src.split('?')[0]));
   }
   return [...out];
};

/**
 * Everything a borrower's browser can load: from the entries, along static imports always and lazy imports
 * except into a team route root. `files` maps a file name to its text.
 */
export const borrowerReachable = (entries, files) => {
   const reached = new Set();
   const queue = [...entries];
   while (queue.length) {
      const name = queue.pop();
      if (reached.has(name) || !files.has(name)) continue;
      reached.add(name);
      const imports = importsOf(files.get(name));
      queue.push(...imports.static, ...imports.lazy.filter((lazy) => !isAdminRoot(lazy)));
   }
   return reached;
};

/** The whole check on a dist folder: { ok, problems: [text], reached, adminRoots, teamOnly }. */
export const checkDist = (dist, { strict = false } = {}) => {
   const problems = [];
   const gaps = [];
   const assets = join(dist, 'assets');
   const indexHtml = join(dist, 'index.html');
   if (!existsSync(indexHtml) || !existsSync(assets)) {
      return {
         ok: false,
         problems: [`no build found in ${dist} (run "pnpm run build" first)`],
         gaps,
         reached: [],
         adminRoots: [],
         teamOnly: []
      };
   }
   const files = new Map(
      readdirSync(assets)
         .filter((name) => name.endsWith('.js'))
         .map((name) => [name, readFileSync(join(assets, name), 'utf8')])
   );
   const entries = entriesOf(readFileSync(indexHtml, 'utf8'));
   if (!entries.length) problems.push('index.html names no module script: the borrower files cannot be found');
   const reached = borrowerReachable(entries, files);
   const adminRoots = [...files.keys()].filter(isAdminRoot);
   if (!adminRoots.length)
      problems.push('the build has no team route root (no assets/admin-*.js): the team pages are not split out of the borrower bundle');
   for (const root of adminRoots) {
      if (reached.has(root)) problems.push(`${root}: a team page is imported statically by borrower code, so every visitor loads it`);
   }
   for (const name of [...reached].sort()) {
      for (const finding of findTierData(files.get(name))) problems.push(`${name}: ${finding.name}: …${finding.snippet}…`);
      for (const gap of findKnownGaps(files.get(name))) gaps.push(`${name}: ${gap.name}: …${gap.snippet}…`);
   }
   const teamOnly = [...files.keys()].filter((name) => !reached.has(name));
   const tableSeen = teamOnly.some((name) => findTierData(files.get(name)).length > 0);
   if (!tableSeen && !problems.length) {
      problems.push(
         'blind: the tier table was found in NO built file, not even the team pages. The patterns no longer match the build; fix findTierData.'
      );
   }
   if (strict) problems.push(...gaps.map((gap) => `known gap (strict): ${gap}`));
   return { ok: problems.length === 0, problems, gaps, reached: [...reached], adminRoots, teamOnly };
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
   const args = process.argv.slice(2);
   const strict = args.includes('--strict');
   const dist = resolve(args.find((arg) => !arg.startsWith('--')) ?? 'dist');
   const result = checkDist(dist, { strict });
   const printGaps = (log) => {
      if (!result.gaps.length || strict) return;
      log(
         `! KNOWN GAP, still open (${result.gaps.length}): the income questions' evaluator runs on the phone, so tier ids and tier numbers are in the borrower files:`
      );
      for (const gap of result.gaps) log(`  - ${gap}`);
   };
   if (result.ok) {
      console.log(
         `✓ no tier NAMES, no tier table and no peso edges of the table in the ${result.reached.length} files a borrower can load ` +
            `(${result.adminRoots.length} team route roots, ${result.teamOnly.length} files only they lead to or nothing imports)`
      );
      printGaps(console.log);
      process.exit(0);
   }
   console.error(`✗ tier data in the borrower bundle (${dist}):`);
   for (const problem of result.problems) console.error(`  - ${problem}`);
   printGaps(console.error);
   process.exit(1);
}
