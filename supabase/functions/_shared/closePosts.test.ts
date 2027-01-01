// deno test --no-check -A supabase/functions/_shared/closePosts.test.ts   Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { closedButtons, closedText, closePosts, isGone, isSettled, type OpenPost, readCloseIds, retryAfter, stampedByTap } from './closePosts.ts';
import { postForDatabase, readAbout, readDatabasePost } from './databasePost.ts';
import { askingExtra, rekeepPosted, sendAsking } from './postedCard.ts';
import { stateEventStamp } from './stateEvents.ts';

const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const LINK = { text: '👀 Open', url: 'https://moodeng.app/x' };
const post = (over: Partial<OpenPost> = {}): OpenPost => ({
   id: ID(1), kind: 'proof_link', ref_id: 'q1', chat_id: '-1', message_id: '41', user_id: 'u1', original_text: "👀 Ana's papers need a look.\nPapers: a bill\n\nmore",
   original_payload: { links: [[LINK]] }, close_line: '✅ Marked OK by George · Ana', state: 'over', rewrite: false, close_detail: null, close_at: '2027-01-01T02:00:00Z', closed_at: null, ...over
});

Deno.test('the closed post: the outcome in place of the first line, the rest stays, only links stay', () => {
   assertEquals(closedText(post()), '✅ Marked OK by George · Ana\nPapers: a bill\n\nmore');
   assertEquals(closedText(post({ original_text: 'NEEDS YOU · first\nsecond', close_detail: 'Reason: blurry' })), '✅ Marked OK by George · Ana\nReason: blurry\nsecond');
   assertEquals(closedText(post({ original_text: 'one line' })), '✅ Marked OK by George · Ana');
   // The amount stands only in its first line.
   assertEquals(closedText(post({ kind: 'money', original_text: '🛑 Payment to check · $23.00 · Ana\nx', close_line: '✅ The payment is booked · Ana' })), '✅ The payment is booked · Ana\n\n🛑 Payment to check · $23.00 · Ana\nx');
   assert(closedText(post({ original_text: `a\n${'b'.repeat(5000)}` })).length <= 3800);
   assertEquals(closedButtons(post({ original_payload: { links: [[LINK, { text: 'x' } as never], []] } })), [[LINK]]);
   assertEquals(closedButtons(post({ original_payload: null })), []);
});

Deno.test('is it closed already, is it gone, did a tap write on it', () => {
   assertEquals([isSettled(post()), isSettled(post({ closed_at: 'x' })), isSettled(post({ close_line: null }))], [false, true, true]);
   for (const e of ['message to edit not found', "message can't be edited", 'chat not found', 'Forbidden: bot is not a member of the supergroup chat', 'Forbidden: bot was kicked from the group chat', 'Bad Request: group chat was upgraded to a supergroup chat'])
      assert(isGone(e), e);
   assertEquals(['Too Many Requests: retry after 9', 'Bad Gateway'].map((e) => [isGone(e), retryAfter(e)]), [[false, 9], [false, null]]);
   assertEquals([stampedByTap(post({ kind: 'paper', rewrite: true }), '2027-01-01T02:00:02Z'), stampedByTap(post({ kind: 'paper', state: 'again' }), '2027-01-01T02:00:02Z')], [false, false]);
   const paper = post({ kind: 'paper' });
   assertEquals([stampedByTap(paper, '2027-01-01T02:00:02Z'), stampedByTap(paper, '2027-01-01T01:00:00Z'), stampedByTap(paper, null), stampedByTap(post(), '2027-01-01T02:00:02Z')], [true, false, false, false]);
   assertEquals(readCloseIds({ refs: [ID(1), ID(1), 'x', 5] }), [ID(1)]);
   assertEquals(readCloseIds(null), []);
});

type Row = Record<string, unknown>;
const db = (rows: Row[], editedAt: string | null = null) => ({
   rows,
   from: (table: string) => {
      const eqs: Array<[string, unknown]> = [];
      let body: Row | null = null;
      // deno-lint-ignore no-explicit-any
      const q: any = new Proxy({}, {
         get: (_t, p: string) => {
            if (p === 'then')
               return (ok: (v: unknown) => unknown) => {
                  if (table === 'team_posts') return Promise.resolve({ data: editedAt ? { edited_at: editedAt } : null, error: null }).then(ok);
                  const hit = rows.filter((r) => eqs.every(([k, v]) => (Array.isArray(v) ? v.includes(r[k]) : r[k] === v)));
                  if (body) for (const r of hit) Object.assign(r, body);
                  return Promise.resolve({ data: hit.map((r) => ({ ...r })), error: null }).then(ok);
               };
            if (p === 'eq' || p === 'in') return (k: string, v: unknown) => (eqs.push([k, v]), q);
            if (p === 'update') return (b: Row) => ((body = b), q);
            if (p === 'insert') return (b: Row) => (rows.push(b), Promise.resolve({ error: null }));
            return () => q;
         }
      });
      return q;
   }
});
const calls: Array<[string, Row]> = [];
const api = (fail?: (method: string, p: Row) => string | null) => (method: string, p: Row) => {
   calls.push([method, p]);
   const why = fail?.(method, p);
   return why ? Promise.reject(new Error(why)) : Promise.resolve({});
};
const run = async (rows: Row[], o: { fail?: (method: string, p: Row) => string | null; editedAt?: string } = {}) => {
   calls.length = 0;
   const svc = db(rows, o.editedAt ?? null);
   const result = await closePosts(svc, rows.map((r) => String(r.id)), { api: api(o.fail), wait: () => Promise.resolve() });
   return { result, calls: [...calls] };
};

Deno.test('one edit per post, and a second call for the same posts does nothing', async () => {
   const rows = [post(), post({ id: ID(2), message_id: '42', closed_at: 'x' })] as unknown as Row[];
   const first = await run(rows);
   assertEquals(first.result, { ok: true, closed: 1 });
   assertEquals(first.calls.map(([m, p]) => [m, p.message_id, p.reply_markup]), [['editMessageText', 41, { inline_keyboard: [[LINK]] }]]);
   assert(rows[0].closed_at);
   assertEquals((await run(rows)).calls, []);
});

Deno.test('Telegram is busy: this one is tried again. Reads like this already, or deleted: done', async () => {
   const rows = [post(), post({ id: ID(2), message_id: '42' }), post({ id: ID(3), message_id: '43' })] as unknown as Row[];
   const { result } = await run(rows, { fail: (_m, p) => (p.message_id === 41 ? 'Bad Gateway' : p.message_id === 42 ? 'message is not modified' : 'message to edit not found') });
   assertEquals([result.ok, result.closed, rows.map((r) => Boolean(r.closed_at))], [false, 2, [false, true, true]]);
});

Deno.test('a tap on the card wrote its outcome there: left alone. A typed reason writes none: closed here', async () => {
   const card = () => [post({ kind: 'paper' })] as unknown as Row[];
   const tapped = card();
   assertEquals([(await run(tapped, { editedAt: '2027-01-01T02:00:03Z' })).calls.length, Boolean(tapped[0].closed_at)], [0, true]);
   assertEquals((await run(card(), { editedAt: '2026-12-31T02:00:03Z' })).calls.length, 1);
});

Deno.test('no saved text: the deciding buttons go and one line comes under it, without sound', async () => {
   const { result, calls } = await run([post({ kind: 'prescreen_card', original_text: null })] as unknown as Row[]);
   assertEquals(result.ok, true);
   assertEquals(calls.map(([m]) => m), ['editMessageReplyMarkup', 'sendMessage']);
   assertEquals([calls[1][1].text, calls[1][1].disable_notification, calls[1][1].reply_parameters], ['✅ Marked OK by George · Ana', true, { message_id: 41, allow_sending_without_reply: true }]);
});

Deno.test('a post that asks is kept with who, what and its links; one that was held back is not', async () => {
   const svc = db([]);
   const about = { kind: 'call_soon' as const, ref: 'u1', user: 'u1', name: '@ana', extra: { starts: 's' } };
   const keyboard = [[LINK, { text: 'Cancel', callback_data: 'x' }]];
   await sendAsking(svc, about, '-1', 'text', { inlineKeyboard: keyboard }, () => Promise.resolve({ message_id: 7 }));
   assertEquals(svc.rows, [{ kind: 'call_soon', ref_id: 'u1', channel: 'telegram', chat_id: '-1', message_id: '7', original_text: 'text', original_payload: { starts: 's', name: 'ana', links: [[LINK]], keyboard }, asks: true, user_id: 'u1' }]);
   await sendAsking(svc, about, '-1', 'text', {}, () => Promise.resolve({ message_id: 0, held: true }));
   assertEquals(svc.rows.length, 1);
   assertEquals(askingExtra({}, null), { links: [] });
   // Edited and open again.
   Object.assign(svc.rows[0], { close_line: 'x', closed_at: 'x' });
   await rekeepPosted(svc, 'call_soon', 'u1', { chat: '-1', message: 7, text: '', extra: {} }, 'new', {}, true);
   assertEquals([svc.rows[0].original_text, svc.rows[0].close_line, svc.rows[0].closed_at], ['new', null, null]);
});

Deno.test('a post of the database can say what it is about', async () => {
   assertEquals(readAbout({ kind: 'requests_wait', ref: 'all', user: null, loans: ['l1'] }), { kind: 'requests_wait', ref: 'all', user: null, name: null, extra: { loans: ['l1'] } });
   for (const bad of [null, [], {}, { kind: 'x' }, 'x']) assertEquals(readAbout(bad), null);
   assertEquals(readDatabasePost({ chat_id: '-12345', text: 'x' }), { chatId: '-12345', text: 'x' });
   const seen: unknown[] = [];
   await postForDatabase({ chat_id: '-12345', text: 'x', about: { kind: 'k', ref: 'r' } }, 'key', (p) => (seen.push(p.about?.ref), Promise.resolve()));
   assertEquals(seen, ['r']);
});

Deno.test('more days after overdue: the loan card says the new day', () => {
   const event = { id: 1, kind: 'loan', ref_id: 'l1', user_id: null, from_state: 'overdue', to_state: 'extended', actor: 'system', meta: { due_date: '2027-01-19T00:00:00Z', lender: '@ben' } };
   assertEquals([stateEventStamp(event)?.header, stateEventStamp(event)?.final], ['✅ FUNDED by @ben · due Jan 19 now', false]);
   assertEquals(stateEventStamp({ ...event, meta: null })?.header, '✅ FUNDED · they got more days');
});

Deno.test('open too long, or opened again: all the text and every button stay', () => {
   const decide = [[{ text: '✅ Approve', callback_data: 'pi:a:x' }], [LINK]];
   const old = post({ state: 'old', close_line: '⌛ Open for 7 days, see Admin → Stuck people', original_payload: { links: [[LINK]], keyboard: decide } });
   assertEquals(closedText(old), "⌛ Open for 7 days, see Admin → Stuck people\n👀 Ana's papers need a look.\nPapers: a bill\n\nmore");
   assertEquals(closedButtons(old), decide);
   const again = { ...old, state: 'again', close_line: '↩️ Open again · Ana' };
   assertEquals([closedText(again).split('\n').slice(0, 2), closedButtons(again)], [['↩️ Open again · Ana', "👀 Ana's papers need a look."], decide]);
   // A real outcome afterwards: the saved text is the original one, so no old line of ours stays.
   assertEquals([closedText({ ...old, state: 'over', close_line: '✅ Approved · Ana' }), closedButtons({ ...old, state: 'over' })], ['✅ Approved · Ana\nPapers: a bill\n\nmore', [[LINK]]]);
   // Facebook cards from before their buttons were kept.
   const facebook = (text: string) => closedButtons(post({ kind: 'messenger', ref_id: ID(5), state: 'old', original_text: text }));
   assertEquals(facebook('📵 Facebook not confirmed — Ana'), [[{ text: '✅ Mark Facebook verified', callback_data: `mv:${ID(5)}` }], [LINK], [{ text: '🧪 Test account?', callback_data: `ta:q:${ID(5)}` }]]);
   assertEquals((facebook('🤔 Is this them? Ana')[0][0] as { text: string }).text, "✅ Yes, it's them");
});

Deno.test('one edit a second; Telegram says wait: we wait and try once more; too long = the next call', async () => {
   const go = async (wanted: number, step = 0) => {
      const rows = [post(), post({ id: ID(2), message_id: '42' })] as unknown as Row[];
      const waits: number[] = [];
      let first = true;
      let clock = 0;
      calls.length = 0;
      const result = await closePosts(db(rows), [ID(1), ID(2)], {
         api: api(() => (first ? ((first = false), `Too Many Requests: retry after ${wanted}`) : null)),
         wait: (ms) => (waits.push(ms), Promise.resolve()),
         now: () => (clock += step)
      });
      return { ok: result.ok, closed: result.closed, waits, calls: calls.length };
   };
   assertEquals(await go(5), { ok: true, closed: 2, waits: [5500, 1000], calls: 3 });
   assertEquals(await go(31), { ok: false, closed: 1, waits: [1000], calls: 2 });
   // A run that takes too long stops, and says so.
   const slow = await go(5, 50_000);
   assertEquals([slow.ok, slow.closed], [false, 1]);
});
