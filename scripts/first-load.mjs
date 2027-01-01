// What does everybody download before the first screen, and how big is it?
//
//   node scripts/first-load.mjs            builds the site into a folder of its own and lists the biggest parts of the first script and first style file
//   node scripts/first-load.mjs --all      every part, not the top 40
//   node scripts/first-load.mjs --why src/components/Header.tsx     which imports pull this file (or package) into the first script
//
// "First" = the script and style file index.html asks for, and the pieces the script itself needs before it can run. Sizes per part are before
// compression; the totals are also as they travel (gzip). The budget is in scripts/check-first-load.mjs.
import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const why = args.includes('--why') ? args[args.indexOf('--why') + 1] : null;
const outDir = path.join(root, 'node_modules/.first-load');
const kb = (n) => `${(n / 1000).toFixed(1).padStart(8)} KB`;
const gz = (code) => gzipSync(code, { level: 9 }).length;
const short = (id) => {
   const clean = id.split('?')[0].replace(/^\0/, '');
   const at = clean.lastIndexOf('node_modules/');
   return at < 0 ? path.relative(root, clean) : clean.slice(at + 13);
};
/** A package counts as one part, our own files one by one. */
const partOf = (id) => {
   if (!id.includes('node_modules/')) return short(id);
   const [a, b] = short(id).split('/');
   return `npm: ${a.startsWith('@') ? `${a}/${b}` : a}`;
};

const report = {
   name: 'first-load',
   generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).filter((c) => c.type === 'chunk');
      const entry = chunks.find((c) => c.isEntry && c.facadeModuleId?.endsWith('index.html'));
      const first = new Set([entry]);
      for (const c of first) for (const f of c.imports) if (bundle[f]?.type === 'chunk') first.add(bundle[f]);
      const inFirst = new Map();
      for (const c of first) for (const [id, m] of Object.entries(c.modules)) inFirst.set(id, m.renderedLength);

      // The shortest way from src/main.tsx to a file, over ordinary imports.
      const from = new Map([[entry.facadeModuleId, null]]);
      const start = [...inFirst.keys()].find((id) => id.endsWith('/src/main.tsx'));
      if (start) from.set(start, null);
      for (const id of from.keys()) for (const next of this.getModuleInfo(id)?.importedIds ?? []) if (!from.has(next)) from.set(next, id);
      const way = (id) => {
         const out = [];
         for (let at = from.get(id); at && !at.endsWith('/src/main.tsx') && !at.endsWith('index.html'); at = from.get(at))
            out.unshift(partOf(at));
         return [...new Set(out)].slice(0, 4).join(' > ');
      };

      if (why) {
         const hits = [...inFirst.keys()].filter((id) => short(id).includes(why) || partOf(id).includes(why));
         console.log(hits.length ? '' : `${why} is not in the first script.`);
         for (const id of hits.slice(0, 12)) {
            console.log(short(id));
            for (const by of (this.getModuleInfo(id)?.importers ?? []).filter((x) => inFirst.has(x))) console.log(`   from ${short(by)}`);
         }
         return;
      }

      const list = (title, sizes) => {
         console.log(`\n${title}`);
         const sorted = [...sizes].sort((a, b) => b[1].size - a[1].size);
         for (const [part, x] of args.includes('--all') ? sorted : sorted.slice(0, 40))
            console.log(`${kb(x.size)}  ${part}${x.way ? `   (by ${x.way})` : ''}`);
      };
      const scripts = new Map();
      const styles = new Map();
      for (const [id, size] of inFirst) {
         const isStyle = /\.(css|scss)(\?|$)/.test(id);
         const map = isStyle ? styles : scripts;
         const part = partOf(id);
         const x = map.get(part) ?? { size: 0, way: way(id) };
         x.size += isStyle ? readFileSync(id.split('?')[0]).length : size;
         map.set(part, x);
      }
      const css = new Set([...first].flatMap((c) => [...(c.viteMetadata?.importedCss ?? [])]));
      const code = [...first].map((c) => [c.fileName, c.code]);
      const sheets = [...css].map((f) => [f, bundle[f].source]);
      list('FIRST SCRIPT, before compression and before it is made small', scripts);
      list('FIRST STYLE FILE, as written', styles);
      const total = (files) =>
         `${kb(files.reduce((n, [, c]) => n + Buffer.byteLength(c), 0))}, ${kb(files.reduce((n, [, c]) => n + gz(c), 0))} compressed, ${files.length} file(s): ${files.map(([f]) => f).join(', ')}`;
      console.log(`\nscripts: ${total(code)}\nstyles:  ${total(sheets)}`);
   }
};

await build({ root, logLevel: 'warn', plugins: [report], build: { outDir, emptyOutDir: true, reportCompressedSize: false } });
rmSync(outDir, { recursive: true, force: true });
process.exit(0);
