#!/usr/bin/env node
// Real type check. `tsc --noEmit` at the root checked NOTHING (the root tsconfig has "files": [] and only
// references), so a name used without an import reached the live site twice (2026-12-13/14). This runs tsc on the
// app project and fails on any error that is not in the baseline of old errors
// (scripts/type-check-baseline.json: "file|TScode" -> how many). New code must be clean; old errors can only go down.
//
//   pnpm run type-check              fail on new errors
//   pnpm run type-check -- --update  rewrite the baseline (only after fixing errors, never to hide new ones)
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const baselinePath = join(root, 'scripts', 'type-check-baseline.json');
const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const run = spawnSync(process.execPath, ['--max-old-space-size=8192', tsc, '-p', 'tsconfig.app.json', '--noEmit', '--pretty', 'false'], {
   cwd: root,
   encoding: 'utf8',
   maxBuffer: 64 * 1024 * 1024
});
if (run.error) {
   console.error(run.error);
   process.exit(2);
}

const errors = [];
for (const line of `${run.stdout}\n${run.stderr}`.split('\n')) {
   const m = /^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/.exec(line.trim());
   if (!m) continue;
   const file = m[1].replace(/\\/g, '/');
   errors.push({ file, line: Number(m[2]), code: m[4], text: m[5], key: `${file}|${m[4]}` });
}
// tsc failed without one parsable error (bad config, crash): never pass silently.
if (run.status !== 0 && !errors.length) {
   console.error(run.stdout || run.stderr || `tsc exited ${run.status}`);
   process.exit(2);
}

const counts = {};
for (const e of errors) counts[e.key] = (counts[e.key] ?? 0) + 1;

if (process.argv.includes('--update')) {
   const sorted = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
   writeFileSync(baselinePath, `${JSON.stringify(sorted, null, 2)}\n`);
   console.log(`Baseline written: ${errors.length} old type errors in ${Object.keys(sorted).length} file/code pairs.`);
   process.exit(0);
}

const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
const worse = Object.keys(counts).filter((k) => counts[k] > (baseline[k] ?? 0));
if (worse.length) {
   console.error(`New type errors (${worse.length} file/code pair${worse.length > 1 ? 's' : ''} above the baseline):\n`);
   for (const k of worse) {
      console.error(`${k.replace('|', '  ')}: ${counts[k]} now, ${baseline[k] ?? 0} allowed`);
      for (const e of errors.filter((x) => x.key === k)) console.error(`   ${e.file}:${e.line}  ${e.code}  ${e.text}`);
   }
   console.error('\nFix these. Old errors listed in scripts/type-check-baseline.json are allowed; new ones are not.');
   process.exit(1);
}
const fixed = Object.keys(baseline).reduce((n, k) => n + Math.max(0, baseline[k] - (counts[k] ?? 0)), 0);
console.log(
   `Type check passed: no new errors (${errors.length} old ones remain).${fixed ? ` ${fixed} old ones are gone: run "pnpm run type-check -- --update".` : ''}`
);
