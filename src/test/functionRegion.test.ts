import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DATABASE_REGION, fetchNearDatabase, nearDatabase } from '@/lib/supabase/functionRegion';

// The app sends its server-function calls to the database's region (src/lib/supabase/functionRegion.ts). Pinned here:
// which addresses get the option, that the real Supabase client sends it, and that nothing sends the `x-region` header,
// which our functions' CORS answers do not allow. Everything here is made up.
const BASE = 'https://madeupproject.supabase.co';
const OPTION = `forceFunctionRegion=${DATABASE_REGION}`;

describe('nearDatabase', () => {
   it('sends a server function to the database region', () => {
      expect(nearDatabase(`${BASE}/functions/v1/check-loan-input`)).toBe(`${BASE}/functions/v1/check-loan-input?${OPTION}`);
   });

   it('keeps what the address already asks for', () => {
      expect(nearDatabase(`${BASE}/functions/v1/video-call-confirm?t=abc123`)).toBe(
         `${BASE}/functions/v1/video-call-confirm?t=abc123&${OPTION}`
      );
   });

   it('does not add it twice, and leaves a region somebody chose', () => {
      const once = nearDatabase(`${BASE}/functions/v1/loan-access`);
      expect(nearDatabase(once)).toBe(once);
      const chosen = `${BASE}/functions/v1/loan-access?forceFunctionRegion=ap-southeast-1`;
      expect(nearDatabase(chosen)).toBe(chosen);
   });

   it.each([
      `${BASE}/rest/v1/users?select=id`,
      `${BASE}/rest/v1/rpc/my_papers`,
      `${BASE}/auth/v1/user`,
      `${BASE}/storage/v1/object/sign/made-up/file.jpg`,
      `${BASE}/realtime/v1/websocket`,
      'https://example.test/functions/v2/other',
      '/functions/v1/check-loan-input',
      ''
   ])('leaves %s alone', (address) => {
      expect(nearDatabase(address)).toBe(address);
   });
});

describe('fetchNearDatabase', () => {
   it('changes only the address, in the shape it came in', async () => {
      const seen: Array<{ input: unknown; init: unknown }> = [];
      const next = (async (input: RequestInfo | URL, init?: RequestInit) => {
         seen.push({ input, init });
         return new Response('{}');
      }) as typeof fetch;
      const send = fetchNearDatabase(next);
      const init = { method: 'POST' };

      await send(`${BASE}/functions/v1/support-chat`, init);
      await send(new URL(`${BASE}/functions/v1/support-chat`), init);
      await send(`${BASE}/rest/v1/loans?select=id`, init);
      const ready = new Request(`${BASE}/functions/v1/support-chat`);
      await send(ready, init);

      expect(seen[0]).toEqual({ input: `${BASE}/functions/v1/support-chat?${OPTION}`, init });
      expect(seen[1].input).toBeInstanceOf(URL);
      expect(String(seen[1].input)).toBe(`${BASE}/functions/v1/support-chat?${OPTION}`);
      expect(seen[2].input).toBe(`${BASE}/rest/v1/loans?select=id`);
      expect(seen[3].input).toBe(ready);
   });
});

describe('the app’s own Supabase client', () => {
   const asked: Array<{ url: string; headers: Headers }> = [];

   beforeEach(() => {
      asked.length = 0;
      vi.resetModules();
      vi.stubEnv('VITE_SUPABASE_URL', BASE);
      vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'made-up-publishable-key');
      vi.stubGlobal(
         'fetch',
         vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            asked.push({ url: String(input), headers: new Headers(init?.headers) });
            return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
         })
      );
   });

   afterEach(() => {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
   });

   it('sends a function call next to the database, without the header the functions refuse', async () => {
      const { getSupabaseBrowserClient } = await import('@/lib/supabase/client');
      await getSupabaseBrowserClient().functions.invoke('made-up-function', { body: { hello: 'there' } });

      const call = asked.find((ask) => ask.url.includes('/functions/v1/made-up-function'));
      expect(call?.url).toBe(`${BASE}/functions/v1/made-up-function?${OPTION}`);
      expect(call?.headers.has('x-region')).toBe(false);
   });

   it('leaves a database read as it was', async () => {
      const { getSupabaseBrowserClient } = await import('@/lib/supabase/client');
      await getSupabaseBrowserClient()
         .from('made_up_table' as never)
         .select('id');

      const call = asked.find((ask) => ask.url.includes('/rest/v1/made_up_table'));
      expect(call?.url).toBe(`${BASE}/rest/v1/made_up_table?select=id`);
   });
});

describe('nobody sends the region as a header', () => {
   const filesUnder = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
         const path = join(dir, entry.name);
         if (entry.isDirectory()) return entry.name === 'test' || entry.name === 'node_modules' ? [] : filesUnder(path);
         return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
      });

   it('the app never uses x-region or supabase-js’s region option', () => {
      const own = resolve('src/lib/supabase/functionRegion.ts');
      const offenders = filesUnder(resolve('src')).filter(
         (path) => path !== own && /x-region|FunctionRegion\b/.test(readFileSync(path, 'utf8'))
      );
      expect(offenders).toEqual([]);
   });
});
