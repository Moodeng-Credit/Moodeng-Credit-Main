import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import {
   borrowerReachable,
   checkDist,
   entriesOf,
   findKnownGaps,
   findTierData,
   importsOf,
   isAdminRoot
} from '../../scripts/check-bundle-no-tiers.mjs';

// Review 2026-11-30, S9: the five income tiers (names, the tier table, its peso edges) are for the team only
// and must not be in what a borrower's browser downloads. Three guards:
//   1. the checker of the BUILT files (scripts/check-bundle-no-tiers.mjs, `pnpm run check:bundle`): tested
//      here on small made-up builds, so a build is not needed to know it works;
//   2. the SOURCE: following imports from the app's entry the way the bundler does, the team-only table is
//      never reached except through the lazily loaded /admin pages;
//   3. App.tsx loads exactly the pages vite.config.ts names admin-*.

const REPO = join(__dirname, '..', '..');
const SRC = join(REPO, 'src');

describe('what counts as tier data in a built file', () => {
   const names = (text: string) => findTierData(text).map((finding: { name: string }) => finding.name);

   it('the tier table, as the minifier writes it', () => {
      const table =
         'const sg={g1:{id:"g1",tier:1,name:"NO LOAN",minPhp:0,start:null,top:null,mode:"none",budget:null,step:null,earlyMax:null},g2:{id:"g2",tier:2,name:"STARTER",minPhp:1e4,start:10,top:25,mode:"budget",budget:3,step:1,earlyMax:1}};';
      expect(names(table)).toEqual(['tier table row (name:"…")', 'tier table shape (minPhp next to tier keys)', 'tier names as a set']);
   });
   it('a label, in any letter case', () => {
      for (const text of [
         '"Tier 3 · CORE"',
         'x="Tier 5 · PRIME (income)"',
         'label:`Tier 2 · Starter`',
         "'Tier 1 - No Loan'",
         'Tier 4: growth'
      ]) {
         expect(names(text), text).toContain('tier label (Tier N · NAME)');
      }
   });
   it('the names as a set, in any shape', () => {
      expect(names('const n=["NO LOAN","STARTER","CORE","GROWTH","PRIME"];')).toEqual(['tier names as a set']);
      expect(names("switch(t){case 2:return'STARTER';case 3:return'CORE'}")).toEqual(['tier names as a set']);
   });
   it('the peso edges next to tier ids, and the caps by tier id', () => {
      expect(names('const f=e=>e>=1e4?e<=14e3?G.g2:e<=2e4?G.g3:e<=25e3?G.g4:G.g5:G.g1;')).toEqual(['peso edges next to tier ids']);
      expect(
         names('if(!(a>=10000))return g.g1;if(a<=14000)return g.g2;if(a<=20000)return g.g3;if(a<=25000)return g.g4;return g.g5')
      ).toEqual(['peso edges next to tier ids']);
      expect(names('return a<=14000?g.g2:a<=20000?g.g3:a<=25000?g.g4:g.g5')).toEqual(['peso edges next to tier ids']);
      expect(names('const top={g1:null,g2:25,g3:35,g4:60,g5:80};')).toEqual(['caps by tier id']);
   });
   it('ordinary code and copy are not tier data', () => {
      for (const fine of [
         // A library's own constants: one bare word is never enough.
         'const LEVELS={CORE:"core",DEBUG:"debug"};var a="CORE";',
         'case"PRIME":return 2;',
         'e.GROWTH="GROWTH"',
         // The same word twice is not a set of names.
         'a==="CORE"||b==="CORE"',
         // Two different names, but far apart (unrelated code).
         `x="CORE";${'/*filler*/'.repeat(60)}y="PRIME";`,
         // Moodeng's Pandesal look and ordinary sentences.
         'title:"Prime",alt:"Prime look"',
         '"Prime tier voucher"',
         '"Small starter loans match what borrowers need."',
         '"No loan yet"',
         '"Growth takes time."',
         // The applicant's own answer bands (allowed: they pick from them) and their ids.
         'b10:{label:{en:"₱10,000 – 14,000",fil:"₱10,000 – 14,000"},short:"₱10–14k",lo:1e4,hi:14e3,mid:12e3,slug:"10_14k"}',
         'const vie=e=>e<1e4?"u10":e<=14e3?"b10":e<=2e4?"b14":e<=25e3?"b20":"b25"',
         // A prop that happens to be called minPhp (the cash-out form).
         'minPhp:Ye,maxPhp:Qe,amount:t',
         // The borrower's own rule from the server.
         '{mode:"budget",budget:5,step:5,notches:2,notchesFor:5}'
      ]) {
         expect(names(fine), fine).toEqual([]);
      }
   });
});

describe('which built files a borrower can load', () => {
   it('reads static and lazy imports the way the build writes them', () => {
      const text =
         'import{a as b}from"./vendor-1.js";import"./side-2.js";export{c}from"./re-3.js";const x=()=>import("./lazy-4.js");const m=["assets/hint-5.js"];';
      expect(importsOf(text)).toEqual({
         static: ['vendor-1.js', 're-3.js', 'side-2.js'].sort((a, b) => text.indexOf(a) - text.indexOf(b)),
         lazy: ['lazy-4.js']
      });
      // A file name in a list (the preload hints) is not an import.
      expect([...importsOf(text).static, ...importsOf(text).lazy]).not.toContain('hint-5.js');
   });
   it('finds the entries in index.html: module scripts and modulepreload links, nothing else', () => {
      const html =
         '<script src="/meta-pixel.js"></script><script type="module" crossorigin src="/assets/index-abc.js"></script>' +
         '<link rel="modulepreload" crossorigin href="/assets/vendor-def.js"><link rel="stylesheet" href="/assets/index-xyz.css">';
      expect(entriesOf(html)).toEqual(['index-abc.js', 'vendor-def.js']);
   });
   it('a team route root is only a file the build named admin-*', () => {
      expect(isAdminRoot('admin-page-Tc_UYJb4.js')).toBe(true);
      expect(isAdminRoot('page-CW2CHfG7.js')).toBe(false);
      expect(isAdminRoot('AdminHistory-Bd8I0-ck.js')).toBe(false);
   });
   it('follows every import except a lazy import into a team route root', () => {
      const files = new Map<string, string>([
         ['index-1.js', 'import"./shared-2.js";const a=()=>import("./admin-page-3.js");const b=()=>import("./fil-4.js");'],
         ['shared-2.js', 'export const s=1;'],
         ['admin-page-3.js', 'import"./shared-2.js";import"./teamonly-5.js";const m=()=>import("./map-6.js");'],
         ['fil-4.js', 'export default{}'],
         ['teamonly-5.js', 'export const t=1;'],
         ['map-6.js', 'import"./admin-page-3.js";']
      ]);
      expect([...borrowerReachable(['index-1.js'], files)].sort()).toEqual(['fil-4.js', 'index-1.js', 'shared-2.js']);
      // The same team page imported STATICALLY by borrower code is loaded by everyone: reached, with all it leads to.
      files.set('fil-4.js', 'import"./admin-page-3.js";');
      expect([...borrowerReachable(['index-1.js'], files)].sort()).toEqual([
         'admin-page-3.js',
         'fil-4.js',
         'index-1.js',
         'map-6.js',
         'shared-2.js',
         'teamonly-5.js'
      ]);
   });
});

describe('the whole check, on small made-up builds', () => {
   const TABLE =
      'export const G={g2:{id:"g2",tier:2,name:"STARTER",minPhp:1e4,start:10,top:25,earlyMax:1},g3:{id:"g3",tier:3,name:"CORE",minPhp:14e3,earlyMax:2}};';
   const made: string[] = [];
   const build = (files: Record<string, string>, entry = 'index-1.js') => {
      const dist = mkdtempSync(join(tmpdir(), 'bundle-no-tiers-'));
      made.push(dist);
      mkdirSync(join(dist, 'assets'));
      writeFileSync(join(dist, 'index.html'), `<html><script type="module" src="/assets/${entry}"></script></html>`);
      for (const [name, text] of Object.entries(files)) writeFileSync(join(dist, 'assets', name), text);
      return checkDist(dist);
   };
   afterAll(() => {
      for (const dist of made) rmSync(dist, { recursive: true, force: true });
   });

   it('clean: the table is only in a file the team page leads to', () => {
      const result = build({
         'index-1.js': 'const a=()=>import("./admin-page-2.js");const m=["assets/admin-page-2.js","assets/ladderTiers-3.js"];',
         'admin-page-2.js': 'import{G}from"./ladderTiers-3.js";',
         'ladderTiers-3.js': TABLE
      });
      expect(result.problems).toEqual([]);
      expect(result.ok).toBe(true);
      expect(result.reached).toEqual(['index-1.js']);
   });
   it('fails as the build was before the fix: the table inside the entry, no team route root', () => {
      const result = build({ 'index-1.js': `${TABLE}const page=1;` });
      expect(result.ok).toBe(false);
      expect(result.problems.join('\n')).toMatch(/no team route root/);
      expect(result.problems.join('\n')).toMatch(/index-1\.js: tier table row/);
   });
   it('fails when a shared file with the table is also imported by borrower code', () => {
      const result = build({
         'index-1.js': 'import"./shared-3.js";const a=()=>import("./admin-page-2.js");',
         'admin-page-2.js': 'import"./shared-3.js";',
         'shared-3.js': TABLE
      });
      expect(result.ok).toBe(false);
      expect(result.problems.join('\n')).toMatch(/shared-3\.js: tier table row/);
   });
   it('fails when borrower code imports a team page statically', () => {
      const result = build({ 'index-1.js': 'import"./admin-page-2.js";', 'admin-page-2.js': TABLE });
      expect(result.ok).toBe(false);
      expect(result.problems.join('\n')).toMatch(/admin-page-2\.js: a team page is imported statically/);
   });
   it('fails when a lazily loaded borrower page holds the table', () => {
      const result = build({
         'index-1.js': 'const a=()=>import("./admin-page-2.js");const b=()=>import("./Repay-4.js");',
         'admin-page-2.js': TABLE,
         'Repay-4.js': 'const l="Tier 3 · CORE";'
      });
      expect(result.ok).toBe(false);
      expect(result.problems.join('\n')).toMatch(/Repay-4\.js: tier label/);
   });
   it('fails when it has gone blind: the table is in no file at all', () => {
      const result = build({ 'index-1.js': 'const a=()=>import("./admin-page-2.js");', 'admin-page-2.js': 'export default 1;' });
      expect(result.ok).toBe(false);
      expect(result.problems.join('\n')).toMatch(/blind/);
   });
   it('the known open gap (the income questions run on the phone) is reported on every run, and fails only with --strict', () => {
      const GAP =
         'const m={u10:"g1",b10:"g2",b14:"g3",b20:"g4",b25:"g4"},st={g1:null,g2:10,g3:15,g4:15,g5:15},h={tier1_pass:"Tier 1 (under ₱10,000 proven): the harsh check found nothing"};a.push("Shows more than ₱25,000 — a person can move them to tier 5");';
      expect(findKnownGaps(GAP).map((gap: { name: string }) => gap.name)).toEqual([
         'answer band → tier id',
         'first limit by tier id',
         'team note with a tier number and a peso edge'
      ]);
      // It is not counted as the tier table (no names, no caps): that is why it is its own, visible list.
      expect(findTierData(GAP)).toEqual([]);
      // The applicant's own answer bands alone are not the gap.
      expect(findKnownGaps('b10:{label:{en:"₱10,000 – 14,000"},lo:1e4,hi:14e3},f=e=>e<1e4?"u10":"b10"')).toEqual([]);
      const files = {
         'index-1.js': `${GAP}const a=()=>import("./admin-page-2.js");`,
         'admin-page-2.js': TABLE
      };
      const loose = build(files);
      expect(loose.ok).toBe(true);
      expect(loose.gaps).toHaveLength(3);
      const dist = made[made.length - 1];
      const strict = checkDist(dist, { strict: true });
      expect(strict.ok).toBe(false);
      expect(strict.problems.join('\n')).toMatch(/known gap \(strict\): index-1\.js: answer band → tier id/);
   });
   it('fails with no build to check', () => {
      expect(checkDist(join(tmpdir(), 'no-such-build-here')).ok).toBe(false);
   });
});

// ── The source, followed the way the bundler follows it ──
const exts = ['', '.ts', '.tsx', '.js', '.mjs', '.json', '/index.ts', '/index.tsx'];
const resolveImport = (from: string, spec: string): string | null => {
   const base = spec.startsWith('@/') ? join(SRC, spec.slice(2)) : spec.startsWith('.') ? join(dirname(from), spec) : null;
   if (!base) return null;
   for (const ext of exts) {
      const full = base + ext;
      if (existsSync(full) && statSync(full).isFile()) return full;
   }
   return null;
};
const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const sourceImports = (file: string): { static: string[]; lazy: string[] } => {
   const text = withoutComments(readFileSync(file, 'utf8'));
   const pick = (re: RegExp) =>
      [...text.matchAll(re)].map((match) => resolveImport(file, match[1] ?? match[2])).filter((path): path is string => path !== null);
   return {
      // `import type` is erased by the compiler, but it is followed here too: stricter, and simpler to reason about.
      static: pick(/\b(?:import|export)\s+(?:type\s+)?[^'"`;()]*?\bfrom\s*['"]([^'"]+)['"]|\bimport\s*['"]([^'"]+)['"]/g),
      lazy: pick(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)
   };
};
const adminRootsInConfig = (): string[] => {
   const config = readFileSync(join(REPO, 'vite.config.ts'), 'utf8');
   const list = /export const ADMIN_ROUTE_ROOTS = \[([\s\S]*?)\];/.exec(config)?.[1] ?? '';
   return [...list.matchAll(/'([^']+)'/g)].map((match) => join(REPO, match[1]));
};
const TEAM_TABLE = join(SRC, 'app', 'admin', 'ladderTiers.ts');

describe('the source: the team-only tier table is reached only through the lazily loaded team pages', () => {
   const roots = adminRootsInConfig();
   const reach = (entry: string, skipLazy: (file: string) => boolean) => {
      const seen = new Map<string, string | null>([[entry, null]]);
      const queue = [entry];
      while (queue.length) {
         const file = queue.pop() as string;
         if (!/\.(ts|tsx|js|mjs)$/.test(file)) continue;
         const imports = sourceImports(file);
         for (const next of [...imports.static, ...imports.lazy.filter((lazy) => !skipLazy(lazy))]) {
            if (!seen.has(next)) {
               seen.set(next, file);
               queue.push(next);
            }
         }
      }
      return seen;
   };
   const pathTo = (seen: Map<string, string | null>, file: string): string[] => {
      const path: string[] = [];
      for (let at: string | null | undefined = file; at; at = seen.get(at)) path.unshift(relative(REPO, at));
      return path;
   };

   it('vite.config.ts lists real files, and App.tsx loads exactly those with lazy(), never statically', () => {
      expect(roots.length).toBeGreaterThanOrEqual(4);
      for (const root of roots) expect(existsSync(root), root).toBe(true);
      const app = join(SRC, 'App.tsx');
      const imports = sourceImports(app);
      expect(imports.lazy.filter((file) => file.includes(join('src', 'app', 'admin'))).sort()).toEqual([...roots].sort());
      expect(imports.static.filter((file) => file.includes(join('src', 'app', 'admin')))).toEqual([]);
   });
   it('from the entry, without the team pages: the tier table is not reached (the import path is shown if it is)', () => {
      const entry = join(SRC, 'main.tsx');
      expect(existsSync(entry)).toBe(true);
      const seen = reach(entry, (file) => roots.includes(file));
      // The walk is real: it reaches the borrower's screens.
      expect(seen.size).toBeGreaterThan(300);
      for (const must of ['views/dashboard-v2/DashboardV2.tsx', 'views/repay/Repay.tsx', 'config/creditTiers.ts', 'app/screen/intake/IntakeEnd.tsx']) {
         expect(seen.has(join(SRC, must)), must).toBe(true);
      }
      // The income questions' evaluator and the interview's decision run on the server only (the end screen
      // asks the server: fetchIntakeEnd); no borrower page reaches them.
      for (const never of ['lib/intake/evaluate.ts', 'lib/intake/interviewDecide.ts', 'lib/intake/interviewHelp.ts'])
         expect(seen.has(join(SRC, never)) ? pathTo(seen, join(SRC, never)) : [], never).toEqual([]);
      expect(seen.has(TEAM_TABLE) ? pathTo(seen, TEAM_TABLE) : []).toEqual([]);
      for (const root of roots) expect(seen.has(root) ? pathTo(seen, root) : [], relative(REPO, root)).toEqual([]);
   });
   it('through the team pages it IS reached (so the walk above would have seen it)', () => {
      const seen = reach(join(SRC, 'main.tsx'), () => false);
      expect(seen.has(TEAM_TABLE)).toBe(true);
   });
   it('the former gap is closed: no tier NUMBER in any borrower-reachable source (the evaluator left the phone)', () => {
      const seen = reach(join(SRC, 'main.tsx'), (file) => roots.includes(file));
      const files = [...seen.keys()]
         .filter((file) => /\.(ts|tsx)$/.test(file))
         .filter((file) => /(['"`])[^'"`\n]*\btier [1-5]\b[^'"`\n]*\1/i.test(withoutComments(readFileSync(file, 'utf8'))))
         .map((file) => relative(REPO, file));
      // If this list grows, a tier number has reached a borrower file: move it to a team-only file.
      expect(files).toEqual([]);
   });
   it('no tier name is written in any source file a borrower page can reach', () => {
      const seen = reach(join(SRC, 'main.tsx'), (file) => roots.includes(file));
      const hits = [...seen.keys()]
         .filter((file) => /\.(ts|tsx)$/.test(file))
         .flatMap((file) =>
            withoutComments(readFileSync(file, 'utf8'))
               .split('\n')
               .filter((line) => /(['"`])(?:NO LOAN|STARTER|CORE|GROWTH|PRIME)\1|\bTier\s*[1-5]\s*·/.test(line))
               .map((line) => `${relative(REPO, file)}: ${line.trim().slice(0, 120)}`)
         );
      expect(hits).toEqual([]);
   });
   it('the borrower module has no table: no names, no peso edges, no group lookup', () => {
      const text = withoutComments(readFileSync(join(SRC, 'config', 'creditTiers.ts'), 'utf8'));
      expect(text).not.toMatch(/LADDER_GROUPS|ladderGroupForMonthlyPhp|minPhp|STARTER|GROWTH|PRIME|NO LOAN|14_000|25_000/);
      const team = readFileSync(TEAM_TABLE, 'utf8');
      expect(team).toMatch(/export const LADDER_GROUPS/);
      expect(team).toMatch(/export const ladderGroupForMonthlyPhp/);
   });
   it('the checker script is wired as `pnpm run check:bundle`', () => {
      const pkg = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
      expect(pkg.scripts['check:bundle']).toBe('node scripts/check-bundle-no-tiers.mjs');
      expect(readdirSync(join(REPO, 'scripts'))).toContain('check-bundle-no-tiers.mjs');
   });
});
