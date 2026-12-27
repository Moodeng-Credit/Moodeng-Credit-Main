import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { approveCleanForLoan, cleanForLoan, loanChoiceRows, loanConfirmRows, loanOfferText, postLoanOffer } from './cleanLoan.ts';
import { fakeSvc } from './fakeSvc.test-helper.ts';
import { AI_CHECK_FAILED, heldDue } from './heldAsk.ts';
import { withoutTheCall } from './loanAccess.ts';
import { runLoanOffer, startLoanOffers } from './loanOffer.ts';
import { autoGoodForTests, warningsForLoan } from './preScreeningAsk.ts';
import { handlePreScreeningCallback, parsePreScreeningCallback } from './preScreeningDecision.ts';

// Made-up people.
const ID = '6f1c2b0e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const CLEAN = { clean: true };
const ODD = { clean: false, why: 'Bills: nothing left after rent, bills and debts' };
type Ps = Record<string, unknown>;
const ps = (more: Ps = {}): Ps => ({
   id: ID,
   name: 'Test Person',
   user_id: 'u1',
   team_decision: null,
   team_card: { chat: -1, msg: 9 },
   loan_offer_at: null,
   loan_no_call_at: null,
   intake_flow: false,
   intake_result: null,
   ...more
});
const db = (look: unknown, more: Ps = {}, user: Ps = {}) =>
   fakeSvc(
      {
         pre_screenings: [ps(more)],
         users: [{ id: 'u1', loan_access_status: 'none', ...user }],
         telegram_bot_settings: [],
         admin_message_refs: [],
         loans: []
      },
      { clean_for_loan: look }
   );
const rowOf = (svc: ReturnType<typeof db>) => svc.rows.pre_screenings[0] as Ps;
const fine = { linked: () => Promise.resolve(null) };

/** Telegram, written down instead of sent. down = nothing gets through. */
const telegram = async <T>(run: () => Promise<T>, down = false): Promise<{ out: T; sent: Array<{ method: string; body: Ps }> }> => {
   const sent: Array<{ method: string; body: Ps }> = [];
   const real = globalThis.fetch;
   const old = Deno.env.get('TELEGRAM_API_URL');
   Deno.env.set('TELEGRAM_API_URL', 'http://127.0.0.1:9/telegram');
   globalThis.fetch = ((url: string | URL, init?: RequestInit) => {
      sent.push({ method: String(url).split('/').pop() ?? '', body: JSON.parse(String(init?.body ?? '{}')) });
      return down
         ? Promise.reject(new Error('offline'))
         : Promise.resolve(new Response(JSON.stringify({ ok: true, result: { message_id: 10 } })));
   }) as typeof fetch;
   try {
      return { out: await run(), sent };
   } finally {
      globalThis.fetch = real;
      if (old == null) Deno.env.delete('TELEGRAM_API_URL');
      else Deno.env.set('TELEGRAM_API_URL', old);
   }
};

Deno.test('all clean is only ever a plain yes from the database', async () => {
   const ask = (data: unknown, error: unknown = null) => cleanForLoan({ rpc: () => Promise.resolve({ data, error }) } as never, 'u1');
   assertEquals((await ask(CLEAN)).clean, true);
   assertEquals(await ask({ clean: false, why: 'x', needs_check: true }), { clean: false, why: 'x', needsCheck: true });
   for (const odd of [null, {}, { clean: 'yes' }, []]) assertEquals((await ask(odd)).clean, false);
   assertEquals((await ask(CLEAN, { message: 'down' })).clean, false);
   assertEquals((await cleanForLoan({ rpc: () => Promise.reject(new Error('down')) } as never, 'u1')).clean, false);
   assertEquals((await cleanForLoan({ rpc: () => Promise.resolve({ data: CLEAN, error: null }) } as never, null)).clean, false);
});

Deno.test('the buttons: never a plain "Approve", and every tap is one the card understands', () => {
   const rows = [...loanChoiceRows(ID, true), ...loanChoiceRows(ID, false), ...loanConfirmRows(ID)].flat();
   for (const b of rows) {
      const data = (b as { callback_data: string }).callback_data;
      if (!parsePreScreeningCallback(data) || data.length > 64) throw new Error(data);
      if (/approve/i.test(b.text) && !/for (loan|call)/.test(b.text)) throw new Error(b.text);
   }
   // With a yes for a call already, a second yes for a call makes no sense.
   assertEquals(
      loanChoiceRows(ID, false)
         .flat()
         .map((b) => b.text),
      ['🔓 Approve for loan']
   );
   assertEquals(loanOfferText('Test Person', false).includes('no time booked'), true);
});

Deno.test('approve for loan: they are let in without "book a call", and it is a yes on the lists too', async () => {
   const svc = db(CLEAN);
   const asked: unknown[] = [];
   const got = await approveCleanForLoan(svc as never, ID, 'Rosa', {
      ...fine,
      approve: (_s, user, by, opts) => (asked.push([user, by, opts]), Promise.resolve({ ok: true, summary: 'Approved' }))
   });
   assertEquals([got.ok, asked], [true, [['u1', 'Rosa', { noCall: true }]]]);
   const r = rowOf(svc);
   assertEquals([r.team_decision, r.team_decided_by, r.loan_no_call_by, Boolean(r.loan_no_call_at)], ['good', 'Rosa', 'Rosa', true]);
   // A second press does nothing.
   const again = await approveCleanForLoan(svc as never, ID, 'Ana', { ...fine, approve: () => Promise.reject(new Error('must not run')) });
   assertEquals([again.ok, rowOf(svc).loan_no_call_by], [false, 'Rosa']);
});

Deno.test('something came up since the button was drawn: nothing is approved and it says why', async () => {
   const never = { approve: () => Promise.reject(new Error('must not run')) };
   const odd = db(ODD);
   const got = await approveCleanForLoan(odd as never, ID, 'Rosa', { ...fine, ...never });
   assertEquals([got.ok, got.summary.includes('nothing left after rent'), odd.writes.length], [false, true, 0]);
   // Linked to a bad account since, or that could not be read.
   const linked = db(CLEAN);
   const no = await approveCleanForLoan(linked as never, ID, 'Rosa', {
      ...never,
      linked: () => Promise.resolve('linked to a bad account: same phone')
   });
   assertEquals([no.ok, no.summary.includes('same phone'), linked.writes.length], [false, true, 0]);
   assertEquals((await approveCleanForLoan(db(CLEAN) as never, 'nope', 'Rosa', never)).ok, false);
});

Deno.test('the real look for linked accounts: a bad one stops it, a good one does not, no answer stops it too', async () => {
   const link = (bad: boolean) => ({ user_id: 'u2-other', username: 'sample.two', bad, why: bad ? 'overdue' : '', via: ['same phone'] });
   const press = async (links: unknown, broken = false) => {
      const svc = db(CLEAN);
      const rpc = svc.rpc.bind(svc) as (name: string, args?: unknown) => unknown;
      const with2 = Object.assign(Object.create(svc), {
         rpc: (name: string, args?: unknown) =>
            name === 'linked_accounts'
               ? Promise.resolve(broken ? { data: null, error: { message: 'down' } } : { data: links, error: null })
               : rpc(name, args)
      });
      let let_in = 0;
      const got = await approveCleanForLoan(with2 as never, ID, 'Rosa', {
         approve: () => (let_in++, Promise.resolve({ ok: true, summary: 'Approved' }))
      });
      return [got.ok, let_in, got.summary.includes('@sample.two'), got.summary.includes('could not check')];
   };
   assertEquals(await press([link(true)]), [false, 0, true, false]);
   assertEquals(await press([], true), [false, 0, false, true]);
   assertEquals(await press([link(false)]), [true, 1, false, false]);
});

Deno.test('an approval that does not go through leaves nothing behind', async () => {
   const refused = db(CLEAN);
   assertEquals(
      (await approveCleanForLoan(refused as never, ID, 'Rosa', { ...fine, approve: () => Promise.resolve({ ok: false, summary: 'no' }) }))
         .summary,
      'no'
   );
   assertEquals([rowOf(refused).team_decision, rowOf(refused).loan_no_call_at], [null, null]);
   // They had a yes for a call before: that stays.
   const broke = db(CLEAN, { team_decision: 'good', team_decided_by: 'Ana' });
   assertEquals(
      (await approveCleanForLoan(broke as never, ID, 'Rosa', { ...fine, approve: () => Promise.reject(new Error('down')) })).ok,
      false
   );
   assertEquals([rowOf(broke).team_decision, rowOf(broke).team_decided_by, rowOf(broke).loan_no_call_at], ['good', 'Ana', null]);
   // It broke after they were let in: that is said, not taken back.
   const late = db(CLEAN);
   const got = await approveCleanForLoan(late as never, ID, 'Rosa', {
      ...fine,
      approve: () => {
         (late.rows.users[0] as Ps).loan_access_status = 'approved';
         return Promise.reject(new Error('down'));
      }
   });
   assertEquals([got.ok, got.summary.includes('Write to them'), Boolean(rowOf(late).loan_no_call_at)], [true, true, true]);
});

Deno.test('the note under the card: once, and again only when it did not get through', async () => {
   const svc = db(CLEAN);
   const post = () => postLoanOffer(svc as never, { id: ID, name: 'Test Person' }, { chat: -1, msg: 9 }, true);
   const down = await telegram(post, true);
   assertEquals([down.out, rowOf(svc).loan_offer_at], [false, null]);
   const first = await telegram(post);
   assertEquals([first.out, first.sent.length], [true, 1]);
   assertEquals(JSON.stringify(first.sent[0].body).includes(`ps:loan:${ID}`), true);
   const second = await telegram(post);
   assertEquals([second.out, second.sent.length], [false, 0]);
});

Deno.test('one person of the 30-minute run: our check first, then the note; a warning means no note', async () => {
   let looks = 0;
   const svc = db(null);
   svc.rpc = () => Promise.resolve({ data: looks++ ? CLEAN : { clean: false, why: 'not run', needs_check: true }, error: null });
   const ok = await telegram(() => runLoanOffer(svc as never, ID, { warnings: () => Promise.resolve([]) }));
   assertEquals([(ok.out as Ps).told, ok.sent.length], [true, 1]);

   looks = 0;
   const bad = db(null);
   bad.rpc = () =>
      Promise.resolve({
         data: looks++ ? { clean: false, why: 'a warning' } : { clean: false, why: 'not run', needs_check: true },
         error: null
      });
   const odd = await telegram(() => runLoanOffer(bad as never, ID, { warnings: () => Promise.resolve(['name mismatch']) }));
   assertEquals([(odd.out as Ps).told, odd.sent.length, rowOf(bad).loan_offer_at], [false, 0, null]);

   // Our AI is down: nothing is saved or said. dry: nothing is even checked.
   const down = db({ clean: false, why: 'not run', needs_check: true });
   const none = await telegram(() => runLoanOffer(down as never, ID, { warnings: () => Promise.resolve(null) }));
   assertEquals([(none.out as Ps).ok, none.sent.length], [false, 0]);
   const dry = await telegram(() =>
      runLoanOffer(down as never, ID, { dry: true, warnings: () => Promise.reject(new Error('must not run')) })
   );
   // The one write is the time of the try that failed, so the next one waits.
   assertEquals(
      [(dry.out as Ps).needsCheck, dry.sent.length, down.writes.map((w) => Object.keys(w.values as Ps).join())],
      [true, 0, ['loan_check_at']]
   );
});

Deno.test('a warning found by the late check is saved for a person, and nothing asks them by itself', async () => {
   const svc = db(null, {
      status: 'graded',
      score: 91,
      graded_at: new Date(Date.now() - 86_400_000).toISOString(),
      followup_answers: [],
      auto_check: null
   });
   const debt = 'borrowing to repay other loans (another app)';
   assertEquals(await warningsForLoan(svc as never, ID, () => Promise.resolve([debt])), [debt]);
   const saved = rowOf(svc) as Ps & { auto_check: Ps };
   assertEquals([saved.auto_check.stage, saved.auto_check.flags], ['loan', [debt]]);
   const later = Date.now() + 5 * 86_400_000;
   assertEquals(heldDue(saved as never, [], later), false);
   // The same warning from the usual check is one it asks about: this test would notice if that changed.
   assertEquals(heldDue({ ...saved, auto_check: { ...saved.auto_check, stage: 'grade' } } as never, [], later), true);
   // Our AI is down: nothing is saved.
   const down = db(null, { auto_check: null });
   assertEquals([await warningsForLoan(down as never, ID, () => Promise.resolve([AI_CHECK_FAILED])), down.writes.length], [null, 0]);
});

Deno.test('the 30-minute run starts a few, and only those that need no AI while ours is down', async () => {
   const due = [
      { id: 'a', name: 'A', needs_check: true },
      { id: 'b', name: 'B', needs_check: false },
      { id: 'c', name: 'C', needs_check: true },
      { id: 'd', name: 'D', needs_check: true }
   ];
   const svc = fakeSvc({}, { clean_for_loan_due: due });
   const run = async (up: boolean, dry = false) => {
      const started: string[] = [];
      const names = await startLoanOffers(svc as never, { dry, aiUp: () => Promise.resolve(up), start: (id) => started.push(id) });
      return [names.join(), started.join()];
   };
   assertEquals(await run(true), ['A,B,C', 'a,b,c']);
   assertEquals(await run(false), ['B', 'b']);
   assertEquals(await run(true, true), ['A,B,C', '']);
   assertEquals(await startLoanOffers(fakeSvc({}) as never), []);
});

Deno.test('the automatic yes leaves someone all clean to a person, and still says yes for a call to the others', async () => {
   const svc = db(CLEAN);
   const got = await telegram(() => autoGoodForTests(svc as never, ps() as never, { chat: -1, msg: 9 }, 'AI', 'line'));
   assertEquals([got.out, rowOf(svc).team_decision, got.sent.length], ['loan', null, 1]);
   const odd = db(ODD);
   await telegram(() => autoGoodForTests(odd as never, ps({ user_id: null }) as never, { chat: -1, msg: 9 }, 'AI', 'line'));
   assertEquals(rowOf(odd).team_decision, 'good');
});

const tap = (svc: unknown, data: string) =>
   telegram(() =>
      handlePreScreeningCallback(
         svc as never,
         {
            id: 'q',
            data,
            from: { id: 1, first_name: 'Rosa' },
            message: { message_id: 9, chat: { id: -1 }, text: 'card', reply_markup: { inline_keyboard: [] } }
         } as never,
         ['-1']
      )
   );

Deno.test('the card: ✅ on someone all clean asks which yes; "loan" asks once more; nothing is decided by either', async () => {
   const svc = db(CLEAN);
   const good = await tap(svc, `ps:good:${ID}`);
   assertEquals(JSON.stringify(good.sent).includes(`ps:call:${ID}`), true);
   const loan = await tap(svc, `ps:loan:${ID}`);
   assertEquals(JSON.stringify(loan.sent).includes(`ps:loan_yes:${ID}`), true);
   const back = await tap(svc, `ps:loan_back:${ID}`);
   assertEquals(JSON.stringify(back.sent).includes(`ps:loan:${ID}`), true);
   assertEquals([svc.writes.length, rowOf(svc).team_decision], [0, null]);
   // Not clean any more: the last tap says why and the usual buttons come back.
   const odd = db(ODD);
   const no = await tap(odd, `ps:loan_yes:${ID}`);
   assertEquals(
      [JSON.stringify(no.sent).includes('nothing left after rent'), JSON.stringify(no.sent).includes(`ps:good:${ID}`), odd.writes.length],
      [true, true, 0]
   );
});

Deno.test('the approved message does not thank them for a call they never had', async () => {
   const src = await Deno.readTextFile(new URL('./loanAccess.ts', import.meta.url));
   const bodies = [...src.matchAll(/body: '(Great meeting you![^']*)'/g)].map((m) => m[1]);
   assertEquals(bodies.length, 2);
   for (const b of bodies) {
      const said = withoutTheCall(b);
      if (/meeting/i.test(said) || !said.endsWith(b.slice('Great meeting you! '.length))) throw new Error(said);
   }
});
