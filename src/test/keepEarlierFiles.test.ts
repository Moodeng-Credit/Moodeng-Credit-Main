// @vitest-environment node
// Each build carries the files of the builds before it (scripts/keep-earlier-files.mjs). A made-up live site on this computer.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { keepEarlierFiles } from '../../scripts/keep-earlier-files.mjs';

type Answer = { status?: number; type?: string; body: string };
const HOUR = 3_600_000;
const T0 = Date.parse('2030-01-01T00:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();

let dir: string;
let server: Server;
let site: string;
/** What the live site holds: path → answer. */
let live: Record<string, Answer>;
let asked: string[];
let logs: string[];
let builds = 0;

/** A new build with these files in assets. */
const build = (files: Record<string, string>) => {
   const dist = path.join(dir, `dist${builds++}`);
   mkdirSync(path.join(dist, 'assets'), { recursive: true });
   writeFileSync(path.join(dist, 'index.html'), '<!doctype html>');
   for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dist, 'assets', name), text);
   return dist;
};
/** The build goes live: exactly its files, and the app's page for any other address but /assets. */
const release = (dist: string) => {
   live = Object.fromEntries(
      readdirSync(path.join(dist, 'assets')).map((name) => [
         `/assets/${name}`,
         { body: readFileSync(path.join(dist, 'assets', name), 'utf8') }
      ])
   );
   live['/kept-files.json'] = { type: 'application/json', body: readFileSync(path.join(dist, 'kept-files.json'), 'utf8') };
};
const setList = (at: number, current: string[], earlier: Record<string, number> = {}) => {
   live['/kept-files.json'] = {
      type: 'application/json',
      body: JSON.stringify({ at: iso(at), current, earlier: Object.fromEntries(Object.entries(earlier).map(([k, v]) => [k, iso(v)])) })
   };
};
const keep = (dist: string, now: number, limits = {}) =>
   keepEarlierFiles({ dist, site, now, limits: { fileMs: 2000, ...limits }, log: (line: string) => logs.push(line) });
const has = (dist: string) => readdirSync(path.join(dist, 'assets')).sort();
const listOf = (dist: string) =>
   JSON.parse(readFileSync(path.join(dist, 'kept-files.json'), 'utf8')) as {
      at: string;
      current: string[];
      earlier: Record<string, string>;
   };
const leftovers = () => readdirSync(dir).filter((name) => name.endsWith('.earlier'));

beforeEach(async () => {
   dir = mkdtempSync(path.join(tmpdir(), 'kept-'));
   live = {};
   asked = [];
   logs = [];
   server = createServer((req, res) => {
      const url = req.url ?? '/';
      asked.push(url);
      const answer =
         live[url] ??
         (url.startsWith('/assets/')
            ? { status: 404, type: 'text/plain', body: 'Not found' }
            : { type: 'text/html', body: '<!doctype html><title>app</title>' });
      res.writeHead(answer.status ?? 200, { 'Content-Type': answer.type ?? 'text/javascript' }).end(answer.body);
   });
   await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
   site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
   server.closeAllConnections();
   await new Promise((done) => server.close(done));
   rmSync(dir, { recursive: true, force: true });
});

describe('files of earlier builds', () => {
   it('first build: the live site answers with its page instead of a list. The plain build, and a list for the next one', async () => {
      const one = build({ 'a-1.js': 'a1' });
      expect((await keep(one, T0)).carried).toBe(0);
      expect(has(one)).toEqual(['a-1.js']);
      expect(listOf(one)).toEqual({ at: iso(T0), current: ['/assets/a-1.js'], earlier: {} });
   });

   it('three builds in a row: each carries the ones before, with the time each file was last current', async () => {
      const one = build({ 'a-1.js': 'a1', 'same-0.js': 's' });
      await keep(one, T0);
      release(one);
      const two = build({ 'a-2.js': 'a2', 'same-0.js': 's' });
      await keep(two, T0 + HOUR);
      expect(has(two)).toEqual(['a-1.js', 'a-2.js', 'same-0.js']);
      expect(readFileSync(path.join(two, 'assets', 'a-1.js'), 'utf8')).toBe('a1');
      release(two);
      const three = build({ 'a-3.js': 'a3', 'same-0.js': 's' });
      await keep(three, T0 + 3 * HOUR);
      expect(has(three)).toEqual(['a-1.js', 'a-2.js', 'a-3.js', 'same-0.js']);
      // a-1 was current until build two came, a-2 until now.
      const list = listOf(three);
      expect([list.at, list.current.sort(), list.earlier]).toEqual([
         iso(T0 + 3 * HOUR),
         ['/assets/a-3.js', '/assets/same-0.js'],
         { '/assets/a-2.js': iso(T0 + 3 * HOUR), '/assets/a-1.js': iso(T0 + HOUR) }
      ]);
      // A file both builds have is not fetched.
      expect(asked).not.toContain('/assets/same-0.js');
   });

   it('48 hours after it was last current a file is dropped; the live build counts as current until now, also after a quiet week', async () => {
      live = { '/assets/live-1.js': { body: 'x' }, '/assets/young-1.js': { body: 'x' }, '/assets/old-1.js': { body: 'x' } };
      const week = T0 + 168 * HOUR;
      setList(T0, ['/assets/live-1.js'], { '/assets/young-1.js': week - 47 * HOUR, '/assets/old-1.js': week - 48 * HOUR });
      const dist = build({ 'b-1.js': 'b' });
      await keep(dist, week);
      expect(has(dist)).toEqual(['b-1.js', 'live-1.js', 'young-1.js']);
      expect(listOf(dist).earlier['/assets/live-1.js']).toBe(iso(week));
   });

   it('takes no page, no empty answer, nothing that is missing, and no odd path', async () => {
      live = {
         '/assets/page-1.js': { type: 'text/html', body: '<!doctype html>' },
         '/assets/hidden-1.js': { body: '<!DOCTYPE html><title>x</title>' },
         '/assets/empty-1.js': { body: '' },
         '/assets/good-1.js': { body: 'good' },
         '/index.html': { body: 'x' },
         '/assets/sub/x-1.js': { body: 'x' }
      };
      const odd = [
         '/index.html',
         '/assets/../index.html',
         '/assets/sub/x-1.js',
         '/assets/..',
         '/assets/.env',
         '/assets/a%2fb.js',
         'https://example.com/a.js'
      ];
      setList(
         T0,
         ['/assets/page-1.js', '/assets/hidden-1.js', '/assets/empty-1.js', '/assets/gone-1.js', '/assets/good-1.js', ...odd],
         Object.fromEntries(odd.map((f) => [f, T0]))
      );
      const dist = build({ 'b-1.js': 'b' });
      await keep(dist, T0 + HOUR);
      expect(has(dist)).toEqual(['b-1.js', 'good-1.js']);
      expect([listOf(dist).current, Object.keys(listOf(dist).earlier)]).toEqual([['/assets/b-1.js'], ['/assets/good-1.js']]);
      expect(asked.filter((url) => !/^\/(kept-files\.json|assets\/[a-z]+-1\.js)$/.test(url))).toEqual([]);
      expect(leftovers()).toEqual([]);
   });

   it('a file of the new build is never overwritten', async () => {
      live = { '/assets/a-1.js': { body: 'from the live site' } };
      setList(T0, ['/assets/a-1.js']);
      const dist = build({ 'a-1.js': 'new' });
      await keep(dist, T0 + HOUR);
      expect(readFileSync(path.join(dist, 'assets', 'a-1.js'), 'utf8')).toBe('new');
   });

   it('over the cap the oldest go first: files (all of dist counts), and bytes', async () => {
      const times = { '/assets/c-1.js': T0 - 3 * HOUR, '/assets/c-2.js': T0 - 2 * HOUR, '/assets/c-3.js': T0 - HOUR };
      live = Object.fromEntries(Object.keys(times).map((f) => [f, { body: '12345' }]));
      setList(T0, [], times);
      // index.html, one file and the list are in dist already.
      const dist = build({ 'b-1.js': 'b' });
      await keep(dist, T0, { files: 5 });
      expect(has(dist)).toEqual(['b-1.js', 'c-2.js', 'c-3.js']);
      const small = build({ 'b-1.js': 'b' });
      await keep(small, T0, { bytes: 9, atOnce: 1 });
      expect(has(small)).toEqual(['b-1.js', 'c-3.js']);
      const full = build({ 'b-1.js': 'b' });
      await keep(full, T0, { files: 2 });
      expect(has(full)).toEqual(['b-1.js']);
   });

   it('the live site is down, its list is broken, or dist is not there: never an error, nothing half-written', async () => {
      const dist = build({ 'a-1.js': 'a' });
      await keepEarlierFiles({ dist, site: 'http://127.0.0.1:9', now: T0, log: (line: string) => logs.push(line) });
      expect(has(dist)).toEqual(['a-1.js']);
      expect(listOf(dist)).toEqual({ at: iso(T0), current: ['/assets/a-1.js'], earlier: {} });
      for (const body of [
         '{"at":',
         '[]',
         'null',
         '{"current":5,"earlier":{}}',
         '{"current":["/assets/x-1.js", 7, null]}',
         '{"earlier":{"/assets/x-1.js":"not a time"}}'
      ]) {
         live['/kept-files.json'] = { type: 'application/json', body };
         const next = build({ 'a-1.js': 'a' });
         expect((await keep(next, T0)).carried, body).toBe(0);
         expect(has(next)).toEqual(['a-1.js']);
      }
      expect((await keep(path.join(dir, 'nothing'), T0)).carried).toBe(0);
      expect(logs.at(-1)).toContain('The release goes on');
      expect(leftovers()).toEqual([]);
   });

   it('a download that hangs is given up', async () => {
      live = { '/assets/ok-1.js': { body: 'ok' } };
      setList(T0, ['/assets/slow-1.js', '/assets/ok-1.js']);
      const answer = server.listeners('request')[0] as (...args: unknown[]) => void;
      server.removeAllListeners('request');
      server.on('request', (req, res) => (req.url === '/assets/slow-1.js' ? undefined : answer(req, res)));
      const dist = build({ 'b-1.js': 'b' });
      await keep(dist, T0, { fileMs: 200 });
      expect(has(dist)).toEqual(['b-1.js', 'ok-1.js']);
      expect(leftovers()).toEqual([]);
   });
});

describe('where it runs', () => {
   it('after the build was checked, before it is handed over, and it can never stop a release', () => {
      const workflow = readFileSync('.github/workflows/deploy-website.yml', 'utf8');
      const [check, carry, hand, upload] = [
         'scripts/cloudflare-dist.mjs',
         'scripts/keep-earlier-files.mjs',
         'upload-artifact@',
         '\n  upload:'
      ].map((text) => workflow.indexOf(text));
      expect(check).toBeGreaterThan(0);
      expect([check < carry, carry < hand, hand < upload]).toEqual([true, true, true]);
      const step = workflow.slice(workflow.lastIndexOf('- name:', carry), carry);
      expect(step).toContain('continue-on-error: true');
      expect(workflow.slice(0, upload)).not.toContain('secrets.');
      expect(readFileSync('scripts/cloudflare-dist.mjs', 'utf8')).toMatch(/'\/kept-files\.json',\n\s+' {2}Cache-Control: no-store'/);
   });
});
