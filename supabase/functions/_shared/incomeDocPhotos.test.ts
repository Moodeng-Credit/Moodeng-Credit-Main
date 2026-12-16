// deno test --no-check -A supabase/functions/_shared/incomeDocPhotos.test.ts
// Photos of a money history sent as proof of income, read line by line for betting (2026-12-16): what each answer means
// for the send, and the whole read with a made-up person, a stubbed DeepSeek and a stubbed Gemini.
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { GAMBLING_HOLD_FLAGS, GAMBLING_MAYBE_FLAG, GAMBLING_UNCHECKED_FLAG, gamblingHeld, photoFindings, photosLeftUnchecked, within, withPhotoNotes } from './incomeDocPhotos.ts';
import type { PhotoCheck } from './statementGambling.ts';

for (const [k, v] of Object.entries({ SUPABASE_URL: 'https://stub.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k', TELEGRAM_API_TOKEN: 't', SENDPULSE_API_KEY: 'sp' })) Deno.env.set(k, v);
const { analyseIncomeDocument, gamblingCheck, GAMBLING_FLAG, reviewWithAnswers, scoreParts } = await import('./incomeDocs.ts');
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
         if (patch) for (const r of hit) Object.assign(r, patch);
         return one ? (hit[0] ? pick(hit[0]) : null) : hit.map(pick);
      };
      const known: Any = {
         select: (c?: string) => (cols = c && /^[\w\s,]+$/.test(c) ? c.split(',').map((x) => x.trim()) : null),
         update: (p: Any) => (patch = p),
         upsert: (r: Any) => (ins = r),
         insert: (r: Any) => (ins = r),
         eq: (k: string, v: unknown) => tests.push((r) => r[k] === v),
         neq: (k: string, v: unknown) => tests.push((r) => r[k] !== v),
         in: (k: string, v: unknown[]) => tests.push((r) => v.includes(r[k])),
         is: (k: string, v: unknown) => tests.push((r) => (r[k] ?? null) === v),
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
            download: () => Promise.resolve({ data: new Blob([PNG], { type: 'image/png' }), error: null }),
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
/** `gemini`: the lines it copies, or null when it is out of credit. */
const run = async (gemini: Any[] | null, fn: () => Promise<unknown>, history: Any = HISTORY) => {
   const sent: string[] = [];
   const real = globalThis.fetch;
   globalThis.fetch = ((u: Any, i: Any) => {
      const url = String(typeof u === 'string' ? u : (u.url ?? u));
      const body = String(i?.body ?? '');
      sent.push(`${url} ${body}`);
      if (url.includes('generativelanguage')) {
         if (!gemini) return Promise.resolve(new Response('{"error":{"code":402,"message":"credit"}}', { status: 402 }));
         return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ lines: gemini }) }] } }] })));
      }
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
   }
   return sent;
};
const gemini = (sent: string[]) => sent.filter((s) => s.includes('generativelanguage'));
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

e2e('whole read, Gemini down: told to the team, not approved, nobody turned down', async () => {
   const w = world({ access: 'pending' });
   const sent = await run(null, () => analyseIncomeDocument(w.svc, D(1), 'key'));
   assertEquals([check(w.doc()).status, check(w.doc()).photos, flagsOf(w.doc())], ['warn', 'not_checked', [GAMBLING_UNCHECKED_FLAG]]);
   assertEquals([w.doc().decision ?? null, w.doc().verdict, w.user().loan_access_status], [null, 'needs_review', 'pending']);
   assert(/couldn’t be checked for gambling/.test(toTeam(sent)));
   assert(!/No gambling ✅|✅ No gambling/.test(toTeam(sent)));
});

e2e('whole read, a listed name only the photo read saw: the existing rule turns a new person down', async () => {
   const w = world({ access: 'pending' });
   await run([...CLEAN.map((t) => line(t)), line('Payment to ArionPlay 100.00', true, 'ArionPlay')], () => analyseIncomeDocument(w.svc, D(1), 'key'));
   assertEquals([check(w.doc()).status, flagsOf(w.doc())], ['fail', [GAMBLING_FLAG]]);
   assertEquals([w.doc().decision, w.doc().decided_by, w.user().loan_access_status], ['declined', GAMBLING_DECIDED_BY, 'rejected']);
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
