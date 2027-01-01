// A page that is open while a newer version of the site goes live still asks for its own files. They were gone then, and the page reloaded in the
// middle of a loan form (2027-01-01). So each build also carries the files of the builds before it, for 48 hours.
// Runs in .github/workflows/deploy-website.yml, after scripts/cloudflare-dist.mjs: what that one checks is the new build alone.
//
// Where they come from: the live site itself. It only ever holds files built from reviewed code, and reading it needs no key. It says what it has in
// /kept-files.json: { "at": when it was built, "current": ["/assets/x-abc.js", …], "earlier": { "/assets/x-old.js": when it was last current, … } }.
// Nothing else goes in.
//
// Nothing here may stop a release: whatever goes wrong, the plain build goes out.
import { mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOUR = 3_600_000;
export const LIST = 'kept-files.json';
const PLAIN = /^\/assets\/[A-Za-z0-9_][A-Za-z0-9._-]*$/;

export const LIMITS = {
   hours: 48,
   // Cloudflare takes 20,000 files in one version on our plan (Workers Free) and 25 MiB in one file, and names no limit for all of them together:
   // https://developers.cloudflare.com/workers/platform/limits/ (2027-01-01). Over it an upload fails, so we stay well under.
   // A build is about 2,500 files, and about 600 of them get a new name each time the app changes: this holds about 12 such builds (11 hours on a day
   // with 40 releases). Every page that reloaded had been open for under 6 hours, so twice that is kept and a release stays quick.
   files: 10_000,
   fileBytes: 24 * 1024 * 1024,
   // Ours, not Cloudflare's: what a release hands from one job to the next must stay quick.
   bytes: 250 * 1024 * 1024,
   // Newest first, so when the time is up only the oldest are missing.
   ms: 3 * 60_000,
   fileMs: 20_000,
   atOnce: 48
};

const isHtml = (type, bytes) => /html/i.test(type ?? '') || /^\s*<(!doctype|html)/i.test(bytes.subarray(0, 100).toString('latin1'));

/** The live site's list, as { path: last time it was current }. Absent, unreadable or odd = empty. */
const readList = async (site, now, log, ms) => {
   try {
      const res = await fetch(`${site}/${LIST}`, { cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(ms) });
      const text = res.status === 200 ? await res.text() : '';
      if (!text || isHtml(res.headers.get('content-type'), Buffer.from(text))) {
         log(`no list on the live site (${res.status}): nothing to carry`);
         return {};
      }
      const list = JSON.parse(text);
      const out = {};
      for (const [file, time] of Object.entries(list.earlier ?? {})) {
         const at = Date.parse(time);
         if (PLAIN.test(file) && !Number.isNaN(at)) out[file] = Math.min(at, now);
      }
      // The live build's own files were current until this moment, also when it was built days ago.
      for (const file of list.current ?? []) if (PLAIN.test(file)) out[file] = now;
      return out;
   } catch (err) {
      log(`the live list could not be read (${err.message}): nothing to carry`);
      return {};
   }
};

const download = async (site, file, to, limits) => {
   const res = await fetch(site + file, { redirect: 'manual', signal: AbortSignal.timeout(limits.fileMs) });
   const bytes = Buffer.from(await res.arrayBuffer());
   const no =
      res.status !== 200
         ? `answer ${res.status}`
         : !bytes.length
           ? 'empty'
           : isHtml(res.headers.get('content-type'), bytes)
             ? 'a page, not a file'
             : bytes.length > limits.fileBytes
               ? 'too big'
               : null;
   if (no) return { no };
   await writeFile(to, bytes);
   return { size: bytes.length };
};

/** Puts the earlier files into dist/assets and writes dist/kept-files.json. Never throws. */
export async function keepEarlierFiles({ dist, site, now = Date.now(), limits: given = {}, log = console.log }) {
   const limits = { ...LIMITS, ...given };
   const assets = path.join(dist, 'assets');
   const listFile = path.join(dist, LIST);
   // Next to dist, never in it: a file is moved in when it is whole.
   const waiting = `${path.resolve(dist)}.earlier`;
   const at = new Date(now).toISOString();
   const current = [];
   const earlier = {};
   const save = () => writeFile(listFile, JSON.stringify({ at, current, earlier }));
   let carried = 0;
   let bytes = 0;
   try {
      for (const f of await readdir(assets, { withFileTypes: true })) if (f.isFile()) current.push(`/assets/${f.name}`);
      const own = new Set(current);
      // First without the others: if this is stopped half-way, the next build still finds this one.
      await save();
      const live = await readList(site, now, log, limits.fileMs);
      const wanted = Object.entries(live)
         .filter(([file, time]) => !own.has(file) && now - time < limits.hours * HOUR)
         .sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
      const inDist = (await readdir(dist, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).length;
      const room = Math.max(0, limits.files - inDist);
      const queue = wanted.slice(0, room);
      const until = Date.now() + limits.ms;
      const refused = [];
      await rm(waiting, { recursive: true, force: true });
      await mkdir(waiting, { recursive: true });
      let next = 0;
      const worker = async () => {
         while (next < queue.length && bytes < limits.bytes && Date.now() < until) {
            const [file, time] = queue[next++];
            const part = path.join(waiting, path.basename(file));
            try {
               // Once more when the line broke; an answer we cannot use is an answer.
               const { no, size } = await download(site, file, part, limits).catch(() => download(site, file, part, limits));
               if (no) {
                  refused.push(`${file} (${no})`);
                  continue;
               }
               if (bytes + size > limits.bytes) break;
               bytes += size;
               await rename(part, path.join(dist, file));
               earlier[file] = new Date(time).toISOString();
               carried += 1;
            } catch (err) {
               refused.push(`${file} (${err.message})`);
            }
         }
      };
      await Promise.all(Array.from({ length: limits.atOnce }, worker));
      await save();
      log(
         `keep-earlier-files: ${own.size} files of this build, ${carried} earlier ones carried (${(bytes / 1e6).toFixed(1)} MB), ` +
            `${wanted.length - carried} not carried, ${inDist + carried} files in all`
      );
      if (refused.length)
         log(`not taken: ${refused.slice(0, 10).join(', ')}${refused.length > 10 ? ` and ${refused.length - 10} more` : ''}`);
   } catch (err) {
      log(`::warning::keep-earlier-files: ${err.message}. The release goes on without them.`);
      // A list that is half written would mislead the next build.
      await stat(assets)
         .then(save)
         .catch(() => rm(listFile, { force: true }))
         .catch(() => undefined);
   } finally {
      await rm(waiting, { recursive: true, force: true }).catch(() => undefined);
   }
   return { carried, bytes };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
   await keepEarlierFiles({ dist: 'dist', site: 'https://moodeng.app' });
   // Also with a download still hanging.
   process.exit(0);
}
