// @vitest-environment node
// A built file gets a new name when something in it changed, and not because of who uses it (scripts/steadyNames.ts). Real builds of small apps: two
// pages, one shared file, one icon file, and the style file everybody loads.
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';

import { stableChunks } from '../../scripts/stableChunks';
import { exportsInside, shortNames, steadyNamesPlugin, withAllExports, withShortNames } from '../../scripts/steadyNames';

const APP: Record<string, string> = {
   'index.html': '<html><head></head><body><script type="module" src="/src/main.js"></script></body></html>',
   'src/main.js':
      "import './first.css'; import { one } from './shared.js'; console.log(one()); document.onclick = () => import('./pageA.js'); document.onkeydown = () => import('./pageB.js').then((page) => page.show());",
   'src/first.css': '.first { color: red }',
   'src/shared.js':
      "import './first.css';\nexport const one = () => window.one; export const two = () => window.two; export const three = () => window.three; export const four = () => three() + 1;",
   'src/pageA.js':
      "import { two, three, four } from './shared.js'; console.log(two(), three(), four(), 'import{two}from\"./no-such-file.js\"');",
   'src/pageB.js': "import { two, three, four } from './shared.js'; export const show = () => console.log(four(), two(), three());"
};
/** Group → file name, and file name → text. */
const buildApp = async (change: Record<string, string> = {}) => {
   const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'steady-')));
   mkdirSync(path.join(root, 'src'));
   for (const [name, text] of Object.entries({ ...APP, ...change })) writeFileSync(path.join(root, name), text);
   const out = await build({
      root,
      configFile: false,
      logLevel: 'silent',
      plugins: [steadyNamesPlugin()],
      build: { write: false, rollupOptions: { output: { manualChunks: stableChunks(), onlyExplicitManualChunks: true } } }
   });
   const files = (Array.isArray(out) ? out : [out]).flatMap((one) => ('output' in one ? one.output : []));
   const names = Object.fromEntries(
      files.map((file) => [file.type === 'chunk' ? file.name : file.fileName.replace(/-[\w-]{8}\./, '.'), file.fileName])
   );
   const text = Object.fromEntries(files.map((file) => [file.fileName, String(file.type === 'chunk' ? file.code : file.source)]));
   return { names, text };
};

describe('the names of built files', { timeout: 120_000 }, () => {
   it('do not change because a page asks for the same things in another order', async () => {
      const before = await buildApp();
      const after = await buildApp({
         'src/pageA.js': "import { four, three, two } from './shared.js'; console.log(four(), three(), two(), 'another order');"
      });
      expect(after.names['app-shared']).toBe(before.names['app-shared']);
      expect(after.names.pageB).toBe(before.names.pageB);
      expect(after.names.pageA).not.toBe(before.names.pageA);
   });

   it('do not change because the last page stops asking for something, or the first one starts', async () => {
      const before = await buildApp();
      const after = await buildApp({
         'src/pageA.js': "import { two } from './shared.js'; console.log(two());",
         'src/pageB.js': "import { two, four } from './shared.js'; export const show = () => console.log(four(), two());"
      });
      expect(after.names['app-shared']).toBe(before.names['app-shared']);
      expect(after.names.pageB).not.toBe(before.names.pageB);
   });

   it('do not change because everybody’s style file does, and only index.html names that one', async () => {
      const before = await buildApp();
      const after = await buildApp({ 'src/first.css': '.first { color: blue }' });
      expect(after.names['assets/styles.css']).not.toBe(before.names['assets/styles.css']);
      for (const name of ['app-shared', 'pageA', 'pageB']) expect(after.names[name], name).toBe(before.names[name]);
      const style = after.names['assets/styles.css'];
      expect(Object.keys(after.text).filter((file) => after.text[file].includes(path.basename(style)))).toEqual(['index.html']);
   });

   it('and what a file takes is what the other one hands out', async () => {
      const { names, text } = await buildApp();
      const handed = /export\{([^}]*)\}/
         .exec(text[names['app-shared']])![1]
         .split(',')
         .map((one) => one.split(' as ').pop());
      expect(handed.sort()).toEqual(['a', 'b', 'c', 'd']);
      const taken = /import\{([^}]*)\}from"\.\/app-shared/
         .exec(text[names.pageB])![1]
         .split(',')
         .map((one) => one.split(' as ')[0]);
      // four, three, two of: four, one, three, two.
      expect(taken.sort()).toEqual(['a', 'c', 'd']);
      // A page is asked for what it has by its real name.
      expect(text[names.pageB]).toMatch(/export\{\w+ as show\}/);
      expect(text[names.pageA]).toContain('import{two}from"./no-such-file.js"');
   });
});

describe('the short names', () => {
   const chunk = (over: object) => ({
      name: 'page',
      fileName: 'assets/page.js',
      isEntry: false,
      isDynamicEntry: false,
      exports: [] as string[],
      imports: ['assets/shared.js'],
      dynamicImports: [],
      facadeModuleId: null,
      importedBindings: { 'assets/shared.js': ['useIt'] },
      ...over
   });
   const names = (file: string) =>
      file === 'assets/shared.js' ? shortNames(['useIt', 'default', 'More']) : file === 'assets/page.js' ? shortNames(['x', 'z']) : null;

   it('are a place in the alphabet, two letters after the 52nd', () => {
      const many = shortNames(Array.from({ length: 60 }, (_, n) => `name${String(n).padStart(2, '0')}`));
      expect([many.get('name00'), many.get('name51'), many.get('name52'), many.get('name59')]).toEqual(['a', 'Z', 'aa', 'ah']);
      expect(new Set(many.values()).size).toBe(60);
   });

   it('go in where a file takes, hands out, and hands on', () => {
      const all = chunk({ exports: ['x', 'z'], importedBindings: { 'assets/shared.js': ['useIt', 'default'] } });
      expect(
         withShortNames('import{useIt as q}from"./shared.js";q();export{default as z}from"./shared.js";export{q as x};', all, names)
      ).toBe('import{c as q}from"./shared.js";q();export{b}from"./shared.js";export{q as a};');
   });

   it('are given to all that is in a shared file, used outside or not', () => {
      expect(exportsInside(['a', 'b$1', 'Page', 'inner'], ['a', 'b', 'default'], 'export default function Page() {}')).toEqual([
         'a',
         'b$1',
         'Page'
      ]);
      expect(withAllExports('const a=1,b=2;\nexport { b as store };\n', ['a', 'b'])).toEqual({
         code: 'const a=1,b=2;\nexport { a as a, b as store };\n',
         added: ['a']
      });
   });

   it('stop the build when one side would be left with the old name', () => {
      expect(() => withShortNames('import*as q from"./shared.js";q.useIt()', chunk({}), names)).toThrow('takes useIt');
      expect(() => withShortNames('import{gone as q}from"./shared.js";', chunk({}), names)).toThrow('not handed out');
      expect(() => withShortNames('import{useIt as q}from"./shared.js";', chunk({ exports: ['x'] }), names)).toThrow('hands out more');
   });
});
