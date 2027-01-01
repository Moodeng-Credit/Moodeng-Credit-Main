// deno test --no-check -A supabase/functions/_shared/requestCard.test.ts   Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { editRequestCard, keepRequestCard, lastPostedRisk, onBoardNote, sameRiskResult, standingRequestCard } from './requestCard.ts';
import { stampDecisionCards } from './adminCards.ts';

type Row = Record<string, unknown>;
/** In memory: eq / is filter, the newest row is the last one. */
const db = (tables: Record<string, Row[]>) => ({
   tables,
   from: (table: string) => {
      const rows = (tables[table] ??= []);
      const tests: Array<(r: Row) => boolean> = [];
      let op = 'select';
      let body: Row = {};
      let one = false;
      const done = () => {
         if (op === 'insert') return rows.push(body), null;
         const hit = rows.filter((r) => tests.every((t) => t(r)));
         if (op === 'update') for (const r of hit) Object.assign(r, body);
         return one ? (hit.at(-1) ?? null) : hit;
      };
      // deno-lint-ignore no-explicit-any
      const q: any = new Proxy({}, {
         get: (_t, p: string) => {
            if (p === 'then') return (ok: (v: unknown) => unknown) => Promise.resolve({ data: done(), error: null }).then(ok);
            if (p === 'insert' || p === 'update') return (b: Row) => ((op = p), (body = b), q);
            if (p === 'eq' || p === 'is') return (k: string, v: unknown) => (tests.push((r) => (r[k] ?? null) === v), q);
            if (p === 'maybeSingle') return () => ((one = true), q);
            return () => q;
         }
      });
      return q;
   }
});
const telegram = async <T>(work: () => Promise<T>, answer: unknown = { ok: true, result: { message_id: 41, chat: { id: -1 } } }) => {
   const real = globalThis.fetch;
   const had = Deno.env.get('TELEGRAM_API_TOKEN');
   Deno.env.set('TELEGRAM_API_TOKEN', 'test');
   const calls: Array<{ method: string; body: Row }> = [];
   globalThis.fetch = ((url: string, init: RequestInit) => {
      calls.push({ method: String(url).split('/').pop() ?? '', body: JSON.parse(String(init.body)) });
      return Promise.resolve(new Response(JSON.stringify(answer)));
   }) as typeof fetch;
   try {
      return { result: await work(), calls };
   } finally {
      globalThis.fetch = real;
      had === undefined ? Deno.env.delete('TELEGRAM_API_TOKEN') : Deno.env.set('TELEGRAM_API_TOKEN', had);
   }
};
const KEYS = [[{ text: 'View request', url: 'https://moodeng.app/request-board?highlight=l1' }]];
const BARE = '📄 Income proof: none\n\n🚀 New Loan Request\n\n💰 Amount: 20.00 USDC';

Deno.test('held, up, funded: one card all the way, and the hold line never comes back', async () => {
   const svc = db({ loan_request_cards: [{ loan_id: 'l1', chat_id: '-1', message_id: 41 }], admin_message_refs: [] });
   await keepRequestCard(svc, 'l1', '-1', { message_id: 41 }, { bare: BARE, keyboard: KEYS });
   const card = await standingRequestCard(svc, 'l1', '-1');
   assertEquals(card, { chat: '-1', message: 41 });
   const text = onBoardNote(new Date('2027-01-01T02:30:00Z')) + BARE;
   assert(text.startsWith('✅ On the board since Jan 1, 9:30 AM Bangkok\n\n📄 Income proof'), text);
   const up = await telegram(() => editRequestCard(svc, 'l1', card, { text, bare: BARE, keyboard: KEYS }));
   assertEquals([up.result, up.calls.map((c) => c.method), up.calls[0].body.message_id, up.calls[0].body.text], [41, ['editMessageText'], 41, text]);
   assertEquals([svc.tables.admin_message_refs.length, svc.tables.admin_message_refs[0].original_text], [1, BARE]);
   // What state-events-dispatch does when it is funded.
   const paid = await telegram(() => stampDecisionCards(svc, 'loan', 'l1', '✅ FUNDED by @hiraya', { final: false, verb: 'Funded by', by: '@hiraya' }));
   assert(String(paid.calls[0].body.text).startsWith(`✅ FUNDED by @hiraya\n\n${BARE}`), String(paid.calls[0].body.text));
});

Deno.test('a card from before this, and one that is gone', async () => {
   const svc = db({ loan_request_cards: [{ loan_id: 'l1', chat_id: '-1', message_id: 41 }] });
   await telegram(() => editRequestCard(svc, 'l1', { chat: '-1', message: 41 }, { text: 'x', bare: BARE, keyboard: KEYS }));
   assertEquals(svc.tables.admin_message_refs.map((r) => [r.kind, r.ref_id, r.message_id, r.original_text]), [['loan', 'l1', '41', BARE]]);
   const edit = (answer: unknown) => telegram(() => editRequestCard(svc, 'l1', { chat: '-1', message: 41 }, { text: 'x', bare: BARE, keyboard: KEYS }), answer);
   // Deleted in the chat: null, so a new card goes out. Says so already: fine.
   assertEquals((await edit({ ok: false, description: 'Bad Request: message to edit not found' })).result, null);
   assertEquals((await edit({ ok: false, description: 'Bad Request: message is not modified: …' })).result, 41);
   assertEquals(await standingRequestCard(svc, 'l1', '-2'), null);
   assertEquals(await standingRequestCard(svc, 'l2', '-1'), null);
   assertEquals(await editRequestCard(svc, 'l2', null, { text: 'x', bare: 'x', keyboard: [] }), null);
});

Deno.test('the risk check is said again only when it says something else', async () => {
   const check = (over: { verdict?: string; status?: string; line?: string; ai?: string } = {}) => ({
      verdict: over.verdict ?? 'careful',
      checks: [
         { key: 'account', status: 'ok', lines: [] },
         { key: 'income', status: over.status ?? 'watch', lines: [over.line ?? 'Last pay seen 3 days ago, ₱9,000'] },
         { key: 'ai_review', status: 'watch', lines: [over.ai ?? 'one wording'] }
      ]
   });
   assert(sameRiskResult(check(), check({ line: 'Last pay seen 4 days ago, ₱9,000', ai: 'another wording' })));
   assert(!sameRiskResult(check(), check({ verdict: 'stop' })));
   assert(!sameRiskResult(check(), check({ status: 'stop' })));
   assert(!sameRiskResult(check(), check({ line: 'No pay seen' })));
   // Nothing under the card yet, or no answer now: said.
   assert(!sameRiskResult(null, check()) && !sameRiskResult(check(), null));
   // One somebody opened in the Fund window was not posted.
   const svc = db({ risk_verdicts: [{ loan_id: 'l1', stage: 'pre_fund', created_by: null, verdict: 'go' }, { loan_id: 'l1', stage: 'pre_fund', created_by: 'an admin', verdict: 'stop' }] });
   assertEquals((await lastPostedRisk(svc, 'l1'))?.verdict, 'go');
   assertEquals(await lastPostedRisk(svc, 'l2'), null);
});
