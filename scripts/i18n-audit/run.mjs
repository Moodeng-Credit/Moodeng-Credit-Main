// Runs one of the tools in this folder as a plain script: same code as under vitest, a fraction of the memory and time.
//   node scripts/i18n-audit/run.mjs audit|dump|roundtrip      (settings come from the same environment variables)
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const require = createRequire(path.join(root, 'package.json'));
const { build } = createRequire(require.resolve('vite'))('esbuild');
const tool = process.argv[2];

const testShim = `
import assert from 'node:assert/strict';
const queue = (globalThis.__tools ??= []);
export const it = (name, run) => queue.push({ name, run });
export const describe = (_name, body) => body();
describe.skipIf = (skip) => (skip ? () => {} : describe);
export const expect = (value) => ({
   toBeGreaterThan: (least) => assert.ok(value > least, value + ' is not more than ' + least),
   toEqual: (other) => assert.deepEqual(value, other)
});`;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'i18n-audit-'));
const outfile = path.join(dir, `${tool}.mjs`);
try {
   await build({
      entryPoints: [path.join(here, `${tool}.test.ts`)],
      outfile,
      bundle: true,
      platform: 'node',
      format: 'esm',
      logLevel: 'error',
      define: { 'import.meta.env': '{}' },
      plugins: [
         {
            name: 'tool',
            setup(builder) {
               builder.onResolve({ filter: /^vitest$/ }, () => ({ path: 'vitest', namespace: 'shim' }));
               builder.onLoad({ filter: /.*/, namespace: 'shim' }, () => ({ contents: testShim, loader: 'js', resolveDir: here }));
               builder.onResolve({ filter: /^typescript$/ }, () => ({ path: pathToFileURL(require.resolve('typescript')).href, external: true }));
               builder.onResolve({ filter: /^@\// }, (args) => builder.resolve(`./src/${args.path.slice(2)}`, { resolveDir: root, kind: args.kind }));
            }
         }
      ]
   });
   process.chdir(root);
   await import(pathToFileURL(outfile).href);
   for (const { name, run } of globalThis.__tools ?? []) {
      await run();
      console.log(`done: ${name}`);
   }
} finally {
   fs.rmSync(dir, { recursive: true, force: true });
}
