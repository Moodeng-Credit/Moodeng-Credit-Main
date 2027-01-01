// The automatic yes of a good paper comes back when our own look had no answer the first time. Everyone here is made up; no AI, no network.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { afterLateBets, settleBets } from './lateBetsOnPaper.ts';
import { type Flag, yesRule } from './incomeDocs.ts';
import { readLatePaper } from './latePaperPhotos.ts';
import { startLateLooks } from './lateLooks.ts';
import { memoryDb } from './paperTryDb.ts';
import { asksMore, opinionIn, yesAgain, yesWaiting } from './yesAgain.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
Deno.env.set('TELEGRAM_API_TOKEN', 't');
const U = '00000000-0000-4000-8000-000000000001';
const D = '00000000-0000-4000-8000-0000000000d1';
const NOON = Date.parse('2026-12-31T04:00:00Z');
const NIGHT = Date.parse('2026-12-31T17:00:00Z');
const at = (h: number, from = NOON) => new Date(from - h * 3_600_000).toISOString();
const BETS: Flag = { code: 'gambling_not_checked', severity: 'orange', detail: 'The photos couldn’t be checked.' };
const row = (more: Any = {}): Any => ({
   id: D, user_id: U, status: 'done', decision: null, verdict: 'looks_good', doc_type: 'payslip', created_at: at(3), analyzed_at: at(2), flags: [], score: 80, ai_note: 'LEAN LEND (lend, maybe): fine', doc_checks: { hold: [] },
   extracted: { readable: true, doc_type: 'payslip', transactions: [], fields: [] }, requested_amount: 20, requested_repay: 22, memo: '',
   checks: [{ key: 'readable', label: 'Readable', status: 'pass', notes: [], held_yes: { at: at(2), amount: 20 } }, { key: 'gambling', label: 'No gambling', status: 'pass', notes: [] }], questions: null, answers: [], ...more
});
const db = (r: Any, more: Any = {}) =>
   memoryDb({
      income_documents: [r], users: [{ id: U, display_name: 'Sample Person', loan_access_status: 'approved', account_status: 'active' }], loans: [], document_scans: [],
      telegram_bot_settings: [{ key: 'income_doc_tiers', value: JSON.stringify([{ min: 1, months: 0, autoApprove: true }]) }, { key: 'paper_checks', value: 'on' }], ...more
   }, {});
const ask = async (r: Any, more: Any = {}, now = NOON) => {
   const m = db(r, more);
   const told: string[] = [];
   const real = globalThis.fetch;
   globalThis.fetch = (() => Promise.resolve(Response.json({ ok: true, result: { message_id: 1 } }))) as typeof fetch;
   try {
      const out = await yesAgain(m.svc, D, { now, tell: ((_s: Any, id: string) => (told.push(id), Promise.resolve({ ok: true }))) as Any });
      const d = m.tables.income_documents[0];
      return { out, told: told.length, decision: d.decision, by: d.decided_by ?? null, held: d.checks.some((c: Any) => c.held_yes), m };
   } finally {
      globalThis.fetch = real;
   }
};
const short = (r: Awaited<ReturnType<typeof ask>>) => [r.decision, r.told, r.held];

Deno.test('nothing else held it: approved by the same rule, told once, and never twice', async () => {
   const r = await ask(row());
   assertEquals([...short(r), r.by], ['approved', 1, false, 'auto ($1 step)']);
   assertEquals((await yesAgain(r.m.svc, D, { now: NOON })).yes, false);
   const lean = await ask(row(), { telegram_bot_settings: [] });
   assertEquals([lean.decision, lean.by], ['approved', 'auto (AI lean lend)']);
   assertEquals((await ask(row({ ai_note: 'MAYBE (maybe, maybe, with their answers): unsure' }), { telegram_bot_settings: [] })).decision, null);
});

Deno.test('the request: the same, less, sent or not = yes; more money than it was judged for = a person', async () => {
   const loan = (amount: number) => ({ loans: [{ id: 'l', borrower_user_id: U, repayment_status: 'Unpaid', loan_status: 'Requested', loan_amount: amount, total_repayment_amount: amount + 2, created_at: at(1), funded_at: null, on_hold_reason: null }] });
   assertEquals(short(await ask(row(), loan(20))), ['approved', 1, false]);
   assertEquals(short(await ask(row(), loan(60))), [null, 0, false], 'and it is not asked again');
   assertEquals([asksMore(20, 20), asksMore(15, 20), asksMore(null, 20), asksMore(null, null), asksMore(20, null)], [false, false, false, false, true]);
});

Deno.test('a person decided, a find, a closed account, a held paper: nothing', async () => {
   assertEquals(short(await ask(row({ decision: 'declined' }))), ['declined', 0, true]);
   assertEquals(short(await ask(row({ flags: [{ code: 'sample_paper', severity: 'red', detail: 'x' }] }))), [null, 0, false]);
   assertEquals(short(await ask(row(), { users: [{ id: U, loan_access_status: 'rejected' }] })), [null, 0, false]);
   assertEquals(short(await ask(row({ doc_checks: { hold: ['old'] } }))), [null, 0, false]);
   assertEquals(short(await ask(row({ checks: [{ key: 'readable', label: '', status: 'pass', notes: [] }] }))), [null, 0, false], 'it would not have approved itself then either');
});

Deno.test('it waits, and the sweep asks again: night, another look open, another paper being read', async () => {
   assertEquals(short(await ask(row(), {}, NIGHT)), [null, 0, true]);
   assertEquals(short(await ask(row({ flags: [BETS] }))), [null, 0, true]);
   const reading = db(row());
   reading.tables.income_documents.push({ ...row({ checks: [] }), id: 'other', status: 'processing', created_at: new Date().toISOString() });
   assertEquals([(await yesAgain(reading.svc, D, { now: NOON })).why, reading.tables.income_documents[0].decision], ['another paper is being read', null]);
   assertEquals([await yesWaiting(db(row()).svc, NOON), await yesWaiting(db(row()).svc, NIGHT), await yesWaiting(db(row({ flags: [BETS] })).svc, NOON)], [[{ id: D, tries: 0 }], [], []]);
   const started: string[] = [];
   await startLateLooks(db(row()).svc, { now: NOON }, (id) => void started.push(id), () => Promise.resolve(true));
   assertEquals(started, [D]);
});

Deno.test('the late betting look: all read and nothing found = the mark goes and the yes comes back; a find stays for a person', async () => {
   const open = row({ verdict: 'needs_review', flags: [BETS], memo: `one\n🟠 ${BETS.detail}`, checks: [row().checks[0], { key: 'gambling', label: 'No gambling', status: 'warn', notes: [BETS.detail], photos: 'not_checked' }] });
   const clean = afterLateBets(open, [])!;
   assertEquals([clean.flags, clean.verdict, clean.memo, (clean.checks[1] as Any).status, (clean.checks[1] as Any).photos], [[], 'looks_good', 'one', 'pass', 'checked']);
   const found = afterLateBets(open, ['BingoPlus'])!;
   assertEquals([found.flags.map((f) => f.code), found.flags[0].detail.includes('BingoPlus'), found.checks[1].notes[0].includes('BingoPlus')], [['gambling_not_checked'], true, true]);
   assertEquals([afterLateBets({ ...open, decision: 'approved' }, []), afterLateBets(row(), [])], [null, null]);
   const real = globalThis.fetch;
   globalThis.fetch = (() => Promise.resolve(Response.json({ ok: true, result: { message_id: 1 } }))) as typeof fetch;
   try {
      const m = db({ ...open, created_at: new Date().toISOString() });
      await settleBets(m.svc, D, []);
      const d = m.tables.income_documents[0];
      assertEquals(d.flags, []);
      // By day it is approved at once, at night it waits for the morning.
      assert(d.decision === 'approved' || d.checks.some((c: Any) => c.held_yes));
      const f = db({ ...open });
      await settleBets(f.svc, D, ['BingoPlus']);
      assertEquals([f.tables.income_documents[0].decision, f.tables.income_documents[0].flags.length], [null, 1]);
   } finally {
      globalThis.fetch = real;
   }
});

Deno.test('a late read of the photos hands its result to the paper only when nothing is left, or something was found', async () => {
   const run = async (mark: Any, paper = 'income') => {
      let photos: Any[] = [{ path: `${U}/1.png`, mime: 'image/png' }];
      const settled: string[][] = [];
      const load = () => {
         const open = photos.filter((f) => !f.gambling?.ok).length;
         return Promise.resolve({ paper, paper_id: D, user_id: U, kind: 'gcash_history', sent_at: at(3), folder: U, photos, open, clean: !open, known: [], found: null, skip: null, waiting: false, tries: 0, tried_at: null, told: false, told_names: [] } as Any);
      };
      await readLatePaper({
         now: () => NOON, names: () => Promise.resolve([]), aiUp: () => Promise.resolve(true), post: () => Promise.resolve(true), again: () => undefined, load, claim: () => Promise.resolve('s'), done: () => Promise.resolve(),
         save: (_p: Any, m: Any) => ((photos = photos.map((f) => ({ ...f, ...(m[f.path] ? { gambling: m[f.path] } : {}) }))), Promise.resolve(1)), told: () => Promise.resolve(true), bet: () => Promise.resolve(),
         download: () => Promise.resolve({ mime: 'image/png', bytes: new Uint8Array([1]) }), read: () => Promise.resolve({ files: 1, ok: true, lines: 5, listed: [], ai: [], error: null, ...mark }),
         settle: (_p: Any, finds: string[]) => (settled.push(finds), Promise.resolve())
      } as Any, D);
      return settled;
   };
   assertEquals([await run({}), await run({ ok: false, lines: 0, error: 'busy' }), await run({ listed: [{ name: 'BingoPlus', count: 1 }] }), await run({}, 'link')], [[[]], [], [['BingoPlus']], []]);
});

Deno.test('the rule and the saved opinion', () => {
   const base = { flags: [] as Flag[], docType: 'payslip' as const, step: null, aiRule: { maxUsd: 60, minScore: 80 }, leanSwitch: 'off', direction: 'LEND' as const, votes: ['lend', 'lend'], score: 85, askedAmount: 40 };
   assertEquals(yesRule(base), { how: 'strict', by: 'auto (AI lend x2, score 85)' });
   assertEquals([yesRule({ ...base, askedAmount: 80 }), yesRule({ ...base, score: null }), yesRule({ ...base, flags: [{ code: 'name_unsure', severity: 'orange', detail: '' }] })], [null, null, null]);
   assertEquals(opinionIn('LEAN LEND (lend, maybe, with their answers): x'), { direction: 'LEAN LEND', votes: ['lend', 'maybe'] });
   assertEquals(opinionIn(null), { direction: null, votes: null });
});
