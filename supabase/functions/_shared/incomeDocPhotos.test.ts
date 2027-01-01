// deno test --no-check -A supabase/functions/_shared/incomeDocPhotos.test.ts
// Photos of a money history sent as proof of income, read line by line for betting (2026-12-16): what each answer means
// for the send, and the whole read with a made-up person, a stubbed DeepSeek and a stubbed Gemini.
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import {
   flagsForOpinion,
   GAMBLING_HOLD_FLAGS,
   GAMBLING_MAYBE_FLAG,
   GAMBLING_UNCHECKED_FLAG,
   gamblingHeld,
   isBackupFind,
   keepBackupFinds,
   photoFindings,
   photosLeftUnchecked,
   within,
   withPhotoNotes
} from './incomeDocPhotos.ts';
import type { PhotoCheck } from './statementGambling.ts';
import { brokenPdf } from './statementPdf.test-helper.ts';

for (const [k, v] of Object.entries({ SUPABASE_URL: 'https://stub.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k', TELEGRAM_API_TOKEN: 't', SENDPULSE_API_KEY: 'sp' })) Deno.env.set(k, v);
const { setLineStore } = await import('./claudeLine.ts');
const { analyseIncomeDocument, BLOCKED_LINE, openScreeningCard, paperReadLine, askWhosePaper, gamblingCheck, GAMBLING_FLAG, reviewWithAnswers, scoreParts } = await import('./incomeDocs.ts');
const { GAMBLING_DECIDED_BY } = await import('./incomeDocGambling.ts');
const { incomePost } = await import('./incomePost.ts');

// ── The answer → the flags ───────────────────────────────────────────────────────────────────────────────────
const read = (over: Partial<PhotoCheck> = {}): PhotoCheck => ({ files: 2, ok: true, lines: 30, listed: [], ai: [], error: null, ...over });
const at = { redCode: GAMBLING_FLAG, history: true, rowsFromPhotos: 20 };
const codes = (f: { red: { code: string } | null; hold: Array<{ code: string }> }) => [f.red?.code ?? null, ...f.hold.map((x) => x.code)];

Deno.test('found: a listed name on a photo is the same red flag as one in the rows', () => {
   const f = photoFindings(null, read({ listed: [{ name: 'ArionPlay', count: 11 }] }), at);
   assertEquals(codes(f), [GAMBLING_FLAG]);
   assertEquals(f.red?.severity, 'red');
   assertEquals(f.red?.detail, '🎰 Gambling in the history: 11 lines read on the photos (ArionPlay 11).');
   assertEquals(withPhotoNotes(gamblingCheck(f.red), f), { ...gamblingCheck(f.red), photos: 'checked' });
});

Deno.test('found by both reads: one flag, the same name is not said twice', () => {
   const rows = { code: GAMBLING_FLAG, severity: 'red' as const, detail: '🎰 Gambling in the history: 1 line (ArionPlay 1). PHP 100 out.' };
   assertEquals(photoFindings(rows, read({ listed: [{ name: 'ArionPlay', count: 4 }] }), at).red, rows);
   assertEquals(photoFindings(rows, read({ listed: [{ name: 'BingoPlus', count: 2 }] }), at).red?.detail, `${rows.detail} Also read on the photos: BingoPlus 2.`);
   // The photos failed but the rows have betting: that decides, nothing else to say.
   assertEquals(codes(photoFindings(rows, read({ ok: false, lines: 0 }), at)), [GAMBLING_FLAG]);
});

Deno.test('only the AI calls it betting, or only a general word is printed: for the team, never red', () => {
   for (const check of [read({ ai: ['NewSite'] }), read({ listed: [{ name: 'casino', count: 1 }] })]) {
      const f = photoFindings(null, check, at);
      assertEquals(codes(f), [null, GAMBLING_MAYBE_FLAG]);
      assertEquals(withPhotoNotes(gamblingCheck(null), f).status, 'warn');
   }
});

Deno.test('clean: no flag, and the check passes', () => {
   const f = photoFindings(null, read(), at);
   assertEquals(codes(f), [null]);
   assertEquals(withPhotoNotes(gamblingCheck(null), f), { ...gamblingCheck(null), photos: 'checked' });
   // No photos at all (a PDF export): as before this check.
   const none = photoFindings(null, null, at);
   assertEquals([none.photos, withPhotoNotes(gamblingCheck(null), none)], [null, gamblingCheck(null)]);
});

Deno.test('failed read: said to the team, the check is not a ✅, and no points are taken off', () => {
   // Failed, or it answered with no line at all for photos the other reader found rows on.
   for (const check of [read({ ok: false, lines: 0, error: 'gemini 402' }), read({ lines: 0 })]) {
      const f = photoFindings(null, check, at);
      assertEquals(codes(f), [null, GAMBLING_UNCHECKED_FLAG]);
      const c = withPhotoNotes(gamblingCheck(null), f);
      assertEquals([c.status, c.photos], ['warn', 'not_checked']);
      assert(/couldn’t be checked for gambling/.test(c.notes.join(' ')));
      assert(gamblingHeld(f.hold));
   }
   const doc = { ...HISTORY, accounts: [] } as Any;
   const points = (flags: Any[]) => scoreParts(doc, { months_covered: 1, monthly_income_usd: 300, income_in: 18000, total_in: 18000, regular_deposits: [] } as Any, flags);
   const hold = [...GAMBLING_HOLD_FLAGS].map((code) => ({ code, severity: 'orange', detail: 'x' }));
   assertEquals(points(hold), points([]));
});

Deno.test('a paper the reader did not take for a history: betting on a photo is for the team, a failed read says nothing', () => {
   const slip = { ...at, history: false, rowsFromPhotos: 0 };
   assertEquals(codes(photoFindings(null, read({ listed: [{ name: 'ArionPlay', count: 3 }] }), slip)), [null, GAMBLING_MAYBE_FLAG]);
   assertEquals(codes(photoFindings(null, read({ ok: false, lines: 0 }), slip)), [null]);
   assertEquals(photoFindings(null, read(), slip).photos, null);
});

Deno.test('a send whose photos were never read line by line is still open; a PDF or a checked one is not', () => {
   const png = [{ path: 'u/a.png', mime: 'image/png' }];
   assert(photosLeftUnchecked(png, [gamblingCheck(null)], GAMBLING_FLAG));
   assert(photosLeftUnchecked(png, [{ ...gamblingCheck(null), photos: 'not_checked' }], GAMBLING_FLAG));
   assert(!photosLeftUnchecked(png, [{ ...gamblingCheck(null), photos: 'checked' }], GAMBLING_FLAG));
   assert(!photosLeftUnchecked([{ path: 'u/a.pdf', mime: 'application/pdf' }], [gamblingCheck(null)], GAMBLING_FLAG));
});

Deno.test('within: the answer, or null when it takes too long', async () => {
   assertEquals(await within(Promise.resolve(1), 1000), 1);
   assertEquals(await within(new Promise<number>(() => undefined), 5), null);
});

Deno.test('the short Discord post: "couldn’t be checked" is never the line that falls off the end', () => {
   const other = ['short_history', 'old_document', 'one_big_deposit_x', 'deductions', 'no_regular', 'round'].map((code, i) => ({ code, severity: 'orange', detail: `Other note ${i}` }));
   const hold = photoFindings(null, read({ ok: false, lines: 0 }), at).hold;
   const post = incomePost({ who: 'Test', url: 'https://example.test', waiting: true, buttons: [], patch: { flags: [...other, ...hold] } });
   assert(/couldn’t be checked for gambling/.test(post.checks[0]), post.checks[0]);
});

// ── The backup reader (2026-12-17) ───────────────────────────────────────────────────────────────────────────
const down = read({ ok: false, lines: 0, error: 'gemini 402' });
Deno.test('the backup reader saw a listed name: to look at, next to "not checked"; never the red flag', () => {
   const f = photoFindings(null, { ...down, backup: { ok: true, names: ['BingoPlus', 'ArionPlay'] } }, at);
   assertEquals([codes(f), f.photos], [[null, GAMBLING_MAYBE_FLAG, GAMBLING_UNCHECKED_FLAG], 'not_checked']);
   assertEquals(f.hold[0].detail, '🎰 Our backup reader saw BingoPlus, ArionPlay on the photos. It can misread a word: please open them and look.');
   assert(gamblingHeld(f.hold));
   assertEquals(f.hold.map(isBackupFind), [true, false]);
   assertEquals(withPhotoNotes(gamblingCheck(null), f).status, 'warn');
   // Betting found for certain (in the rows, or by Gemini on another photo): that decides, nothing is added.
   const rows = { code: GAMBLING_FLAG, severity: 'red' as const, detail: '🎰 Gambling in the history: 1 line (ArionPlay 1). PHP 100 out.' };
   assertEquals(photoFindings(rows, { ...down, backup: { ok: true, names: ['BingoPlus'] } }, at), photoFindings(rows, down, at));
   // Not a money history (a payslip of somebody who works at such a company): nothing.
   assertEquals(codes(photoFindings(null, { ...down, backup: { ok: true, names: ['BingoPlus'] } }, { ...at, history: false })), [null]);
});

Deno.test('the backup reader saw no name: still "not checked", and it says what that reader can’t do', () => {
   const clean = photoFindings(null, { ...down, backup: { ok: true, names: [] } }, at);
   assertEquals([codes(clean), clean.photos], [[null, GAMBLING_UNCHECKED_FLAG], 'not_checked']);
   assert(/couldn’t be checked for gambling by our main AI/.test(clean.hold[0].detail) && /saw no name from our list on them, but it can’t spot other sites/.test(clean.hold[0].detail));
   // It could not read them all either: the words as they were.
   assertEquals(photoFindings(null, { ...down, backup: { ok: false, names: [] } }, at), photoFindings(null, down, at));
});

Deno.test('the AI opinion, whose questions go to the borrower, gets the flags as if there were no backup reader', () => {
   const other = { code: 'short_history', severity: 'orange' as const, detail: 'Only 20 days.' };
   const before = [other, ...photoFindings(null, down, at).hold];
   for (const names of [['BingoPlus'], []]) assertEquals(flagsForOpinion([other, ...photoFindings(null, { ...down, backup: { ok: true, names } }, at).hold]), before);
   assertEquals([flagsForOpinion(null), flagsForOpinion([other])], [null, [other]]);
});

Deno.test('the photos checked again: what the backup reader saw stays, unless betting is found for certain', () => {
   const old = photoFindings(null, { ...down, backup: { ok: true, names: ['BingoPlus'] } }, at).hold;
   assertEquals(keepBackupFinds(photoFindings(null, read(), at), old).hold, [old[0]]);
   assertEquals(keepBackupFinds({ red: null, hold: old }, old).hold, old);
   const red = photoFindings(null, read({ listed: [{ name: 'BingoPlus', count: 2 }] }), at);
   assertEquals(keepBackupFinds(red, old), red);
});

// ── The whole read ───────────────────────────────────────────────────────────────────────────────────────────
// deno-lint-ignore no-explicit-any
type Any = any;
const U = '00000000-0000-4000-8000-000000000001';
const D = (n: number) => `00000000-0000-4000-8000-0000000000d${n}`;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]);
const tx = (date: string, amount: number, description: string) => ({ date, amount, description, balance: null, page: 1, source_text: `${date} ${description} ${amount}` });
const HISTORY = {
   readable: true, unreadable_reason: null, doc_type: 'gcash_history', holder_name: 'Ana Cruz', institution: 'GCash', currency: 'PHP',
   period_start: '2026-11-01', period_end: '2026-12-14', opening_balance: null, closing_balance: null, payslip: null, slips: [], fields: [],
   transactions: [tx('2026-11-05', 9000, 'Received from Test Employer'), tx('2026-12-05', 9000, 'Received from Test Employer')],
   visual_anomalies: [], id_numbers: []
};
const OPINION = { verdict: 'lend', note: 'LEAN LEND. Pay comes in every month.', direction: 'LEAN LEND', ask: [], questions: [], repay_chance: 88, reasons: [], mismatches: [] };
const CLEAN = ['Received from Test Employer 9,000.00', 'Payment to Test Grocery 450.00'];
const line = (text: string, betting = false, name: string | null = null) => ({ text, amount: 100, dir: 'out', betting, name });

/** In memory, with real filters; anything else on the query is ignored. */
/** Written into the file after the picture, as AI tools do. */
let fileTag = '';
const world = (over: { access?: string; docs?: Any[] } = {}) => {
   const tables: Record<string, Any[]> = {
      users: [{ id: U, username: 'ana', display_name: 'Ana Cruz', messenger_psid: null, preferred_locale: 'en', market: 'PH', loan_access_status: over.access ?? 'approved', account_status: 'active' }],
      telegram_bot_settings: [{ key: 'kyc_alert_chat_id', value: '-1' }],
      income_documents: over.docs ?? [send(1)]
   };
   const from = (table: string) => {
      const tests: Array<(r: Any) => boolean> = [];
      let patch: Any = null;
      let ins: Any = null;
      let one = false;
      let gone = false;
      let cols: string[] | null = null;
      const rows = () => (tables[table] ??= []);
      const pick = (r: Any) => (cols ? Object.fromEntries(cols.map((c) => [c, r[c] ?? null])) : { ...r });
      const run = () => {
         if (ins) {
            const made = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...ins };
            rows().push(made);
            return one ? made : [made];
         }
         const hit = rows().filter((r) => tests.every((t) => t(r)));
         if (gone) tables[table] = rows().filter((r) => !hit.includes(r));
         if (patch) for (const r of hit) Object.assign(r, patch);
         return one ? (hit[0] ? pick(hit[0]) : null) : hit.map(pick);
      };
      const known: Any = {
         select: (c?: string) => (cols = c && /^[\w\s,]+$/.test(c) ? c.split(',').map((x) => x.trim()) : null),
         update: (p: Any) => (patch = p),
         upsert: (r: Any) => (ins = r),
         insert: (r: Any) => (ins = r),
         delete: () => (gone = true),
         eq: (k: string, v: unknown) => tests.push((r) => r[k] === v),
         neq: (k: string, v: unknown) => tests.push((r) => r[k] !== v),
         in: (k: string, v: unknown[]) => tests.push((r) => v.includes(r[k])),
         is: (k: string, v: unknown) => tests.push((r) => (r[k] ?? null) === v),
         not: (k: string, _op: string, v: string | null) => tests.push((r) => r[k] != null && !(v && String(r[k]).startsWith(v.replace('%', '')))),
         gt: (k: string, v: string) => tests.push((r) => r[k] != null && r[k] > v),
         contains: (k: string, v: Any) =>
            tests.push((r) => (typeof v === 'string' ? JSON.parse(v).every((f: Any) => (r[k] ?? []).some((x: Any) => x.code === f.code)) : v.every((x: Any) => (r[k] ?? []).includes(x)))),
         maybeSingle: () => (one = true),
         single: () => (one = true)
      };
      const b: Any = new Proxy({}, {
         get: (_t, prop: string) =>
            prop === 'then'
               ? (ok: Any, bad: Any) => Promise.resolve().then(() => ({ data: run(), error: null, count: 0 })).then(ok, bad)
               : (...args: Any[]) => (known[prop]?.(...args), b)
      });
      return b;
   };
   const svc = {
      from,
      rpc: (fn: string) => Promise.resolve({ data: fn === 'gemini_api_key' ? 'test-key' : null, error: null }),
      auth: { admin: { getUserById: () => Promise.resolve({ data: { user: null } }) } },
      storage: {
         from: () => ({
            download: () => Promise.resolve({ data: new Blob([fileTag ? Uint8Array.from([...PNG, ...new TextEncoder().encode(fileTag)]) : PNG], { type: 'image/png' }), error: null }),
            upload: () => Promise.resolve({ error: null }),
            createSignedUrl: () => Promise.resolve({ data: { signedUrl: 'https://example.test/x' }, error: null })
         })
      }
   } as Any;
   return { svc, tables, doc: (n = 1) => tables.income_documents.find((d) => d.id === D(n)), user: () => tables.users[0] };
};
const send = (n: number, over: Any = {}) => ({
   id: D(n), user_id: U, status: 'pending', note: null, decision: null, password_tries: 0, requested_amount: 20, requested_repay: 22, created_at: new Date().toISOString(),
   files: [{ path: `${U}/a${n}.png`, name: 'a.png', mime: 'image/png' }], ...over
});
/** What the proofreader (garbledWords.ts) answers in a test that has it on. */
let proofread: Any = {};
/** What the paper prints about itself (samplePaper.ts). */
let printedLines: string[] = [];
/** `gemini`: the lines it copies, or null when it is out of credit. `ocr`: what the backup reader copies (not given = it has no key). */
const run = async (gemini: Any[] | null, fn: () => Promise<unknown>, history: Any = HISTORY, ocr?: string) => {
   const sent: string[] = [];
   const real = globalThis.fetch;
   if (ocr !== undefined) Deno.env.set('DEEPSEEK_API_KEY', 'k');
   globalThis.fetch = ((u: Any, i: Any) => {
      const url = String(typeof u === 'string' ? u : (u.url ?? u));
      const body = String(i?.body ?? '');
      sent.push(`${url} ${body}`);
      if (url.includes('generativelanguage')) {
         if (body.includes('Copy the lines this paper prints')) return Promise.resolve(Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ lines: printedLines }) }] } }] }));
         // The photo reader (switch on): the history itself.
         if (body.includes('You read proof-of-income documents')) return Promise.resolve(Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(history) }] } }], usageMetadata: {} }));
         if (body.includes('Proofread this paper')) return Promise.resolve(Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(proofread) }] } }] }));
         if (!gemini) return Promise.resolve(new Response('{"error":{"code":402,"message":"credit"}}', { status: 402 }));
         return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ lines: gemini }) }] } }] })));
      }
      if (url.includes('/tools/ocr')) return Promise.resolve(new Response(JSON.stringify({ page_count: 1, pages: [{ text: ocr, finish_reason: 'stop' }] })));
      if (url.includes('deepseek')) {
         const reader = body.includes('You read proof-of-income documents');
         return Promise.resolve(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reader ? history : OPINION) }, finish_reason: 'stop' }] })));
      }
      return Promise.resolve(new Response('{"success":true,"ok":true,"data":{"access_token":"x"},"result":{"message_id":1}}'));
   }) as Any;
   try {
      await fn();
      await new Promise((r) => setTimeout(r, 300));
   } finally {
      globalThis.fetch = real;
      Deno.env.delete('DEEPSEEK_API_KEY');
   }
   return sent;
};
const gemini = (sent: string[]) => sent.filter((s) => s.includes('generativelanguage'));
const ocrReads = (sent: string[]) => sent.filter((s) => s.includes('/tools/ocr'));
/** What the AI opinion and the borrower's questions were made from, and what went to the borrower. */
const toOpinion = (sent: string[]) => sent.filter((s) => s.includes('/chat/completions')).join('\n');
const toBorrower = (sent: string[]) => sent.filter((s) => /^https:\/\/[^/]*(sendpulse|resend|facebook)/.test(s)).join('\n');
const toTeam = (sent: string[]) => sent.filter((s) => /api\.telegram\.org/.test(s)).join('\n');
const check = (d: Any) => (d.checks ?? []).find((c: Any) => c.key === GAMBLING_FLAG);
const flagsOf = (d: Any) => (d.flags ?? []).map((f: Any) => f.code).filter((c: string) => c.startsWith('gambling'));
const e2e = (name: string, fn: () => Promise<void>) => Deno.test({ name, fn, sanitizeOps: false, sanitizeResources: false });

e2e('whole read, clean photos: checked, and it can still approve itself', async () => {
   const w = world();
   const sent = await run(CLEAN.map((t) => line(t)), () => analyseIncomeDocument(w.svc, D(1), 'key'));
   assertEquals(gemini(sent).length, 1);
   assertEquals([check(w.doc()).status, check(w.doc()).photos, flagsOf(w.doc())], ['pass', 'checked', []]);
   assertEquals(w.doc().decision, 'approved');
});

e2e('whole read, the top of the list (listTop.ts): one line for the team, and nothing that counts moves', async () => {
   const read = async (more: Any) => {
      const w = world();
      w.tables.telegram_bot_settings.push({ key: 'statement_photo_reader', value: 'gemini' });
      const sent = await run(CLEAN.map((t) => line(t)), () => analyseIncomeDocument(w.svc, D(1), 'key'), { ...HISTORY, ...more });
      const { extracted, checks, ...rest } = w.doc();
      const top = (checks as Any[]).filter((c) => c.key === 'list_top');
      return { top, said: toTeam(sent), asked: toBorrower(sent), saved: extracted.list_top ?? null, same: [rest.decision, rest.verdict, rest.score, rest.risk, rest.flags, rest.memo, rest.metrics, rest.questions ?? null, (checks as Any[]).filter((c) => c.key !== 'list_top')] };
   };
   const plain = await read({});
   assertEquals([plain.top, plain.saved], [[], null]);
   for (const [list_top, words] of [['shown', 'nothing newer than 5 Dec'], ['not_shown', 'there may be rows after 5 Dec']] as const) {
      const got = await read({ list_top });
      assertEquals([got.saved, got.top.length, got.top[0]?.status, got.top[0]?.notes[0].includes(words)], [list_top, 1, 'skip', true]);
      assertEquals(got.same, plain.same);
      assert(got.said.includes(words) && !got.asked.includes(words));
   }
});

e2e('whole read, Gemini down: told to the team, not approved, nobody turned down', async () => {
   const w = world({ access: 'pending' });
   const sent = await run(null, () => analyseIncomeDocument(w.svc, D(1), 'key'));
   assertEquals([check(w.doc()).status, check(w.doc()).photos, flagsOf(w.doc())], ['warn', 'not_checked', [GAMBLING_UNCHECKED_FLAG]]);
   assertEquals([w.doc().decision ?? null, w.doc().verdict, w.user().loan_access_status], [null, 'needs_review', 'pending']);
   assert(/couldn’t be checked for gambling/.test(toTeam(sent)));
   // The card waits for a yes or no: kept, so a decision made anywhere closes it. One that approved itself is not kept.
   const papers = (from: typeof w) => (from.tables.admin_message_refs ?? []).filter((r: Any) => r.kind === 'paper').map((r: Any) => [r.ref_id, r.user_id, r.asks, r.original_payload.name, r.original_payload.links.length > 0]);
   assertEquals(papers(w), [[D(1), U, true, 'Ana Cruz', true]]);
   const clean = world();
   await run(CLEAN.map((t) => line(t)), () => analyseIncomeDocument(clean.svc, D(1), 'key'));
   assertEquals(papers(clean), []);
   assert(!/No gambling ✅|✅ No gambling/.test(toTeam(sent)));
});

e2e('whole read, a listed name only the photo read saw: the existing rule turns a new person down', async () => {
   const w = world({ access: 'pending' });
   await run([...CLEAN.map((t) => line(t)), { ...line('Payment to ArionPlay 1,500.00', true, 'ArionPlay'), amount: 1500, dir: 'out' }], () => analyseIncomeDocument(w.svc, D(1), 'key'));
   assertEquals([check(w.doc()).status, flagsOf(w.doc())], ['fail', [GAMBLING_FLAG]]);
   assertEquals([w.doc().decision, w.doc().decided_by, w.user().loan_access_status], ['declined', GAMBLING_DECIDED_BY, 'rejected']);
});

e2e('whole read, ₱100 of betting on the photos: a warning for the team, nobody turned down, no approval by itself', async () => {
   const w = world({ access: 'pending' });
   const sent = await run([...CLEAN.map((t) => line(t)), { ...line('Payment to ArionPlay 100.00', true, 'ArionPlay'), amount: 100, dir: 'out' }], () => analyseIncomeDocument(w.svc, D(1), 'key'));
   assertEquals([check(w.doc()).status, flagsOf(w.doc())], ['warn', [GAMBLING_FLAG]]);
   const flag = w.doc().flags.find((f: Any) => f.code === GAMBLING_FLAG);
   assertEquals([flag.severity, flag.bet], ['orange', { php: 100, open: 0 }]);
   assertEquals([w.doc().decision ?? null, w.user().loan_access_status], [null, 'pending']);
   assert(/₱100/.test(toTeam(sent)) && /nobody is turned down/.test(toTeam(sent)));
});

e2e('whole read, a name only the AI calls betting: a flag, no reject, no approval', async () => {
   const w = world({ access: 'pending' });
   await run([...CLEAN.map((t) => line(t)), line('Payment to Test Lucky Site 100.00', true, 'Test Lucky Site')], () => analyseIncomeDocument(w.svc, D(1), 'key'));
   assertEquals([check(w.doc()).status, flagsOf(w.doc())], ['warn', [GAMBLING_MAYBE_FLAG]]);
   assertEquals([w.doc().decision ?? null, w.user().loan_access_status], [null, 'pending']);
});

e2e('a payslip photo with Gemini down: nothing about gambling, as before', async () => {
   const w = world();
   const slip = { ...HISTORY, doc_type: 'payslip', transactions: [], payslip: { employer: 'Test Employer', gross_pay: 18000, total_deductions: 1000, net_pay: 17000, deduction_sections: [] } };
   await run(null, () => analyseIncomeDocument(w.svc, D(1), 'key'), slip);
   assertEquals([check(w.doc()) ?? null, flagsOf(w.doc())], [null, []]);
});

e2e('a PDF with a broken text layer: checked from its pages; rows there but not one line in the betting read is no check', async () => {
   const pdf = brokenPdf([['2026-11-05 Received from Test Employer 9,000.00', '2026-11-06 Payment to Test Grocery 450.00, thank you! Quick & vexed zebras jump']]);
   const slip = { ...HISTORY, doc_type: 'payslip', transactions: [], payslip: { employer: 'Test Employer', gross_pay: 18000, total_deductions: 1000, net_pay: 17000, deduction_sections: [] } };
   for (const [what, lines, history, photos, flags] of [
      ['its lines were read', CLEAN.map((t) => line(t)), HISTORY, 'checked', []],
      ['nothing was read on it', [], HISTORY, 'not_checked', [GAMBLING_UNCHECKED_FLAG]],
      ['a payslip has none', [], slip, null, []]
   ] as Any[]) {
      const w = world({ docs: [send(1, { files: [{ path: `${U}/a1.pdf`, name: 'a.pdf', mime: 'application/pdf' }] })] });
      const bucket = w.svc.storage.from();
      w.svc.storage.from = () => ({ ...bucket, download: () => Promise.resolve({ data: new Blob([pdf], { type: 'application/pdf' }), error: null }) });
      await run(lines, () => analyseIncomeDocument(w.svc, D(1), 'key'), history);
      assertEquals([check(w.doc())?.photos ?? null, flagsOf(w.doc())], [photos, flags], what);
   }
});

e2e('the same photo sent again after a failed check: the check is done now, and the old warning goes', async () => {
   const w = world();
   await run(null, () => analyseIncomeDocument(w.svc, D(1), 'key'));
   w.tables.income_documents.push(send(2, { created_at: new Date(Date.now() + 1000).toISOString() }));
   const sent = await run(CLEAN.map((t) => line(t)), () => analyseIncomeDocument(w.svc, D(2), 'key'));
   assertEquals(gemini(sent).length, 1);
   assertEquals(sent.filter((s) => s.includes('You read proof-of-income documents')).length, 0);
   assertEquals([check(w.doc(2)).status, check(w.doc(2)).photos, flagsOf(w.doc(2))], ['pass', 'checked', []]);
   assert(!/couldn’t be checked for gambling/.test(w.doc(2).memo ?? ''));
});

e2e('their answers never approve a send whose photos were not checked', async () => {
   const asked = (d: Any) => Object.assign(d, { questions: [{ id: 'q1', en: 'Who pays you?' }], answers: [{ id: 'q1', a: 'Test Employer' }], answered_at: new Date().toISOString(), answers_reviewed_at: null });
   for (const [lines, decision] of [[null, null], [CLEAN.map((t) => line(t)), 'approved']] as const) {
      const w = world();
      await run(lines as Any, () => analyseIncomeDocument(w.svc, D(1), 'key'));
      Object.assign(asked(w.doc()), { decision: null, decided_by: null });
      const sent = await run(lines as Any, () => reviewWithAnswers(w.svc, D(1), 'key'));
      assertEquals(w.doc().decision ?? null, decision);
      assertEquals(/photos weren’t checked for gambling/.test(toTeam(sent)), decision === null);
   }
});

// ── Payments with no name (unnamedPays.ts) and answers that name a betting site (2026-12-25) ───────────────────────
e2e('an answer that names a betting site: a 🎰 line for the team, no automatic yes, and nobody is turned down', async () => {
   for (const [answer, decision] of [['Bingo Plus po', null], ['Hindi po Bingo Plus, sa supplier ko', 'approved']] as const) {
      const w = world();
      const photos = CLEAN.map((t) => line(t));
      await run(photos, () => analyseIncomeDocument(w.svc, D(1), 'key'));
      Object.assign(w.doc(), { decision: null, decided_by: null, questions: [{ id: 'd_unnamed_pays', en: 'Who did you pay?' }], answers: [{ id: 'd_unnamed_pays', a: answer }], answered_at: new Date().toISOString(), answers_reviewed_at: null });
      const access = w.user().loan_access_status;
      const sent = await run(photos, () => reviewWithAnswers(w.svc, D(1), 'key'));
      assertEquals([w.doc().decision ?? null, flagsOf(w.doc())], [decision, decision ? [] : [GAMBLING_MAYBE_FLAG]], answer);
      assertEquals(/told us a betting site themselves: Bingo ?Plus/i.test(toTeam(sent)), decision === null);
      assertEquals([w.user().loan_access_status, w.user().account_status], [access, 'active']);
      assert(!/bingo|gambl|betting/i.test(toBorrower(sent)));
   }
});

e2e('a history with the same round amount to QR codes with no name: an info line for the team, and they are asked who they paid', async () => {
   const day = String((HISTORY.transactions as Any[])[0].date);
   const pays = [1, 2, 3].map((n) => ({ date: day, description: 'Qr Payment', amount: -2000, source_text: `Qr Payment 2,000.00 ${n}`, balance: 9000 - n * 2000 }));
   const w = world();
   const sent = await run(CLEAN.map((t) => line(t)), () => analyseIncomeDocument(w.svc, D(1), 'key'), { ...HISTORY, transactions: [...(HISTORY.transactions as Any[]), ...pays] });
   const flag = (w.doc().flags as Any[]).find((f) => f.code === 'unnamed_pays');
   assertEquals([flag?.severity, /3 × ₱2,000/.test(flag?.detail ?? '')], ['info', true]);
   assertEquals((w.doc().questions as Any[]).filter((q) => q.id === 'd_unnamed_pays').length, 1);
   assert(!/gambl|betting/i.test(toBorrower(sent) + JSON.stringify(w.doc().questions)));
});

// ── The backup reader in the whole read (2026-12-17) ─────────────────────────────────────────────────────────
const BET = 'Payment to BingoPlus 500.00';

e2e('backup reader, a listed name: a new person is NOT turned down, nothing is approved, only the team hears it', async () => {
   // The same send by someone already with us would approve itself when its photos are clean (the first test above).
   for (const access of ['pending', 'approved']) {
      const w = world({ access });
      const sent = await run(null, () => analyseIncomeDocument(w.svc, D(1), 'key'), HISTORY, BET);
      assertEquals(ocrReads(sent).length, 1);
      assertEquals([check(w.doc()).status, check(w.doc()).photos, flagsOf(w.doc())], ['warn', 'not_checked', [GAMBLING_MAYBE_FLAG, GAMBLING_UNCHECKED_FLAG]]);
      assertEquals([w.doc().decision ?? null, w.doc().decided_by ?? null, w.doc().verdict, w.doc().risk], [null, null, 'needs_review', 'orange']);
      assertEquals([w.user().loan_access_status, w.user().account_status], [access, 'active']);
      assert(/Our backup reader saw BingoPlus/.test(toTeam(sent)));
      assert(toOpinion(sent).length > 0 && !/bingo|backup/i.test(toOpinion(sent)), 'the AI opinion was told');
      assert(!/bingo|backup|gambl/i.test(toBorrower(sent) + JSON.stringify(w.doc().questions ?? null)));
   }
});

e2e('backup reader, no listed name: still for the team, no automatic approval, the score as without it', async () => {
   const [w, plain] = [world(), world()];
   const sent = await run(null, () => analyseIncomeDocument(w.svc, D(1), 'key'), HISTORY, CLEAN.join('\n'));
   await run(null, () => analyseIncomeDocument(plain.svc, D(1), 'key'));
   assertEquals([flagsOf(w.doc()), check(w.doc()).photos, w.doc().decision ?? null], [[GAMBLING_UNCHECKED_FLAG], 'not_checked', null]);
   assertEquals([w.doc().score, w.doc().risk, w.doc().verdict], [plain.doc().score, plain.doc().risk, plain.doc().verdict]);
   assert(/backup reader saw no name from our list/.test(toTeam(sent)) && !/✅ No gambling|No gambling ✅/.test(toTeam(sent)));
   assert(!/backup/i.test(toOpinion(sent)));
});

e2e('backup reader: not asked when Gemini reads the photo, nor when the switch is off', async () => {
   const ok = world();
   assertEquals(ocrReads(await run(CLEAN.map((t) => line(t)), () => analyseIncomeDocument(ok.svc, D(1), 'key'), HISTORY, BET)).length, 0);
   assertEquals([flagsOf(ok.doc()), ok.doc().decision], [[], 'approved']);
   const off = world();
   off.tables.telegram_bot_settings.push({ key: 'gambling_backup_reader', value: 'off' });
   assertEquals(ocrReads(await run(null, () => analyseIncomeDocument(off.svc, D(1), 'key'), HISTORY, BET)).length, 0);
   assertEquals(flagsOf(off.doc()), [GAMBLING_UNCHECKED_FLAG]);
});

e2e('a payslip from a company on the betting list, Gemini down: nothing about gambling', async () => {
   const w = world();
   const slip = { ...HISTORY, doc_type: 'payslip', transactions: [], payslip: { employer: 'BingoPlus', gross_pay: 18000, total_deductions: 1000, net_pay: 17000, deduction_sections: [] } };
   await run(null, () => analyseIncomeDocument(w.svc, D(1), 'key'), slip, 'BingoPlus Payslip');
   assertEquals([check(w.doc()) ?? null, flagsOf(w.doc())], [null, []]);
});

e2e('the same photo sent again, now Gemini reads it and finds nothing: the name stays for the team, no approval', async () => {
   const w = world();
   await run(null, () => analyseIncomeDocument(w.svc, D(1), 'key'), HISTORY, BET);
   w.tables.income_documents.push(send(2, { created_at: new Date(Date.now() + 1000).toISOString() }));
   const sent = await run(CLEAN.map((t) => line(t)), () => analyseIncomeDocument(w.svc, D(2), 'key'), HISTORY, BET);
   assertEquals(ocrReads(sent).length, 0);
   assertEquals([check(w.doc(2)).status, check(w.doc(2)).photos, flagsOf(w.doc(2))], ['warn', 'checked', [GAMBLING_MAYBE_FLAG]]);
   assertEquals([w.doc(2).decision ?? null, w.doc(2).verdict], [null, 'needs_review']);
   assertEquals((w.doc(2).memo.match(/Our backup reader saw BingoPlus/g) ?? []).length, 1);
   assert(!/couldn’t be checked for gambling/.test(w.doc(2).memo));
});

e2e('the same photo sent again, both times only the backup reader: said once, nobody turned down', async () => {
   const w = world({ access: 'pending' });
   await run(null, () => analyseIncomeDocument(w.svc, D(1), 'key'), HISTORY, BET);
   w.tables.income_documents.push(send(2, { created_at: new Date(Date.now() + 1000).toISOString() }));
   await run(null, () => analyseIncomeDocument(w.svc, D(2), 'key'), HISTORY, BET);
   assertEquals(flagsOf(w.doc(2)), [GAMBLING_MAYBE_FLAG, GAMBLING_UNCHECKED_FLAG]);
   assertEquals([w.doc(2).decision ?? null, w.user().loan_access_status], [null, 'pending']);
});

e2e('their answers never approve a send the backup reader flagged, and the AI that reads the answers is not told', async () => {
   const w = world();
   await run(null, () => analyseIncomeDocument(w.svc, D(1), 'key'), HISTORY, BET);
   Object.assign(w.doc(), { questions: [{ id: 'q1', en: 'Who pays you?' }], answers: [{ id: 'q1', a: 'Test Employer' }], answered_at: new Date().toISOString(), answers_reviewed_at: null });
   const sent = await run(null, () => reviewWithAnswers(w.svc, D(1), 'key'), HISTORY, BET);
   assertEquals([w.doc().decision ?? null, ocrReads(sent).length], [null, 0]);
   assert(/photos weren’t checked for gambling/.test(toTeam(sent)));
   assert(toOpinion(sent).length > 0 && !/bingo|backup/i.test(toOpinion(sent)));
});

// ── "Whose paper is this?" (whosePaper.ts) ───────────────────────────────────────────────────────────────────
const SLIP = { ...HISTORY, doc_type: 'payslip', transactions: [], payslip: { employer: 'Test Employer', gross_pay: 18000, total_deductions: 1000, net_pay: 17000, deduction_sections: [] } };
const ids = (d: Any) => (d.questions ?? []).map((q: Any) => q.id);
const withId = (full_name: string, over: Any = {}) => {
   const w = world(over);
   w.tables.kyc_identities = [{ user_id: U, full_name, session_status: 'Approved' }];
   return w;
};

e2e('a payslip in another name: the app asks whose it is, first, and not for "this payday"', async () => {
   const w = withId('Ben Demo Santos');
   await run(null, () => analyseIncomeDocument(w.svc, D(1), 'key'), SLIP, 'Employee Name: Ana Cruz');
   assertEquals([w.doc().extracted.name_read.says, w.doc().doc_checks.hold.includes('name_other')], ['other', true]);
   assertEquals(ids(w.doc()), ['n1', 'p1', 'p2']);
   assert(w.doc().questions[0].en.includes('Ana Cruz'));
   assertEquals(w.doc().decision ?? null, null);
   // Their own payslip: the questions as they were.
   const own = withId('Ana Demo Cruz');
   await run(null, () => analyseIncomeDocument(own.svc, D(1), 'key'), SLIP);
   assertEquals(ids(own.doc()), ['p1', 'p2', 'p3']);
});

e2e('a history in another name is asked about too, red or not', async () => {
   const w = withId('Ben Demo Santos');
   await run(CLEAN.map((t) => line(t)), () => analyseIncomeDocument(w.svc, D(1), 'key'), HISTORY, 'Account name: Ana Cruz');
   assertEquals(ids(w.doc())[0], 'n1');
});

e2e('a name our first reader got wrong: read again, put right, and nobody is asked whose paper it is', async () => {
   const w = withId('Anna Cruz');
   const sent = await run(null, () => analyseIncomeDocument(w.svc, D(1), 'key'), { ...SLIP, holder_name: 'Arna Cruiz' }, 'Employee Name: ANNA CRUZ');
   assertEquals([w.doc().extracted.holder_name, w.doc().extracted.name_read.first, w.doc().doc_checks.name.level], ['ANNA CRUZ', 'Arna Cruiz', 'same']);
   assert(!ids(w.doc()).includes('n1') && !(w.doc().flags ?? []).some((f: Any) => f.code === 'name_mismatch'));
   assert(!/Cruiz/.test(toBorrower(sent)));
});

e2e('two reads that do not agree: for the team, not a question to the borrower', async () => {
   const w = withId('Ben Demo Santos');
   await run(null, () => analyseIncomeDocument(w.svc, D(1), 'key'), SLIP, 'Employee Name: Lorna Reyes');
   assertEquals([ids(w.doc()).includes('n1'), w.doc().doc_checks.hold.includes('name_unsure'), w.doc().decision ?? null], [false, true, null]);
});

e2e('their answer goes to the team with a new read, and never approves the paper by itself', async () => {
   const doc = (holder: string) => ({
      ...send(1), status: 'done', verdict: 'needs_review', doc_type: 'payslip', extracted: { ...SLIP, holder_name: holder }, metrics: {}, checks: [], score: 80,
      // Found only after their ID check: a flag that does not make the paper red.
      flags: [{ code: 'name_mismatch_after_id', severity: 'red', detail: 'x' }],
      questions: [{ id: 'n1', team: 'Whose is it?', en: 'Whose is it?', local: null, kind: 'text' }], answers: [{ id: 'n1', a: 'It is my wife’s', at: '', via: 'page' }]
   });
   const w = withId('Ben Demo Santos', { docs: [doc('Ana Cruz')] });
   w.tables.telegram_bot_settings.push({ key: 'income_doc_auto_lean_lend', value: 'on' });
   const sent = await run(null, () => reviewWithAnswers(w.svc, D(1), 'key'));
   assert(toTeam(sent).includes('It is my wife’s'));
   assertEquals(w.doc().decision ?? null, null);
   assert(w.doc().answers_reviewed_at);
});

// George, 2026-12-24: after the first answers, what was still open only went to the team (10 of 15).
e2e('still open after their answers: asked again in the app, up to three rounds, never the same one', async () => {
   const asked = [{ id: 'q1', team: 'Loan left?', en: 'How much is left on your payslip loan?', local: null, kind: 'text' }];
   const doc = (over: Any = {}) => ({ ...send(1), status: 'done', verdict: 'needs_review', doc_type: 'payslip', extracted: SLIP, metrics: {}, checks: [], score: 80, flags: [], questions: asked, answers: [{ id: 'q1', a: 'Two months', at: '', via: 'page' }], ...over });
   const old = { ask: OPINION.ask, questions: OPINION.questions, direction: OPINION.direction, note: OPINION.note, verdict: OPINION.verdict };
   const again = async (docs: Any[], text = 'Which bank does your employer pay into?', setting?: string) => {
      Object.assign(OPINION, { ask: [text], questions: [{ n: 1, team: text, en: text, local: null, fil: null, kind: 'text' }], direction: 'MAYBE', note: 'MAYBE. One thing is open.', verdict: 'maybe' });
      const w = withId('Ben Demo Santos', { docs });
      if (setting) w.tables.telegram_bot_settings.push({ key: 'ask_rounds', value: setting });
      try {
         return { w, sent: await run(null, () => reviewWithAnswers(w.svc, D(1), 'key')) };
      } finally {
         Object.assign(OPINION, old);
      }
   };
   const first = await again([doc()]);
   assertEquals([ids(first.w.doc()), first.w.doc().answers_reviewed_at], [['q1', 'r2_q1'], null]);
   assert(toTeam(first.sent).includes('Still open, so the app asked them'));
   // The same question in other words, a paper already decided, the last round, or the switch at 1: the team only.
   const third = [...asked, { ...asked[0], id: 'r3_q1', en: 'When is your payday?', team: 'x' }];
   for (const r of [
      await again([doc()], 'How much is still left on the loan on your payslip?'),
      await again([doc({ decision: 'approved', decided_by: 'Emma' })]),
      await again([doc({ questions: third, answers: third.map((q) => ({ id: q.id, a: 'x', at: '', via: 'page' })) })]),
      await again([doc()], undefined, '1')
   ]) {
      assert(!ids(r.w.doc()).includes('r2_q1') && !ids(r.w.doc()).includes('r4_q1') && r.w.doc().answers_reviewed_at);
      assert(!toTeam(r.sent).includes('Still open, so the app asked them'));
   }
});

// They say "one time", and more than one payslip took it. The re-read alone says nothing.
e2e('an answer their payslips speak against: the team is told and proof is asked for, on a paper approved by itself too', async () => {
   const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
   const q = { id: 'd_debts_payslip', team: 'They say they owe nobody.', en: 'Your payslip shows ₱1,000 taken for “Demo Salary Loan”. How much is left to pay?', local: null, kind: 'text' };
   const doc = (a: string, over: Any = {}) => ({
      ...send(1), status: 'done', verdict: 'looks_good', doc_type: 'payslip', extracted: { ...SLIP, holder_name: 'Ben Demo Santos' }, metrics: {}, checks: [], score: 80, flags: [],
      decision: 'approved', decided_by: 'auto (AI lend)', questions: [q], answers: [{ id: q.id, a, at: '', via: 'page' }], ...over
   });
   const go = async (a: string, over: Any = {}) => {
      const w = withId('Ben Demo Santos', { docs: [doc(a, over)] });
      w.tables.loan_checkins = [{ user_id: U, created_at: new Date().toISOString(), answers: { debts: { has: 'no', who: [] } } }];
      w.tables.document_scans = [day(20), day(35)].map((period_end) => ({
         user_id: U, doc_type: 'payslip', created_at: new Date().toISOString(), origin: 'income_doc', paths: [],
         facts: { payslip: { gross_pay: 18000, net_pay: 16400, total_deductions: 1600, period_end, deductions: [{ label: 'SSS Contribution', amount: 600 }, { label: 'Demo Salary Loan', amount: 1000 }] } }
      }));
      return { w, sent: await run(null, () => reviewWithAnswers(w.svc, D(1), 'key')) };
   };
   const caught = await go('It was a one time deduction');
   assertEquals([ids(caught.w.doc()), caught.w.doc().answers_reviewed_at, caught.w.doc().decision], [[q.id, 'r2_q1'], null, 'approved']);
   assert(caught.w.doc().questions[1].en.includes('screenshot from that lender') && caught.w.doc().questions[1].kind === 'photo');
   assert(toTeam(caught.sent).includes('But 2 payslips each take ₱1,000 for it') && toTeam(caught.sent).includes('Still open, so the app asked them'));
   assert(!/one time deduction|2 payslips each/.test(toBorrower(caught.sent)));
   // An answer that fits asks nothing more, and a person's decision closes it.
   for (const r of [await go('₱3,000 left, until January'), await go('It was a one time deduction', { decided_by: 'Emma' })]) assertEquals(ids(r.w.doc()), [q.id]);
});

// Who helps them pay (notAddingUp.ts otherMoney): for the team. The AI here can approve the paper, so it never hears it.
e2e('answers about help with paying: in the team post, never in what the AI reads, and no second opinion for them alone', async () => {
   const partner = { id: 'd_help_partner', team: 'They picked “family will help”.', en: 'About how much do they earn, and how often are they paid?', local: null, kind: 'text' };
   const pay = { id: 'q1', team: 'Payday?', en: 'When is your payday?', local: null, kind: 'text' };
   const asked = '2026-12-20T00:00:00.000Z';
   const go = async (questions: Any[], answers: Any[]) => {
      const w = withId('Ben Demo Santos', {
         docs: [{ ...send(1), status: 'done', verdict: 'needs_review', doc_type: 'payslip', extracted: { ...SLIP, holder_name: 'Ben Demo Santos' }, metrics: {}, checks: [], score: 80, flags: [], questions, answers, questions_asked_at: asked }]
      });
      w.tables.loan_checkins = [{ user_id: U, created_at: new Date().toISOString(), answers: { payback: 'family' } }];
      w.tables.telegram_bot_settings.push({ key: 'income_doc_auto_lean_lend', value: 'on' });
      const sent = await run(null, () => reviewWithAnswers(w.svc, D(1), 'key'));
      return { w, sent, ai: sent.filter((x) => x.includes('their_answers_to_our_questions')) };
   };
   const words = '₱20,000 a month, my husband, BingoPlus cashier';
   const answer = (id: string, a: string, at: string) => ({ id, a, at, via: 'page' });
   // Both are new: the AI reads the payday and never the husband.
   const both = await go([pay, partner], [answer('q1', 'Every 15th', '2026-12-21T00:00:00Z'), answer(partner.id, words, '2026-12-21T00:00:00Z')]);
   assert(both.ai.length > 0 && both.ai.every((x) => x.includes('Every 15th') && !x.includes('husband') && !x.includes('20,000 a month')));
   assert(toTeam(both.sent).includes('my husband'));
   // Only the husband is new: no second opinion, nothing approved, and the next question goes out.
   const alone = await go([pay, partner], [answer('q1', 'Every 15th', '2026-12-19T00:00:00Z'), answer(partner.id, words, '2026-12-21T00:00:00Z')]);
   assertEquals([alone.ai.length, alone.w.doc().decision ?? null, alone.w.doc().flags], [0, null, []]);
   assert(toTeam(alone.sent).includes('my husband') && toTeam(alone.sent).includes('The AI did not read these answers'));
   assertEquals([ids(alone.w.doc()), alone.w.doc().answers_reviewed_at], [['q1', 'd_help_partner', 'r2_d_help_agree'], null]);
});

e2e('asked about a paper from before: dry says it, then it is saved, and only once', async () => {
   const done = { ...send(1), status: 'done', verdict: 'needs_review', doc_type: 'payslip', extracted: SLIP, questions: [{ id: 'p1' }], answers: [{ id: 'p1', a: 'No' }], answers_reviewed_at: 'x' };
   const w = withId('Ben Demo Santos', { docs: [done] });
   const dry = (await askWhosePaper(w.svc, D(1))) as Any;
   assertEquals([dry.dry, dry.question.id, ids(w.doc())], [true, 'n1', ['p1']]);
   await askWhosePaper(w.svc, D(1), false);
   assertEquals([ids(w.doc()), w.doc().answers_reviewed_at, w.doc().answers.length], [['n1', 'p1'], null, 1]);
   assertEquals(((await askWhosePaper(w.svc, D(1), false)) as Any).skipped, 'asked already, or decided');
   const own = withId('Ana Demo Cruz', { docs: [{ ...done }] });
   assertEquals(((await askWhosePaper(own.svc, D(1), false)) as Any).skipped, 'no other name on it');
});

// ── Garbled print (garbledWords.ts, George 2026-12-22) ───────────────────────────────────────────────────────
const wrong = (...w: string[]) => ({ wrong_words: w.map((x) => ({ printed: x.split('>')[0], should_be: x.split('>')[1] })), names: [] });
const GARBLED = wrong('Unfiorm>Uniform', 'Recsived>Received', 'Otners>Others', 'Rewarcs>Rewards');
const readIt = (w: Any, n = 1) => run(CLEAN.map((t) => line(t)), () => analyseIncomeDocument(w.svc, D(n), 'key'));
const flagCodes = (d: Any) => (d.flags ?? []).map((f: Any) => f.code);
const garbledWorld = (over: Any = {}) => {
   const w = world(over);
   w.tables.telegram_bot_settings.push({ key: 'garbled_words', value: 'on' });
   return w;
};

e2e('garbled print: refused, nothing on it counts, they are asked to message us, and no word is given away', async () => {
   proofread = GARBLED;
   const w = garbledWorld();
   Object.assign(w.user(), { messenger_psid: '123' });
   const sent = await readIt(w);
   const d = w.doc();
   assertEquals([d.verdict, d.resend_reason, d.risk, d.decision ?? null], ['resend', 'garbled_print', 'red', null]);
   assertEquals([flagCodes(d).includes('garbled_print'), d.tier ?? null, d.extracted.readable], [true, null, false]);
   assertEquals(w.user().loan_access_status, 'approved');
   assert(/Unfiorm/.test(toTeam(sent)));
   const told = toBorrower(sent);
   assert(/printed words on it came out wrong/.test(told), told);
   assert(!/Unfiorm|AI|fake/.test(told));
});

e2e('garbled print again: a person decides, and they are not asked a second time', async () => {
   proofread = GARBLED;
   const w = garbledWorld();
   await readIt(w);
   w.tables.income_documents.push(send(2, { created_at: new Date(Date.now() + 1000).toISOString() }));
   const sent = await readIt(w, 2);
   assertEquals([w.doc(2).verdict, w.doc(2).resend_reason ?? null, w.doc(2).decision ?? null], ['needs_review', null, null]);
   assert(/second paper from them with garbled print/.test(toTeam(sent)));
});

e2e('a clean paper after a garbled one never approves itself, until a person has said yes to one', async () => {
   const w = garbledWorld();
   proofread = GARBLED;
   await readIt(w);
   proofread = {};
   const next = (n: number) => w.tables.income_documents.push(send(n, { created_at: new Date(Date.now() + n * 1000).toISOString() }));
   next(2);
   await readIt(w, 2);
   assertEquals([w.doc(2).verdict, w.doc(2).decision ?? null, flagCodes(w.doc(2)).includes('garbled_print_before')], ['needs_review', null, true]);
   Object.assign(w.doc(2), { decision: 'approved', decided_by: '@test', decided_at: new Date(Date.now() + 5000).toISOString(), file_hashes: [] });
   next(3);
   await readIt(w, 3);
   assertEquals([w.doc(3).decision, flagCodes(w.doc(3)).includes('garbled_print_before')], ['approved', false]);
});

e2e('three wrong words: read as usual, and a person decides', async () => {
   proofread = wrong('Unfiorm>Uniform', 'Recsived>Received', 'Otners>Others');
   const w = garbledWorld();
   await readIt(w);
   assertEquals([w.doc().verdict, w.doc().decision ?? null, flagCodes(w.doc()).includes('garbled_print_look')], ['needs_review', null, true]);
});

e2e('the same file again: a garbled one the AI had passed is refused, one a person said yes to is not', async () => {
   for (const [by, verdict] of [['auto (AI lend)', 'resend'], ['@test', 'looks_good']]) {
      proofread = {};
      const w = garbledWorld();
      await readIt(w);
      Object.assign(w.doc(), { decision: 'approved', decided_by: by });
      proofread = GARBLED;
      w.tables.income_documents.push(send(2, { created_at: new Date(Date.now() + 1000).toISOString() }));
      await readIt(w, 2);
      assertEquals(w.doc(2).verdict, verdict, by);
   }
});

e2e('switch off, or one or two misspellings: exactly as before', async () => {
   proofread = GARBLED;
   const off = world();
   const sent = await readIt(off);
   assertEquals([off.doc().decision, sent.filter((s) => s.includes('Proofread this paper')).length], ['approved', 0]);
   proofread = wrong('Commision>Commission', 'Goverment>Government');
   const on = garbledWorld();
   await readIt(on);
   assertEquals([on.doc().decision, flagCodes(on.doc()).some((c: string) => c.startsWith('garbled'))], ['approved', false]);
   proofread = {};
});

// ── An old loan our team closed (oldLoanForAi.ts, 2026-12-25) ───────────────────────────────────────────────
// Everything the AI opinion is sent, on the first read and again after their answers.
const HELD = 'DECLINE (decline, decline, decline): The previous loan was closed by us with no repayment seen, an unpaid default. The paper has no name on it. Ask: Why was your previous loan closed without repayment?';
const withOldLoan = (plan: boolean) => {
   const w = world({ docs: [send(1), send(2, { created_at: '2026-12-01T03:00:00Z', status: 'done', decision: 'approved', ai_note: HELD, extracted: { ...HISTORY, transactions: [] } })] });
   w.tables.loans = [
      { id: 'old', borrower_user_id: U, loan_amount: 12, total_repayment_amount: 13.2, reason: 'test', loan_status: 'Lent', repayment_status: 'Paid', created_at: '2026-10-01T00:00:00Z',
        funded_at: '2026-10-02T00:00:00Z', due_date: '2026-11-01T00:00:00Z', repaid_at: null, offplatform_settled_at: '2026-12-01T00:00:00Z', refunded_at: '2026-12-01T00:00:00Z' }
   ];
   w.tables.old_loan_plans = plan ? [{ id: 'plan1', user_id: U, old_loan_id: 'old', owed: 13.2, status: 'active' }] : [];
   return w;
};
/** The JSON each AI opinion was asked with. */
const opinionInputs = (sent: string[]) =>
   sent.filter((s) => s.includes('/chat/completions') && s.includes('loans_with_us')).map((s) => {
      const messages = JSON.parse(s.slice(s.indexOf('{'))).messages as Array<{ role: string; content: string }>;
      const said = messages.find((m) => m.role === 'user')!.content;
      return JSON.parse(said.slice(said.indexOf('{'), said.lastIndexOf('}') + 1));
   });

e2e('an old loan we closed: neither the record nor an old wrong note tells the AI it was left unpaid', async () => {
   const w = withOldLoan(true);
   const inputs = opinionInputs(await run(CLEAN.map((t) => line(t)), () => analyseIncomeDocument(w.svc, D(1), 'key')));
   assertEquals(inputs.length, 3);
   for (const i of inputs) {
      assertEquals(i.borrower.loans_with_us[0].status, 'closed by our team, old loan program');
      assertEquals(i.earlier_opinions_on_this_borrower.map((o: Any) => o.said), ['(Verdict and questions left out: they held a loan our team closed on purpose against them.) The paper has no name on it.']);
      assert(!/no repayment seen|unpaid default|DECLINE/.test(JSON.stringify(i)));
   }
   // Again after their answers, with the wrong note on this very send.
   Object.assign(w.doc(), { ai_note: HELD, decision: null, questions: [{ id: 'q1', team: 'x', en: 'x', local: null, kind: 'text' }], answers: [{ id: 'q1', a: 'It is my sideline', at: '2026-12-15T00:00:00Z', via: 'page' }] });
   const again = opinionInputs(await run(CLEAN.map((t) => line(t)), () => reviewWithAnswers(w.svc, D(1), 'key')));
   assertEquals(again.length, 3);
   for (const i of again) assert(!/no repayment seen|unpaid default|DECLINE/.test(JSON.stringify(i)) && i.earlier_opinions_on_this_borrower.length === 1);
});

e2e('a loan closed for another reason: the AI is sent what it was sent before', async () => {
   const w = withOldLoan(false);
   const inputs = opinionInputs(await run(CLEAN.map((t) => line(t)), () => analyseIncomeDocument(w.svc, D(1), 'key')));
   assertEquals(inputs.length, 3);
   for (const i of inputs) assertEquals([i.borrower.loans_with_us[0].status, i.earlier_opinions_on_this_borrower[0].said], ['closed by us, no repayment seen', HELD]);
});

// ── A photo from Messenger that is not proof of income (receiptBets.ts, George 2026-12-25) ─────────────
const RECEIPT = {
   ...HISTORY, readable: false, unreadable_reason: 'Single payment receipt for ₱3,000.00 paid to BingoPlus via Sample Bank, not proof of income',
   doc_type: 'other', holder_name: null, institution: 'Sample Bank', transactions: []
};
const BET_LINE = { ...line('BingoPlus', true, 'BingoPlus'), amount: 3000, dir: 'out', when: '2026-12-24' };
const ASKED = 'Sent on Messenger';
const UNASKED = 'Sent on Messenger · unasked';

e2e('a betting receipt from Messenger: the team gets the alert, the paper still goes, nothing happens to them', async () => {
   for (const note of [ASKED, UNASKED]) {
      const w = world({ access: 'pending', docs: [send(1, { note })] });
      const sent = await run([BET_LINE], () => analyseIncomeDocument(w.svc, D(1), 'key'), RECEIPT);
      const post = sent.filter((s) => s.includes('/sendMessage') && s.includes('BETTING on a photo from Messenger'));
      assertEquals(post.length, 1, note);
      assert(post[0].includes('BingoPlus: ₱3,000 bet in all, 24 Dec.'), post[0]);
      assert(sent.some((s) => s.includes('/sendPhoto')), 'the photo is under it');
      const [row] = w.tables.receipt_bets;
      assertEquals([row.user_id, row.bet_find.php, row.bet_find.counts, row.bet_find.paths, typeof row.told_at], [U, 3000, false, [`${U}/a1.png`], 'string']);
      assertEquals([w.doc(), w.user().loan_access_status], [undefined, 'pending']);
      // Not a word of it to the borrower.
      assert(!/bingo|betting|gambl/i.test(toBorrower(sent)), toBorrower(sent));
      // The same photo once more: no second post.
      w.tables.income_documents.push(send(2, { note }));
      const again = await run([BET_LINE], () => analyseIncomeDocument(w.svc, D(2), 'key'), RECEIPT);
      assertEquals([again.some((s) => s.includes('BETTING on a photo')), w.tables.receipt_bets.length], [false, 1]);
   }
});

e2e('the photo read is down: the reader’s own words still raise it', async () => {
   const w = world({ docs: [send(1, { note: ASKED })] });
   const sent = await run(null, () => analyseIncomeDocument(w.svc, D(1), 'key'), RECEIPT);
   assert(toTeam(sent).includes('BingoPlus: ₱3,000 bet in all.'), toTeam(sent));
   assertEquals(w.doc(), undefined);
});

e2e('an unasked history with one row, to a betting site: told too', async () => {
   const w = world({ docs: [send(1, { note: UNASKED })] });
   const sent = await run([], () => analyseIncomeDocument(w.svc, D(1), 'key'), { ...HISTORY, transactions: [tx('2026-12-20', -300, 'Payment to BingoPlus')] });
   assert(toTeam(sent).includes('BingoPlus: ₱300 bet in all, 20 Dec.'), toTeam(sent));
   assertEquals(w.doc(), undefined);
});

e2e('a receipt from a shop: as before, no alert and nothing saved', async () => {
   for (const note of [ASKED, UNASKED]) {
      const w = world({ docs: [send(1, { note })] });
      const sent = await run([line('Sample Store')], () => analyseIncomeDocument(w.svc, D(1), 'key'), { ...RECEIPT, unreadable_reason: 'Single payment receipt for ₱500.00 paid to Sample Store, not proof of income' });
      assert(!sent.some((s) => s.includes('🎰')), note);
      assertEquals([w.tables.receipt_bets ?? [], w.doc()], [[], undefined]);
   }
});

// ── A paper that says itself it is not real (samplePaper.ts, George 2026-12-26) ──────────────────────────────
const sampleWorld = (over: Any = {}) => {
   proofread = {};
   const w = world(over);
   w.tables.telegram_bot_settings.push({ key: 'sample_papers', value: 'reject' });
   return w;
};
e2e('a sample payslip: nothing counts, no new loans, the team sees the words and they do not', async () => {
   printedLines = ['SAMPLE PAYSLIP • NOT AN OFFICIAL PAYROLL DOCUMENT'];
   try {
      const w = sampleWorld();
      Object.assign(w.user(), { messenger_psid: '123' });
      const sent = await readIt(w);
      const d = w.doc();
      assertEquals([d.decision, d.decided_by, d.risk, d.extracted.readable, d.tier ?? null], ['declined', 'auto (sample paper)', 'red', false, null]);
      assertEquals([flagCodes(d).includes('sample_paper'), w.user().loan_access_status, w.user().loan_access_reject_reason], [true, 'rejected', 'sample_paper']);
      assert(/NOT AN OFFICIAL PAYROLL DOCUMENT/.test(toTeam(sent)));
      assert(!/sample|official payroll|not real/i.test(toBorrower(sent)), toBorrower(sent));
   } finally {
      printedLines = [];
   }
});
e2e('only "sample payslip" in the title: read as usual, and a person decides', async () => {
   printedLines = ['Sample Payslip'];
   try {
      const w = sampleWorld();
      await readIt(w);
      assertEquals([w.doc().verdict, w.doc().decision ?? null, flagCodes(w.doc()).includes('sample_paper_look'), w.user().loan_access_status], ['needs_review', null, true, 'approved']);
   } finally {
      printedLines = [];
   }
});
e2e('a photo made with ChatGPT: turned down, the team reads why, they never do', async () => {
   fileTag = 'trainedAlgorithmicMedia ChatGPT';
   try {
      const w = sampleWorld();
      Object.assign(w.user(), { messenger_psid: '123' });
      const sent = await readIt(w);
      const d = w.doc();
      assertEquals([d.decision, d.decided_by, d.extracted.readable, w.user().loan_access_status], ['declined', 'auto (sample paper)', false, 'rejected']);
      assert(/made with ChatGPT/.test(toTeam(sent)));
      assert(!/chatgpt|\bAI\b|made with|fake/i.test(toBorrower(sent)), toBorrower(sent));
   } finally {
      fileTag = '';
   }
});
e2e('an AI stamp with no ChatGPT in the file is not turned down', async () => {
   fileTag = 'trainedAlgorithmicMedia Google Generative AI';
   try {
      const w = sampleWorld();
      await readIt(w);
      assertEquals([w.doc().decision ?? null, w.user().loan_access_status], [null, 'approved']);
   } finally {
      fileTag = '';
   }
});
e2e('a paper with nothing like that on it goes on as before', async () => {
   const w = sampleWorld();
   await readIt(w);
   assertEquals([w.doc().decision, w.user().loan_access_status], ['approved', 'approved']);
});

Deno.test('betting in the rows, but the photos could not be read: the amount can be more, and they stay "not checked"', () => {
   const rows = { code: GAMBLING_FLAG, severity: 'red' as const, detail: '🎰 Gambling in the history: 1 line (ArionPlay 1). PHP 100 out.' };
   const f = photoFindings(rows, down, at);
   assertEquals([f.red?.detail, f.photos], ['🎰 Gambling in the history: 1 line (ArionPlay 1). PHP 100 out. Not every photo could be read, so it can be more.', 'not_checked']);
   assertEquals(photoFindings(rows, read({}), at).red?.detail, rows.detail);
});

// ── Questions on a file they sent never ask for a paper we hold on another door (fileAsks.ts) ────────────────────────
const onAnotherDoor = (origin: string, extracted: Any, over: Any = {}) => ({
   id: crypto.randomUUID(), user_id: U, origin, slot: null, pre_screening_id: null, doc_type: extracted.doc_type, extracted, created_at: new Date().toISOString(), ...over
});
const DATED_SLIP = { ...SLIP, period_start: '2026-11-16', period_end: '2026-11-30' };

e2e('a history alone is asked for a pay paper, but not when a payslip came at sign-up or on a link, or the list has it', async () => {
   const alone = world({ access: 'pending' });
   await run(null, () => analyseIncomeDocument(alone.svc, D(1), 'key'));
   assertEquals(ids(alone.doc()), ['p4']);
   for (const origin of ['intake_card', 'proof_request', 'statement']) {
      const held = world({ access: 'pending' });
      held.tables.document_scans = [onAnotherDoor(origin, SLIP)];
      await run(null, () => analyseIncomeDocument(held.svc, D(1), 'key'));
      assertEquals(ids(held.doc()), [], origin);
   }
   // The stored copy of this very send, and a payslip nobody could read, are not a pay paper on file.
   const copy = world({ access: 'pending' });
   copy.tables.document_scans = [onAnotherDoor('income_doc', SLIP, { slot: D(1) }), onAnotherDoor('intake_card', { ...SLIP, readable: false })];
   await run(null, () => analyseIncomeDocument(copy.svc, D(1), 'key'));
   assertEquals(ids(copy.doc()), ['p4']);
   // The ONE list has their pay paper (sent on the loan form, a person decides).
   const listed = world({ access: 'pending' });
   listed.svc.rpc = (fn: string) =>
      Promise.resolve({ data: fn === 'still_needed_for' ? { papers: [{ id: 'papers_payslips', label: 'Payslips for the whole month', done: false, state: 'waiting_team', have: [], missing: [], asked: 0 }], asks: [] } : fn === 'gemini_api_key' ? 'test-key' : null, error: null });
   await run(null, () => analyseIncomeDocument(listed.svc, D(1), 'key'));
   assertEquals(ids(listed.doc()), []);
});

e2e('a payslip: the screenshot is asked once for all payslips, and the history not when one on file covers the payday', async () => {
   const first = withId('Ana Demo Cruz');
   await run(null, () => analyseIncomeDocument(first.svc, D(1), 'key'), DATED_SLIP);
   assertEquals(ids(first.doc()), ['p1', 'p2', 'p3']);
   assert(first.doc().questions[2].en.includes('your pay for Nov 16–30'));
   const earlier = (answers: Any[]) => ({ ...send(2, { status: 'done', created_at: new Date(Date.now() - 3_600_000).toISOString() }), doc_type: 'payslip', extracted: DATED_SLIP, questions: [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }], answers });
   // Answered on their other payslip an hour ago: not put to them again. The history step's statement covers the payday.
   const again = withId('Ana Demo Cruz', { docs: [send(1), earlier([{ id: 'p2', a: `photo:${U}/answers/a.jpg` }])] });
   again.tables.document_scans = [onAnotherDoor('statement', HISTORY)];
   await run(null, () => analyseIncomeDocument(again.svc, D(1), 'key'), DATED_SLIP);
   assertEquals(ids(again.doc()), ['p1']);
   // Still open on the older payslip: the newest send carries it, because only its questions are shown.
   const open = withId('Ana Demo Cruz', { docs: [send(1), earlier([])] });
   await run(null, () => analyseIncomeDocument(open.svc, D(1), 'key'), DATED_SLIP);
   assertEquals(ids(open.doc()), ['p1', 'p2', 'p3']);
   // "cash" typed to the history question on the other payslip: the team has that.
   const cash = withId('Ana Demo Cruz', { docs: [send(1), earlier([{ id: 'p3', a: 'cash' }])] });
   await run(null, () => analyseIncomeDocument(cash.svc, D(1), 'key'), DATED_SLIP);
   assertEquals(ids(cash.doc()), ['p1', 'p2']);
});

e2e('our database does not say whether another account sent it: no automatic yes, the team is told, they are not', async () => {
   proofread = {};
   const good = world();
   await readIt(good);
   assertEquals([good.doc().decision, flagCodes(good.doc()).includes('other_accounts_not_checked')], ['approved', false]);
   const w = world();
   const from = w.svc.from.bind(w.svc);
   const none: Any = new Proxy({}, { get: (_t, k) => (k === 'then' ? (ok: Any) => ok({ data: null, error: { message: 'timeout' } }) : () => none) });
   const svc = { ...w.svc, rpc: w.svc.rpc, storage: w.svc.storage, from: (table: string) => {
      const q = from(table);
      return new Proxy(q, { get: (t, k: string) => (k === 'select' ? (...a: Any[]) => {
         const next = t.select(...a);
         return new Proxy(next, { get: (n, j: string) => (j === 'overlaps' ? () => none : typeof n[j] === 'function' ? n[j].bind(n) : n[j]) });
      } : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) });
   } } as Any;
   const sent = await run(CLEAN.map((t) => line(t)), () => analyseIncomeDocument(svc, D(1), 'key'));
   const d = w.doc();
   assertEquals([d.decision ?? null, flagCodes(d).includes('other_accounts_not_checked')], [null, true]);
   assertEquals(d.checks.find((c: Any) => c.key === 'unique').status, 'skip');
   assert(!/another account|other account/i.test(toBorrower(sent)));
});

e2e('their answers would approve it, and nobody looked for changed numbers yet: the yes waits for that look', async () => {
   proofread = {};
   const photos = CLEAN.map((t) => line(t));
   for (const on of [true, false]) {
      const w = world();
      await run(photos, () => analyseIncomeDocument(w.svc, D(1), 'key'));
      assertEquals(w.doc().decision, 'approved', 'the switch was off then');
      Object.assign(w.doc(), { decision: null, decided_by: null, questions: [{ id: 'q1', en: 'Who pays you?' }], answers: [{ id: 'q1', a: 'Test Employer' }], answered_at: new Date().toISOString(), answers_reviewed_at: null });
      if (on) w.tables.telegram_bot_settings.push({ key: 'changed_numbers', value: 'on' });
      const sent = await run(photos, () => reviewWithAnswers(w.svc, D(1), 'key'));
      const d = w.doc();
      assertEquals([d.decision ?? null, flagCodes(d).includes('numbers_not_checked'), d.checks.some((c: Any) => c.held_yes)], [on ? null : 'approved', on, on]);
      if (on) assert(!/look changed|not looked at/i.test(toBorrower(sent)));
   }
});

e2e('Claude is the reader, and the pictures were read by the backup reader: a person looks, they are told nothing; read by Claude it approves itself', async () => {
   proofread = {};
   const photos = CLEAN.map((t) => line(t));
   try {
      // failed = Claude could not; 21 hours = no batch came; answered = Claude read it; null = Gemini is the reader.
      const old = new Date(Date.now() - 21 * 3_600_000).toISOString();
      for (const [row, marked] of [[{ status: 'failed', answer: null }, true], [{ status: 'waiting', answer: null, asked_at: old }, true], [{ status: 'answered', answer: HISTORY }, false], [null, false]] as Any[]) {
         const w = world();
         w.tables.telegram_bot_settings.push({ key: 'statement_photo_reader', value: 'gemini' }, ...(row ? [{ key: 'paper_reader', value: 'claude' }, { key: 'paper_retry', value: 'on' }] : []));
         setLineStore({ on: () => Promise.resolve(!!row), find: () => Promise.resolve(row), add: () => Promise.resolve() });
         const sent = await run(photos, () => analyseIncomeDocument(w.svc, D(1), 'key'));
         const d = w.doc();
         const label = JSON.stringify(row?.status ?? 'gemini');
         assertEquals([d.decision ?? null, flagCodes(d).includes('backup_reader_only'), d.extracted.backup_read ?? false, d.checks.some((c: Any) => c.held_yes)], [marked ? null : 'approved', marked, marked, false], label);
         assertEquals([d.verdict, d.checks.find((c: Any) => c.key === 'authentic').status], marked ? ['needs_review', 'skip'] : ['looks_good', 'pass'], label);
         assert(!/backup reader|changed number/i.test(toBorrower(sent) + toOpinion(sent)), label);
         if (marked) assert(/backup reader, which does not see changed numbers/.test(toTeam(sent)), label);
      }
   } finally {
      setLineStore(null);
   }
});

// ── one paper, one post (postedCard.ts) ──
const team = (sent: string[]) => sent.filter((s) => s.includes('api.telegram.org') && s.includes('/sendMessage ')).map((s) => JSON.parse(s.slice(s.indexOf(' {') + 1)) as { chat_id: string; text: string; reply_to_message_id?: number; reply_markup?: unknown });
e2e('one result card: under their open pre-screening card, with one line in the paper’s own thread', async () => {
   const withCard = (decision: string | null) => {
      const w = world();
      w.tables.pre_screenings = [{ user_id: U, created_at: new Date().toISOString(), team_card: { chat: '-2', msg: 77 }, team_decision: decision }];
      return w;
   };
   const posts = team(await run(CLEAN.map((t) => line(t)), () => analyseIncomeDocument(withCard(null).svc, D(1), 'key')));
   assertEquals(posts.map((p) => p.chat_id), ['-1', '-2', '-1']);
   assert(posts[0].text.startsWith('📄 Proof of income from Ana Cruz'), posts[0].text);
   // The card with its buttons is where the team decides: under the pre-screening card.
   assertEquals(posts[1].reply_to_message_id, 77);
   assert(posts[1].reply_markup, 'the card under the pre-screening card has the buttons');
   // The paper's own thread gets one line, no buttons.
   assertEquals([posts[2].reply_to_message_id, posts[2].reply_markup], [1, undefined]);
   assertEquals(posts[2].text, `📄 Paper read: ${posts[1].text.split('\n')[0]}\nThe card is under their pre-screening card.`);
   // Both in one group (their kinds have the same area, 2027-01-01): still under the pre-screening card, and no line about it.
   const one = withCard(null);
   one.tables.pre_screenings[0].team_card.chat = '-1';
   assertEquals(team(await run(CLEAN.map((t) => line(t)), () => analyseIncomeDocument(one.svc, D(1), 'key'))).map((p) => [p.chat_id, p.reply_to_message_id]), [['-1', undefined], ['-1', 77]]);
   // Decided already, or no card: the card goes under the paper's first post, nothing in the other group.
   assertEquals(team(await run(CLEAN.map((t) => line(t)), () => analyseIncomeDocument(withCard('good').svc, D(1), 'key'))).map((p) => p.chat_id), ['-1', '-1']);
});
e2e('the same paper read again: the first post and its files never go out twice', async () => {
   const w = world();
   const files = (sent: string[]) => sent.filter((s) => /\/send(Photo|MediaGroup|Document) /.test(s)).length;
   const one = await run(CLEAN.map((t) => line(t)), () => analyseIncomeDocument(w.svc, D(1), 'key'));
   assertEquals([team(one).length, files(one)], [2, 1]);
   for (const opts of [{}, { retry: 1 }, { typedPassword: 'x' }]) {
      Object.assign(w.doc(), { status: 'pending', decision: null, verdict: null });
      const sent = await run(CLEAN.map((t) => line(t)), () => analyseIncomeDocument(w.svc, D(1), 'key', opts));
      assertEquals([team(sent).length, team(sent)[0].reply_to_message_id, files(sent)], [1, 1, 0], JSON.stringify(opts));
   }
   // Posted before we kept its place: the password still brings no second first post.
   const old = world();
   const typed = await run(CLEAN.map((t) => line(t)), () => analyseIncomeDocument(old.svc, D(1), 'key', { typedPassword: 'x' }));
   assertEquals([team(typed).length, files(typed)], [1, 0]);
});
Deno.test('the line under the pre-screening card says how it ended, not who it is for', () => {
   assertEquals(paperReadLine('👉 YOUR DECISION · Maria Santos · betting was found\n\nmore'), '📄 Paper read: 👉 YOUR DECISION · Maria Santos · betting was found');
   assertEquals(paperReadLine(`${BLOCKED_LINE}\n⚠️ Needs your review: unreadable`), '📄 Paper read: ⚠️ Needs your review: unreadable');
   assertEquals(openScreeningCard({ team_card: { chat: -2, msg: 5 }, team_decision: null }), { chat: -2, msg: 5 });
   assertEquals(openScreeningCard({ team_card: { chat: -2, msg: 5 }, team_decision: 'good' }), null);
   assertEquals(openScreeningCard(null), null);
});
