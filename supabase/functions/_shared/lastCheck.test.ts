import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { recheckChatDates, withoutChatDate } from './incomeDocs.ts';
import { bothLooks, lookAtWords, parseWordsLook, runLastCheck, teamText, type Verdict, wordsInput } from './lastCheck.ts';
import { lastRoundUsed, nextRound } from './proofQuestions.ts';
import { askOnceMore, onceMoreMessage } from './proofRequests.ts';

// Made-up borrower; no real data.
const LOAN = '11111111-2222-3333-4444-555555555555';
const ITEMS = [{ id: 'papers_bill', kind: 'proof', label: 'Your electric bill' }, { id: 'q1', kind: 'question', label: 'Who lives with you?' }];
const LINK = {
   id: 'link', items: ITEMS, answers: { q1: { text: 'my sister' } }, files: [{ item: 'papers_bill' }], ai_ask: null,
   ai_read: { worry: 'some', lines: ['The bill is in another name', 'There is a loan from an app'], checks: [{ tone: 'good', text: 'Pay landed' }] }
} as unknown as Parameters<typeof wordsInput>[0];
const fine = { asked: [{ id: 'papers_bill', is: 'ok' }, { id: 'q1', is: 'ok' }], remarks: [{ n: 1, is: 'fine' }, { n: 2, is: 'note' }] };

Deno.test('a look at the words: every remark and every question must have an answer we know', () => {
   const lines = ['a', 'b'];
   assertEquals(parseWordsLook(fine, ITEMS, lines), { team: [], them: [], notes: ['b'] });
   assertEquals(parseWordsLook({ ...fine, remarks: [{ n: 1, is: 'fine' }] }, ITEMS, lines), null);
   assertEquals(parseWordsLook({ ...fine, remarks: [{ n: 1, is: 'fine' }, { n: 2, is: 'probably fine' }] }, ITEMS, lines), null);
   assertEquals(parseWordsLook({ ...fine, asked: [] }, ITEMS, lines), null);
   assertEquals(parseWordsLook('ok', ITEMS, lines), null);
   assertEquals(parseWordsLook({ asked: [{ id: 'papers_bill', is: 'no', why: 'no file' }, { id: 'q1', is: 'ok' }], remarks: [{ n: 1, is: 'team' }, { n: 2, is: 'them' }] }, ITEMS, lines), {
      team: ['a'], them: ['Your electric bill: no file', 'b'], notes: []
   });
});

Deno.test('two looks: one that stops it is enough', () => {
   assertEquals(bothLooks({ team: [], them: ['x'], notes: ['y'] }, { team: ['x'], them: [], notes: ['y', 'x'] }), { team: ['x'], them: [], notes: ['y'] });
});

Deno.test('what the look is given: files, their words, and the older question', () => {
   const { asked, remarks, content } = wordsInput(LINK, { asked: '1 question not answered' });
   assertEquals(asked.length, 2);
   assertEquals(remarks[2], '1 question not answered (about an older paper)');
   assertEquals(content.asked, [
      { id: 'papers_bill', what: 'Your electric bill', files: 1, they_wrote: null, cant_send: false },
      { id: 'q1', what: 'Who lives with you?', files: 0, they_wrote: 'my sister', cant_send: false }
   ]);
});

Deno.test('a look that fails or is broken is no look', async () => {
   assertEquals(await lookAtWords(LINK, {}, () => Promise.reject(new Error('down'))), null);
   assertEquals(await lookAtWords(LINK, {}, () => Promise.resolve({})), null);
   assertEquals(await lookAtWords(LINK, {}, () => Promise.resolve(fine)), { team: [], them: [], notes: ['There is a loan from an app'] });
});

/** A stand-in database: `rule` = what public.last_check says, one after the other (the last one stays). */
const fake = (rule: Verdict[], opts: { on?: string; clear?: Record<string, unknown>; fresh?: boolean } = {}) => {
   const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
   const rows: Record<string, unknown> = {
      telegram_bot_settings: [{ key: 'last_check', value: opts.on ?? 'on' }, { key: 'kyc_alert_chat_id', value: 'chat' }],
      proof_requests: LINK, users: { username: 'sample', display_name: 'Sample One' }, loans: { loan_amount: 10 }
   };
   const svc = {
      rpc: (fn: string, args: Record<string, unknown>) => {
         calls.push({ fn, args });
         if (fn === 'last_check') return Promise.resolve({ data: rule.length > 1 ? rule.shift() : rule[0], error: null });
         if (fn === 'last_check_clear') return Promise.resolve({ data: opts.clear ?? { state: 'clean', cleared: true, hold: null }, error: null });
         return Promise.resolve({ data: opts.fresh ?? true, error: null });
      },
      from: (t: string) => {
         const q = { select: () => q, in: () => Promise.resolve({ data: rows[t] }), eq: () => q, maybeSingle: () => Promise.resolve({ data: rows[t] }), insert: (v: Record<string, unknown>) => (kept.push(v), Promise.resolve({ error: null })) };
         return q;
      }
   };
   const kept: Array<Record<string, unknown>> = [];
   const told: string[] = [];
   const asked: string[][] = [];
   const deps = {
      look: () => Promise.resolve({ team: [], them: [], notes: ['There is a loan from an app'] }) as ReturnType<typeof lookAtWords>,
      dates: () => Promise.resolve(0),
      warnings: () => Promise.resolve([] as string[]),
      askMore: (_s: unknown, _id: string, open: string[]) => (asked.push(open), Promise.resolve(true)),
      tell: (_c: string, text: string) => (told.push(text), Promise.resolve({ message_id: 5 }))
   };
   const names = () => calls.map((c) => c.fn);
   return { svc: svc as never, calls, names, told, asked, deps, kept };
};
const clean: Verdict = { state: 'clean', link: 'link', mark: 'm', user: 'u' };

Deno.test('all clean: the link is closed on the send that was looked at, and nobody is written to', async () => {
   const f = fake([clean]);
   const r = await runLastCheck(f.svc, LOAN, {}, f.deps);
   assertEquals([r.cleared, r.hold], [true, null]);
   assertEquals(f.calls.find((c) => c.fn === 'last_check_clear')?.args, { p_loan: LOAN, p_mark: 'm', p_note: 'There is a loan from an app' });
   assertEquals([f.told, f.asked], [[], []]);
});

Deno.test('switched off, or nothing waits: nothing happens', async () => {
   const off = fake([clean], { on: 'off' });
   assertEquals((await runLastCheck(off.svc, LOAN, {}, off.deps)).off, true);
   assertEquals(off.names(), []);
   const none = fake([{ state: 'none', why: 'x' }]);
   await runLastCheck(none.svc, LOAN, {}, none.deps);
   assertEquals(none.names(), ['last_check']);
});

Deno.test('our own mistake goes first, then the check for warnings, then it is clean', async () => {
   const f = fake([{ ...clean, state: 'us', key: 'warning', why: 'a payslip' }, { ...clean, state: 'wait', needs_check: 'p' }, clean]);
   const r = await runLastCheck(f.svc, LOAN, {}, { ...f.deps, dates: () => Promise.resolve(1) });
   assertEquals(r.cleared, true);
   assertEquals(r.did, ['payslip mark was our mistake', 'warnings checked: 0']);
});

Deno.test('the check for warnings did not run: it waits, and nobody is told', async () => {
   const f = fake([{ ...clean, state: 'wait', needs_check: 'p' }]);
   const r = await runLastCheck(f.svc, LOAN, {}, { ...f.deps, warnings: () => Promise.resolve(null) });
   assertEquals([r.state, f.told.length, f.names().includes('last_check_clear')], ['wait', 0, false]);
});

Deno.test('something a person decides: told once, with exactly what is open', async () => {
   const us: Verdict = { ...clean, state: 'us', key: 'papers_payslips', why: 'payslips: they can’t send it' };
   const f = fake([us]);
   await runLastCheck(f.svc, LOAN, {}, f.deps);
   assertEquals(f.told, [teamText('Sample One', 10, 'payslips: they can’t send it')]);
   assertStringIncludes(f.told[0], '$10 and waits for you');
   assertEquals(f.kept.map((k) => [k.kind, k.ref_id, k.message_id, k.user_id, k.asks, (k.original_payload as { link?: string }).link]), [['request_open', LOAN, '5', 'u', true, 'link']]);
   const again = fake([us], { fresh: false });
   await runLastCheck(again.svc, LOAN, {}, again.deps);
   assertEquals(again.told, []);
   const bet = fake([{ ...us, key: 'betting_answer' }]);
   await runLastCheck(bet.svc, LOAN, {}, bet.deps);
   assertEquals(bet.calls.at(-1)?.args.p_tell, false);
});

Deno.test('the words can only stop it: a person, or one more question', async () => {
   const team = fake([clean]);
   const r = await runLastCheck(team.svc, LOAN, {}, { ...team.deps, look: () => Promise.resolve({ team: ['another name on the payslip'], them: ['a gap'], notes: [] }) });
   assertEquals([r.state, r.key, team.asked.length, team.names().includes('last_check_clear')], ['us', 'words', 0, false]);
   assertStringIncludes(team.told[0], 'another name on the payslip');
   const them = { ...fake([clean]) };
   const look = () => Promise.resolve({ team: [], them: ['a gap'], notes: [] });
   assertEquals((await runLastCheck(them.svc, LOAN, {}, { ...them.deps, look })).state, 'theirs');
   assertEquals([them.asked, them.told], [[['a gap']], []]);
   const used = fake([clean]);
   assertEquals((await runLastCheck(used.svc, LOAN, {}, { ...used.deps, look, askMore: () => Promise.resolve(false) })).state, 'us');
   assertEquals(used.told.length, 1);
   const down = fake([clean]);
   assertEquals((await runLastCheck(down.svc, LOAN, {}, { ...down.deps, look: () => Promise.resolve(null) })).state, 'wait');
   assertEquals([down.names().includes('last_check_clear'), down.told.length], [false, 0]);
});

Deno.test('dry: it looks, and changes nothing', async () => {
   const f = fake([clean]);
   const r = await runLastCheck(f.svc, LOAN, { dry: true }, f.deps);
   assertEquals([r.dry, r.state], [true, 'clean']);
   assertEquals(f.names(), ['last_check']);
});

Deno.test('one extra round of questions per link, also after they answered it', () => {
   const q = [{ id: 'ai1', q: 'Which bank?' }] as never;
   const first = nextRound(null, 1, q, '2026-12-27T10:00:00Z');
   assertEquals(lastRoundUsed(first), false);
   const last = { ...first, last: true, done_at: '2026-12-27T11:00:00Z' };
   assertEquals(lastRoundUsed(last), true);
   assertEquals(lastRoundUsed(nextRound(last, 2, q, '2026-12-27T12:00:00Z')), true);
});

const RED = { code: 'payslip_sent_before_period_end', severity: 'red', detail: 'Sent 7 days BEFORE' };
const DOC = {
   id: 'd', user_id: LOAN, flags: [RED, { code: 'other', severity: 'info', detail: 'x' }], checks: [{ key: 'authentic', status: 'fail', notes: ['Sent 7 days BEFORE'] }, { key: 'name', status: 'pass', notes: [] }],
   answers: [{ id: 'p2', q: '', a: `photo:${LOAN}/answers/a.jpg` }], extracted: { period_end: '2026-12-05' }
};

Deno.test('the payslip mark: goes with its line in the checks; another reason stays', () => {
   const r = withoutChatDate(DOC as never);
   assertEquals(r.flags.map((f) => f.code), ['other']);
   assertEquals(r.checks[0], { key: 'authentic', status: 'pass', notes: [] } as never);
   const two = withoutChatDate({ ...DOC, checks: [{ key: 'authentic', status: 'fail', notes: ['Sent 7 days BEFORE', 'edited in an app'] }] } as never);
   assertEquals(two.checks[0], { key: 'authentic', status: 'fail', notes: ['edited in an app'] } as never);
});

Deno.test('the payslip mark: looked at again once, and only another payslip in the chat takes it off', async () => {
   const run = async (doc: unknown, read: unknown, dry = false) => {
      const saved: Array<{ flags: Array<{ code: string; again?: boolean }> }> = [];
      let reads = 0;
      const q: Record<string, unknown> = { select: () => q, eq: () => q, contains: () => q, order: () => q, limit: () => Promise.resolve({ data: [doc] }) };
      const svc = { from: () => ({ ...q, update: (p: never) => (saved.push(p), { eq: () => Promise.resolve({ error: null }) }) }) };
      const gone = await recheckChatDates(svc as never, LOAN, { dry, read: (() => (reads++, Promise.resolve(read))) as never });
      return { gone, reads, saved };
   };
   const other = { sent_date: '2026-11-28', shows_payslip: true, shown_end: '2026-11-20', notes: '' };
   const r = await run(DOC, other);
   assertEquals([r.gone, r.saved[0].flags.map((f) => f.code)], [1, ['other']]);
   assertEquals((await run(DOC, other, true)).saved, []);
   const same = await run(DOC, { ...other, shown_end: '2026-12-05' });
   assertEquals([same.gone, same.saved[0].flags[0].again], [0, true]);
   assertEquals((await run({ ...DOC, flags: [{ ...RED, again: true }] }, other)).reads, 0);
   const unread = await run(DOC, null);
   assert(unread.gone === 0 && unread.saved.length === 0);
});

// The real shape of 2026-12-29: two payslips, an email about the first one, and an orange mark that has nothing to do with it.
Deno.test('the payslip mark: goes when the date fits another payslip they sent, also after the old look, and the check says what is left', async () => {
   const LOOK = { code: 'visual_anomaly', severity: 'orange', detail: 'One row is lighter' };
   const two = (mark: unknown) => ({
      ...DOC, flags: [LOOK, mark], checks: [{ key: 'authentic', status: 'fail', notes: [LOOK.detail, RED.detail] }],
      extracted: { period_end: '2026-12-05', slips: [{ period_end: '2026-12-05' }, { period_end: '2026-11-20' }] }
   });
   const run = async (doc: unknown, sent_date: string) => {
      const saved: Array<{ flags: Array<{ code: string; again?: unknown }>; checks?: unknown }> = [];
      let reads = 0;
      const q: Record<string, unknown> = { select: () => q, eq: () => q, contains: () => q, order: () => q, limit: () => Promise.resolve({ data: [doc] }) };
      const svc = { from: () => ({ ...q, update: (p: never) => (saved.push(p), { eq: () => Promise.resolve({ error: null }) }) }) };
      const read = { sent_date, shows_payslip: false, shown_end: null, payout_date: '2026-11-30', notes: '' };
      const gone = await recheckChatDates(svc as never, LOAN, { read: (() => (reads++, Promise.resolve(read))) as never });
      return { gone, reads, saved };
   };
   for (const mark of [RED, { ...RED, again: true }]) {
      const r = await run(two(mark), '2026-11-30');
      assertEquals([r.gone, r.saved[0].flags], [1, [LOOK] as never]);
      assertEquals(r.saved[0].checks, [{ key: 'authentic', status: 'warn', notes: [LOOK.detail] }]);
   }
   // Too early for both: it stays, and is not looked at a second time.
   const early = await run(two(RED), '2026-11-10');
   assertEquals([early.gone, early.saved[0].flags.length], [0, 2]);
   const stamped = early.saved[0].flags.find((f) => f.code === RED.code);
   assertEquals((await run(two(stamped), '2026-11-30')).reads, 0);
});

Deno.test('one more question: saved on the round we looked at, and told once', async () => {
   const run = async (row: Record<string, unknown>, saved = [{ id: 'link' }]) => {
      const told: number[] = [];
      const filters: unknown[] = [];
      const upd = { eq: (...a: unknown[]) => (filters.push(a), upd), is: (...a: unknown[]) => (filters.push(a), upd), select: () => Promise.resolve({ data: saved, error: null }) };
      const patches: Array<{ ai_ask: { last?: boolean } }> = [];
      const q = { select: () => q, eq: () => q, maybeSingle: () => Promise.resolve({ data: { items: ITEMS, answers: {}, files: [], status: 'submitted', submit_count: 1, ai_ask: null, ...row } }), update: (p: never) => (patches.push(p), upd) };
      const ok = await askOnceMore({ from: () => q } as never, 'link', ['a gap'], () => Promise.resolve([{ id: 'ai1', q: 'Which bank?' }] as never), (_s, _i, n) => (told.push(n), Promise.resolve()));
      return { ok, told, patches, filters };
   };
   const first = await run({});
   assertEquals([first.ok, first.told, first.patches[0].ai_ask.last, first.filters.at(-1)], [true, [1], true, ['ai_ask', null]]);
   const answered = { for: 1, at: 'T1', list: [{ id: 'ai1', q: 'x' }], answers: [], done_at: 'T2' };
   assertEquals((await run({ ai_ask: answered })).filters.at(-1), ['ai_ask->>at', 'T1']);
   const no = { ok: false, told: [] };
   const short = (r: Awaited<ReturnType<typeof run>>) => ({ ok: r.ok, told: r.told });
   assertEquals(short(await run({ ai_ask: { ...answered, last: true } })), no);
   assertEquals(short(await run({ ai_ask: { ...answered, done_at: undefined } })), no);
   assertEquals(short(await run({ status: 'reviewed' })), no);
   assertEquals(short(await run({}, [])), no);
   for (const n of [1, 3]) assert(!/bet|gambl|casino/i.test(JSON.stringify(onceMoreMessage(n))));
});
