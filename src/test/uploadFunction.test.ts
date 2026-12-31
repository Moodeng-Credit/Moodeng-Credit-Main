// scripts/upload-function.sh: an upload is the LIVE copy plus only my own change, so nothing another chat put
// live is lost. The first half tests the thinking (plan.ts). The second half runs the real script against a
// stand-in for Supabase (scripts/upload-function/fake-supabase.ts) and a small git repository made here.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
   expectedVerifyJwt,
   functionsUsing,
   hasConflictMarkers,
   importsOf,
   isTestFile,
   newErrors,
   ownFileAction,
   parseChange,
   reach,
   resolveRelative,
   typeErrors,
   withoutCopyFolder
} from '../../scripts/upload-function/plan';

describe('upload script: which files a function uses', () => {
   it('finds imports over several lines, exports, side effects and import()', () => {
      const source = [
         `import { a,`,
         `   b } from './a.ts';`,
         `import type { T } from '../_shared/types.ts';`,
         `export * from './c.ts';`,
         `import './d.ts';`,
         `import { serve } from 'https://deno.land/std/http/server.ts';`,
         `const { data } = await supabase.from('users').select('*');`,
         `const late = await import('../_shared/late.ts');`
      ].join('\n');
      expect(importsOf(source)).toEqual([
         { spec: './a.ts', typeOnly: false },
         { spec: '../_shared/types.ts', typeOnly: true },
         { spec: './c.ts', typeOnly: false },
         { spec: './d.ts', typeOnly: false },
         { spec: '../_shared/late.ts', typeOnly: false }
      ]);
   });

   it('an exported type before an import does not make that import type-only', () => {
      const source = `export type A = { a: string }\nimport { b } from './b.ts';\nexport type { C } from './c.ts';`;
      expect(importsOf(source)).toEqual([
         { spec: './b.ts', typeOnly: false },
         { spec: './c.ts', typeOnly: true }
      ]);
   });

   it('a file imported both ways counts as running code', () => {
      expect(importsOf(`import type { T } from './x.ts';\nimport { run } from './x.ts';`)).toEqual([{ spec: './x.ts', typeOnly: false }]);
      expect(importsOf(`import { type T, run } from './x.ts';`)).toEqual([{ spec: './x.ts', typeOnly: false }]);
   });

   it('resolves paths the way git writes them', () => {
      expect(resolveRelative('supabase/functions/hello/index.ts', '../_shared/a.ts')).toBe('supabase/functions/_shared/a.ts');
      expect(resolveRelative('supabase/functions/_shared/a.ts', './b.ts')).toBe('supabase/functions/_shared/b.ts');
   });

   it('follows imports, tells running files from type-only ones, and names what is missing', () => {
      const files: Record<string, string> = {
         'f/hello/index.ts': `import { a } from '../_shared/a.ts';\nimport type { T } from '../_shared/types.ts';`,
         'f/_shared/a.ts': `import { gone } from './gone.ts';\nimport type { U } from './alsoGone.ts';`,
         'f/_shared/types.ts': `import { deep } from './deep.ts';`,
         'f/_shared/deep.ts': ``
      };
      const r = reach('f/hello/index.ts', (p) => files[p]);
      expect([...r.runtime].sort()).toEqual(['f/_shared/a.ts', 'f/hello/index.ts']);
      expect([...r.all].sort()).toEqual(['f/_shared/a.ts', 'f/_shared/deep.ts', 'f/_shared/types.ts', 'f/hello/index.ts']);
      expect(r.missing.get('f/_shared/gone.ts')).toEqual({ typeOnly: false, from: 'f/_shared/a.ts' });
      expect(r.missing.get('f/_shared/alsoGone.ts')?.typeOnly).toBe(true);
   });

   it('lists the functions that run a changed file, not those that only read its types', () => {
      const files: Record<string, string> = {
         'supabase/functions/one/index.ts': `import { a } from '../_shared/a.ts';`,
         'supabase/functions/two/index.ts': `import type { A } from '../_shared/a.ts';`,
         'supabase/functions/three/index.ts': `import { b } from '../_shared/b.ts';`,
         'supabase/functions/_shared/a.ts': ``,
         'supabase/functions/_shared/b.ts': `import { a } from './a.ts';`
      };
      expect(functionsUsing(['one', 'two', 'three', '_shared'], ['supabase/functions/_shared/a.ts'], (p) => files[p])).toEqual([
         'one',
         'three'
      ]);
   });
});

describe('upload script: what happens to a file my change touched', () => {
   it('decides from what is live now', () => {
      expect(ownFileAction(undefined, 'base', 'next')).toBe('not-in-bundle');
      expect(ownFileAction('next', 'base', 'next')).toBe('already-live');
      expect(ownFileAction('base', 'base', 'next')).toBe('take-change');
      expect(ownFileAction('older', 'base', 'next')).toBe('merge-on-top');
      expect(ownFileAction('live', 'base', undefined)).toBe('removed-by-change');
      expect(ownFileAction('live', undefined, 'next')).toBe('added-but-live-differs');
   });

   it('reads the login check of a function from config.toml, true when not written', () => {
      const toml = `[functions.open]\n# no login\nverify_jwt = false\n\n[functions.closed]\nverify_jwt = true\n[functions.other]\nimport_map = "x"\n`;
      expect(expectedVerifyJwt(toml, 'open')).toBe(false);
      expect(expectedVerifyJwt(toml, 'closed')).toBe(true);
      expect(expectedVerifyJwt(toml, 'other')).toBe(true);
      expect(expectedVerifyJwt(toml, 'not-there')).toBe(true);
   });

   it('counts only type errors that live does not have, whatever line they are on', () => {
      const out = (line: number): string =>
         `\u001b[0m\u001b[1mTS2322 \u001b[0m[ERROR]: Type 'Timeout' is not assignable to type 'number'.\n      timer = x\n    at \u001b[36mfile:///tmp/w/supabase/functions/_shared/dbPing.ts\u001b[0m:${line}:7\n`;
      const fresh = `TS2305 [ERROR]: Module has no exported member 'surelyTheirs'.\n    at file:///tmp/w/supabase/functions/_shared/callFollowups.ts:6:10\n`;
      const before = typeErrors(out(175));
      const after = typeErrors(out(181) + fresh);
      expect(before).toEqual([`_shared/dbPing.ts|TS2322|Type 'Timeout' is not assignable to type 'number'.`]);
      expect(newErrors(before, after)).toEqual([`_shared/callFollowups.ts|TS2305|Module has no exported member 'surelyTheirs'.`]);
   });

   // What deno prints for one error, in a copy that sits in `folder`. For some errors it writes the whole address
   // of the copy INTO the message. The copy to upload sits in …/build, the live copy next to it in …/check-live.
   const denoSays = (folder: string, code: string, message: (functions: string) => string, file: string): string =>
      `${code} [ERROR]: ${message(`file://${folder}/supabase/functions`)}\nimport { x } from "../_shared/x.ts";\n         ~\n    at file://${folder}/supabase/functions/${file}:3:10\n\n`;
   const BUILD = '/private/tmp/work/hello/build';
   const LIVE = '/private/tmp/work/hello/check-live';
   const noMember = (name: string) => (functions: string) => `Module '"${functions}/_shared/x.ts"' has no exported member '${name}'.`;

   it('the same error is not new only because deno wrote the folder of each copy into it', () => {
      const before = typeErrors(denoSays(LIVE, 'TS2305', noMember('gone'), 'hello/index.ts'));
      const after = typeErrors(denoSays(BUILD, 'TS2305', noMember('gone'), 'hello/index.ts'));
      expect(after).toEqual([`hello/index.ts|TS2305|Module '"_shared/x.ts"' has no exported member 'gone'.`]);
      expect(before).toEqual(after);
      expect(newErrors(before, after)).toEqual([]);
      // The folder in other places of a message: a module that is not there, a type from another file, a plain path.
      const others: Array<[string, (functions: string) => string]> = [
         ['TS2307', (f) => `Cannot find module '${f}/_shared/nofile.ts'.`],
         ['TS2694', (f) => `Namespace '"${f}/_shared/x.ts"' has no exported member 'Q'.`],
         ['TS2345', (f) => `Argument of type 'import("${f}/_shared/x.ts").A' is not assignable to 'import("${f}/_shared/y.ts").A'.`],
         ['TS6053', (f) => `File '${f.replace('file://', '')}/_shared/x.ts' not found.`]
      ];
      const all = (folder: string): string => others.map(([code, message]) => denoSays(folder, code, message, '_shared/a.ts')).join('');
      expect(typeErrors(all(BUILD))).toHaveLength(4);
      expect(newErrors(typeErrors(all(LIVE)), typeErrors(all(BUILD)))).toEqual([]);
      expect(typeErrors(all(BUILD)).join('\n')).not.toContain('/private/tmp');
   });

   it('another missing name in the same module is still a new error', () => {
      const before = typeErrors(denoSays(LIVE, 'TS2305', noMember('gone'), 'hello/index.ts'));
      const after = typeErrors(
         denoSays(BUILD, 'TS2305', noMember('gone'), 'hello/index.ts') + denoSays(BUILD, 'TS2305', noMember('alsoGone'), 'hello/index.ts')
      );
      expect(newErrors(before, after)).toEqual([`hello/index.ts|TS2305|Module '"_shared/x.ts"' has no exported member 'alsoGone'.`]);
      // The same name missing from another module, or the same message in another file, is new too.
      const elsewhere = typeErrors(
         denoSays(BUILD, 'TS2305', (f) => `Module '"${f}/_shared/y.ts"' has no exported member 'gone'.`, 'hello/index.ts') +
            denoSays(BUILD, 'TS2305', noMember('gone'), '_shared/a.ts')
      );
      expect(newErrors(before, elsewhere)).toHaveLength(2);
   });

   it('an error with no folder in its text is read as before', () => {
      const plain = () => `Type 'string' is not assignable to type 'number'.`;
      const before = typeErrors(denoSays(LIVE, 'TS2322', plain, '_shared/a.ts'));
      const after = typeErrors(denoSays(BUILD, 'TS2322', plain, '_shared/a.ts') + denoSays(BUILD, 'TS2322', plain, '_shared/b.ts'));
      expect(before).toEqual([`_shared/a.ts|TS2322|Type 'string' is not assignable to type 'number'.`]);
      expect(newErrors(before, after)).toEqual([`_shared/b.ts|TS2322|Type 'string' is not assignable to type 'number'.`]);
      // Only the folder of a copy is cut: an address on the web and a path inside the functions stay as they are.
      const web = `Cannot find module 'https://esm.sh/pkg/supabase/functions/x.ts' used in ./supabase/functions/a.ts and a/b.`;
      expect(withoutCopyFolder(web)).toBe(web);
   });

   it('small things', () => {
      expect(hasConflictMarkers('a\n<<<<<<< live now\nb')).toBe(true);
      expect(hasConflictMarkers('const s = "<<<<<<< not at line start";')).toBe(false);
      expect(isTestFile('supabase/functions/_shared/a.test.ts')).toBe(true);
      expect(isTestFile('supabase/functions/_shared/attest.ts')).toBe(false);
      expect(parseChange('abc123')).toEqual({ base: 'abc123^', next: 'abc123' });
      expect(parseChange('aaa..bbb')).toEqual({ base: 'aaa', next: 'bbb' });
   });
});

// ---------- the real script against a stand-in for Supabase ----------

const TOOL = path.resolve(__dirname, '../../scripts/upload-function');
const NODE = [process.execPath, '--experimental-strip-types', '--no-warnings'];

const A0 = [
   '// top',
   'export const top = 1;',
   '',
   '// middle',
   'export const middle = 1;',
   '',
   '// bottom',
   'export const bottom = 1;',
   ''
].join('\n');
const OTHER0 = `export const other = 'old';\n`;
const INDEX = `import { top } from '../_shared/a.ts';\nimport { other } from '../_shared/other.ts';\nimport type { T } from '../_shared/types.ts';\nexport const hello: T = String(top) + other;\n`;

type World = { dir: string; repo: string; state: string; home: string; work: string; mine: string; otherChange: string };

function git(repo: string, ...args: string[]): string {
   return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
}
function put(root: string, file: string, text: string): void {
   fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
   fs.writeFileSync(path.join(root, file), text);
}
function commit(repo: string, message: string, files: Record<string, string>): string {
   for (const [file, text] of Object.entries(files)) put(repo, file, text);
   git(repo, 'add', '-A');
   git(repo, '-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', message);
   return git(repo, 'rev-parse', 'HEAD');
}
/** What is "live": files as paths under supabase/functions. */
function setLive(w: World, fn: string, version: number, verifyJwt: boolean, files: Record<string, string>): void {
   fs.rmSync(path.join(w.state, 'fns', fn), { recursive: true, force: true });
   for (const [file, text] of Object.entries(files)) put(path.join(w.state, 'fns', fn, 'files'), file, text);
   put(path.join(w.state, 'fns', fn), 'meta.json', JSON.stringify({ version, verify_jwt: verifyJwt }));
}
const liveFile = (w: World, fn: string, file: string): string => fs.readFileSync(path.join(w.state, 'fns', fn, 'files', file), 'utf8');
const liveMeta = (w: World, fn: string): { version: number; verify_jwt: boolean } =>
   JSON.parse(fs.readFileSync(path.join(w.state, 'fns', fn, 'meta.json'), 'utf8'));

// Docker in the tests: `false` = installed but does not answer, `true` = answers. Never the real one on this computer.
const NO_DOCKER = { UPLOAD_DOCKER_CMD: '["false"]', UPLOAD_COLIMA_CMD: '["false"]' };
const DOCKER_ANSWERS = { UPLOAD_DOCKER_CMD: '["true"]', UPLOAD_COLIMA_CMD: '["false"]' };
let extraEnv: Record<string, string> = {};
// The type check is left out of most tests (--no-check). With a path here it runs, with this program as `deno`.
let denoBin = '';
const deployCalls = (w: World): string[] =>
   fs
      .readFileSync(path.join(w.state, 'calls.log'), 'utf8')
      .split('\n')
      .filter((line) => line.startsWith('functions deploy hello'));

function upload(w: World, ...args: string[]): { code: number; text: string } {
   const check = denoBin ? [] : ['--no-check'];
   const r = spawnSync(NODE[0], [...NODE.slice(1), path.join(TOOL, 'upload-function.ts'), ...check, '--work', w.work, ...args], {
      cwd: w.repo,
      encoding: 'utf8',
      env: {
         ...process.env,
         UPLOAD_SUPABASE_CMD: JSON.stringify([...NODE, path.join(TOOL, 'fake-supabase.ts')]),
         FAKE_SUPABASE_STATE: w.state,
         UPLOAD_MAIN_REF: 'main',
         MOODENG_UPLOAD_HOME: w.home,
         UPLOAD_RETRY_WAIT_MS: '0',
         UPLOAD_DOWNLOAD_RETRY_WAIT_MS: '0',
         UPLOAD_SKIP_PS: '1',
         UPLOAD_WAY: 'auto',
         ...NO_DOCKER,
         ...(denoBin ? { UPLOAD_DENO_BIN: denoBin } : {}),
         ...extraEnv
      }
   });
   return { code: r.status ?? -1, text: `${r.stdout}${r.stderr}` };
}

describe('upload script: the real thing against a stand-in for live', { timeout: 120_000 }, () => {
   let w: World;

   beforeEach(() => {
      extraEnv = {};
      denoBin = '';
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upload-test-'));
      w = {
         dir,
         repo: path.join(dir, 'repo'),
         state: path.join(dir, 'state'),
         home: path.join(dir, 'home'),
         work: path.join(dir, 'work'),
         mine: '',
         otherChange: ''
      };
      fs.mkdirSync(w.repo, { recursive: true });
      fs.mkdirSync(path.join(w.state, 'fns'), { recursive: true });
      git(w.repo, 'init', '-q', '-b', 'main');
      // What is on staging at the start. Live has exactly this (without the type-only file, as the real bundler leaves it out).
      commit(w.repo, 'start', {
         'supabase/config.toml': `[functions.hello]\nverify_jwt = false\n`,
         'supabase/functions/hello/index.ts': INDEX,
         'supabase/functions/lonely/index.ts': `export const lonely = 1;\n`,
         'supabase/functions/_shared/a.ts': A0,
         'supabase/functions/_shared/other.ts': OTHER0,
         'supabase/functions/_shared/types.ts': `export type T = string;\n`
      });
      setLive(w, 'hello', 5, false, { 'hello/index.ts': INDEX, '_shared/a.ts': A0, '_shared/other.ts': OTHER0 });
      // Another chat's change: merged, NOT uploaded. It touches other.ts and the top of a.ts.
      w.otherChange = commit(w.repo, 'another chat, merged, not live', {
         'supabase/functions/_shared/other.ts': `export const other = 'their new one';\n`,
         'supabase/functions/_shared/a.ts': A0.replace('export const top = 1;', 'export const top = 2; // theirs')
      });
      // My change: the bottom of a.ts, and a new file it imports.
      w.mine = commit(w.repo, 'my change', {
         'supabase/functions/_shared/a.ts': A0.replace('export const top = 1;', 'export const top = 2; // theirs').replace(
            'export const bottom = 1;',
            `import { b } from './b.ts';\nexport const bottom = b;`
         ),
         'supabase/functions/_shared/b.ts': `export const b = 'mine';\n`,
         'supabase/functions/_shared/a.test.ts': `// a test is never uploaded\n`
      });
   });

   afterEach(() => fs.rmSync(w.dir, { recursive: true, force: true }));

   it('puts only my lines on top of live: the other chat’s unuploaded work does not ride along, and nothing live is lost', () => {
      const r = upload(w, '--change', w.mine, 'hello');
      expect(r.text).toContain('only my lines were put on top');
      expect(r.code).toBe(0);
      const a = liveFile(w, 'hello', '_shared/a.ts');
      expect(a).toContain(`export const bottom = b;`); // mine is live
      expect(a).toContain('export const top = 1;'); // their unuploaded line is NOT
      expect(liveFile(w, 'hello', '_shared/other.ts')).toBe(OTHER0); // a file I did not touch stays as it was live
      expect(liveFile(w, 'hello', '_shared/b.ts')).toContain('mine'); // the new file my change needs came along
      expect(liveMeta(w, 'hello')).toEqual({ version: 6, verify_jwt: false });
      // The journal has the upload, and the copy of live from before is kept.
      expect(fs.readFileSync(path.join(w.home, 'journal.tsv'), 'utf8')).toMatch(/hello\t5\t6\t\w+\tok\t/);
      expect(fs.readFileSync(path.join(w.home, 'before', 'hello', 'v5', '_shared', 'a.ts'), 'utf8')).toBe(A0);
   });

   it('when live has the version my change was made on, my version goes in as it is', () => {
      setLive(w, 'hello', 5, false, {
         'hello/index.ts': INDEX,
         '_shared/a.ts': git(w.repo, 'show', `${w.otherChange}:supabase/functions/_shared/a.ts`) + '\n',
         '_shared/other.ts': `export const other = 'their new one';\n`
      });
      const r = upload(w, '--change', w.mine, 'hello');
      expect(r.code).toBe(0);
      expect(liveFile(w, 'hello', '_shared/a.ts')).toBe(git(w.repo, 'show', `${w.mine}:supabase/functions/_shared/a.ts`) + '\n');
      expect(liveFile(w, 'hello', '_shared/other.ts')).toContain('their new one');
   });

   it('another chat uploads while my copy is built: the script starts again from the new live, and both end up live', () => {
      put(
         w.state,
         'hooks.json',
         JSON.stringify({
            bumpOnList: { fn: 'hello', onCall: 2, file: '_shared/other.ts', content: `export const other = 'uploaded by another chat';\n` }
         })
      );
      const r = upload(w, '--change', w.mine, 'hello');
      expect(r.text).toContain('live moved from v5 to v6');
      expect(r.text).toContain('Starting again from what is live now');
      expect(r.code).toBe(0);
      expect(liveMeta(w, 'hello').version).toBe(7);
      expect(liveFile(w, 'hello', '_shared/other.ts')).toContain('uploaded by another chat'); // theirs survived
      expect(liveFile(w, 'hello', '_shared/a.ts')).toContain('export const bottom = b;'); // mine is there too
   });

   it('same lines changed live and by me: nothing is uploaded, and after a person keeps both sides it goes through', () => {
      setLive(w, 'hello', 5, false, {
         'hello/index.ts': INDEX,
         '_shared/a.ts': A0.replace('export const bottom = 1;', 'export const bottom = 99; // patched on live'),
         '_shared/other.ts': OTHER0
      });
      const r = upload(w, '--change', w.mine, 'hello');
      expect(r.code).toBe(4);
      expect(r.text).toContain('keep BOTH sides');
      expect(r.text).toContain('on no staging commit (put there by hand)');
      expect(liveMeta(w, 'hello').version).toBe(5);
      const clashed = path.join(w.work, 'hello', 'build', 'supabase/functions/_shared/a.ts');
      expect(hasConflictMarkers(fs.readFileSync(clashed, 'utf8'))).toBe(true);

      expect(upload(w, '--resume', path.join(w.work, 'hello')).code).toBe(4); // still has <<<<<<<
      fs.writeFileSync(
         clashed,
         A0.replace('export const bottom = 1;', `import { b } from './b.ts';\nexport const bottom = b; // was 99 on live`)
      );
      const again = upload(w, '--resume', path.join(w.work, 'hello'));
      expect(again.code).toBe(0);
      expect(liveMeta(w, 'hello').version).toBe(6);
      expect(liveFile(w, 'hello', '_shared/a.ts')).toContain('was 99 on live');
      expect(liveFile(w, 'hello', '_shared/b.ts')).toContain('mine');
   });

   it('my change is written on another chat’s merge that is not live here: it stops, names that merge, and --with-earlier brings it', () => {
      // A follow-up that changes the very line the other chat changed. Live still has the line from before both.
      const followUp = commit(w.repo, 'my follow-up', {
         'supabase/functions/_shared/a.ts':
            git(w.repo, 'show', `${w.mine}:supabase/functions/_shared/a.ts`).replace(
               'export const top = 2; // theirs',
               'export const top = 3; // theirs, then mine'
            ) + '\n'
      });
      const r = upload(w, '--change', followUp, 'hello');
      expect(r.code).toBe(4);
      expect(r.text).toContain(`live has staging's version from before "my change", "another chat, merged, not live"`);
      expect(r.text).toContain('--with-earlier _shared/a.ts');
      expect(liveMeta(w, 'hello').version).toBe(5);

      const again = upload(w, '--change', followUp, '--with-earlier', '_shared/a.ts', 'hello');
      expect(again.text).toContain('It also brings: "my change", "another chat, merged, not live"');
      expect(again.code).toBe(0);
      expect(liveFile(w, 'hello', '_shared/a.ts')).toContain('export const top = 3; // theirs, then mine');
      expect(liveFile(w, 'hello', '_shared/b.ts')).toContain('mine'); // the file the earlier merge needs came along
      expect(liveFile(w, 'hello', '_shared/other.ts')).toBe(OTHER0); // a file nobody asked for stays as it was live
   });

   it('--with-earlier is refused when live was patched by hand: staging’s version would wipe the patch', () => {
      setLive(w, 'hello', 5, false, {
         'hello/index.ts': INDEX,
         '_shared/a.ts': A0.replace('export const bottom = 1;', 'export const bottom = 99; // by hand'),
         '_shared/other.ts': OTHER0
      });
      const r = upload(w, '--change', w.mine, '--with-earlier', '_shared/a.ts', 'hello');
      expect(r.code).toBe(4);
      expect(r.text).toContain('refused');
      expect(liveMeta(w, 'hello').version).toBe(5);
      expect(liveFile(w, 'hello', '_shared/a.ts')).toContain('by hand');
   });

   it('live already has my change in other words: keeping the live side means nothing is uploaded', () => {
      const patched = A0.replace('export const bottom = 1;', `import { b } from './b.ts';\nexport const bottom = b; // put in by hand`);
      setLive(w, 'hello', 5, false, {
         'hello/index.ts': INDEX,
         '_shared/a.ts': patched,
         '_shared/other.ts': OTHER0,
         '_shared/b.ts': `export const b = 'mine';\n`
      });
      expect(upload(w, '--change', w.mine, 'hello').code).toBe(4);
      fs.writeFileSync(path.join(w.work, 'hello', 'build', 'supabase/functions/_shared/a.ts'), patched);
      const r = upload(w, '--resume', path.join(w.work, 'hello'));
      expect(r.code).toBe(0);
      expect(r.text).toContain('nothing to upload');
      expect(liveMeta(w, 'hello').version).toBe(5);
   });

   it('a fixed copy is not uploaded when live moved meanwhile', () => {
      setLive(w, 'hello', 5, false, {
         'hello/index.ts': INDEX,
         '_shared/a.ts': A0.replace('export const bottom = 1;', 'export const bottom = 99;'),
         '_shared/other.ts': OTHER0
      });
      expect(upload(w, '--change', w.mine, 'hello').code).toBe(4);
      fs.writeFileSync(path.join(w.work, 'hello', 'build', 'supabase/functions/_shared/a.ts'), A0);
      setLive(w, 'hello', 6, false, {
         'hello/index.ts': INDEX,
         '_shared/a.ts': A0,
         '_shared/other.ts': `export const other = 'someone else';\n`
      });
      const r = upload(w, '--resume', path.join(w.work, 'hello'));
      expect(r.code).toBe(3);
      expect(liveMeta(w, 'hello').version).toBe(6);
      expect(liveFile(w, 'hello', '_shared/other.ts')).toContain('someone else');
   });

   it('a dry run changes nothing', () => {
      const r = upload(w, '--change', w.mine, '--dry-run', 'hello');
      expect(r.code).toBe(0);
      expect(r.text).toContain('DRY RUN');
      expect(liveMeta(w, 'hello').version).toBe(5);
      expect(liveFile(w, 'hello', '_shared/a.ts')).toBe(A0);
   });

   it('a second run finds nothing to upload', () => {
      expect(upload(w, '--change', w.mine, 'hello').code).toBe(0);
      const r = upload(w, '--change', w.mine, 'hello');
      expect(r.code).toBe(0);
      expect(r.text).toContain('nothing to upload');
      expect(liveMeta(w, 'hello').version).toBe(6);
   });

   it('an upload that answers an error once is tried again', () => {
      put(w.state, 'hooks.json', JSON.stringify({ failDeploys: 1 }));
      const r = upload(w, '--change', w.mine, 'hello');
      expect(r.text).toContain('trying again');
      expect(r.code).toBe(0);
      expect(liveMeta(w, 'hello').version).toBe(6);
   });

   it('an upload that keeps failing says so and leaves live alone', () => {
      put(w.state, 'hooks.json', JSON.stringify({ failDeploys: 9 }));
      const r = upload(w, '--change', w.mine, 'hello');
      expect(r.code).toBe(1);
      expect(r.text).toContain('did not go through');
      expect(liveMeta(w, 'hello').version).toBe(5);
   });

   it('a function that is too big for Supabase, and no Docker here: said at once, not tried again, live left alone', () => {
      put(w.state, 'hooks.json', JSON.stringify({ maxBytes: 50 }));
      const r = upload(w, '--change', w.mine, 'hello');
      expect(r.code).toBe(7);
      expect(r.text).toMatch(/size: 0\.00 MB of source in 4 files/);
      expect(r.text).toContain('TOO BIG');
      expect(r.text).toContain('Nothing went live');
      expect(r.text).toContain('Docker cannot be used here');
      expect(liveMeta(w, 'hello').version).toBe(5);
      expect(deployCalls(w)).toHaveLength(1);
      expect(fs.readFileSync(path.join(w.home, 'journal.tsv'), 'utf8')).toMatch(/hello\t5\t5\t\w+\tTOO-BIG\t/);
   });

   it('too big for Supabase’s server, Docker answers: the same copy is packed here and goes live', () => {
      put(w.state, 'hooks.json', JSON.stringify({ maxBytes: 50 }));
      extraEnv = DOCKER_ANSWERS;
      const r = upload(w, '--change', w.mine, 'hello');
      expect(r.code).toBe(0);
      expect(r.text).toContain('packing it on this computer with Docker');
      expect(r.text).toContain('Read back: every live file is the built one');
      expect(liveMeta(w, 'hello').version).toBe(6);
      expect(liveFile(w, 'hello', '_shared/a.ts')).toContain('export const bottom = b;');
      const calls = deployCalls(w);
      expect(calls).toHaveLength(2);
      expect(calls[0]).toContain('--use-api');
      // The second try: no --use-api, and from a folder under the script's own home (colima shows Docker only the home folder).
      expect(calls[1]).not.toContain('--use-api');
      expect(calls[1]).toContain(`--workdir ${path.join(w.home, 'docker-work')}`);
      expect(fs.readdirSync(path.join(w.home, 'docker-work'))).toEqual([]);
      expect(fs.readFileSync(path.join(w.home, 'journal.tsv'), 'utf8')).toMatch(/hello\t5\t6\t\w+\tok-docker\t/);
   });

   it('a function known to be over the size line is packed with Docker at once, without asking the server first', () => {
      put(w.state, 'hooks.json', JSON.stringify({ maxBytes: 50 }));
      extraEnv = { ...DOCKER_ANSWERS, UPLOAD_SIZE_WARN_BYTES: '10' };
      const dry = upload(w, '--change', w.mine, '--dry-run', 'hello');
      expect(dry.text).toContain('packed on this computer with Docker');
      expect(liveMeta(w, 'hello').version).toBe(5);
      expect(deployCalls(w)).toHaveLength(0);
      const r = upload(w, '--change', w.mine, 'hello');
      expect(r.code).toBe(0);
      expect(liveMeta(w, 'hello').version).toBe(6);
      const calls = deployCalls(w);
      expect(calls).toHaveLength(1);
      expect(calls[0]).not.toContain('--use-api');
   });

   it('too big for Docker as well: stops, and says the function itself has to get smaller', () => {
      put(w.state, 'hooks.json', JSON.stringify({ maxBytes: 50, maxBytesDocker: 50 }));
      extraEnv = DOCKER_ANSWERS;
      const r = upload(w, '--change', w.mine, 'hello');
      expect(r.code).toBe(7);
      expect(r.text).toContain('the function itself has to get smaller');
      expect(liveMeta(w, 'hello').version).toBe(5);
      expect(deployCalls(w)).toHaveLength(2);
   });

   it('a dry run prints the size, and nothing about Docker for a function that fits', () => {
      const r = upload(w, '--change', w.mine, '--dry-run', 'hello');
      expect(r.text).toMatch(/size: 0\.00 MB of source in 4 files\n/);
      expect(r.text).not.toContain('Docker');
   });

   // Seen 2026-12-30: Supabase answered 500 to every download of one live version for hours, while the function ran.
   describe('Supabase does not give the live function back', () => {
      const second = (): string =>
         commit(w.repo, 'my second change', { 'supabase/functions/_shared/b.ts': `export const b = 'second';\n` });
      const journalText = (): string => fs.readFileSync(path.join(w.home, 'journal.tsv'), 'utf8');

      it('after an upload: says it went live but could not be read back, and keeps its own record', () => {
         put(w.state, 'hooks.json', JSON.stringify({ downloadFails: { fn: 'hello', versions: [6] } }));
         const r = upload(w, '--change', w.mine, 'hello');
         expect(r.code).toBe(8);
         expect(r.text).toContain('UPLOADED, v5 -> v6');
         expect(r.text).toContain('read back could NOT be made');
         expect(liveMeta(w, 'hello').version).toBe(6);
         expect(journalText()).toMatch(/hello\t5\t6\t\w+\tok-unread\t/);
         const record = JSON.parse(fs.readFileSync(path.join(w.home, 'sent', 'hello', 'v6', 'record.json'), 'utf8'));
         expect(record.version).toBe(6);
         expect(record.sha).toMatch(/^[0-9a-f]{64}$/);
         expect(record.proof).toBe('version went up by one under the lock');
      });

      it('the next change is built on that record, and both changes end up live', () => {
         put(w.state, 'hooks.json', JSON.stringify({ downloadFails: { fn: 'hello', versions: [6] } }));
         expect(upload(w, '--change', w.mine, 'hello').code).toBe(8);
         const r = upload(w, '--change', second(), 'hello');
         expect(r.text).toContain("Building on this script's own record of v6");
         expect(r.code).toBe(0);
         expect(liveMeta(w, 'hello').version).toBe(7);
         expect(liveFile(w, 'hello', '_shared/b.ts')).toContain('second');
         expect(liveFile(w, 'hello', '_shared/other.ts')).toBe(OTHER0); // the other chat's unuploaded work did not ride along
         expect(liveFile(w, 'hello', '_shared/a.ts')).toContain('export const bottom = b;'); // the first change was not lost
         // v7 could be read back: its record says so.
         expect(JSON.parse(fs.readFileSync(path.join(w.home, 'sent', 'hello', 'v7', 'record.json'), 'utf8')).proof).toBe('read back');
      });

      it('the record is written twice: with the first folder gone, the next change is built on the second copy', () => {
         put(w.state, 'hooks.json', JSON.stringify({ downloadFails: { fn: 'hello', versions: [6] } }));
         extraEnv = { MOODENG_UPLOAD_MIRROR: path.join(w.dir, 'second') };
         expect(upload(w, '--change', w.mine, 'hello').code).toBe(8);
         expect(fs.existsSync(path.join(w.dir, 'second', 'sent', 'hello', 'v6', 'record.json'))).toBe(true);
         fs.rmSync(path.join(w.home, 'sent'), { recursive: true, force: true }); // somebody cleaned up the script's folder
         const r = upload(w, '--change', second(), 'hello');
         expect(r.text).toContain("Building on this script's own record of v6");
         expect(r.code).toBe(0);
         expect(liveFile(w, 'hello', '_shared/b.ts')).toContain('second');
         expect(liveFile(w, 'hello', '_shared/a.ts')).toContain('export const bottom = b;');
      });

      it('no record of its own: stops, uploads nothing, and names the way that needs George', () => {
         put(w.state, 'hooks.json', JSON.stringify({ downloadFails: { fn: 'hello' } }));
         const r = upload(w, '--change', w.mine, 'hello');
         expect(r.code).toBe(1);
         expect(r.text).toContain('no record of its own of v5');
         expect(r.text).toContain('--live-copy hello@5=');
         expect(liveMeta(w, 'hello').version).toBe(5);
         expect(deployCalls(w)).toHaveLength(0);
      });

      it('a record whose fingerprint is not live’s any more is not used: someone else changed live', () => {
         put(w.state, 'hooks.json', JSON.stringify({ downloadFails: { fn: 'hello', versions: [6] } }));
         expect(upload(w, '--change', w.mine, 'hello').code).toBe(8);
         // Somebody changes live by hand without the version showing it (same number, other bytes).
         put(path.join(w.state, 'fns', 'hello', 'files'), '_shared/other.ts', `export const other = 'by hand';\n`);
         const r = upload(w, '--change', second(), 'hello');
         expect(r.code).toBe(1);
         expect(r.text).toContain('its fingerprint is not the one live has now');
         expect(liveMeta(w, 'hello').version).toBe(6);
         expect(liveFile(w, 'hello', '_shared/other.ts')).toContain('by hand');
      });

      it('--live-copy: a copy a person vouches for is used only for the version live has, and written to the journal', () => {
         put(w.state, 'hooks.json', JSON.stringify({ downloadFails: { fn: 'hello', versions: [5] } }));
         const kept = path.join(w.dir, 'kept');
         for (const f of ['hello/index.ts', '_shared/a.ts', '_shared/other.ts'])
            put(kept, `supabase/functions/${f}`, liveFile(w, 'hello', f));
         const wrongVersion = upload(w, '--change', w.mine, '--live-copy', `hello@4=${kept}`, 'hello');
         expect(wrongVersion.code).toBe(1);
         expect(wrongVersion.text).toContain('--live-copy was given for v4, live is v5');
         expect(deployCalls(w)).toHaveLength(0);
         const r = upload(w, '--change', w.mine, '--live-copy', `hello@5=${kept}`, 'hello');
         expect(r.code).toBe(0);
         expect(r.text).toContain('Building on the copy a person gave with --live-copy');
         expect(liveMeta(w, 'hello').version).toBe(6);
         expect(liveFile(w, 'hello', '_shared/a.ts')).toContain('export const bottom = b;');
         expect(journalText()).toMatch(/hello\t5\t5\t\tLIVE-COPY-GIVEN\tsha [0-9a-f]{64}\t/);
      });

      it('a normal upload keeps a record too, proven by the read back', () => {
         expect(upload(w, '--change', w.mine, 'hello').code).toBe(0);
         const record = JSON.parse(fs.readFileSync(path.join(w.home, 'sent', 'hello', 'v6', 'record.json'), 'utf8'));
         expect(record.proof).toBe('read back');
         expect(fs.existsSync(path.join(w.home, 'sent', 'hello', 'v6', 'files', 'hello', 'index.ts'))).toBe(true);
      });
   });

   describe('the type check: only errors that live does not have stop an upload', () => {
      // Lines the stand-in for deno (fake-deno.ts) reports as type errors. Like the real deno, it writes the whole
      // address of the copy into the first one: …/build/… for the copy to upload, …/check-live/… for the live copy.
      const missing = (name: string): string =>
         `// FAKE-TYPE-ERROR TS2305: Module '"<functions>/_shared/types.ts"' has no exported member '${name}'.\n`;
      const OLD_ERRORS = `${missing('Gone')}// FAKE-TYPE-ERROR TS2322: Type 'Timeout' is not assignable to type 'number'.\n`;

      beforeEach(() => {
         denoBin = path.join(w.dir, 'deno');
         const call = [...NODE, path.join(TOOL, 'fake-deno.ts')].map((part) => `'${part}'`).join(' ');
         fs.writeFileSync(denoBin, `#!/bin/sh\nexec ${call} "$@"\n`, { mode: 0o755 });
      });

      it('no errors at all: says clean and uploads', () => {
         const r = upload(w, '--change', w.mine, 'hello');
         expect(r.text).toContain('types: clean');
         expect(r.code).toBe(0);
         expect(liveMeta(w, 'hello').version).toBe(6);
      });

      it('errors that live has too do not stop it, also one with the folder of the copy in its text, and the count is right', () => {
         setLive(w, 'hello', 5, false, { 'hello/index.ts': INDEX, '_shared/a.ts': A0, '_shared/other.ts': OTHER0 + OLD_ERRORS });
         const r = upload(w, '--change', w.mine, 'hello');
         expect(r.text).not.toContain('NEW type error');
         expect(r.text).toContain('types: no new errors (2 old ones, the same as live)');
         expect(r.code).toBe(0);
         expect(liveMeta(w, 'hello').version).toBe(6);
      });

      it('one old error is counted as one', () => {
         setLive(w, 'hello', 5, false, { 'hello/index.ts': INDEX, '_shared/a.ts': A0, '_shared/other.ts': OTHER0 + missing('Gone') });
         const r = upload(w, '--change', w.mine, 'hello');
         expect(r.text).toContain('types: no new errors (1 old one, the same as live)');
         expect(r.code).toBe(0);
      });

      it('a new error stops the upload and is named without the folder, the old ones are not listed', () => {
         setLive(w, 'hello', 5, false, { 'hello/index.ts': INDEX, '_shared/a.ts': A0, '_shared/other.ts': OTHER0 + OLD_ERRORS });
         const mistake = commit(w.repo, 'my change with a mistake', { 'supabase/functions/hello/index.ts': INDEX + missing('AlsoGone') });
         const r = upload(w, '--change', mistake, 'hello');
         expect(r.code).toBe(6);
         expect(r.text).toContain('1 NEW type error that live does not have. Nothing uploaded.');
         expect(r.text).toContain(`hello/index.ts  TS2305  Module '"_shared/types.ts"' has no exported member 'AlsoGone'.`);
         expect(r.text).not.toContain(`'Gone'`);
         expect(r.text).not.toContain('Timeout');
         expect(liveMeta(w, 'hello').version).toBe(5);
      });
   });

   it('refuses code that is not merged', () => {
      git(w.repo, 'checkout', '-q', '-b', 'side');
      const side = commit(w.repo, 'not merged', { 'supabase/functions/_shared/a.ts': `${A0}// side\n` });
      const r = upload(w, '--change', side, 'hello');
      expect(r.code).toBe(2);
      expect(r.text).toContain('Only merged code goes live');
      expect(liveMeta(w, 'hello').version).toBe(5);
   });

   it('stops before the login check of a function would flip', () => {
      setLive(w, 'hello', 5, true, { 'hello/index.ts': INDEX, '_shared/a.ts': A0, '_shared/other.ts': OTHER0 });
      const r = upload(w, '--change', w.mine, 'hello');
      expect(r.code).toBe(1);
      expect(r.text).toContain('login check would change');
      expect(liveMeta(w, 'hello')).toEqual({ version: 5, verify_jwt: true });
      expect(upload(w, '--change', w.mine, '--jwt-change-ok', 'hello').code).toBe(0);
      expect(liveMeta(w, 'hello')).toEqual({ version: 6, verify_jwt: false });
   });

   it('--which names the functions that run a file of the change', () => {
      const r = upload(w, '--change', w.mine, '--which');
      expect(r.code).toBe(0);
      expect(r.text).toMatch(/^hello$/m);
      expect(r.text).not.toMatch(/^lonely$/m);
   });

   it('several functions: one that fails does not stop the others, and the exit code says so', () => {
      const r = upload(w, '--change', w.mine, 'not-a-real-one', 'hello');
      expect(liveMeta(w, 'hello').version).toBe(6);
      expect(r.code).not.toBe(0);
      expect(r.text).toContain('1 of 2 done');
   });
});
