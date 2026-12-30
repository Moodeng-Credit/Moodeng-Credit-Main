// Upload a server function so that nothing another chat put live is lost.
// Run it through scripts/upload-function.sh (it always takes the newest copy of this tool from staging).
// How it works, in plain words: docs/UPLOAD_FUNCTIONS.md
//
//   1. download what is live NOW                       (never an old copy, never my branch)
//   2. put ONLY my change on top of it                 (file by file; a file live has in another version gets
//                                                       my lines merged in, the rest of it stays as it is live)
//   3. add files my change newly needs, check types
//   4. look again: did live move meanwhile? then start again from 1
//   5. upload, download again, compare every file with what was built
//
// Runs with Deno or Node (only node: APIs). No packages to install.
import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

import {
   expectedVerifyJwt,
   functionsUsing,
   hasConflictMarkers,
   isTestFile,
   newErrors,
   ownFileAction,
   parseChange,
   reach,
   typeErrors
} from './plan.ts';

const ROOT = 'supabase/functions';
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'qplmmxynzxzkfxtayoqr';
const SUPABASE: string[] = process.env.UPLOAD_SUPABASE_CMD ? JSON.parse(process.env.UPLOAD_SUPABASE_CMD) : ['supabase'];
const DENO = process.env.UPLOAD_DENO_BIN || 'deno';
const MAIN_REF = process.env.UPLOAD_MAIN_REF || 'origin/staging';
const HOME = process.env.MOODENG_UPLOAD_HOME || path.join(os.homedir(), '.claude', 'moodeng-uploads');
const RETRY_WAIT_MS = Number(process.env.UPLOAD_RETRY_WAIT_MS ?? 45_000);
const LOCK_WAIT_MS = Number(process.env.UPLOAD_LOCK_WAIT_MS ?? 20 * 60_000);
const LOCK_STALE_MS = 30 * 60_000;
const DOWNLOAD_RETRY_WAIT_MS = Number(process.env.UPLOAD_DOWNLOAD_RETRY_WAIT_MS ?? 5000);
const MAX_REBUILDS = 3;
const KEEP_BEFORE_COPIES = 3;
const KEEP_SENT_COPIES = 3;

// Exit codes, so a chat can tell what happened without reading the text.
const EXIT = { ok: 0, usage: 2, moved: 3, conflict: 4, notTheBuild: 5, types: 6, tooBig: 7, unread: 8, failed: 1 } as const;

// Supabase bundles an upload made with --use-api on its server and refuses a function that is too big
// ("413 ... exceeds the maximum deployment size (5 MB)"). How it counts is not written down. Seen on
// 2026-12-30 with kyc-cross-check, counting the files the function runs: 4,602,886 bytes of source went
// through, 4,619,214 bytes were refused. So the warning starts just above the largest size seen to pass.
const SIZE_WARN_BYTES = Number(process.env.UPLOAD_SIZE_WARN_BYTES ?? 4_605_000);
const TOO_BIG = /\b413\b|exceeds the maximum deployment size/i;

// The way past that limit: the Supabase CLI packs the function on this computer with Docker (no --use-api),
// and then the limit is 20 MB. Proven on 2026-12-30 with kyc-cross-check (v398, v399). 'auto' packs on
// Supabase's server while the function fits there, and with Docker when it does not.
const UPLOAD_WAY = (process.env.UPLOAD_WAY || 'auto') as 'auto' | 'server' | 'docker';
const DOCKER: string[] = process.env.UPLOAD_DOCKER_CMD ? JSON.parse(process.env.UPLOAD_DOCKER_CMD) : ['docker'];
const COLIMA: string[] = process.env.UPLOAD_COLIMA_CMD ? JSON.parse(process.env.UPLOAD_COLIMA_CMD) : ['colima'];
const COLIMA_SOCKET = path.join(os.homedir(), '.colima', 'default', 'docker.sock');
const mb = (bytes: number): string => `${(bytes / 1_000_000).toFixed(2)} MB`;

type Options = {
   change: string | null;
   functions: string[];
   dryRun: boolean;
   noCheck: boolean;
   jwtChangeOk: boolean;
   unmergedOk: boolean;
   which: boolean;
   resume: string | null;
   work: string;
   /** Files where staging's whole version is wanted, with the earlier merges it carries. */
   withEarlier: Set<string>;
   /** `--live-copy fn@version=folder`: a copy of live given by a person, for when Supabase does not give the function back. */
   liveCopy: Map<string, { version: number; folder: string }>;
};

/** `sha` is Supabase's own fingerprint of the packed function (ezbr_sha256 in its list). */
type Live = { version: number; verifyJwt: boolean; sha: string } | null;

type BuildReport = {
   changed: string[]; // files that differ from live in the copy to upload
   lines: string[]; // what was done, for the person
   conflicts: string[];
   brought: string[]; // files taken from staging that this live function never had and now runs
   fixable: string[]; // clashing files where live is an older staging version: --with-earlier would work
};

class Stop extends Error {
   code: number;
   constructor(code: number, message: string) {
      super(message);
      this.code = code;
   }
}

const say = (text: string): void => console.log(text);
const sleep = (ms: number): void => {
   if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

// ---------- small helpers: commands and files ----------

function run(cmd: string[], opts: { cwd?: string; input?: string | Uint8Array; timeoutMs?: number; env?: Record<string, string> } = {}) {
   const r = spawnSync(cmd[0], cmd.slice(1), {
      cwd: opts.cwd,
      env: opts.env ? { ...process.env, ...opts.env } : undefined,
      input: opts.input,
      timeout: opts.timeoutMs,
      maxBuffer: 256 * 1024 * 1024
   });
   return {
      code: r.status ?? (r.error ? 127 : 1),
      out: r.stdout ?? new Uint8Array(),
      text: (r.stdout ? r.stdout.toString() : '') + (r.stderr ? r.stderr.toString() : ''),
      stdout: r.stdout ? r.stdout.toString() : '',
      failedToStart: Boolean(r.error && (r.error as { code?: string }).code === 'ENOENT')
   };
}

let repoRoot = '';
function git(args: string[], opts: { input?: Uint8Array } = {}) {
   return run(['git', '-C', repoRoot, ...args], opts);
}
function gitText(args: string[]): string {
   const r = git(args);
   if (r.code !== 0) throw new Stop(EXIT.failed, `git ${args.join(' ')} did not work:\n${r.text.trim()}`);
   return r.stdout;
}
/** A file as it is in a commit, or undefined when the commit has no such file. */
function fileAt(commit: string, file: string): Uint8Array | undefined {
   const r = git(['show', `${commit}:${file}`]);
   return r.code === 0 ? r.out : undefined;
}

function walk(dir: string, prefix = ''): string[] {
   if (!fs.existsSync(dir)) return [];
   const out: string[] = [];
   for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) out.push(...walk(path.join(dir, entry.name), rel));
      else if (entry.isFile()) out.push(rel);
   }
   return out;
}
function readIf(file: string): Uint8Array | undefined {
   return fs.existsSync(file) ? fs.readFileSync(file) : undefined;
}
function write(file: string, data: Uint8Array | string): void {
   fs.mkdirSync(path.dirname(file), { recursive: true });
   fs.writeFileSync(file, data);
}
const same = (a: Uint8Array | undefined, b: Uint8Array | undefined): boolean =>
   a !== undefined && b !== undefined && a.length === b.length && Buffer.compare(a, b) === 0;
const textOf = (data: Uint8Array | undefined): string | undefined => (data === undefined ? undefined : Buffer.from(data).toString('utf8'));

// ---------- talking to Supabase ----------

function supabase(args: string[], opts: { timeoutMs?: number; env?: Record<string, string> } = {}) {
   return run([...SUPABASE, ...args], { timeoutMs: opts.timeoutMs ?? 10 * 60_000, env: opts.env });
}

function liveList(): Map<string, { version: number; verifyJwt: boolean; sha: string }> {
   for (let attempt = 1; ; attempt++) {
      const r = supabase(['functions', 'list', '--project-ref', PROJECT_REF, '-o', 'json'], { timeoutMs: 120_000 });
      try {
         const rows = JSON.parse(r.stdout) as Array<{ slug: string; version: number; verify_jwt: boolean; ezbr_sha256?: string }>;
         return new Map(rows.map((f) => [f.slug, { version: f.version, verifyJwt: f.verify_jwt, sha: f.ezbr_sha256 ?? '' }]));
      } catch {
         if (attempt >= 3) throw new Stop(EXIT.failed, `Could not read the list of live functions:\n${r.text.trim().slice(0, 600)}`);
         sleep(5000);
      }
   }
}
const liveOf = (fn: string): Live => liveList().get(fn) ?? null;

/** Download the live function into `dir` (as `dir/supabase/functions/…`). Always with --workdir: without it the CLI writes into the checkout. */
function tryDownload(fn: string, dir: string): { ok: boolean; said: string } {
   fs.rmSync(dir, { recursive: true, force: true });
   fs.mkdirSync(dir, { recursive: true });
   for (let attempt = 1; ; attempt++) {
      const r = supabase(['functions', 'download', fn, '--project-ref', PROJECT_REF, '--use-api', '--workdir', dir]);
      if (r.code === 0 && fs.existsSync(path.join(dir, ROOT, fn, 'index.ts'))) return { ok: true, said: '' };
      if (attempt >= 3) return { ok: false, said: r.text.trim().slice(0, 600) };
      sleep(DOWNLOAD_RETRY_WAIT_MS);
   }
}

// ---------- the script's own record of what it sent ----------
//
// Seen 2026-12-30: Supabase answered 500 "Failed to retrieve function bundle" to every download of one live
// version for hours, while the function itself ran fine. Without a copy of live nothing can be built on top,
// so nobody could upload that function. So the script keeps what it sent, with the version and the fingerprint
// (ezbr_sha256) Supabase showed right after. Later, when a download fails and live still has that version and
// that fingerprint, the record IS what is live, and the script builds on it.

type SentRecord = {
   fn: string;
   version: number;
   sha: string;
   commit: string;
   at: string;
   proof: 'read back' | 'version went up by one under the lock';
};

// Since 2026-12-30 one function cannot be downloaded at all, so its record is the ONLY copy of what is live
// (live holds files patched by hand that are on no commit). So every record is written twice: under HOME and
// in a second folder outside it. Either one is enough.
const MIRROR =
   process.env.MOODENG_UPLOAD_MIRROR ?? (process.env.MOODENG_UPLOAD_HOME ? '' : path.join(os.homedir(), '.moodeng-upload-records'));
const sentDir = (fn: string, version: number, home = HOME): string => path.join(home, 'sent', fn, `v${version}`);
const sentHomes = (): string[] => (MIRROR ? [HOME, MIRROR] : [HOME]);

function keepSent(fn: string, record: SentRecord, buildDir: string): void {
   for (const home of sentHomes()) {
      try {
         const dir = sentDir(fn, record.version, home);
         fs.rmSync(dir, { recursive: true, force: true });
         for (const f of walk(path.join(buildDir, ROOT))) write(path.join(dir, 'files', f), fs.readFileSync(path.join(buildDir, ROOT, f)));
         write(path.join(dir, 'record.json'), JSON.stringify(record, null, 2));
         const kept = fs
            .readdirSync(path.dirname(dir))
            .filter((n) => /^v\d+$/.test(n))
            .sort((x, y) => Number(y.slice(1)) - Number(x.slice(1)));
         for (const old of kept.slice(KEEP_SENT_COPIES)) fs.rmSync(path.join(path.dirname(dir), old), { recursive: true, force: true });
      } catch {
         /* never stops an upload */
      }
   }
}

function dropSent(fn: string, version: number): void {
   for (const home of sentHomes()) fs.rmSync(sentDir(fn, version, home), { recursive: true, force: true });
}

/** The record of this version with all its files, from HOME or from the second folder. */
function readSent(fn: string, version: number): { record: SentRecord; files: string } | null {
   for (const home of sentHomes()) {
      try {
         const dir = sentDir(fn, version, home);
         const record = JSON.parse(fs.readFileSync(path.join(dir, 'record.json'), 'utf8')) as SentRecord;
         if (fs.existsSync(path.join(dir, 'files', fn, 'index.ts'))) return { record, files: path.join(dir, 'files') };
      } catch {
         /* try the other folder */
      }
   }
   return null;
}

/**
 * Put a copy of what is live into `dir`. First by download. When Supabase does not give the function back:
 * the script's own record, if live still has its version and fingerprint; else a copy a person vouches for
 * (--live-copy); else stop.
 */
function copyOfLive(fn: string, live: NonNullable<Live>, dir: string, opts: Options): void {
   const got = tryDownload(fn, dir);
   const given = opts.liveCopy.get(fn);
   if (got.ok) {
      if (given) say(`   (the download works: --live-copy is not needed and not used)`);
      return;
   }
   const takeFrom = (from: string): void => {
      fs.rmSync(dir, { recursive: true, force: true });
      for (const f of walk(from)) write(path.join(dir, ROOT, f), fs.readFileSync(path.join(from, f)));
   };
   const lastLine = got.said.split('\n').pop() ?? '';
   const sent = readSent(fn, live.version);
   const record = sent?.record;
   if (sent && record && live.sha && record.sha === live.sha) {
      takeFrom(sent.files);
      say(
         `   LOOK: Supabase did not give the live function back (${lastLine}).\n` +
            `   Building on this script's own record of v${live.version} instead: it sent that version itself (${record.at}, change ${record.commit}),\n` +
            `   and live still has the same version and the same fingerprint (${live.sha.slice(0, 12)}…). Proof at the time: ${record.proof}.`
      );
      return;
   }
   if (given && given.version === live.version && fs.existsSync(path.join(given.folder, ROOT, fn, 'index.ts'))) {
      takeFrom(path.join(given.folder, ROOT));
      if (!opts.dryRun)
         journal({
            at: bangkok(),
            fn,
            from: live.version,
            to: live.version,
            commit: '',
            result: 'LIVE-COPY-GIVEN',
            files: `sha ${live.sha}`,
            folder: given.folder
         });
      say(
         `   LOOK: Supabase did not give the live function back (${lastLine}), and this script has no record of v${live.version}.\n` +
            `   Building on the copy a person gave with --live-copy: ${given.folder}\n` +
            `   The script cannot check that copy. If it is not what is live, live work is lost.${opts.dryRun ? '' : ' Written to the journal.'}`
      );
      return;
   }
   throw new Stop(
      EXIT.failed,
      `${fn}: could not download the live function (v${live.version}), so there is nothing to build on. Nothing uploaded.\n${got.said}\n` +
         (record
            ? `This script has a record of v${live.version}, but its fingerprint is not the one live has now: live was changed since, not by this script.\n`
            : `This script has no record of its own of v${live.version}.\n`) +
         (given
            ? `--live-copy was given for v${given.version}${given.version === live.version ? ', but that folder has no ' + ROOT + '/' + fn + '/index.ts' : `, live is v${live.version}`}.\n`
            : '') +
         `Do not upload by hand on your own. Try again later; if it stays like this, tell George. With his yes, and a copy that is known\n` +
         `to be exactly what is live: --live-copy ${fn}@${live.version}=<folder that holds ${ROOT}/…>`
   );
}

let yesFlag: boolean | null = null;
function deployArgs(fn: string, buildDir: string): string[] {
   if (yesFlag === null) yesFlag = supabase(['functions', 'deploy', '--help'], { timeoutMs: 60_000 }).text.includes('--yes');
   return ['functions', 'deploy', fn, '--project-ref', PROJECT_REF, '--use-api', '--workdir', buildDir, ...(yesFlag ? ['--yes'] : [])];
}

// ---------- packing with Docker on this computer, for a function too big for Supabase's server ----------

/** The Supabase CLI does not read Docker's own "context": it must be told where colima's Docker listens. */
function dockerEnv(): Record<string, string> {
   if (process.env.DOCKER_HOST || !fs.existsSync(COLIMA_SOCKET)) return {};
   return { DOCKER_HOST: `unix://${COLIMA_SOCKET}` };
}

/** Does Docker answer? With `start`, a Docker that is installed but not running is started (colima). */
function dockerReady(start: boolean): { ok: boolean; why: string } {
   const answers = () => run([...DOCKER, 'info'], { timeoutMs: 60_000, env: dockerEnv() });
   const first = answers();
   if (first.code === 0) return { ok: true, why: '' };
   if (first.failedToStart) return { ok: false, why: 'there is no docker command on this computer' };
   if (!start) return { ok: false, why: 'Docker is installed but not running' };
   say('   Docker is not running: starting it (colima start, about a minute)');
   const started = run([...COLIMA, 'start'], { timeoutMs: 10 * 60_000 });
   if (started.failedToStart) return { ok: false, why: 'Docker is not running and there is no colima command to start it' };
   if (answers().code === 0) return { ok: true, why: '' };
   return { ok: false, why: `Docker did not start (colima start said: ${started.text.trim().split('\n').pop() ?? ''})` };
}

/**
 * Upload with the CLI packing the function here. colima shows Docker only the home folder, and a work folder
 * under /tmp fails with "entrypoint path does not exist": so the copy to pack is put under HOME first.
 */
function deployWithDocker(fn: string, buildDir: string) {
   const dir = path.join(HOME, 'docker-work', `${fn}-${process.pid}`);
   fs.rmSync(dir, { recursive: true, force: true });
   try {
      for (const f of walk(buildDir)) write(path.join(dir, f), fs.readFileSync(path.join(buildDir, f)));
      const args = deployArgs(fn, dir).filter((a) => a !== '--use-api');
      return supabase(args, { timeoutMs: 20 * 60_000, env: dockerEnv() });
   } finally {
      fs.rmSync(dir, { recursive: true, force: true });
   }
}

/** Other uploads running on this computer right now (a chat with its own script). Two at the same moment answer with errors. */
function otherUploadsRunning(): number {
   if (process.env.UPLOAD_SKIP_PS) return 0; // the tests: a real upload elsewhere on this computer must not slow them
   const r = run(['ps', '-axo', 'pid=,command=']);
   if (r.code !== 0) return 0;
   return r.stdout.split('\n').filter((line) => /supabase(\S*)? functions deploy /.test(line) && !line.includes(String(process.pid)))
      .length;
}

// ---------- one upload at a time, for every chat that uses this script ----------

function takeLock(fn: string): () => void {
   const lock = path.join(HOME, 'lock');
   fs.mkdirSync(HOME, { recursive: true });
   const started = Date.now();
   let told = false;
   for (;;) {
      try {
         fs.mkdirSync(lock);
         fs.writeFileSync(
            path.join(lock, 'owner.json'),
            JSON.stringify({ pid: process.pid, fn, cwd: process.cwd(), at: new Date().toISOString() })
         );
         return () => fs.rmSync(lock, { recursive: true, force: true });
      } catch {
         let owner: { pid?: number; fn?: string; at?: string; cwd?: string } = {};
         try {
            owner = JSON.parse(fs.readFileSync(path.join(lock, 'owner.json'), 'utf8'));
         } catch {
            /* the other side is just writing it */
         }
         let alive = true;
         if (owner.pid) {
            try {
               process.kill(owner.pid, 0);
            } catch (e) {
               alive = (e as { code?: string }).code === 'EPERM';
            }
         }
         const age = owner.at ? Date.now() - Date.parse(owner.at) : 0;
         if ((owner.pid && !alive) || age > LOCK_STALE_MS) {
            fs.rmSync(lock, { recursive: true, force: true });
            continue;
         }
         if (Date.now() - started > LOCK_WAIT_MS) {
            throw new Stop(
               EXIT.failed,
               `${fn}: another upload (${owner.fn ?? '?'}, from ${owner.cwd ?? '?'}) has been running too long. Nothing uploaded.`
            );
         }
         if (!told) say(`   another chat is uploading ${owner.fn ?? 'a function'} right now: waiting for it`);
         told = true;
         sleep(3000);
      }
   }
}

// ---------- the change ----------

type Change = { base: string; next: string; files: Map<string, 'A' | 'M' | 'D'> };

function readChange(arg: string, unmergedOk: boolean): Change {
   const { base, next } = parseChange(arg);
   const nextSha = gitText(['rev-parse', '--verify', `${next}^{commit}`]).trim();
   const baseSha = gitText(['rev-parse', '--verify', `${base}^{commit}`]).trim();
   if (!unmergedOk && git(['merge-base', '--is-ancestor', nextSha, MAIN_REF]).code !== 0) {
      throw new Stop(
         EXIT.usage,
         `${next} is not on ${MAIN_REF}. Only merged code goes live: merge first, then give the merge commit.\n(--unmerged-ok exists for an emergency George asked for.)`
      );
   }
   const files = new Map<string, 'A' | 'M' | 'D'>();
   for (const line of gitText(['diff', '--name-status', '--no-renames', baseSha, nextSha, '--', ROOT]).split('\n')) {
      const [status, file] = line.split('\t');
      if (!file || isTestFile(file)) continue;
      files.set(file, status.startsWith('A') ? 'A' : status.startsWith('D') ? 'D' : 'M');
   }
   return { base: baseSha, next: nextSha, files };
}

/** Settings files the download does not carry (deno.json and friends): taken from the commit. */
function settingsFiles(change: Change, fn: string): string[] {
   const names = ['deno.json', 'deno.jsonc', 'import_map.json', '.npmrc'];
   return names
      .flatMap((n) => [`${ROOT}/${n}`, `${ROOT}/${fn}/${n}`])
      .filter((f) => git(['cat-file', '-e', `${change.next}:${f}`]).code === 0);
}

/** 3 versions in, one out: live's file with only my change put on top. conflicts > 0 = both changed the same lines. */
function mergeOnTop(live: Uint8Array, base: Uint8Array, next: Uint8Array, tmp: string): { merged: Uint8Array; conflicts: number } {
   fs.mkdirSync(tmp, { recursive: true });
   const [l, b, n] = ['live', 'base', 'change'].map((name) => path.join(tmp, name));
   fs.writeFileSync(l, live);
   fs.writeFileSync(b, base);
   fs.writeFileSync(n, next);
   const r = run(['git', 'merge-file', '-p', '-L', 'live now', '-L', 'before my change', '-L', 'my change', l, b, n]);
   if (r.code < 0 || r.code > 127) throw new Stop(EXIT.failed, `git merge-file did not work:\n${r.text.trim()}`);
   return { merged: r.out, conflicts: r.code };
}

/** '(#2907)' at the end of a merge's title, else the start of the title. */
const nameOfMerge = (subject: string): string => /\(#(\d+)\)\s*$/.exec(subject)?.[0].replace(/[()\s]/g, '') ?? `"${subject.slice(0, 50)}"`;

/**
 * Where live's version of a file sits in staging's history. known = it is a version staging once had; then
 * `earlier` are the merges after it that are not part of my change: merged, but not live in this function.
 * Not known = live's file is on no staging commit: somebody patched it by hand on live.
 */
function whereIsLive(file: string, live: Uint8Array, change: Change): { known: boolean; earlier: string[] } {
   const blob = git(['hash-object', '--stdin'], { input: live }).stdout.trim();
   const mine = new Set(
      gitText(['rev-list', `${change.base}..${change.next}`])
         .split('\n')
         .filter(Boolean)
   );
   const earlier: string[] = [];
   // One call: every commit that changed the file, with the version it left behind.
   const log = gitText(['log', '-400', '--first-parent', '-m', '--no-abbrev', '--raw', '--format=%x01%H%x09%s', change.next, '--', file]);
   for (const entry of log.split('\u0001').filter(Boolean)) {
      const [head, ...rest] = entry.split('\n');
      const [sha, subject] = head.split('\t');
      const raw = rest.find((line) => line.startsWith(':'));
      const after = raw?.split(' ')[3];
      const before = raw?.split(' ')[2];
      if (after === blob) return { known: true, earlier };
      if (!mine.has(sha)) earlier.push(nameOfMerge(subject ?? ''));
      if (before === blob) return { known: true, earlier };
   }
   return { known: false, earlier: [] };
}
const liveIs = (place: { known: boolean; earlier: string[] }): string =>
   place.known
      ? `live has staging's version from before ${place.earlier.length ? place.earlier.join(', ') : 'my change'}${place.earlier.length ? ' (merged, not live in this function)' : ''}`
      : 'live has a version that is on no staging commit (put there by hand)';

/** build/ = the live copy + only the change. Returns what was done. */
function buildOnTop(fn: string, change: Change, beforeDir: string, buildDir: string, withEarlier: Set<string> = new Set()): BuildReport {
   const report: BuildReport = { changed: [], lines: [], conflicts: [], brought: [], fixable: [] };
   fs.rmSync(buildDir, { recursive: true, force: true });
   const liveFiles = walk(path.join(beforeDir, ROOT)).map((f) => `${ROOT}/${f}`);
   for (const file of liveFiles) write(path.join(buildDir, file), fs.readFileSync(path.join(beforeDir, file)));
   const inBuild = (file: string): string => path.join(buildDir, file);

   // 0. Files where staging's whole version was asked for. Allowed only when that loses nothing that is live.
   for (const file of withEarlier) {
      const live = readIf(inBuild(file));
      const next = fileAt(change.next, file);
      const short = file.slice(ROOT.length + 1);
      if (live === undefined || next === undefined || same(live, next)) continue;
      const place = whereIsLive(file, live, change);
      if (!place.known) {
         throw new Stop(
            EXIT.conflict,
            `${fn}: --with-earlier ${short} refused. Live's ${short} is on no staging commit: somebody put lines there by hand,\n` +
               `and staging's version would wipe them. Leave the option out, fix the file by hand keeping both sides, then --resume.`
         );
      }
      write(inBuild(file), next);
      report.lines.push(
         `   + ${short}: staging's whole version, as asked (--with-earlier). It also brings: ${place.earlier.join(', ') || 'nothing else'}`
      );
   }

   // 1. Files my change touched, that this function has.
   for (const [file, status] of change.files) {
      if (withEarlier.has(file)) continue;
      const live = readIf(inBuild(file));
      const base = fileAt(change.base, file);
      const next = status === 'D' ? undefined : fileAt(change.next, file);
      const action = ownFileAction(
         live === undefined ? undefined : Buffer.from(live).toString('latin1'),
         base === undefined ? undefined : Buffer.from(base).toString('latin1'),
         next === undefined ? undefined : Buffer.from(next).toString('latin1')
      );
      const short = file.slice(ROOT.length + 1);
      if (action === 'not-in-bundle') continue;
      if (action === 'already-live') report.lines.push(`   = ${short}: live already has my version`);
      else if (action === 'removed-by-change')
         report.lines.push(`   - ${short}: my change deletes it (left in the copy; dropped by itself when nothing imports it)`);
      else if (action === 'take-change') {
         write(inBuild(file), next!);
         report.lines.push(`   + ${short}: live had the version my change was made on, my version goes in`);
      } else if (action === 'merge-on-top') {
         const { merged, conflicts } = mergeOnTop(live!, base!, next!, path.join(buildDir, '..', 'merge-tmp'));
         write(inBuild(file), merged);
         const place = whereIsLive(file, live!, change);
         if (conflicts > 0) {
            report.conflicts.push(file);
            report.lines.push(
               `   ! ${short}: my lines do not fit on live's version (${conflicts} place${conflicts > 1 ? 's' : ''}). ${liveIs(place)}`
            );
            if (place.known) report.fixable.push(short);
         } else {
            report.lines.push(`   + ${short}: only my lines were put on top, the rest stays as it is live. ${liveIs(place)}`);
         }
      } else {
         report.conflicts.push(file);
         write(inBuild(file), `<<<<<<< live now\n${textOf(live)}\n=======\n${textOf(next)}\n>>>>>>> my change\n`);
         report.lines.push(`   ! ${short}: my change adds this file, but live already has one with other content`);
      }
   }

   // 2. New files of my change inside the function's own folder.
   for (const [file, status] of change.files) {
      if (status === 'D' || !file.startsWith(`${ROOT}/${fn}/`) || fs.existsSync(inBuild(file))) continue;
      write(inBuild(file), fileAt(change.next, file)!);
      report.lines.push(`   + ${file.slice(ROOT.length + 1)}: new file of my change`);
   }

   // 3. Settings the download does not carry.
   for (const file of settingsFiles(change, fn)) write(inBuild(file), fileAt(change.next, file)!);
   write(path.join(buildDir, 'supabase', 'config.toml'), fileAt(change.next, 'supabase/config.toml') ?? '');

   // 4. Follow the imports. A file that is imported but not there comes from the commit.
   const typesOnly: string[] = [];
   for (let round = 0; round < 500; round++) {
      const r = reach(`${ROOT}/${fn}/index.ts`, (p) => textOf(readIf(inBuild(p))));
      let added = 0;
      for (const [file, info] of r.missing) {
         const data = fileAt(change.next, file);
         if (data === undefined) continue; // named in a comment, or really gone: the type check and the upload say which
         write(inBuild(file), data);
         added++;
         const short = file.slice(ROOT.length + 1);
         if (info.typeOnly) typesOnly.push(short);
         else if (change.files.get(file) === 'A') report.lines.push(`   + ${short}: new file of my change`);
         else {
            report.brought.push(file);
            report.lines.push(
               `   > ${short}: taken from staging. This live function never had it; my change now imports it (from ${info.from.slice(ROOT.length + 1)})`
            );
         }
      }
      if (!added) break;
   }
   if (typesOnly.length)
      report.lines.push(
         `   (${typesOnly.length} file${typesOnly.length > 1 ? 's' : ''} read only for types added from staging; they are not part of the running function)`
      );

   // 5. What differs from live now.
   const final = reach(`${ROOT}/${fn}/index.ts`, (p) => textOf(readIf(inBuild(p))));
   for (const file of [...final.runtime].sort()) {
      if (!same(readIf(inBuild(file)), readIf(path.join(beforeDir, file)))) report.changed.push(file);
   }
   return report;
}

// ---------- type check ----------

function denoCheck(dir: string, fn: string): { ran: boolean; errors: string[]; raw: string } {
   const config = fs.existsSync(path.join(dir, ROOT, 'deno.json')) ? ['--config', `${ROOT}/deno.json`] : [];
   const r = run([DENO, 'check', ...config, `${ROOT}/${fn}/index.ts`], { cwd: dir, timeoutMs: 15 * 60_000 });
   if (r.failedToStart) return { ran: false, errors: [], raw: 'deno is not installed' };
   const errors = typeErrors(r.text);
   if (r.code !== 0 && errors.length === 0) return { ran: false, errors: [], raw: r.text.trim().slice(-1200) };
   return { ran: true, errors, raw: r.text };
}

/** Stops when the copy to upload has a type error the live copy does not have. */
function checkTypes(fn: string, beforeDir: string, buildDir: string, workDir: string): string {
   const after = denoCheck(buildDir, fn);
   if (!after.ran)
      throw new Stop(
         EXIT.types,
         `${fn}: the type check could not run (${after.raw}).\nNothing uploaded. Fix that, or pass --no-check and say so to George.`
      );
   if (after.errors.length === 0) return 'types: clean';
   // Errors that live already has do not count. Check the live copy the same way, with the same settings and type-only files.
   const baseDir = path.join(workDir, 'check-live');
   fs.rmSync(baseDir, { recursive: true, force: true });
   for (const f of walk(buildDir)) write(path.join(baseDir, f), fs.readFileSync(path.join(buildDir, f)));
   for (const f of walk(path.join(beforeDir, ROOT))) write(path.join(baseDir, ROOT, f), fs.readFileSync(path.join(beforeDir, ROOT, f)));
   const before = denoCheck(baseDir, fn);
   const fresh = before.ran ? newErrors(before.errors, after.errors) : after.errors;
   if (fresh.length) {
      throw new Stop(
         EXIT.types,
         `${fn}: ${fresh.length} NEW type error${fresh.length > 1 ? 's' : ''} that live does not have. Nothing uploaded.\n` +
            fresh
               .slice(0, 12)
               .map((e) => `   ${e.split('|').join('  ')}`)
               .join('\n') +
            `\nMost often: my change uses something from another change that is merged but not live in this function.\nThe copy is in ${buildDir}`
      );
   }
   return `types: no new errors (${after.errors.length} old one${after.errors.length > 1 ? 's' : ''}, the same as live)`;
}

// ---------- upload, and look at what is live afterwards ----------

function bangkok(date = new Date()): string {
   return new Date(date.getTime() + 7 * 3600_000).toISOString().replace('T', ' ').slice(0, 19);
}

function journal(row: Record<string, string | number>): void {
   try {
      fs.mkdirSync(HOME, { recursive: true });
      const file = path.join(HOME, 'journal.tsv');
      if (!fs.existsSync(file)) fs.writeFileSync(file, 'bangkok_time\tfunction\tfrom_version\tto_version\tcommit\tresult\tfiles\tfolder\n');
      fs.appendFileSync(file, `${Object.values(row).join('\t')}\n`);
   } catch {
      /* the journal must never stop an upload */
   }
}

/** Keep the copy of live from before the upload: it shows later whether anything went backwards, and it is the way back. */
function keepBeforeCopy(fn: string, version: number, beforeDir: string): void {
   try {
      const dir = path.join(HOME, 'before', fn);
      const target = path.join(dir, `v${version}`);
      fs.rmSync(target, { recursive: true, force: true });
      for (const f of walk(path.join(beforeDir, ROOT))) write(path.join(target, f), fs.readFileSync(path.join(beforeDir, ROOT, f)));
      const kept = fs
         .readdirSync(dir)
         .filter((n) => /^v\d+$/.test(n))
         .sort((a, b) => Number(b.slice(1)) - Number(a.slice(1)));
      for (const old of kept.slice(KEEP_BEFORE_COPIES)) fs.rmSync(path.join(dir, old), { recursive: true, force: true });
   } catch {
      /* never stops an upload */
   }
}

type State = { fn: string; version: number; verifyJwt: boolean; base: string; next: string; changed: string[] };

function uploadBuilt(state: State, workDir: string, opts: Options): void {
   const { fn } = state;
   const beforeDir = path.join(workDir, 'before');
   const buildDir = path.join(workDir, 'build');
   const afterDir = path.join(workDir, 'after');

   const wantJwt = expectedVerifyJwt(textOf(readIf(path.join(buildDir, 'supabase', 'config.toml'))) ?? '', fn);
   if (wantJwt !== state.verifyJwt && !opts.jwtChangeOk) {
      throw new Stop(
         EXIT.failed,
         `${fn}: the login check would change. Live has verify_jwt = ${state.verifyJwt}, supabase/config.toml says ${wantJwt}.\n` +
            `Nothing uploaded. A wrong value refuses real calls (or opens the function). If the new value is meant: --jwt-change-ok`
      );
   }
   // How big is what the function runs? Supabase refuses an upload that is too big, and a dry run would not show it.
   const runs = reach(`${ROOT}/${fn}/index.ts`, (p) => textOf(readIf(path.join(buildDir, p)))).runtime;
   const bytes = [...runs].reduce((sum, file) => sum + (readIf(path.join(buildDir, file))?.length ?? 0), 0);
   const size = `${mb(bytes)} of source in ${runs.size} files`;
   const big = bytes > SIZE_WARN_BYTES;
   let way: 'server' | 'docker' = UPLOAD_WAY === 'docker' || (UPLOAD_WAY === 'auto' && big) ? 'docker' : 'server';
   let noDocker = ''; // why Docker cannot be used, once that is known
   if (way === 'docker') {
      const docker = dockerReady(!opts.dryRun);
      const why = big ? `Too big for Supabase's own packing (its limit is 5 MB)` : 'UPLOAD_WAY=docker';
      if (docker.ok) say(`   size: ${size}. ${why}: packed on this computer with Docker (limit 20 MB)`);
      else if (opts.dryRun && docker.why.includes('not running'))
         say(
            `   size: ${size}. ${why}: packed on this computer with Docker (limit 20 MB). Docker is not running now, the upload starts it`
         );
      else {
         say(`   size: ${size}. LOOK: ${why}, and Docker cannot pack it here: ${docker.why}. Supabase's server is tried, it may refuse`);
         noDocker = docker.why;
         way = 'server';
      }
   } else say(`   size: ${size}`);
   if (opts.dryRun) {
      say(`   DRY RUN: nothing uploaded. The copy that would go live is in ${buildDir}`);
      return;
   }

   const release = takeLock(fn);
   try {
      for (let waited = 0; otherUploadsRunning() > 0 && waited < 180_000; waited += 5000) {
         if (waited === 0) say('   another upload is running on this computer: waiting for it to end');
         sleep(5000);
      }
      // The guard: live must still be the version the copy was built on.
      const now = liveOf(fn);
      if ((now?.version ?? 0) !== state.version)
         throw new Stop(EXIT.moved, `${fn}: live moved from v${state.version} to v${now?.version ?? '?'} while the copy was built.`);

      const tooBig = (lastLine: string, more: string): Stop => {
         // Trying again cannot help, and nothing went live.
         journal({
            at: bangkok(),
            fn,
            from: state.version,
            to: state.version,
            commit: state.next.slice(0, 9),
            result: 'TOO-BIG',
            files: '',
            folder: process.cwd()
         });
         return new Stop(
            EXIT.tooBig,
            `${fn}: Supabase refused the upload: the function is TOO BIG (${size}).\n` +
               `Nothing went live, live is still v${state.version}. Trying again does not help, and every change that adds to this function will be refused too.\n` +
               `${more}\n` +
               `Supabase said: ${lastLine}`
         );
      };

      let uploaded = false;
      let lastError = '';
      for (let attempt = 1; attempt <= 3 && !uploaded;) {
         const r = way === 'docker' ? deployWithDocker(fn, buildDir) : supabase(deployArgs(fn, buildDir), { timeoutMs: 15 * 60_000 });
         if (r.code === 0) {
            uploaded = true;
            break;
         }
         lastError = r.text.trim().slice(-500);
         const lastLine = lastError.split('\n').pop() ?? '';
         if (TOO_BIG.test(r.text) && way === 'server' && UPLOAD_WAY === 'auto' && !noDocker) {
            // Too big for Supabase's server, and nothing went live: pack it here with Docker, where the limit is 20 MB.
            const docker = dockerReady(true);
            if (docker.ok) {
               say(
                  `   Supabase says the function is too big for its own packing (5 MB): packing it on this computer with Docker (limit 20 MB)`
               );
               way = 'docker';
               continue; // not a failed try
            }
            noDocker = docker.why;
         }
         if (TOO_BIG.test(r.text)) {
            throw tooBig(
               lastLine,
               way === 'docker'
                  ? `It was packed on this computer with Docker, where the limit is 20 MB: the function itself has to get smaller. That is George's choice: tell him.`
                  : `Its limit for a function packed on its server is 5 MB, counted its own way. Packed on this computer with Docker the limit is 20 MB, but Docker cannot be used here: ${noDocker || 'UPLOAD_WAY=server'}.\n` +
                       `Get Docker running (\`colima start\`; installed with \`brew install colima docker\`) and run this script again. Do not upload it by hand.`
            );
         }
         const seen = liveOf(fn);
         if ((seen?.version ?? 0) !== state.version) break; // an "error" can still have gone through, or another chat got in: the read back below tells
         if (attempt < 3) {
            say(`   upload answered an error (try ${attempt} of 3), live did not move: waiting and trying again`);
            sleep(RETRY_WAIT_MS);
         }
         attempt++;
      }

      // Read back: what is live must be exactly what was built.
      const after = liveOf(fn);
      if ((after?.version ?? 0) === state.version) {
         journal({
            at: bangkok(),
            fn,
            from: state.version,
            to: state.version,
            commit: state.next.slice(0, 9),
            result: 'FAILED',
            files: '',
            folder: process.cwd()
         });
         throw new Stop(
            EXIT.failed,
            `${fn}: the upload did not go through, live is still v${state.version}.\n${lastError}` +
               (way === 'docker' ? `\n(It was packed on this computer with Docker. If the error is about Docker: \`colima status\`.)` : '')
         );
      }
      // Keep what was sent before anything else can go wrong: it is what the next upload builds on if Supabase
      // does not give this version back. Without a read back the only proof is "up by exactly one under the lock".
      const byOne = after!.version === state.version + 1;
      const sent: SentRecord = {
         fn,
         version: after!.version,
         sha: after!.sha,
         commit: state.next.slice(0, 9),
         at: bangkok(),
         proof: 'version went up by one under the lock'
      };
      if (byOne && after!.sha) keepSent(fn, sent, buildDir);
      const back = tryDownload(fn, afterDir);
      if (!back.ok) {
         journal({
            at: bangkok(),
            fn,
            from: state.version,
            to: after!.version,
            commit: state.next.slice(0, 9),
            result: 'ok-unread',
            files: state.changed.map((f) => f.slice(ROOT.length + 1)).join(';'),
            folder: process.cwd()
         });
         keepBeforeCopy(fn, state.version, beforeDir);
         throw new Stop(
            EXIT.unread,
            `${fn}: UPLOADED, v${state.version} -> v${after!.version}${way === 'docker' ? ' (packed with Docker)' : ''}, but Supabase did not give the function back, so the read back could NOT be made.\n` +
               `${back.said.split('\n').pop() ?? ''}\n` +
               (byOne && after!.sha
                  ? `What speaks for live being the built copy: the version went up by exactly one while this script held the lock.\n` +
                    `The built copy is kept (${sentDir(fn, after!.version)}${MIRROR ? `, and a second copy under ${MIRROR}` : ''}) with Supabase's fingerprint ${after!.sha.slice(0, 12)}…: while live stays\n` +
                    `v${after!.version} with that fingerprint, the next run of this script builds on it, so the function can still be uploaded.\n`
                  : `The version went up by ${after!.version - state.version}, not 1, so this script cannot say that live is its copy and keeps no record of it.\n`) +
               (after!.verifyJwt !== wantJwt
                  ? `ALSO: the login check is verify_jwt = ${after!.verifyJwt} and config.toml says ${wantJwt}. Fix this now.\n`
                  : '') +
               `Check now that the function answers. Do not upload it by hand. The copy of live from before is in ${path.join(HOME, 'before', fn, `v${state.version}`)}`
         );
      }
      const wrong: string[] = [];
      for (const f of walk(path.join(afterDir, ROOT))) {
         if (!same(readIf(path.join(afterDir, ROOT, f)), readIf(path.join(buildDir, ROOT, f)))) wrong.push(f);
      }
      const changedNow = walk(path.join(afterDir, ROOT)).filter(
         (f) => !same(readIf(path.join(afterDir, ROOT, f)), readIf(path.join(beforeDir, ROOT, f)))
      );
      const ok = way === 'docker' ? 'ok-docker' : 'ok';
      const result = wrong.length ? 'NOT-THE-BUILD' : after!.verifyJwt !== wantJwt ? 'WRONG-LOGIN-CHECK' : ok;
      journal({
         at: bangkok(),
         fn,
         from: state.version,
         to: after!.version,
         commit: state.next.slice(0, 9),
         result,
         files: changedNow.join(';'),
         folder: process.cwd()
      });
      keepBeforeCopy(fn, state.version, beforeDir);
      // The read back settles it: a record is kept only of a live version that is file for file the built one.
      if (!wrong.length && after!.sha) keepSent(fn, { ...sent, proof: 'read back' }, buildDir);
      else dropSent(fn, after!.version);
      if (wrong.length) {
         throw new Stop(
            EXIT.notTheBuild,
            `${fn}: LIVE (v${after!.version}) IS NOT WHAT WAS BUILT. ${wrong.length} file${wrong.length > 1 ? 's' : ''} differ: ${wrong.slice(0, 8).join(', ')}\n` +
               `Another chat uploaded at the same moment, or the upload "error" was half a success. Do not upload again blindly:\n` +
               `run this script once more (it starts from what is live now). The copy of live from before is in ${path.join(HOME, 'before', fn, `v${state.version}`)}`
         );
      }
      if (after!.verifyJwt !== wantJwt) {
         throw new Stop(
            EXIT.failed,
            `${fn}: uploaded as v${after!.version}, but the login check is verify_jwt = ${after!.verifyJwt} and config.toml says ${wantJwt}. Fix this now.`
         );
      }
      say(
         `   LIVE: v${state.version} -> v${after!.version}${way === 'docker' ? ' (packed with Docker)' : ''}. Read back: every live file is the built one. Changed against before: ${changedNow.length ? changedNow.join(', ') : 'nothing'}`
      );
      if (after!.version !== state.version + 1)
         say(
            `   note: the version went up by ${after!.version - state.version}, not 1 (an upload that answered an error can still count).`
         );
   } finally {
      release();
   }
}

// ---------- one function, start to end ----------

function uploadOne(fn: string, change: Change, opts: Options): void {
   const workDir = path.join(opts.work, fn);
   const beforeDir = path.join(workDir, 'before');
   const buildDir = path.join(workDir, 'build');
   for (let round = 1; ; round++) {
      const live = liveOf(fn);
      fs.mkdirSync(workDir, { recursive: true });
      if (!live) {
         if (git(['cat-file', '-e', `${change.next}:${ROOT}/${fn}/index.ts`]).code !== 0) {
            throw new Stop(EXIT.usage, `${fn}: no such function, neither live nor in the commit.`);
         }
         // Not live yet: nothing to build on. The whole function comes from the commit.
         say(`${fn}: not live yet, the whole function comes from the commit`);
         fs.rmSync(beforeDir, { recursive: true, force: true });
         fs.mkdirSync(path.join(beforeDir, ROOT, fn), { recursive: true });
         for (const file of gitText(['ls-tree', '-r', '--name-only', change.next, `${ROOT}/${fn}`])
            .split('\n')
            .filter(Boolean)) {
            if (!isTestFile(file)) write(path.join(beforeDir, file), fileAt(change.next, file)!);
         }
      } else {
         say(`${fn}: live is v${live.version}. Downloading it and putting only the change on top`);
         copyOfLive(fn, live, beforeDir, opts);
      }
      const report = buildOnTop(fn, change, beforeDir, buildDir, opts.withEarlier);
      report.lines.forEach(say);
      const state: State = {
         fn,
         version: live?.version ?? 0,
         verifyJwt: live?.verifyJwt ?? expectedVerifyJwt(textOf(fileAt(change.next, 'supabase/config.toml')) ?? '', fn),
         base: change.base,
         next: change.next,
         changed: report.changed
      };
      write(path.join(workDir, 'state.json'), JSON.stringify(state, null, 2));

      if (report.conflicts.length) {
         throw new Stop(
            EXIT.conflict,
            `${fn}: NOT uploaded. My change does not fit on what is live in:\n` +
               report.conflicts.map((f) => `   ${path.join(buildDir, f)}`).join('\n') +
               `\nTwo ways on:\n` +
               ` 1. By hand: open each file, look for <<<<<<<, and keep BOTH sides (never just mine). If live already has my\n` +
               `    change in other words, keep the live side. Then: scripts/upload-function.sh --resume ${workDir}\n` +
               (report.fixable.length
                  ? ` 2. My change was written on top of the earlier merges named above and they should go live here too:\n` +
                    `    run again with ${report.fixable.map((f) => `--with-earlier ${f}`).join(' ')}\n` +
                    `    (staging's whole version of those files. Look at what those merges do first, and at their chats.)`
                  : ` 2. (--with-earlier does not apply: live's version was put there by hand.)`)
         );
      }
      if (live && report.changed.length === 0) {
         say('   nothing to upload: live already has this change in this function');
         return;
      }
      if (report.brought.length)
         say(
            `   LOOK: ${report.brought.length} file${report.brought.length > 1 ? 's' : ''} above come from staging as a whole (marked >). They carry other chats' merged work into this function.`
         );
      if (!opts.noCheck) say(`   ${checkTypes(fn, beforeDir, buildDir, workDir)}`);
      else say('   types: NOT checked (--no-check)');
      say(`   will change: ${report.changed.map((f) => f.slice(ROOT.length + 1)).join(', ')}`);
      try {
         uploadBuilt(state, workDir, opts);
         return;
      } catch (e) {
         if (e instanceof Stop && e.code === EXIT.moved && round < MAX_REBUILDS) {
            say(`   ${e.message} Starting again from what is live now.`);
            continue;
         }
         throw e;
      }
   }
}

/** After a person fixed the files that clashed: check, guard, upload. The copy is NOT rebuilt, so live must not have moved. */
function resume(dir: string, opts: Options): void {
   const workDir = path.resolve(dir);
   const state = JSON.parse(fs.readFileSync(path.join(workDir, 'state.json'), 'utf8')) as State;
   const buildDir = path.join(workDir, 'build');
   const beforeDir = path.join(workDir, 'before');
   say(`${state.fn}: going on with the copy in ${buildDir} (built on live v${state.version})`);
   const open = walk(path.join(buildDir, ROOT)).filter((f) => hasConflictMarkers(fs.readFileSync(path.join(buildDir, ROOT, f), 'utf8')));
   if (open.length) throw new Stop(EXIT.conflict, `${state.fn}: these files still have <<<<<<< in them: ${open.join(', ')}`);
   const r = reach(`${ROOT}/${state.fn}/index.ts`, (p) => textOf(readIf(path.join(buildDir, p))));
   for (const [file] of r.missing) {
      const data = fileAt(state.next, file);
      if (data) write(path.join(buildDir, file), data);
   }
   const final = reach(`${ROOT}/${state.fn}/index.ts`, (p) => textOf(readIf(path.join(buildDir, p))));
   state.changed = [...final.runtime].filter((f) => !same(readIf(path.join(buildDir, f)), readIf(path.join(beforeDir, f)))).sort();
   if (state.changed.length === 0) {
      say('   nothing to upload: the copy is the same as live');
      return;
   }
   if (!opts.noCheck) say(`   ${checkTypes(state.fn, beforeDir, buildDir, workDir)}`);
   say(`   will change: ${state.changed.map((f) => f.slice(ROOT.length + 1)).join(', ')}`);
   try {
      uploadBuilt(state, workDir, opts);
   } catch (e) {
      if (e instanceof Stop && e.code === EXIT.moved) {
         throw new Stop(
            EXIT.moved,
            `${e.message}\nThe copy you fixed was built on the old version, so it is not uploaded. Run the script again from the start; it will show whether the same lines still clash.`
         );
      }
      throw e;
   }
}

/** Which functions run a file of this change? Read from the commit, no download. */
function which(change: Change): void {
   const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'upload-which-'));
   try {
      const archive = git(['archive', change.next, ROOT]);
      if (archive.code !== 0) throw new Stop(EXIT.failed, 'git archive did not work');
      const tar = run(['tar', '-x', '-C', tmp], { input: archive.out });
      if (tar.code !== 0) throw new Stop(EXIT.failed, `tar did not work: ${tar.text}`);
      const names = fs
         .readdirSync(path.join(tmp, ROOT), { withFileTypes: true })
         .filter((d) => d.isDirectory() && fs.existsSync(path.join(tmp, ROOT, d.name, 'index.ts')))
         .map((d) => d.name);
      const changed = [...change.files].filter(([, status]) => status !== 'D').map(([file]) => file);
      const fns = functionsUsing(names, changed, (p) => textOf(readIf(path.join(tmp, p))));
      console.error(`${changed.length} file(s) of this change are used by ${fns.length} function(s):`);
      say(fns.join(' '));
   } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
   }
}

// ---------- start ----------

const USAGE = `Upload server functions: the live copy plus only your own merged change.

  scripts/upload-function.sh --change <merge commit> <function> [<function> ...]
  scripts/upload-function.sh --change <merge commit> --which        which functions need it
  scripts/upload-function.sh --change <merge commit> --dry-run <function> ...   everything but the upload
  scripts/upload-function.sh --resume <folder>                       after you fixed files that clashed

  --change a..b      a range in place of one commit
  --with-earlier <file>   take staging's whole version of this file (e.g. _shared/x.ts), with the earlier merges
                     it carries. Only works when live has an older staging version of it, so nothing live is lost
  --no-check         skip the type check (say so to George)
  --jwt-change-ok    the login check (verify_jwt) is meant to change
  --unmerged-ok      the commit is not on staging (only when George asked for it)
  --work <folder>    where the copies are kept (default: a new folder in the temp directory)
  --live-copy <function>@<version>=<folder>
                     only when Supabase does not give the live function back and this script has no record of
                     that version: build on this copy of live (the folder holds supabase/functions/…). The script
                     cannot check it. Only with George's yes`;

function parseArgs(argv: string[]): Options {
   const o: Options = {
      change: null,
      functions: [],
      dryRun: false,
      noCheck: false,
      jwtChangeOk: false,
      unmergedOk: false,
      which: false,
      resume: null,
      work: '',
      withEarlier: new Set(),
      liveCopy: new Map()
   };
   for (let i = 0; i < argv.length; i++) {
      const a = argv[i];
      const value = (): string => {
         const v = argv[++i];
         if (!v) throw new Stop(EXIT.usage, `${a} needs a value\n\n${USAGE}`);
         return v;
      };
      if (a === '--change' || a === '--commit') o.change = value();
      else if (a === '--resume') o.resume = value();
      else if (a === '--work') o.work = value();
      else if (a === '--live-copy') {
         const m = /^([a-z0-9-]+)@(\d+)=(.+)$/.exec(value());
         if (!m)
            throw new Stop(
               EXIT.usage,
               `--live-copy wants <function>@<live version>=<folder>, for example kyc-cross-check@405=/Users/me/kept\n\n${USAGE}`
            );
         o.liveCopy.set(m[1], { version: Number(m[2]), folder: path.resolve(m[3]) });
      } else if (a === '--with-earlier') {
         const f = value();
         o.withEarlier.add(f.startsWith(`${ROOT}/`) ? f : `${ROOT}/${f}`);
      } else if (a === '--dry-run') o.dryRun = true;
      else if (a === '--no-check') o.noCheck = true;
      else if (a === '--jwt-change-ok') o.jwtChangeOk = true;
      else if (a === '--unmerged-ok') o.unmergedOk = true;
      else if (a === '--which') o.which = true;
      else if (a === '--help' || a === '-h') throw new Stop(EXIT.ok, USAGE);
      else if (a.startsWith('-')) throw new Stop(EXIT.usage, `Unknown option ${a}\n\n${USAGE}`);
      else if (!/^[a-z0-9-]+$/.test(a)) throw new Stop(EXIT.usage, `"${a}" is not a function name`);
      else o.functions.push(a);
   }
   return o;
}

function main(): number {
   let failed = 0;
   try {
      const opts = parseArgs(process.argv.slice(2));
      const top = run(['git', 'rev-parse', '--show-toplevel'], { cwd: process.env.UPLOAD_REPO || process.cwd() });
      if (top.code !== 0) throw new Stop(EXIT.usage, 'Run this inside the repository (any checkout or worktree of it).');
      repoRoot = top.stdout.trim();
      if (opts.resume) {
         resume(opts.resume, opts);
         return EXIT.ok;
      }
      if (!opts.change) throw new Stop(EXIT.usage, USAGE);
      const change = readChange(opts.change, opts.unmergedOk);
      if (opts.which) {
         which(change);
         return EXIT.ok;
      }
      if (!opts.functions.length) throw new Stop(EXIT.usage, `Name the functions to upload (--which lists them).\n\n${USAGE}`);
      if (change.files.size === 0) throw new Stop(EXIT.usage, `That change touches nothing under ${ROOT}: there is nothing to upload.`);
      opts.work = opts.work ? path.resolve(opts.work) : fs.mkdtempSync(path.join(os.tmpdir(), 'upload-function-'));
      say(
         `Change ${change.next.slice(0, 9)} (${change.files.size} file${change.files.size > 1 ? 's' : ''} under ${ROOT}). Copies are kept in ${opts.work}`
      );
      let worst: number = EXIT.ok;
      for (const fn of opts.functions) {
         try {
            uploadOne(fn, change, opts);
         } catch (e) {
            if (!(e instanceof Stop)) throw e;
            failed++;
            worst = worst || e.code;
            console.error(`\n${e.message}\n`);
         }
      }
      if (opts.functions.length > 1)
         say(`\n${opts.functions.length - failed} of ${opts.functions.length} done${failed ? `, ${failed} NOT done (see above)` : ''}.`);
      return worst;
   } catch (e) {
      if (e instanceof Stop) {
         (e.code === EXIT.ok ? console.log : console.error)(e.message);
         return e.code;
      }
      throw e;
   }
}

process.exit(main());
