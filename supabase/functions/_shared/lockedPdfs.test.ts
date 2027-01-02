// The AI types a locked PDF's password by itself: opened by the published rule, by a password already in the chat, or
// by one sent later; a copy without a password is saved; the password itself ends up nowhere. Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';
import { extractText, getDocumentProxy } from 'npm:unpdf@1.8.1';

import { makeStatementPdf } from './statementPdf.test-helper.ts';

for (const [k, v] of Object.entries({ SUPABASE_URL: 'https://stub.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k', TELEGRAM_API_TOKEN: 't', SENDPULSE_API_KEY: 'sp' })) Deno.env.set(k, v);
const { asOpened, chatPasswords, howOpened, isLocked, onePagePdfs, openedPdf, openPathOf, openStoredPdfs, withoutPassword } = await import('./lockedPdfs.ts');
const { askPdfPassword, tryChatPassword } = await import('./lockedPdfChat.ts');
const { proofPasswordDeps, tryProofPdfPassword } = await import('./proofPdfPassword.ts');

const PW = 'Zq7canary1990';
const U = '00000000-0000-4000-8000-000000000001';
const P = '00000000-0000-4000-8000-0000000000b1';
const PATH = 'tok/wallet/history.pdf';
const LINES = ['GCash Transaction History', 'Received 5,000.00'];
// deno-lint-ignore no-explicit-any
type Any = any;

/** A tiny in-memory Supabase: real filters on the few calls these files make. */
const fake = (tables: Record<string, Any[]>, files: Record<string, Uint8Array>) => {
   const log: string[] = [];
   const from = (table: string) => {
      const tests: Array<(r: Any) => boolean> = [];
      let patch: Any = null;
      let ins: Any = null;
      const rows = () => (tables[table] ??= []);
      const run = () => {
         if (ins) {
            log.push(`${table} ${JSON.stringify(ins)}`);
            if (!rows().some((r) => r.bucket === ins.bucket && r.path === ins.path)) rows().push({ asked_at: null, opened_at: null, open_path: null, tries: 0, found_at: new Date().toISOString(), ...ins });
            return { data: null, error: null };
         }
         const hit = rows().filter((r) => tests.every((t) => t(r)));
         if (patch) {
            log.push(`${table} ${JSON.stringify(patch)}`);
            for (const r of hit) Object.assign(r, patch);
         }
         return { data: hit.map((r) => ({ ...r })), error: null };
      };
      const b: Any = {
         select: () => b,
         order: () => b,
         limit: () => b,
         not: () => b,
         ilike: () => b,
         update: (p: Any) => ((patch = p), b),
         upsert: (r: Any) => ((ins = r), b),
         eq: (k: string, v: unknown) => (tests.push((r) => r[k] === v), b),
         in: (k: string, v: unknown[]) => (tests.push((r) => v.includes(r[k])), b),
         is: (k: string, v: unknown) => (tests.push((r) => (r[k] ?? null) === v), b),
         gte: (k: string, v: string) => (tests.push((r) => r[k] >= v), b),
         lt: (k: string, v: number) => (tests.push((r) => r[k] < v), b),
         maybeSingle: () => Promise.resolve(run()).then((r) => ({ data: (r.data as Any[] | null)?.[0] ?? null, error: null })),
         then: (ok: Any, bad: Any) => Promise.resolve(run()).then(ok, bad)
      };
      return b;
   };
   return {
      log,
      svc: {
         from,
         // messenger_say_once: yes only the first time (tests that move an hour on empty the table).
         rpc: (_name: string, a: Any) => {
            const said = (tables.messenger_said ??= []);
            if (said.some((r) => r.contact_id === a.p_contact && r.key === a.p_key)) return Promise.resolve({ data: false, error: null });
            said.push({ contact_id: a.p_contact, key: a.p_key });
            return Promise.resolve({ data: true, error: null });
         },
         auth: { admin: { getUserById: () => Promise.resolve({ data: { user: { phone: '639170004567' } } }) } },
         storage: {
            from: (bucket: string) => ({
               download: (p: string) => Promise.resolve(files[`${bucket}/${p}`] ? { data: new Blob([new Uint8Array(files[`${bucket}/${p}`])]), error: null } : { data: null, error: { message: 'none' } }),
               upload: (p: string, bytes: Uint8Array) => {
                  files[`${bucket}/${p}`] = bytes;
                  log.push(`upload ${bucket}/${p}`);
                  return Promise.resolve({ error: null });
               }
            })
         }
      } as Any
   };
};
const person = { id: U, username: 'ana', display_name: 'Ana Cruz', messenger_psid: 'psid', preferred_locale: 'en', market: 'PH', loan_access_status: 'approved', whatsapp_number: null, viber_number: null };
const chat = (text: string, hoursAgo: number) => ({ user_id: U, kind: 'message', occurred_at: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(), payload: { last_message: text } });

/** Everything that leaves the machine, recorded. */
const withFetch = async (fn: () => Promise<void>) => {
   const sent: string[] = [];
   const real = globalThis.fetch;
   globalThis.fetch = ((u: Any, i: Any) => {
      sent.push(`${typeof u === 'string' ? u : u.url ?? u} ${i?.body ?? ''}`);
      return Promise.resolve(new Response('{"success":true,"ok":true,"data":{"access_token":"x"},"result":{"message_id":1}}', { status: 200 }));
   }) as Any;
   try {
      await fn();
   } finally {
      globalThis.fetch = real;
   }
   return sent;
};

Deno.test('the copy has the same pages and needs no password; a wrong password gives none', async () => {
   const locked = makeStatementPdf(LINES, PW);
   const copy = await withoutPassword(locked, PW);
   assert(copy && !isLocked(copy) && isLocked(locked));
   const text = (await extractText(await getDocumentProxy(new Uint8Array(copy)), { mergePages: true })).text;
   assert(text.includes('5,000.00'), text);
   assertEquals(await withoutPassword(locked, 'nope1234'), null);
   assertEquals(openPathOf('a/b/x.PDF'), 'a/b/x.open.pdf');
});

Deno.test('the same page comes out as the same file every time: an answer is found by the file', async () => {
   const { PDFDocument } = await import('npm:@cantoo/pdf-lib@2.11.1');
   const made = await PDFDocument.create();
   for (const words of ['page one', 'page two']) made.addPage([300, 300]).drawText(words);
   const bytes = await made.save();
   const first = await onePagePdfs(bytes, undefined, 2);
   // A time stamp in a PDF counts in seconds.
   await new Promise((r) => setTimeout(r, 1100));
   const second = await onePagePdfs(bytes, undefined, 2);
   assertEquals(first?.length, 2);
   assertEquals(second, first);
   assert(first![0].join() !== first![1].join(), 'two pages are two files');
});

Deno.test('a file is read from its copy only when it is locked and the copy is open; else it comes back as it is', async () => {
   const [locked, open] = [makeStatementPdf(LINES, PW), makeStatementPdf(LINES)];
   const file = { name: 'history.pdf', mime: 'application/pdf', bytes: locked };
   const read = (files: Record<string, Uint8Array>, f: Any = file) => asOpened(fake({}, files).svc, 'pre-screenings', 'tok/history.pdf', f);
   const got = await read({ 'pre-screenings/tok/history.open.pdf': open });
   assertEquals([got.name, got.mime, isLocked(got.bytes)], ['history.pdf', 'application/pdf', false]);
   assertEquals(await read({}), file);
   assertEquals(await read({ 'pre-screenings/tok/history.open.pdf': locked }), file);
   // Not locked: the copy is not even looked for.
   const plain = { ...file, bytes: open };
   assert((await read({ 'pre-screenings/tok/history.open.pdf': locked }, plain)) === plain);
   const how = (...hows: Array<string | null>) =>
      howOpened(fake({ locked_pdfs: hows.map((opened_how, i) => ({ bucket: 'pre-screenings', path: `p${i}`, opened_how })) }, {}).svc, 'pre-screenings', ['p0', 'p1']);
   assertEquals([await how('standard'), await how('standard', 'chat'), await how('typed'), await how(null), await how()], ['standard', 'typed', 'typed', null, null]);
});

Deno.test('a password sent in the chat BEFORE the file opens it; nothing stored holds the password', async () => {
   const files = { [`proof-requests/${PATH}`]: makeStatementPdf(LINES, PW) };
   const { svc, log } = fake({ users: [person], messenger_contact_events: [chat('hello po', 1), chat(PW, 2)] }, files);
   const f = { bucket: 'proof-requests' as const, path: PATH, userId: U, source: 'proof_request' as const, sourceId: P, bytes: files[`proof-requests/${PATH}`] };
   const open = await openedPdf(svc, f);
   assert(open && !isLocked(open));
   assert(log.some((l) => l === `upload proof-requests/tok/wallet/history.open.pdf`), log.join('\n'));
   assert(!log.join('\n').includes(PW));
   // second time: the saved copy, no new upload
   const n = log.length;
   assert(await openedPdf(svc, f));
   assertEquals(log.length, n);
});

Deno.test('the published rule opens it with nothing asked; an old or unlike message is never a guess', async () => {
   const files = { [`proof-requests/${PATH}`]: makeStatementPdf(LINES, 'cruz4567') };
   const { svc } = fake({ users: [person], kyc_identities: [{ user_id: U, full_name: 'Ana Cruz' }] }, files);
   assert(await openedPdf(svc, { bucket: 'proof-requests', path: PATH, userId: U, source: 'proof_request', sourceId: P, bytes: files[`proof-requests/${PATH}`] }));
   const old = fake({ messenger_contact_events: [chat(PW, 24 * 5), chat('salamat po', 1), chat('09171234567', 1)] }, {});
   assertEquals(await chatPasswords(old.svc, U), []);
});

Deno.test('a password sent AFTER: asked once, tried, saved, read again, and the password goes nowhere', async () => {
   const files = { [`proof-requests/${PATH}`]: makeStatementPdf(LINES, PW) };
   const tables = { users: [person], telegram_bot_settings: [{ key: 'kyc_alert_chat_id', value: '-1' }] } as Record<string, Any[]>;
   const { svc, log } = fake(tables, files);
   const f = { bucket: 'proof-requests' as const, path: PATH, userId: U, source: 'proof_request' as const, sourceId: P, bytes: files[`proof-requests/${PATH}`] };
   assertEquals(await openedPdf(svc, f), null);
   const again: string[] = [];
   const deps = { reread: (id: string) => (again.push(id), Promise.resolve()) };
   const sent = await withFetch(async () => {
      assert((await askPdfPassword(svc, U, 'proof-requests', [PATH])).startsWith('We asked'));
      assert((await askPdfPassword(svc, U, 'proof-requests', [PATH])).startsWith('We already'));
      assertEquals((await tryChatPassword(svc, U, 'salamat po', deps)).done, 'not_a_password');
      assertEquals((await tryChatPassword(svc, U, 'wrong1234', deps)).done, 'wrong_password');
      assertEquals(tables.locked_pdfs[0].tries, 1);
      assertEquals((await tryChatPassword(svc, U, PW, deps)).done, 'opened');
      assertEquals((await tryChatPassword(svc, U, PW, deps)).done, 'nothing_waiting');
   });
   assertEquals(again, [P]);
   assertEquals([tables.locked_pdfs[0].opened_how, tables.locked_pdfs[0].open_path], ['chat', 'tok/wallet/history.open.pdf']);
   const all = [...sent, ...log].join('\n');
   assert(!all.includes(PW) && !all.includes('wrong1234'));
   assert(all.includes('You can open it without a password now'), all);
});

Deno.test('someone turned down: the file still opens for the team, they get no message', async () => {
   const files = { [`income-docs/${U}/s.pdf`]: makeStatementPdf(LINES, PW) };
   const tables = { users: [{ ...person, loan_access_status: 'rejected' }], locked_pdfs: [{ bucket: 'income-docs', path: `${U}/s.pdf`, user_id: U, source: 'statement', source_id: P, asked_at: null, opened_at: null, tries: 0, found_at: new Date().toISOString() }] } as Record<string, Any[]>;
   const { svc } = fake(tables, files);
   const sent = await withFetch(async () => {
      assertEquals(await askPdfPassword(svc, U, 'income-docs', [`${U}/s.pdf`]), '');
      assertEquals((await tryChatPassword(svc, U, PW, { reread: () => Promise.resolve() })).done, 'opened');
   });
   assertEquals(sent.filter((s) => /sendpulse|facebook/i.test(s)), []);
});

Deno.test('files sent before this existed: opened from the chat, the proof link is read again', async () => {
   const files = { [`proof-requests/${PATH}`]: makeStatementPdf(LINES, PW), [`income-docs/${U}/old.pdf`]: makeStatementPdf(LINES, PW), [`income-docs/${U}/plain.pdf`]: makeStatementPdf(LINES) };
   const { svc } = fake(
      {
         users: [person],
         messenger_contact_events: [chat(PW, 1)],
         borrower_statements: [{ id: P, user_id: U, files: [{ path: `${U}/old.pdf` }, { path: `${U}/photo.jpg` }] }],
         income_documents: [{ id: P, user_id: U, files: [{ path: `${U}/plain.pdf` }] }],
         proof_requests: [{ id: P, user_id: U, files: [{ path: PATH }] }]
      },
      files
   );
   assertEquals(await openStoredPdfs(svc, U), { locked: 2, opened: 2, proofs: [P] });
   assertEquals(await openStoredPdfs(svc, U), { locked: 2, opened: 0, proofs: [] });
});

Deno.test('typed on the website: the real locked PDF opens with the link alone, read again, the password goes nowhere', async () => {
   const token = 'b'.repeat(32);
   const files = { [`proof-requests/${PATH}`]: makeStatementPdf(LINES, PW) };
   const tables = { users: [person], proof_requests: [{ id: P, user_id: U, status: 'submitted', token }] } as Record<string, Any[]>;
   const { svc, log } = fake(tables, files);
   const f = { bucket: 'proof-requests' as const, path: PATH, userId: U, source: 'proof_request' as const, sourceId: P, bytes: files[`proof-requests/${PATH}`] };
   assertEquals(await openedPdf(svc, f), null);
   const again: string[] = [];
   const deps = { ...proofPasswordDeps(svc), reread: (id: string) => void again.push(id) };
   const go = (password: string, t = token) => tryProofPdfPassword(deps, { token: t, password });
   assertEquals(await go(PW, 'c'.repeat(32)), { ok: false, error: 'not_waiting' });
   assertEquals(await go('wrong1234'), { ok: true, opened: false, left: 9 });
   assertEquals(await go(PW), { ok: true, opened: true });
   assertEquals(await go(PW), { ok: false, error: 'not_waiting' });
   assertEquals(again, [P]);
   assertEquals([tables.locked_pdfs[0].opened_how, tables.locked_pdfs[0].open_path], ['typed', 'tok/wallet/history.open.pdf']);
   const copy = await openedPdf(svc, f);
   assert(copy && !isLocked(copy));
   assert(!log.join('\n').includes(PW) && !log.join('\n').includes('wrong1234'));
});

Deno.test('only printing is locked: opens with no password, so nobody is asked for one', async () => {
   const bytes = makeStatementPdf(LINES, '');
   assert(isLocked(bytes));
   const { svc } = fake({ users: [person] }, {});
   const open = await openedPdf(svc, { bucket: 'proof-requests', path: PATH, userId: U, source: 'proof_request', sourceId: P, bytes });
   assert(open && !isLocked(open));
});

Deno.test('a proof link: sent to their own page, never "reply with the password"; a second locked file in the hour is quiet', async () => {
   const token = 'd'.repeat(32);
   const row = (path: string) => ({ bucket: 'proof-requests', path, user_id: U, source: 'proof_request', source_id: P, asked_at: null, opened_at: null, tries: 0, found_at: new Date().toISOString() });
   for (const locale of ['en', 'fil', 'id']) {
      const tables = { users: [{ ...person, preferred_locale: locale, market: locale === 'id' ? 'ID' : 'PH' }], proof_requests: [{ id: P, user_id: U, status: 'submitted', token }], locked_pdfs: [row('a.pdf'), row('b.pdf')] } as Record<string, Any[]>;
      const { svc } = fake(tables, {});
      const sent = await withFetch(async () => {
         assert((await askPdfPassword(svc, U, 'proof-requests', ['a.pdf'])).startsWith('We asked'));
         // A read names every file that is still locked: the first one keeps its mark.
         assert((await askPdfPassword(svc, U, 'proof-requests', ['a.pdf', 'b.pdf'])).startsWith('We already'));
      });
      const chatOut = sent.filter((s) => s.includes('/proof/'));
      assertEquals(chatOut.length, 1, sent.join('\n'));
      assert(chatOut[0].includes(`https://moodeng.app/proof/${token}`));
      assert(!/reply here|i-reply|balas di sini/i.test(chatOut[0]), chatOut[0]);
      // The quiet one was not marked as asked, so the next read after the hour asks.
      assertEquals(tables.locked_pdfs.map((r) => Boolean(r.asked_at)), [true, false]);
      tables.messenger_said = [];
      await withFetch(async () => {
         assert((await askPdfPassword(svc, U, 'proof-requests', ['b.pdf'])).startsWith('We asked'));
      });
   }
});

Deno.test('a pre-screening file has no page with a box: the chat still takes its password', async () => {
   const tables = { users: [person], locked_pdfs: [{ bucket: 'pre-screenings', path: 'p.pdf', user_id: U, source: 'pre_screening', source_id: P, asked_at: null, opened_at: null, tries: 0, found_at: new Date().toISOString() }] } as Record<string, Any[]>;
   const { svc } = fake(tables, {});
   const sent = await withFetch(async () => {
      assert((await askPdfPassword(svc, U, 'pre-screenings', ['p.pdf'])).startsWith('We asked'));
   });
   assert(sent.some((s) => s.includes('Reply here with the password')), sent.join('\n'));
});
