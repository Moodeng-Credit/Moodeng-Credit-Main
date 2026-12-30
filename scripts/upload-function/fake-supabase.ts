// A stand-in for the `supabase` command, for the tests of the upload script (src/test/uploadFunction.test.ts).
// It keeps "live" functions in a folder and understands the three commands the script uses:
//   functions list -o json | functions download <fn> --workdir <dir> | functions deploy <fn> --workdir <dir>
// Like the real one: an upload carries only the files the function imports when it runs (type-only files are
// left out), the version goes up by one, and verify_jwt comes from supabase/config.toml in the work folder.
// hooks.json in the state folder can make an upload fail, or let "another chat" upload in between.
// An upload without --use-api stands for the CLI packing the function with Docker: it has its own size limit.
// The list carries ezbr_sha256, a fingerprint of the stored function, and a download can be made to answer 500.
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { expectedVerifyJwt, reach } from './plan.ts';

const STATE = process.env.FAKE_SUPABASE_STATE!;
const ROOT = 'supabase/functions';
const args = process.argv.slice(2);
const flag = (name: string): string | undefined => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);

type Meta = { version: number; verify_jwt: boolean };
type Hooks = {
   failDeploys?: number;
   maxBytes?: number;
   maxBytesDocker?: number;
   /** Supabase does not give this function back (500), at these versions or at every version. */
   downloadFails?: { fn: string; versions?: number[] };
   bumpOnList?: { fn: string; onCall: number; file: string; content: string };
};

const fnDir = (fn: string): string => path.join(STATE, 'fns', fn);
const readMeta = (fn: string): Meta => JSON.parse(fs.readFileSync(path.join(fnDir(fn), 'meta.json'), 'utf8'));
const writeMeta = (fn: string, meta: Meta): void => fs.writeFileSync(path.join(fnDir(fn), 'meta.json'), JSON.stringify(meta));
const readHooks = (): Hooks =>
   fs.existsSync(path.join(STATE, 'hooks.json')) ? JSON.parse(fs.readFileSync(path.join(STATE, 'hooks.json'), 'utf8')) : {};
const writeHooks = (hooks: Hooks): void => fs.writeFileSync(path.join(STATE, 'hooks.json'), JSON.stringify(hooks));

function walk(dir: string, prefix = ''): string[] {
   if (!fs.existsSync(dir)) return [];
   return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      return e.isDirectory() ? walk(path.join(dir, e.name), rel) : [rel];
   });
}

fs.appendFileSync(path.join(STATE, 'calls.log'), `${args.join(' ')}\n`);

if (args[0] !== 'functions') process.exit(2);

if (args[1] === 'list') {
   const hooks = readHooks();
   const counter = path.join(STATE, 'listCalls');
   const call = (fs.existsSync(counter) ? Number(fs.readFileSync(counter, 'utf8')) : 0) + 1;
   fs.writeFileSync(counter, String(call));
   if (hooks.bumpOnList && hooks.bumpOnList.onCall === call) {
      // Another chat uploads right now.
      const { fn, file, content } = hooks.bumpOnList;
      fs.writeFileSync(path.join(fnDir(fn), 'files', file), content);
      const meta = readMeta(fn);
      writeMeta(fn, { ...meta, version: meta.version + 1 });
   }
   // Like the real list: a fingerprint of what is stored, which changes with every byte.
   const fingerprint = (slug: string): string => {
      const hash = createHash('sha256');
      for (const f of walk(path.join(fnDir(slug), 'files')).sort())
         hash.update(f).update(fs.readFileSync(path.join(fnDir(slug), 'files', f)));
      return hash.digest('hex');
   };
   const rows = fs
      .readdirSync(path.join(STATE, 'fns'))
      .map((slug) => ({ slug, ...readMeta(slug), ezbr_sha256: fingerprint(slug), updated_at: 0 }));
   console.log(JSON.stringify(rows));
   process.exit(0);
}

if (args[1] === 'download') {
   const fn = args[2];
   const work = flag('--workdir');
   if (!work || !fs.existsSync(fnDir(fn))) process.exit(1);
   const broken = readHooks().downloadFails;
   if (broken && broken.fn === fn && (!broken.versions || broken.versions.includes(readMeta(fn).version))) {
      console.error('Error status 500: {"message":"Failed to retrieve function bundle"}');
      process.exit(1);
   }
   for (const f of walk(path.join(fnDir(fn), 'files'))) {
      const target = path.join(work, ROOT, f);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(fnDir(fn), 'files', f), target);
   }
   process.exit(0);
}

if (args[1] === 'deploy') {
   if (args.includes('--help')) {
      console.log('  --yes   Answer yes to all prompts.');
      process.exit(0);
   }
   const fn = args[2];
   const work = flag('--workdir');
   if (!work) process.exit(1);
   const hooks = readHooks();
   if (hooks.failDeploys && hooks.failDeploys > 0) {
      writeHooks({ ...hooks, failDeploys: hooks.failDeploys - 1 });
      console.error('unexpected deploy status 500: {"message":"internal error"}');
      process.exit(1);
   }
   const read = (p: string): string | undefined =>
      fs.existsSync(path.join(work, p)) ? fs.readFileSync(path.join(work, p), 'utf8') : undefined;
   const r = reach(`${ROOT}/${fn}/index.ts`, read);
   const missing = [...r.missing].filter(([, info]) => !info.typeOnly);
   if (!r.runtime.size || missing.length) {
      console.error(`failed to bundle: ${missing.map(([f]) => f).join(', ') || 'no index.ts'}`);
      process.exit(1);
   }
   const bytes = [...r.runtime].reduce((sum, file) => sum + Buffer.byteLength(read(file) ?? ''), 0);
   // Like the real one: packed on Supabase's server (--use-api) the limit is small, packed with Docker it is larger.
   const limit = args.includes('--use-api') ? hooks.maxBytes : hooks.maxBytesDocker;
   if (limit && bytes > limit) {
      console.error(
         `unexpected deploy status 413: {"message":"Function source code exceeds the maximum deployment size (${args.includes('--use-api') ? 5 : 20} MB)"}`
      );
      process.exit(1);
   }
   fs.rmSync(path.join(fnDir(fn), 'files'), { recursive: true, force: true });
   for (const file of r.runtime) {
      const target = path.join(fnDir(fn), 'files', file.slice(ROOT.length + 1));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, read(file)!);
   }
   const before: Meta = fs.existsSync(path.join(fnDir(fn), 'meta.json')) ? readMeta(fn) : { version: 0, verify_jwt: true };
   writeMeta(fn, { version: before.version + 1, verify_jwt: expectedVerifyJwt(read('supabase/config.toml') ?? '', fn) });
   console.log(`Deployed Functions on project test: ${fn}`);
   process.exit(0);
}

process.exit(2);
