import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
   awaitingUnlock, isLockedPdf, lockedPdfReminder, lockedPdfReminderDue, lockedPdfText, looksLikePassword, ONE_STILL_LOCKED, PASSWORD_SAFE, passwordGuesses,
   passwordTriable, remindLockedPdfs, SCREENSHOTS_TEXT, withOwnNames
} from './lockedPdfAsk.ts';
import { autoDecideOrAsk, LOCKED_PDF_FLAG, plainRedFlags } from './preScreeningAsk.ts';

const bytes = (s: string) => new TextEncoder().encode(s);
const LOCKED = bytes('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R /Encrypt 5 0 R >>\n%%EOF');
const OPEN = bytes('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF');

Deno.test('locked PDF: by its bytes, whatever the type or name says', () => {
   assert(isLockedPdf({ name: 'statement.pdf', mime: 'application/pdf', bytes: LOCKED }));
   assert(isLockedPdf({ name: 'file', mime: 'application/octet-stream', bytes: LOCKED }));
   assert(!isLockedPdf({ name: 'statement.pdf', mime: 'application/pdf', bytes: OPEN }));
   assert(!isLockedPdf({ name: 'photo.jpg', mime: 'image/jpeg', bytes: bytes('\xff\xd8\xff /Encrypt ') }));
});

Deno.test('the ask: the password, or open it and send screenshots in this chat — in their language', () => {
   for (const lang of ['en', 'fil', 'id'] as const) {
      const text = lockedPdfText('Maria Santos', lang);
      assert(text.startsWith('H'), lang);
      assert(text.includes('Maria') && !text.includes('Santos'), lang);
      assert(!text.includes('ilovepdf'), lang);
      assert(text.includes('1️⃣') && text.includes('2️⃣') && text.includes('📸'), lang);
      assert(/screenshot/i.test(SCREENSHOTS_TEXT[lang]), lang);
   }
   assert(lockedPdfText('Maria', 'en').includes('password'));
   assert(lockedPdfText('Maria', 'en').includes('screenshots of every page here in this chat'));
});

Deno.test('a password is tried for 2 days after the ask, even after a ❌', () => {
   const now = Date.parse('2026-11-30T12:00:00Z');
   const asked = (h: number) => ({ grade: { pdf_unlock_asked_at: new Date(now - h * 3_600_000).toISOString() } });
   assertEquals(passwordTriable(asked(1), now), true);
   assertEquals(passwordTriable({ ...asked(1), team_decision: 'not_fit' } as never, now), true);
   assertEquals(passwordTriable(asked(49), now), false);
   assertEquals(passwordTriable(null, now), false);
});

Deno.test('replies are copied for 2 days after the ask, not after a ❌', () => {
   const now = Date.parse('2026-11-30T12:00:00Z');
   const asked = (h: number) => ({ team_decision: null, grade: { pdf_unlock_asked_at: new Date(now - h * 3_600_000).toISOString() } });
   assertEquals(awaitingUnlock(asked(1), now), true);
   assertEquals(awaitingUnlock(asked(47), now), true);
   assertEquals(awaitingUnlock(asked(49), now), false);
   assertEquals(awaitingUnlock({ ...asked(1), team_decision: 'not_fit' }, now), false);
   assertEquals(awaitingUnlock({ team_decision: null, grade: {} }, now), false);
   assertEquals(awaitingUnlock(null, now), false);
});

Deno.test('passwordGuesses: whole reply, after "password", each word', () => {
   assertEquals(passwordGuesses('abc12345'), ['abc12345']);
   const g = passwordGuesses('the password is "abc12345" po');
   assertEquals(g.includes('abc12345'), true);
   assertEquals(g.length <= 8, true);
   assertEquals(passwordGuesses('ok'), []);
});

Deno.test('looksLikePassword: one word with a digit', () => {
   assertEquals(looksLikePassword('abc12345'), true);
   assertEquals(looksLikePassword('About the 15,000. Thru cash.'), false);
   assertEquals(looksLikePassword('okay'), false);
   assertEquals(looksLikePassword('09171234567'), false);
   assertEquals(looksLikePassword('+639171234567'), false);
   assertEquals(looksLikePassword('01151990'), true);
   assertEquals(looksLikePassword('15000'), false);
   assertEquals(looksLikePassword('15,000'), false);
});

// ── George 2026-12-22: a locked PDF never slips through, and we really try to get the password ─────────────────
const NOW = Date.parse('2026-12-22T06:00:00Z');
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

Deno.test('every ask says why it is safe, and promises no deleting (the opened file is kept)', () => {
   for (const lang of ['en', 'fil', 'id'] as const) {
      for (const text of [lockedPdfText('Maria Santos', lang), lockedPdfReminder('Maria Santos', lang), lockedPdfReminder('Maria Santos', lang, 'https://x.test/a'), ONE_STILL_LOCKED[lang]('Maria')]) {
         assert(text.includes(PASSWORD_SAFE[lang]) && text.includes('🔑') && !text.includes('Santos'), `${lang}: ${text}`);
         assert(!/delete|destroy|erase|never save|buburahin|ide-delete|dihapus|hapus/i.test(text), `${lang}: ${text}`);
      }
      assertEquals(lockedPdfText('Maria', lang).includes('GCash'), lang !== 'id');
   }
});

Deno.test('two files with the same name are never mixed up', () => {
   const names = (list: Array<{ path: string; name?: string | null }>) => withOwnNames(list).map((f) => f.name);
   assertEquals(names([{ path: 't/1', name: 'gcash.pdf' }, { path: 't/2', name: 'gcash.pdf' }, { path: 't/3', name: 'gcash (2).pdf' }, { path: 't/4.jpg' }]), ['gcash.pdf', 'gcash (2).pdf', 'gcash (2) (2).pdf', '4.jpg']);
   assertEquals(names([{ path: 't/1', name: 'a.pdf' }, { path: 't/2', name: 'b.pdf' }]), ['a.pdf', 'b.pdf']);
});

type Any = Record<string, unknown>;
const waiting = (over: Any = {}, grade: Any = {}): Any => ({
   id: 'ps1', name: 'Maria Santos', user_id: 'u1', status: 'graded', graded_at: hoursAgo(5), team_decision: null, team_card: { chat: 1, msg: 7 }, income_files: [],
   grade: { pdf_locked: true, pdf_unlock_asked_at: hoursAgo(5), ...grade }, ...over
});

Deno.test('one reminder: hours after the ask, inside the Messenger day, only while it is still locked and nothing else came', () => {
   const due = (over: Any = {}, grade: Any = {}) => lockedPdfReminderDue(waiting(over, grade) as never, NOW);
   assertEquals(due(), true);
   assertEquals([due({}, { pdf_unlock_asked_at: hoursAgo(3) }), due({}, { pdf_unlock_asked_at: hoursAgo(23.5) })], [false, false]);
   assertEquals([due({}, { pdf_unlock_asked_at: null }), due({}, { pdf_locked: false }), due({}, { pdf_unlocked_at: hoursAgo(1) }), due({}, { pdf_unlock_reminded_at: hoursAgo(1) })], [false, false, false, false]);
   assertEquals([due({ team_decision: 'good' }), due({ team_decision: 'not_fit' }), due({ user_id: null })], [false, false, false]);
   const sent = { income_files: [{ path: 't/x', added_at: hoursAgo(2) }] };
   assertEquals(due(sent), false);
   // The same locked file sent again is no answer.
   assertEquals(due(sent, { late_papers: { files: [{ path: 't/x', ok: false, locked: true }], scored: [] } }), true);
});

/** A small database: reads give `tables`, writes are kept. Filters on the grade are left to the code under test. */
const db = (tables: Record<string, Any[]>, claims = true) => {
   const writes: Array<{ table: string; values: Any }> = [];
   const from = (table: string) => {
      let values: Any | null = null;
      const rows = () => {
         if (!values) return structuredClone(tables[table] ?? []);
         if (!claims && table === 'pre_screenings') return [];
         writes.push({ table, values });
         for (const r of tables[table] ?? []) Object.assign(r, structuredClone(values));
         return structuredClone(tables[table] ?? []);
      };
      const q: Any = new Proxy({}, {
         get: (_t, k: string) => {
            if (k === 'then') return (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(ok, no);
            if (k === 'maybeSingle') return () => Promise.resolve({ data: k && (table === 'telegram_bot_settings' ? null : (rows()[0] ?? null)), error: null });
            if (k === 'update') return (v: Any) => ((values = v), q);
            return () => q;
         }
      });
      return q;
   };
   return { svc: { from, rpc: () => Promise.resolve({ data: null, error: null }) } as unknown as SupabaseClient, writes };
};
/** Nothing leaves the test: every request is kept and refused. */
const offline = async (run: () => Promise<unknown>) => {
   const real = globalThis.fetch;
   const had = Deno.env.get('TELEGRAM_API_URL');
   const sent: string[] = [];
   globalThis.fetch = ((_u: unknown, init?: RequestInit) => (sent.push(String(init?.body ?? '')), Promise.reject(new Error('offline')))) as typeof fetch;
   Deno.env.set('TELEGRAM_API_URL', 'http://127.0.0.1:9/telegram');
   try {
      return { out: await run(), sent };
   } finally {
      globalThis.fetch = real;
      if (had == null) Deno.env.delete('TELEGRAM_API_URL');
      else Deno.env.set('TELEGRAM_API_URL', had);
   }
};

Deno.test('the reminder is marked before it goes out, so it can never go twice; dry and a lost race send nothing', async () => {
   const t = { pre_screenings: [waiting()], income_documents: [], users: [{ messenger_psid: null, preferred_locale: 'en', market: 'PH' }] };
   const dry = db(t);
   assertEquals([(await offline(() => remindLockedPdfs(dry.svc, { now: NOW, dry: true }))).out, dry.writes.length], [['Maria Santos'], 0]);
   const lost = db(t, false);
   assertEquals((await offline(() => remindLockedPdfs(lost.svc, { now: NOW }))).sent.length, 0);
   // They sent another paper on the website: no reminder.
   const other = db({ ...t, income_documents: [{ id: 'd1' }] });
   assertEquals([(await offline(() => remindLockedPdfs(other.svc, { now: NOW }))).sent.length, other.writes.length], [0, 0]);
   // Opened after all (a password typed at sign-up): never asked for it again. One of two still locked: reminded.
   const opened = db({ ...t, locked_pdfs: [{ open_path: 't/a.open.pdf' }] });
   assertEquals([(await offline(() => remindLockedPdfs(opened.svc, { now: NOW }))).sent.length, opened.writes.length], [0, 0]);
   const half = db({ ...t, locked_pdfs: [{ open_path: 't/a.open.pdf' }, { open_path: null }] });
   assertEquals((await offline(() => remindLockedPdfs(half.svc, { now: NOW, dry: true }))).out, ['Maria Santos']);
   const real = db(t);
   const { sent } = await offline(() => remindLockedPdfs(real.svc, { now: NOW }));
   assertEquals((real.writes[0].values.grade as Any).pdf_unlock_reminded_at, new Date(NOW).toISOString());
   // No Messenger here: the team gets the words to send by hand.
   assert(sent.some((b) => b.includes('still locked') && b.includes('Send it yourself')), sent.join('\n'));
   assertEquals((await offline(() => remindLockedPdfs(real.svc, { now: NOW }))).sent.length, 0);
});

Deno.test('81/100, no warnings, one paper read and one PDF still locked: never an automatic yes', async () => {
   // The case George asked about: the score went 74 → 81, every warning was gone, and one paper was a locked PDF.
   const grade = { pdf_locked: true, flags: [], answers: [], income: { read: { readable: true, warnings: [] }, score: 8, note: '' } };
   assert(plainRedFlags(grade as never).includes(LOCKED_PDF_FLAG));
   assertEquals(plainRedFlags({ ...grade, pdf_locked: false } as never), []);
   const row = { id: 'ps1', name: 'Maria Santos', user_id: null, score: 81, grade, questions: [], answers: [], asks: null, income_files: [], team_decision: null, followup_sent_at: null, intake_flow: false, intake_result: null };
   const d = db({ pre_screenings: [row] });
   const { sent } = await offline(() => autoDecideOrAsk(d.svc, 'ps1', { chat: 1, msg: 7 }));
   assertEquals(d.writes.filter((w) => 'team_decision' in w.values), []);
   const check = d.writes.find((w) => w.values.auto_check)?.values.auto_check as { result: string; flags: string[] };
   assertEquals([check.result, check.flags.includes(LOCKED_PDF_FLAG)], ['held', true]);
   assert(sent.some((b) => b.includes(LOCKED_PDF_FLAG)), 'the team is told why');
});
