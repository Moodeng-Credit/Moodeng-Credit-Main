// The try door (paperTry.ts): a made-up paper through the whole flow, and nothing leaves. Faked AIs, no network.
import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';

import { claudeInstead, LINE_BUCKET, setLineStore } from './claudeLine.ts';
import { alertGeminiFailure } from './geminiAlert.ts';
import { lateLook } from './lateLooks.ts';
import { setMainAi } from './mainAi.ts';
import { NOT_RUN, paperTry, TRY_MAX_FILES, TRY_USER, tryInput } from './paperTry.ts';
import { memoryDb, valueAt } from './paperTryDb.ts';
import { apart, nothingLeaves, type Try } from './paperTryNet.ts';
import { makeStatementPdf } from './statementPdf.test-helper.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const HOUSE = 'https://house.test';
Deno.env.set('SUPABASE_URL', HOUSE);
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service');
Deno.env.set('DEEPSEEK_API_KEY', 'ds-key');
Deno.env.set('TELEGRAM_API_TOKEN', 'secret-token');
Deno.env.set('DISCORD_KYC_WEBHOOK_URL', 'https://discord.com/api/webhooks/1/secret-hook');

const day = (n: number) => new Date(Date.now() + 8 * 3_600_000 - n * 86_400_000).toISOString().slice(0, 10);
const tx = (date: string, amount: number, description: string) => ({ date, amount, description, balance: null, page: 1, source_text: `${date} ${description} ${amount}` });
const history = (from: number, to: number, more: Any = {}) => ({
   readable: true, unreadable_reason: null, doc_type: 'gcash_history', holder_name: 'Maria Santos', institution: 'GCash', institution_shown: 'yes', currency: 'PHP', period_start: day(from), period_end: day(to),
   opening_balance: null, closing_balance: null, payslip: null, payslips: [], fields: [], visual_anomalies: [], id_numbers: [], money_cut_off: false, list_top: 'shown',
   transactions: Array.from({ length: from - to + 1 }, (_, i) => tx(day(from - i), i % 15 ? -120 - i : 9000, i % 15 ? `Payment to Test Store ${i}` : 'Received from Test Employer')), ...more
});
const OPINION = { verdict: 'lend', note: 'LEAN LEND. Pay comes in.', direction: 'LEAN LEND', ask: [], questions: [], repay_chance: 88, reasons: [], mismatches: [] };
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const PNG = (n: number) => b64(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n, 7, 7]));
const photo = (n = 1) => ({ name: `screen-${n}.png`, mime: 'image/png', base64: PNG(n) });

/** The real database: it can be read where the door may read, and anything else is a failed test. */
const house = (more: Any[] = []) => {
   const touched: string[] = [];
   const rows: Record<string, Any[]> = {
      telegram_bot_settings: [
         { key: 'kyc_alert_chat_id', value: '-100777' }, { key: 'fraud_alert_chat_id', value: '-100888' }, { key: 'paper_reader', value: 'claude' }, { key: 'paper_retry', value: 'on' },
         { key: 'statement_photo_reader', value: 'gemini' }, { key: 'document_scans', value: 'on' }, { key: 'payslip_month', value: 'on' }, ...more
      ],
      ai_brain_lessons: []
   };
   const svc = {
      from: (table: string) => ({
         select: () => (touched.push(`read ${table}`), { limit: () => Promise.resolve(rows[table] ? { data: rows[table], error: null } : { data: null, error: { message: `may not read ${table}` } }) }),
         ...Object.fromEntries(['insert', 'update', 'upsert', 'delete'].map((op) => [op, () => { throw new Error(`WROTE ${op} ${table}`); }]))
      }),
      rpc: (fn: string) => {
         if (fn !== 'gemini_api_key') throw new Error(`CALLED ${fn}`);
         touched.push(`rpc ${fn}`);
         return Promise.resolve({ data: 'gem-key', error: null });
      },
      get storage() { throw new Error('OPENED storage'); }
   } as Any;
   return { svc, touched };
};
/** The AIs. `paper` = what the readers see; a function gets the body. */
const ais = (paper: Any, marks: Any[] = [], print: (() => Any) | null = null) => {
   const calls: string[] = [];
   const net = ((u: Any, init: Any) => {
      const url = String(u);
      const body = String(init?.body ?? '');
      calls.push(url.split('?')[0]);
      if (url.startsWith(`${HOUSE}/rest/v1/telegram_bot_settings`)) return Promise.resolve(Response.json([{ key: 'main_ai', value: 'off' }]));
      if (url.startsWith(`${HOUSE}/rest/v1/rpc/gemini_api_key`)) return Promise.resolve(Response.json('gem-key'));
      // The look for "SAMPLE" (samplePaper.ts): null = no answer.
      if (print && body.includes('You copy printed text from photos of papers')) {
         const said = print();
         return Promise.resolve(said ? Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(said) }] } }] }) : new Response('busy', { status: 503 }));
      }
      const seen = typeof paper === 'function' ? paper(body) : paper;
      const isReader = body.includes('You read proof-of-income documents');
      // The AI that looks at a link as a whole.
      if (body.includes('FILES YOU') || body.includes('"unseen": all of its files')) return Promise.resolve(Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ lines: ['A GCash history, 1 to 12 Dec.'], worry: 'none', papers: marks }) }] } }], usageMetadata: {}, choices: [{ message: { content: JSON.stringify({ lines: ['A GCash history.'], worry: 'none', papers: marks }) }, finish_reason: 'stop' }] }));
      const lines = { lines: [{ text: 'Payment to Test Store 120.00', amount: 120, dir: 'out', betting: false, name: null }], worry: 'none', papers: marks };
      if (url.includes('googleapis')) return Promise.resolve(Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(isReader ? seen : lines) }] } }], usageMetadata: {} }));
      return Promise.resolve(Response.json({ choices: [{ message: { content: JSON.stringify(isReader ? seen : { ...OPINION, ...lines }) }, finish_reason: 'stop' }] }));
   }) as typeof fetch;
   return { net, calls };
};
const go = async (body: Any, paper: Any, marks: Any[] = [], settings: Any[] = [], print: (() => Any) | null = null) => {
   const h = house(settings);
   const a = ais(paper, marks, print);
   const out: Any = await paperTry(body, { svc: h.svc, apiKey: 'ds-key', net: a.net });
   // Whatever the door: only the AIs and the settings were reached, and nothing in the answer opens anything.
   for (const url of a.calls) assert(/^https:\/\/(generativelanguage\.googleapis\.com|api\.deepseek\.com)\//.test(url) || url === `${HOUSE}/rest/v1/telegram_bot_settings` || url === `${HOUSE}/rest/v1/rpc/gemini_api_key`, url);
   assertEquals([...new Set(h.touched)].filter((x) => !['read telegram_bot_settings', 'read ai_brain_lessons', 'rpc gemini_api_key'].includes(x)), []);
   const text = JSON.stringify(out);
   for (const secret of ['gem-key', 'ds-key', 'secret-token', 'secret-hook', '-100777', '-100888', '"service"']) assert(!text.includes(secret), secret);
   return out;
};
const t = (name: string, fn: () => Promise<void>) => Deno.test({ name, fn, sanitizeOps: false, sanitizeResources: false });

t('the loan form, a good month: read, checked, decided, told; nothing written anywhere', async () => {
   const out = await go({ files: [photo()], door: 'form', paper: 'papers_history', amount: 20 }, history(29, 0));
   assertEquals([out.status, out.ok, out.nothing_saved, out.error], [200, true, true, undefined]);
   assertEquals([out.readable, out.doc_type, out.extracted.list_top, out.extracted.transactions.length], [true, 'gcash_history', 'shown', 30]);
   assert(out.verdict && out.checks.length && Array.isArray(out.flags));
   const [row] = out.saved.income_documents;
   assertEquals([out.switches.payslip_month, out.switches.document_scans, out.switches.paper_checks], ['on', 'on', null]);
   assertEquals([row.user_id, row.status, row.requested_amount, out.saved.paper_sends[0].paper], [TRY_USER, 'done', 20, 'papers_history']);
   assert(out.to_team.some((s: Any) => s.text.includes('Proof of income from')) && out.to_team.some((s: Any) => s.files === 1));
   assert(out.would_write.some((w: Any) => w.table === 'income_documents' && w.op === 'update'));
   assertEquals(out.not_run, NOT_RUN);
   // The line of Claude is never asked, though it is the reader on live.
   assert(!out.refused.some((r: string) => r.includes('claude_line')), out.refused.join());
});

t('a list too old: the words the person would get, and a second try that knows the first', async () => {
   const first = await go({ files: [photo()], door: 'form', paper: 'papers_history' }, history(120, 90));
   assertEquals([first.verdict, first.resend_reason], ['resend', 'old_document']);
   assertEquals(first.to_person.length, 1);
   assert(first.to_person[0].text.length > 20 && first.to_person[0].buttons.length === 1);
   const second = await go({ files: [photo(2)], door: 'form', paper: 'papers_history', before: [first.saved] }, history(29, 0));
   assertEquals([second.ok, second.verdict === 'resend', second.saved.income_documents.length], [true, false, 1]);
   assert(second.saved.income_documents[0].id !== first.saved.income_documents[0].id);
   // The same file again is known from the first try: not read again, and a person decides.
   const same = await go({ files: [photo()], door: 'form', paper: 'papers_history', before: [first.saved] }, history(29, 0));
   assertEquals(same.verdict, 'needs_review');
   assert(same.to_team.some((s: Any) => s.text.includes('Same file they sent')));
});

t('a payslip: asked again only when the reader names the net pay as covered; no copied words = one line for the team', async () => {
   const slip = (more: Any) => {
      const pay = { employer: 'Test Employer', gross_pay: 20000, total_deductions: 1500, net_pay: 18500, deduction_sections: [], ...more };
      return { ...history(30, 1, { doc_type: 'payslip', institution: null, transactions: [] }), payslip: pay, payslips: [{ ...pay, period_start: day(30), period_end: day(1), frequency: 'monthly' }] };
   };
   const send = (more: Any) => go({ files: [photo()], door: 'form', paper: 'papers_payslips' }, slip(more), [], [{ key: 'unread_photo_blocks', value: 'on' }]);
   const line = (out: Any) => String(out.memo).split('the reader copied no printed words').length - 1;
   const covered = await send({ hidden: ['net_pay'], net_pay_text: '' });
   assertEquals([covered.verdict, covered.resend_reason, covered.extracted.net_pay_hidden, covered.to_person.length], ['resend', 'unreadable', true, 1]);
   const bare = await send({ net_pay_text: '' });
   assert(bare.verdict !== 'resend' && bare.resend_reason == null, `${bare.verdict} ${bare.resend_reason}`);
   assertEquals([bare.readable, bare.extracted.payslip.net_pay, line(bare)], [true, 18500, 1]);
   // Claude's batch may not know the new keys: the same as before them.
   const old = await send({});
   assertEquals([old.verdict, old.extracted.payslip.net_pay, line(old)], [bare.verdict, 18500, 0]);
});

t('Documents keeps what they picked; Messenger takes away a photo that is no proof', async () => {
   const docs = await go({ files: [photo()], door: 'documents', paper: 'papers_history', kind: 'GCash or Maya history', words: 'eto po' }, history(29, 0));
   assertEquals(docs.saved.income_documents[0].note, 'I have a job · GCash or Maya history — eto po');
   assertEquals(docs.saved.paper_sends, []);
   const chat = await go({ files: [photo()], door: 'messenger', paper: 'papers_history' }, { ...history(1, 0), readable: false, unreadable_reason: 'A selfie, not a financial document', doc_type: 'other', transactions: [] });
   assertEquals([chat.ok, chat.dropped, chat.saved.income_documents], [true, true, []]);
});

t('a link: the read of the link, the copies of its files, and a second send on the same link', async () => {
   const marks = [{ n: 1, mark: 'ok' }];
   const out = await go({ files: [photo(1), photo(2)], door: 'link', paper: 'papers_history' }, history(29, 18), marks);
   assertEquals([out.ok, out.error, out.saved.income_documents], [true, undefined, []]);
   const [link] = out.saved.proof_requests;
   assertEquals([link.status, link.files.length, link.items[0].id, link.submit_count], ['submitted', 2, 'papers_history', 1]);
   assert(link.ai_read?.at, 'the link was read');
   assertEquals([out.saved.document_scans.length, out.saved.document_scans[0].slot, out.saved.document_scans[0].extracted.doc_type], [1, link.id, 'gcash_history']);
   const again = await go({ files: [photo(3)], earlier_files: [photo(1), photo(2)], door: 'link', paper: 'papers_history', before: [{ ...out.saved, proof_requests: [{ ...link, review: 'ask_again', reviewed_by: 'Papers ask again', reviewed_at: new Date().toISOString(), status: 'open' }] }] }, history(17, 0), marks);
   assertEquals([again.saved.proof_requests[0].id, again.saved.proof_requests[0].files.length, again.saved.proof_requests[0].submit_count], [link.id, 3, 2]);
   // Read again with all its files, as on live.
   assertEquals([again.saved.document_scans.length, again.saved.document_scans[0].paths.length], [1, 3]);
   assertStringIncludes(String(tryInput({ files: [photo(3)], door: 'link', paper: 'papers_history', before: [out.saved] })), 'the 2 files already on that link');
});

t('a locked PDF: asked for the password, and read once it is typed; the password is nowhere in the answer', async () => {
   const pdf = { name: 'history.pdf', mime: 'application/pdf', base64: b64(makeStatementPdf(['GCash Transaction History', ...Array.from({ length: 30 }, (_, i) => `${day(29 - i)} Received from Test Employer 400.00`)], 'opensesame99')) };
   const locked = await go({ files: [pdf], door: 'form', paper: 'papers_history' }, history(29, 0));
   assertEquals([locked.verdict, locked.resend_reason], ['resend', 'password_protected']);
   const open = await go({ files: [pdf], door: 'form', paper: 'papers_history', password: 'opensesame99' }, history(29, 0));
   assertEquals([open.readable, open.extracted?.transactions.length], [true, 30]);
   assert(!JSON.stringify(open).includes('opensesame99'));
});

Deno.test('the body: what is refused, and why', () => {
   const ok = { files: [photo()], door: 'form', paper: 'papers_history' };
   assert(typeof tryInput(ok) === 'object');
   for (const [body, why] of [
      [null, 'object'], [[], 'object'], [{ ...ok, door: 'admin' }, 'door'], [{ ...ok, paper: 'x' }, 'paper'], [{ ...ok, user_id: 'somebody' }, 'not known: user_id'], [{ ...ok, id: 'x' }, 'not known: id'],
      [{ ...ok, paper: 'papers_bill' }, 'only on a link'], [{ ...ok, files: [] }, 'files'], [{ ...ok, files: Array(TRY_MAX_FILES + 1).fill(photo()) }, 'files'],
      [{ ...ok, files: [{ ...photo(), mime: 'text/html' }] }, 'mime'], [{ ...ok, files: [{ ...photo(), base64: '***' }] }, 'base64'], [{ ...ok, files: [{ ...photo(), base64: 'A'.repeat(17_000_000) }] }, '12 MB']
   ] as Any[]) assertStringIncludes(String(tryInput(body)), why);
   // Rows of another try always become the stand-in's.
   assertEquals((tryInput({ ...ok, before: [{ income_documents: [{ id: 'a', user_id: 'somebody real' }] }] }) as Any).before.income_documents[0].user_id, TRY_USER);
});

t('the guard: outside a try nothing changes; inside, everything but the AIs is refused, also what is left behind', async () => {
   const server = Deno.serve({ port: 0, onListen: () => {} }, () => new Response('through'));
   const here = `http://localhost:${(server.addr as Deno.NetAddr).port}/`;
   assertEquals(await (await fetch(here)).text(), 'through');
   const one: Try = { said: [], refused: [], ai: 0, busy: 0, touched: 0, net: (() => Promise.resolve(new Response('ai'))) as typeof fetch };
   let later: Promise<number> | null = null;
   await nothingLeaves(one, async () => {
      assertEquals((await fetch(here)).status, 503);
      for (const [url, method] of [
         [`${HOUSE}/rest/v1/users`, 'GET'], [`${HOUSE}/rest/v1/telegram_bot_settings`, 'PATCH'], [`${HOUSE}/rest/v1/ai_usage`, 'POST'], [`${HOUSE}/functions/v1/kyc-cross-check`, 'POST'],
         ['https://api.deepseek.com/user/balance', 'GET'], ['https://generativelanguage.googleapis.com/upload/v1beta/files', 'POST'], ['https://api.sendpulse.com/oauth/access_token', 'POST']
      ]) assertEquals((await fetch(url, { method })).status, 503, url);
      assertEquals(await (await fetch('https://api.deepseek.com/chat/completions', { method: 'POST' })).text(), 'ai');
      await alertGeminiFailure('a try', 402);
      later = new Promise((ok) => setTimeout(async () => ok((await fetch(here)).status), 50));
   });
   assertEquals(await later, 503);
   assertEquals([one.ai, one.said.length], [1, 0]);
   assertEquals(await (await fetch(here)).text(), 'through');
   await server.shutdown();
});

t('another request never becomes part of a try, also when a try loaded a module for the first time', async () => {
   const on = () => (globalThis as Any).paperTryOn();
   const seen = { bare: 0, apart: 0, all: 0 };
   // As kyc-cross-check does it, next to a server that does not.
   const servers = [(req: Request) => (seen.bare += Number(on()), req.text().then(() => new Response('x'))), (req: Request) => apart(async () => { seen.apart += Number(on()); await req.text(); await new Promise((r) => setTimeout(r, 1)); seen.apart += Number(on()); seen.all++; return new Response('x'); })]
      .map((h) => Deno.serve({ port: 0, onListen: () => {} }, h));
   const ask = () => new Deno.Command(Deno.execPath(), { args: ['eval', `for (const p of [${servers.map((s) => (s.addr as Deno.NetAddr).port)}]) await Promise.all(Array.from({ length: 20 }, () => fetch('http://localhost:' + p, { method: 'POST', body: 'x' }).then((r) => r.text())))`] }).output();
   // After every try of this file, the locked PDF too: nothing was left behind.
   await ask();
   assertEquals(seen, { bare: 0, apart: 0, all: 20 });
   // A module that warm() does not know: the bare server is lost, ours is not.
   const one: Try = { said: [], refused: [], ai: 0, busy: 0, touched: 0 };
   await nothingLeaves(one, async () => void (await import(`data:text/javascript,export default ${Date.now()}`)));
   await ask();
   assertEquals([seen.apart, seen.all], [0, 40]);
   assert(seen.bare > 0, 'Deno does this no more: apart() may not be needed');
   await Promise.all(servers.map((s) => s.shutdown()));
});

t('it takes too long: what was there, and it says so', async () => {
   const h = house();
   const never = ((u: Any) => (String(u).startsWith(HOUSE) ? Promise.resolve(Response.json([])) : new Promise(() => undefined))) as typeof fetch;
   const out: Any = await paperTry({ files: [photo()], door: 'form', paper: 'papers_history' }, { svc: h.svc, apiKey: 'k', net: never, ms: 1200 });
   assertEquals([out.status, out.ok, out.saved.income_documents[0].status], [504, false, 'processing']);
});

Deno.test('the stand-in database answers as the real one, and says when it can not', async () => {
   const m = memoryDb({ users: [{ id: 'u', market: 'PH' }], docs: [{ id: 'a', user_id: 'u', n: 1, at: '2026-12-01T00:00:00+00:00', x: { y: 'z' }, tags: ['p'] }, { id: 'b', user_id: 'u', n: 2, at: '2026-12-02T00:00:00Z', x: null, tags: [] }] }, {});
   const ids = async (q: Any) => ((await q).data as Any[]).map((r) => r.id).join('');
   const d = () => m.svc.from('docs').select('id');
   assertEquals([await ids(d().gt('n', 1)), await ids(d().order('n', { ascending: false })), await ids(d().in('id', ['a', 'c'])), await ids(d().not('x', 'is', null)), await ids(d().contains('tags', ['p'])), await ids(d().overlaps('tags', ['p', 'q'])), await ids(d().or('n.eq.2,x->y.not.is.null')), await ids(d().gte('at', '2026-12-02T00:00:00.000Z')), await ids(d().limit(1))], ['b', 'ba', 'a', 'a', 'a', 'a', 'ab', 'b', 'a']);
   assertEquals((await m.svc.from('docs').select('v:x->>y, who:users!docs_user_id_fkey(market)').eq('id', 'a').maybeSingle()).data, { v: 'z', who: { market: 'PH' } });
   assertEquals((await m.svc.from('docs').select('id', { count: 'exact', head: true })).count, 2);
   assertEquals([valueAt({ a: { b: 1 } }, 'a->>b'), valueAt({}, 'a->b')], ['1', null]);
   await m.svc.from('docs').update({ n: 9 }).eq('id', 'a');
   assertEquals([(m.tables.docs[0] as Any).n, m.writes], [9, [{ table: 'docs', op: 'update', rows: 1, keys: ['n'] }]]);
   let said = '';
   try {
      await m.svc.from('docs').select('id').textSearch('a', 'b');
   } catch (err) {
      said = String(err);
   }
   assertStringIncludes(said, 'does not know .textSearch()');
});

/** The answer without what is another one each time (ids, times, seconds) and without who read it. */
const NOT_STEADY = new Set(['seconds', 'read_by', 'model', 'ai_calls', 'ask', 'used', 'to_gemini', 'not_used', 'asked_and_empty', 'read_tries', 'read_retry_at']);
const steady = (v: Any): Any =>
   Array.isArray(v)
      ? v.map(steady)
      : v && typeof v === 'object'
        ? Object.fromEntries(Object.entries(v).filter(([k]) => !NOT_STEADY.has(k)).map(([k, x]) => [k, k === 'would_write' ? (x as Any[]).map((w) => [w.table, w.op, w.rows].join()).sort() : steady(x)]))
        : typeof v === 'string'
          ? v.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, 'id').replace(/try-[0-9a-f]{8}/g, 'try').replace(/\d{4}-\d\d-\d\dT[\d:.]+(?:Z|\+00:00)/g, 'time')
          : v;
const TWO = [photo(1), photo(2)];
const READS = [history(29, 15), history(14, 0)];
/** What a reader sees on each of the two photos, and how many times one was asked. */
const byPhoto = () => {
   const seen = { n: 0 };
   return { seen, paper: (body: string) => ((seen.n += body.includes('You read proof-of-income documents') ? 1 : 0), body.includes('Photo 2 of 2') ? READS[1] : READS[0]) };
};

t('question_only: the questions of the line as the batch gets them; no AI is asked, nothing is written', async () => {
   const { seen, paper } = byPhoto();
   const out = await go({ files: TWO, door: 'form', paper: 'papers_history', question_only: true }, paper);
   assertEquals([out.status, out.ok, out.error, out.question_only, out.nothing_saved, out.ai_calls, seen.n], [200, true, undefined, true, true, 0, 0]);
   assertEquals([out.ask.length, out.used, out.to_gemini, out.not_used], [2, [], [], []]);
   for (const [i, q] of out.ask.entries()) {
      assertEquals([q.files.length, q.files[0].sent, q.files[0].mime], [1, i, 'image/png']);
      assertStringIncludes(q.system, 'You read proof-of-income documents');
      assert(!q.system.startsWith('Today is'), 'the day is put on top by line.py, from the day it was asked');
      assertEquals(q.turns[0].parts[1], { file: q.files[0].name, mime: 'image/png' });
      assertStringIncludes(q.turns[0].parts[0].text, `Photo ${i + 1} of 2 (screen-${i + 1}.png)`);
      assertEquals(q.hash.length, 64);
   }
   // Nothing of a decision, a message or a row in it.
   for (const key of ['saved', 'verdict', 'to_person', 'would_write']) assertEquals(key in out, false, key);
   // The same send again asks the same questions: the answers can be given by their hash.
   const again = await go({ files: TWO, door: 'form', paper: 'papers_history', question_only: true }, paper);
   assertEquals(again.ask.map((q: Any) => q.hash), out.ask.map((q: Any) => q.hash));
});

t('reads: the given answers go through the whole flow, and it ends as when Gemini gave the same ones', async () => {
   const body = { files: TWO, door: 'form', paper: 'papers_history', amount: 20 };
   const gemini = await go(body, byPhoto().paper);
   const { ask } = await go({ ...body, question_only: true }, READS[0]);
   const { seen, paper } = byPhoto();
   const given = await go({ ...body, reads: [{ hash: ask[1].hash, answer: READS[1] }, { hash: ask[0].hash, answer: READS[0] }] }, paper);
   assertEquals([given.ok, given.read_by, given.ask, given.used.length, given.to_gemini, given.not_used, seen.n], [true, 'given', [], 2, [], [], 0]);
   assertEquals([given.extracted.read_by, given.saved.income_documents[0].model], ['claude-batch', 'claude-batch'], 'signed as on live');
   assertEquals(given.extracted.transactions.length, 30);
   assertEquals(steady(given), steady(gemini));
});

t('a bad given read is a failed answer of the line: Gemini reads that one; a missing one leaves the paper waiting', async () => {
   const body = { files: TWO, door: 'form', paper: 'papers_history' };
   const { ask } = await go({ ...body, question_only: true }, READS[0]);
   for (const bad of [null, [], {}, 'not json', 7]) {
      const { seen, paper } = byPhoto();
      const out = await go({ ...body, reads: [{ hash: ask[0].hash, answer: READS[0] }, { hash: ask[1].hash, answer: bad }] }, paper);
      assertEquals([out.ok, out.used, out.to_gemini, seen.n, out.extracted.transactions.length], [true, [ask[0].hash], [ask[1].hash], 1, 30], JSON.stringify(bad));
   }
   const { seen, paper } = byPhoto();
   const other = 'a'.repeat(64);
   const half = await go({ ...body, reads: [{ hash: ask[0].hash, answer: READS[0] }, { hash: other, answer: READS[1] }] }, paper);
   assertEquals([half.ok, half.ask.map((q: Any) => q.hash), half.not_used, seen.n, half.to_person], [false, [ask[1].hash], [other], 0, []]);
   assertStringIncludes(half.error, 'the paper waits: 1 question');
   const [row] = half.saved.income_documents;
   assertEquals([row.status, row.extracted ?? null], ['failed', null]);
   assertStringIncludes(row.error, 'waits for Claude');
});

t('a second question after the first answer is in "ask" too', async () => {
   // The balances do not follow: that photo is looked at once more.
   const rows = [[9000, 9100], [-100, 9000], [-50, 7000], [-20, 6980]].map(([amount, balance], i) => ({ ...tx(day(20 - i), amount, `Row ${i}`), balance }));
   const broken = history(20, 17, { transactions: rows });
   const body = { files: [photo()], door: 'form', paper: 'papers_history' };
   const first = await go({ ...body, question_only: true }, broken);
   const reads = [{ hash: first.ask[0].hash, answer: broken }];
   const second = await go({ ...body, question_only: true, reads }, broken);
   assertEquals([second.ask.length, second.used, second.ai_calls], [1, [first.ask[0].hash], 0]);
   assert(second.ask[0].hash !== first.ask[0].hash && second.ask[0].system.includes('THIS PICTURE WAS READ ONCE ALREADY'));
   const done = await go({ ...body, reads: [...reads, { hash: second.ask[0].hash, answer: broken }] }, broken);
   assertEquals([done.ok, done.ask, done.used.length, done.readable], [true, [], 2, true]);
});

t('a PDF with text: its text is the question; a link and a wrong body are refused', async () => {
   setMainAi({ gemini: true, key: 'gem-key' });
   try {
      const pdf = makeStatementPdf(['GCash Transaction History', ...Array.from({ length: 30 }, (_, i) => `${day(29 - i)} Received from Test Employer 400.00`)]);
      const file = { name: 'history.pdf', mime: 'application/pdf', base64: b64(pdf) };
      const out = await go({ files: [file], door: 'documents', paper: 'papers_history', question_only: true }, READS[0]);
      assert(out.ask.length >= 1 && out.ai_calls === 0, JSON.stringify(out).slice(0, 300));
      for (const q of out.ask) assertEquals(q.files, []);
      assertStringIncludes(JSON.stringify(out.ask[0].turns), 'PDF text');
      const read = await go({ files: [file], door: 'documents', paper: 'papers_history', reads: out.ask.map((q: Any) => ({ hash: q.hash, answer: READS[0] })) }, (body: string) => { if (body.includes('You read proof-of-income documents')) throw new Error('a reader was asked'); return {}; });
      assertEquals([read.ok, read.read_by, read.extracted.read_by], [true, 'given', 'claude-batch']);
   } finally {
      setMainAi(null);
   }
   const body = { files: [photo()], door: 'form', paper: 'papers_history' };
   const wrong = (more: Any) => tryInput({ ...body, ...more });
   assertStringIncludes(wrong({ door: 'link', question_only: true }) as string, 'not for a link');
   assertStringIncludes(wrong({ door: 'link', reads: [{ hash: 'a'.repeat(64), answer: {} }] }) as string, 'not for a link');
   for (const reads of [[], {}, [{ hash: 'x', answer: {} }], [{ hash: 'a'.repeat(64) }], [{ hash: 'a'.repeat(64), answer: {} }, { hash: 'a'.repeat(64), answer: {} }]]) assertStringIncludes(wrong({ reads }) as string, 'reads');
   assertEquals(typeof wrong({ question_only: 'yes' }), 'string');
});

t('the real line is never touched by a try, nor the list of a try by anybody else', async () => {
   const real: string[] = [];
   const mark = (what: string) => (real.push(what), Promise.reject(new Error('the real line was used')));
   setLineStore({ on: () => mark('on'), find: () => mark('find'), add: () => mark('add') } as Any);
   try {
      const out = await go({ files: [photo()], door: 'form', paper: 'papers_history', question_only: true }, READS[0]);
      assertEquals([out.ask.length, real], [1, []]);
      assert(!out.refused?.some((r: string) => r.includes('claude_line') || r.includes(LINE_BUCKET)));
      // Outside of a try the door of the line goes to the real one.
      assertEquals((globalThis as Any).paperTryLine(), null);
      assertEquals(await claudeInstead('income_read', '{}'), null);
      assertEquals(real, ['on']);
   } finally {
      setLineStore(null);
   }
});

const SAYS = 'SAMPLE PAYSLIP - NOT AN OFFICIAL PAYROLL DOCUMENT';
t('a look that got no answer is never a clean one: no automatic yes, a line for the team, nothing for the person', async () => {
   const pay = { employer: 'Test Employer', gross_pay: 20000, total_deductions: 1500, net_pay: 18500, deduction_sections: [] };
   const slip = (fields: Any[] = []) => ({ ...history(30, 1, { doc_type: 'payslip', institution: null, transactions: [], fields }), payslip: pay, payslips: [{ ...pay, period_start: day(30), period_end: day(1), frequency: 'monthly' }] });
   const settings = [{ key: 'sample_papers', value: 'reject' }, { key: 'income_doc_tiers', value: JSON.stringify([{ min: 1, months: 0, autoApprove: true }]) }];
   const send = (print: () => Any, fields: Any[] = []) => go({ files: [photo()], door: 'form', paper: 'papers_payslips', amount: 20 }, slip(fields), [], settings, print);
   const nothing = { lines: [], addresses: [], company: null, paid: null };
   const codes = (out: Any) => out.flags.map((f: Any) => f.code).filter((c: string) => /sample/.test(c));
   const notAi = (out: Any) => out.checks.find((c: Any) => c.key === 'not_ai').status;

   // As the backup reader the same paper is for a person (notLooked.ts); in a try Gemini else stands for the usual reader.
   const backup = await go({ files: [photo()], door: 'form', paper: 'papers_payslips', amount: 20, backup_reader: true }, slip(), [], settings, () => nothing);
   assertEquals([backup.decision, backup.verdict, backup.flags.map((f: Any) => f.code).includes('backup_reader_only'), backup.to_person, backup.read_by], [null, 'needs_review', true, [], 'the AIs directly, as the backup reader']);
   for (const bad of [{ backup_reader: 'yes' }, { backup_reader: true, question_only: true }]) assertStringIncludes(tryInput({ files: [photo()], door: 'form', paper: 'papers_history', ...bad }) as string, 'backup_reader');

   const good = await send(() => nothing);
   assertEquals([good.decision, codes(good), notAi(good), good.looks.find((l: Any) => l.look === 'sample')], ['approved', [], 'pass', { look: 'sample', photos: 1, answered: 1 }]);

   const silent = await send(() => null);
   assertEquals([silent.decision, silent.verdict, codes(silent), notAi(silent), silent.looks.find((l: Any) => l.look === 'sample')], [null, 'needs_review', ['sample_not_checked'], 'skip', { look: 'sample', photos: 1, answered: 0 }]);
   assert(silent.to_team.some((s: Any) => s.text.includes('Not looked at for words that say the paper is a sample: screen-1.png')));
   // Told and asked exactly as on the good one, but for the yes.
   assertEquals(silent.to_person, []);
   assertEquals(silent.questions.map((q: Any) => q.id), good.questions.map((q: Any) => q.id));
   assertEquals(silent.saved.income_documents[0].score, good.saved.income_documents[0].score);

   // Later the look has its answer: the same yes as on the good one, told once.
   const [kept] = silent.saved.income_documents;
   assertEquals([kept.checks.filter((c: Any) => c.held_yes).length, good.saved.income_documents[0].checks.some((c: Any) => c.held_yes)], [1, false]);
   const later = memoryDb({ income_documents: [structuredClone(kept)], users: [{ id: TRY_USER, display_name: 'Maria Santos', loan_access_status: 'approved', account_status: 'active', chat_id: '5', notif_account_activity: true, market: 'PH' }],
      telegram_bot_settings: [...settings, { key: 'kyc_alert_chat_id', value: '-1' }], loans: [], document_scans: [] }, { file: () => ({ bytes: new Uint8Array([1]), mime: 'image/png' }) });
   const noon = new Date(Date.now() + 86_400_000).setUTCHours(4, 0, 0, 0);
   const posts: Any[] = [];
   const real = globalThis.fetch;
   globalThis.fetch = ((u: Any, init: Any) => (String(u).includes('api.telegram.org') && posts.push(JSON.parse(String(init.body))), Promise.resolve(Response.json({ ok: true, result: { message_id: 1 } })))) as typeof fetch;
   const clean = { now: () => noon, aiUp: () => Promise.resolve(true), look: () => Promise.resolve({ found: [], settled: ['sample_not_checked'], looks: [{ look: 'sample' as const, photos: 1, answered: 1 }] }) };
   try {
      const said: Any = await lateLook(later.svc, kept.id, {}, clean);
      const twice: Any = await lateLook(later.svc, kept.id, {}, clean);
      assertEquals([said.yes, twice.ok], [true, false], JSON.stringify([said, twice]));
   } finally {
      globalThis.fetch = real;
   }
   const [yes] = later.tables.income_documents;
   assertEquals([yes.decision, yes.decided_by, yes.verdict, yes.flags.map((f: Any) => f.code)], ['approved', good.decided_by, good.verdict, good.flags.map((f: Any) => f.code)]);
   assertEquals([posts.filter((p) => String(p.chat_id) === '5').length, posts.filter((p) => String(p.chat_id) === '-1').length], [1, 1]);

   // The look sees nothing, and the main reader has copied the line: a person decides.
   const note = [{ key: 'document_note', label: 'Printed at the top', value: SAYS, page: 1, source_text: SAYS }];
   const copied = await send(() => nothing, note);
   assertEquals([copied.decision, codes(copied), notAi(copied), copied.to_person], [null, ['sample_paper_look'], 'warn', []]);
   assert(copied.to_team.some((s: Any) => s.text.includes(SAYS)));
   assert(!JSON.stringify(copied.questions).toLowerCase().includes('sample'));

   // Both reads of the look: the automatic no, as before. One of the two without an answer: never.
   const both = await send(() => ({ ...nothing, lines: [SAYS] }), note);
   assertEquals([both.decision, both.decided_by, codes(both)], ['declined', 'auto (sample paper)', ['sample_paper']]);
   let n = 0;
   const half = await send(() => (n++ ? null : { ...nothing, lines: [SAYS] }));
   assertEquals([half.decision, codes(half)], [null, ['sample_not_checked']]);
});

t('only the summary page of a statement: the person reads what is missing, not "no money coming in"', async () => {
   const page = history(30, 1, { doc_type: 'bank_statement', institution: 'Sample Bank', opening_balance: 100, closing_balance: 250, transactions: [] });
   const out = await go({ files: [photo()], door: 'form', paper: 'papers_history' }, page);
   assertEquals([out.verdict, out.resend_reason, out.to_person.length], ['resend', 'no_income', 1]);
   assertStringIncludes(out.to_person[0].text, 'This page has no list of what came in and what went out. Please send the whole statement, with every page.');
   const still = await go({ files: [photo()], door: 'form', paper: 'papers_history' }, { ...page, closing_balance: 100 });
   assertStringIncludes(still.to_person[0].text, 'We couldn’t see money coming in');
});

t('twenty good screenshots: both looks get an answer for every photo, and the send can still approve itself', async () => {
   const settings = [{ key: 'sample_papers', value: 'reject' }, { key: 'garbled_words', value: 'on' }, { key: 'income_doc_tiers', value: JSON.stringify([{ min: 1, months: 0, autoApprove: true }]) }];
   const files = Array.from({ length: 20 }, (_, i) => photo(i + 1));
   // Each photo two days of the list.
   const each = (body: string) => {
      const n = Number(/Photo (\d+) of 20/.exec(body)?.[1] ?? 1);
      return history(39 - 2 * (n - 1), 38 - 2 * (n - 1), { list_top: n === 20 ? 'shown' : 'not_shown', transactions: [tx(day(39 - 2 * (n - 1)), n % 7 === 1 ? 9000 : -120 - n, n % 7 === 1 ? 'Received from Test Employer PAYROLL' : `Payment to Test Store ${n}`), tx(day(38 - 2 * (n - 1)), -50 - n, `Payment to Test Shop ${n}`)] });
   };
   const out = await go({ files, door: 'form', paper: 'papers_history', amount: 20 }, each, [], settings, () => ({ lines: [], addresses: [], company: null, paid: null }));
   const of = (look: string) => out.looks.find((l: Any) => l.look === look);
   assertEquals([of('sample'), of('garbled')], [{ look: 'sample', photos: 20, answered: 20 }, { look: 'garbled', photos: 20, answered: 20 }]);
   assertEquals([out.flags.filter((f: Any) => /not_checked/.test(f.code)), out.verdict, out.decision], [[], 'looks_good', 'approved'], JSON.stringify(out.flags));
});

t('a picture of somebody: a wrong paper, however blurry; a blurred payslip is still asked for again', async () => {
   const on = [{ key: 'unread_photo_blocks', value: 'on' }];
   const bad = (unreadable_reason: string, doc_type: string) => ({ ...history(1, 0), readable: false, unreadable_reason, doc_type, transactions: [] });
   const selfie = await go({ files: [photo()], door: 'form', paper: 'papers_payslips' }, bad('Selfie-style picture of a person (blurry head and shoulders), no document and no text', 'other'), [], on);
   assertEquals([selfie.verdict, selfie.resend_reason, selfie.extracted.photo_unread ?? null], ['resend', 'not_financial', null]);
   assert(selfie.extracted.unreadable_reason.startsWith('Selfie'), 'read_kind sorts its first words');
   const blurred = await go({ files: [photo()], door: 'form', paper: 'papers_payslips' }, bad('Too blurry: it looks like a payslip, but no name, date or amount can be read', 'payslip'), [], on);
   assertEquals([blurred.verdict, blurred.resend_reason, blurred.extracted.photo_unread], ['resend', 'unreadable', 1]);
});

t('a week of trips: the betting look says it is no account history, and that is an answer', async () => {
   const trips = (doc_type: string) => ({ ...history(6, 0, { doc_type, institution: 'Test Rides' }), transactions: Array.from({ length: 7 }, (_, i) => tx(day(6 - i), 700 + i, `${9 + i} trips`)) });
   const h = house();
   const a = ais(trips('gig_earnings'));
   const net = ((u: Any, init: Any) =>
      String(init?.body ?? '').includes('Copy EVERY transaction line') ? Promise.resolve(Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"lines":[]}' }] } }] })) : a.net(u, init)) as typeof fetch;
   const codes = (out: Any) => (out.flags ?? []).map((f: Any) => f.code).filter((c: string) => c.startsWith('gambling'));
   const out: Any = await paperTry({ files: [photo()], door: 'form', paper: 'papers_payslips' }, { svc: h.svc, apiKey: 'ds-key', net });
   assertEquals([codes(out), out.looks.find((l: Any) => l.look === 'betting')?.photos], [[], 'checked']);
   // The same answer about a GCash history with rows on it means it saw nothing.
   const b = ais(trips('gcash_history'));
   const wallet: Any = await paperTry({ files: [photo()], door: 'form', paper: 'papers_history' }, { svc: h.svc, apiKey: 'ds-key', net: ((u: Any, init: Any) => (String(init?.body ?? '').includes('Copy EVERY transaction line') ? net(u, init) : b.net(u, init))) as typeof fetch });
   assertEquals(codes(wallet), ['gambling_not_checked']);
});

t('changed numbers, before the automatic yes: a find is for a person, no answer waits for the later look, off = as before; and the look alone', async () => {
   const pay = { employer: 'Test Employer', gross_pay: 20000, total_deductions: 1500, net_pay: 18500, deduction_sections: [] };
   const slip = { ...history(30, 1, { doc_type: 'payslip', institution: null, transactions: [] }), payslip: pay, payslips: [{ ...pay, period_start: day(30), period_end: day(1), frequency: 'monthly' }] };
   const settings = [{ key: 'income_doc_tiers', value: JSON.stringify([{ min: 1, months: 0, autoApprove: true }]) }];
   const found = [{ where: 'Net pay', number: '18,500.00', what: 'font', how: 'Thinner digits than the gross pay above', sure: true }];
   let looks = 0;
   const send = async (signs: Any[] | null, more: Any = { numbers_look: true }, set: Any[] = settings) => {
      const h = house(set);
      const a = ais(slip);
      looks = 0;
      const net = ((u: Any, init: Any) => {
         if (!String(init?.body ?? '').includes('do not look like the numbers around them')) return a.net(u, init);
         looks++;
         return Promise.resolve(signs ? Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ signs }) }] } }] }) : new Response('busy', { status: 400 }));
      }) as typeof fetch;
      return (await paperTry({ files: [photo()], door: 'form', paper: 'papers_payslips', amount: 20, ...more }, { svc: h.svc, apiKey: 'ds-key', net })) as Any;
   };
   const codes = (out: Any) => out.flags.map((f: Any) => f.code).filter((c: string) => /visual|numbers/.test(c));
   const good = await send([]);
   assertEquals([good.decision, codes(good), good.looks.find((l: Any) => l.look === 'numbers'), looks], ['approved', [], { look: 'numbers', photos: 1, answered: 1 }, 1]);
   const bad = await send(found);
   assertEquals([bad.decision, bad.verdict, codes(bad), bad.checks.find((c: Any) => c.key === 'authentic').status, bad.to_person, looks], [null, 'needs_review', ['visual_anomaly'], 'warn', [], 2]);
   assert(bad.to_team.some((s: Any) => s.text.includes('Thinner digits than the gross pay')));
   assertEquals(bad.questions.map((q: Any) => q.id), good.questions.map((q: Any) => q.id));
   const silent = await send(null);
   assertEquals([silent.decision, silent.verdict, codes(silent), silent.to_person], [null, 'needs_review', ['numbers_not_checked'], []]);
   assertEquals([silent.checks.filter((c: Any) => c.held_yes).length, bad.checks.filter((c: Any) => c.held_yes).length], [1, 0]);
   // No row = the look is not made.
   const off = await send(found, {});
   assertEquals([off.decision, looks], ['approved', 0]);
   // A paper that would not approve itself anyway (another name on it) is not looked at.
   const other = await send(found, { numbers_look: true, name: 'Juan Dela Test' });
   assertEquals([other.decision, looks, codes(other)], [null, 0, []]);
   const alone = await send(found, { numbers_look: { reads: 3, level: 'low' } });
   assertEquals([alone.status, alone.ok, alone.nothing_saved, alone.find, alone.pairs, looks, alone.saved], [200, true, true, true, [true, true, true], 3, undefined]);
   assertEquals((await send([], { numbers_look: { reads: 9 } })).status, 400);
});

t('a picture the reader calls no paper ends as a wrong paper through the whole form; a blurred payslip as one to send again', async () => {
   const settings = [{ key: 'unread_photo_blocks', value: 'on' }];
   const says = (unreadable_reason: string, doc_type: string) => go({ files: [photo()], door: 'form', paper: 'papers_payslips' }, history(1, 0, { readable: false, unreadable_reason, doc_type, transactions: [], institution: null }), [], settings);
   const wrong = await says('Not proof of income: blurry avatar or abstract graphic, not a financial document', 'other');
   assertEquals([wrong.verdict, wrong.resend_reason], ['resend', 'not_financial']);
   const person = await says('Selfie-style picture of a person (blurry head and shoulders), no document and no text', 'other');
   assertEquals([person.verdict, person.resend_reason], ['resend', 'not_financial']);
   const blurred = await says('Too blurry: it looks like a payslip, but no name, date or amount can be read', 'payslip');
   assertEquals([blurred.verdict, blurred.resend_reason], ['resend', 'unreadable']);
});
