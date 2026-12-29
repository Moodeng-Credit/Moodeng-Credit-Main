// The whole "proof of income approved" message, with a made-up person: what they read on Telegram, and where the button goes.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

Deno.env.set('TELEGRAM_BOT_TOKEN', 'test-token');
const { notifyIncomeDecision } = await import('./incomeDocs.ts');

const run = async (before: unknown, rpcError = false) => {
   const rows: Record<string, unknown> = {
      income_documents: { id: 'doc-1', user_id: 'user-1', decision: 'approved', decision_reason: null, verdict: 'looks_good', resend_reason: null, loan_id: null },
      users: { id: 'user-1', chat_id: '111', notif_account_activity: true, messenger_psid: null, email: null, market: 'PH', loan_access_status: 'approved', account_status: 'active', loan_requests_blocked: false, blocked_for_good_at: null }
   };
   const from = (table: string) => {
      const q: unknown = new Proxy(() => q, {
         get: (_t, k) =>
            k === 'maybeSingle' || k === 'single'
               ? () => Promise.resolve({ data: rows[table] ?? null, error: null })
               : k === 'then'
                 ? (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], count: 0, error: null }).then(ok)
                 : () => q
      });
      return q;
   };
   const asked: string[] = [];
   const svc = {
      from,
      rpc: (name: string) => {
         asked.push(name);
         return Promise.resolve(name === 'before_request' ? { data: rpcError ? null : before, error: rpcError ? { message: 'down' } : null } : { data: null, error: null });
      }
   };
   const sent: Array<{ text: string; url: string; button: string }> = [];
   const real = globalThis.fetch;
   globalThis.fetch = ((url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes('api.telegram.org')) {
         const b = JSON.parse(String(init?.body));
         const k = b.reply_markup?.inline_keyboard?.[0]?.[0];
         sent.push({ text: b.text, url: k?.url, button: k?.text });
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 }));
   }) as typeof fetch;
   try {
      await notifyIncomeDecision(svc as never, 'doc-1');
   } finally {
      globalThis.fetch = real;
   }
   assert(asked.includes('before_request'));
   assertEquals(sent.length, 1);
   return sent[0];
};

Deno.test({
   name: 'approved: "send your request" only when the form would take it',
   sanitizeOps: false,
   sanitizeResources: false,
   fn: async () => {
      const ready = await run({ go: true, rows: [] });
      assert(ready.text.includes('your loan request is not sent yet'));
      assertEquals([ready.button, ready.url], ['Send my request', 'https://moodeng.app/request-board?applyLoan=1']);

      const missing = await run({ go: true, rows: [{ label: 'Where your pay arrives', tone: 'theirs' }, { label: 'Your electric bill', tone: 'ours' }] });
      assert(missing.text.includes('we still need:\n• Where your pay arrives') && missing.text.includes('still checking:\n• Your electric bill'), missing.text);
      assertEquals([missing.button, missing.url], ['Add what’s missing', 'https://moodeng.app/request-board?applyLoan=1']);

      const ours = await run({ go: true, rows: [{ label: 'Your electric bill', tone: 'ours' }] });
      assert(ours.text.includes('You don’t need to send it again') && !ours.text.includes('we still need'), ours.text);
      assertEquals([ours.button, ours.url], ['Open Moodeng', 'https://moodeng.app/documents']);

      // Repaying, closed, not let in yet, or the look failed: thanks, and no promise.
      for (const t of [await run({ go: false, rows: [] }), await run(null), await run(null, true)]) {
         assert(t.text.includes('Your document is verified') && !t.text.includes('not sent yet'), t.text);
         assertEquals(t.button, 'Open Moodeng');
      }
   }
});
