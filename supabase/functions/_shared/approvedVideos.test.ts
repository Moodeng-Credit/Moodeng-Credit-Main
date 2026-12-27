import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { approvedVideos, notifyBorrower } from './loanAccess.ts';

Deno.test('approval videos: start, then both cash-out videos in their language', () => {
   for (const lang of ['en', 'fil'] as const) {
      const { text, card } = approvedVideos(lang);
      const buttons = [card.button, ...(card.moreButtons ?? [])];
      assertEquals(buttons.length, 3); // Messenger shows three at most
      assertEquals(buttons.slice(1).map((b) => b.url), [`https://moodeng.app/watch/gcrypto/${lang}`, `https://moodeng.app/watch/pdax/${lang}`]);
      for (const b of buttons) assert(b.title.length <= 20, b.title); // the sender cuts at 20
      assert((card.subtitle ?? '').length <= 80);
      assert(!/\bmin/i.test(text + card.title + card.subtitle), 'no promise about how long they are');
   }
   assert(approvedVideos('fil').text !== approvedVideos('en').text);
});

/** Approves someone against a pretend database and a pretend Messenger; answers the video links that went out. */
const approve = async (who: Record<string, unknown>, loans: unknown[] = []) => {
   const user = { is_didit: 'ACTIVE', ...who }; // their ID is checked
   const urls: string[] = [];
   const realFetch = globalThis.fetch;
   // Only while fetch is replaced: nothing real is ever called.
   const login = ['SENDPULSE_API_ID', 'SENDPULSE_API_SECRET'];
   for (const k of login) Deno.env.set(k, 'test');
   globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      const body = typeof init?.body === 'string' ? init.body : '';
      const element = body.startsWith('{') ? JSON.parse(body).message?.data?.attachment?.payload?.elements?.[0] : null;
      if (element) urls.push(...element.buttons.map((b: { url: string }) => b.url));
      if (url.includes('oauth')) return Response.json({ access_token: 't', expires_in: 3600 });
      return Response.json({ success: true, data: { id: 'c1', status: 1, last_activity_at: new Date().toISOString() } });
   }) as typeof fetch;
   const svc = {
      rpc: () => Promise.resolve({ data: null, error: null }),
      from: (table: string) => {
         // deno-lint-ignore no-explicit-any
         const b: any = {};
         for (const k of ['select', 'eq', 'neq', 'in', 'is', 'not', 'or', 'gte', 'lt', 'order', 'limit', 'update', 'insert', 'upsert', 'delete']) b[k] = () => b;
         const row = table === 'users' ? user : null;
         b.maybeSingle = b.single = () => Promise.resolve({ data: row, error: null });
         b.then = (f: (v: unknown) => unknown) => Promise.resolve({ data: table === 'loans' ? loans : [], error: null, count: 0 }).then(f);
         return b;
      }
   };
   try {
      // deno-lint-ignore no-explicit-any
      await notifyBorrower(svc, { id: 'u1', messenger_psid: 'c1', ...user } as any, 'approved');
   } finally {
      for (const k of login) Deno.env.delete(k);
      globalThis.fetch = realFetch;
   }
   assert(urls.length > 0, 'the approval itself went out');
   return urls.filter((u) => u.includes('/watch/'));
};
const quiet = { sanitizeOps: false, sanitizeResources: false };

Deno.test({ name: 'approved: a new person gets the videos in the language of their account', ...quiet, fn: async () => {
   assertEquals(await approve({ market: 'PH', preferred_locale: 'fil' }), ['https://moodeng.app/watch/gcrypto/fil', 'https://moodeng.app/watch/pdax/fil']);
   assertEquals(await approve({ market: 'PH', preferred_locale: null }), ['https://moodeng.app/watch/gcrypto/en', 'https://moodeng.app/watch/pdax/en']);
} });

Deno.test({ name: 'approved: not for Indonesia, not for someone who borrowed before', ...quiet, fn: async () => {
   assertEquals(await approve({ market: 'ID', preferred_locale: 'id' }), []);
   assertEquals(await approve({ market: 'PH', preferred_locale: 'fil' }, [{ loan_status: 'Lent', repayment_status: 'Paid', loan_amount: 15, funded_at: '2026-11-01T00:00:00Z', created_at: '2026-11-01T00:00:00Z' }]), []);
} });
