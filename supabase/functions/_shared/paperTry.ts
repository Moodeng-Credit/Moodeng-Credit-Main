// The try door: one made-up paper through the REAL flow, and nothing is kept (George, 2026-12-31: "test it with edge cases using existing or
// fake papers: correct dates, incorrect dates, fake gcash").
//
//   kyc-cross-check {"paper_try": {files, door, paper, ...}}, admin token only.
//
// Gemini reads the paper then. On live Claude's batch reads what comes in by the app: {"question_only": true} gives its questions, and
// {"reads": [{hash, answer}]} takes its answers (paperTryLine.ts). Gemini stands in for the usual reader; {"backup_reader": true} = as if Claude did not come
// and Gemini was only the backup: pictures it read then never approve themselves (notLooked.ts).
//
// It does not copy the flow, it runs it: analyseIncomeDocument for a paper sent in the app or on Messenger, rereadProof for one on a proof
// link. What they work on is a stand-in: a made-up person and their rows in memory (paperTryDb.ts), and a guard in front of
// fetch (paperTryNet.ts). So no row, no file, no message, no post, no question in Claude's line: the AIs are asked directly.
// The answer has what would have been saved ("saved", also for supabase/queries/paper_try_rows.sql and for the next try of a chain),
// what the team would read and what the person would be told.
//
// What only the database knows is not here: NOT_RUN says what. The rest of that is the SQL file's.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { fromBase64 } from './base64.ts';
import { CHANGED_NUMBERS_KEY, type NumbersTry, numbersTry, tryNumbers } from './changedNumbers.ts';
import { ackUnaskedProof, analyseIncomeDocument, MESSENGER_PHOTO_NOTE, MESSENGER_PHOTO_NOTE_UNASKED, photosForWords } from './incomeDocs.ts';
import { getDocumentProxy } from 'npm:unpdf@1.8.1';
import { memoryDb, type Row } from './paperTryDb.ts';
import { type GivenRead, givenReads, tryLine } from './paperTryLine.ts';
import { PAPER_READER_KEY } from './claudeLine.ts';
import { apart, nothingLeaves, PERSON_CHAT, type Said, TEAM_CHAT, type Try } from './paperTryNet.ts';
import { PAPER_RETRY_KEY } from './paperWait.ts';
import { rereadProof } from './proofRequests.ts';

export const TRY_USER = '00000000-0000-4000-8000-00000000f00d';
export const TRY_MAX_FILES = 20;
export const TRY_MAX_BYTES = 12 * 1024 * 1024;
/** The function is stopped at 150 s: the answer has to be out before. */
const TRY_MS = 138_000;
/** Work that runs next to the flow (a link's copies, the checks of each file) is over when nothing was asked for this long. */
const QUIET_MS = 700;

const DOORS = ['form', 'documents', 'messenger', 'link'] as const;
type Door = (typeof DOORS)[number];
const PAPERS = ['papers_history', 'papers_payslips', 'papers_pay_lands', 'papers_bill', 'papers_electric', 'papers_gscore'] as const;
/** What the photo and PDF readers of the forms take. HEIC is let in: the flow has its own answer to it. */
const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf']);
/** The two questions the loan form shows and never waits for (app_private.papers_with_questions, 20261231060000). */
const OPTIONAL_QUESTIONS = new Set(['p1', 'p2']);

/** What the real path has and this door has not. */
export const NOT_RUN = [
   'the list of what is still needed (still_needed_for): worked out by the database. Without "needed" it is the list the loan form starts with, every paper missing, also when "before" has one of them; give "needed" for another',
   'words written on Messenger: the reader never gets them; whether we had asked for it is "asked" (true unless you say false)',
   'other people: the same file, rows or ID number on another account is never found',
   'where the pay arrives (pay_landings), limits and tiers after a yes, the hold of a loan request: database work after the read',
   'the backup for proof links (Claude) when Gemini does not answer: the link then comes back unread',
   'push, Messenger, email: the stand-in has only Telegram; the words are the same ones',
   'Claude’s line: a paper Claude would read is read by Gemini here, unless you give its answers ("question_only", then "reads"), and counts as the usual reader ("backup_reader": true = as the backup)',
   'the clock: the paper is read as if it was sent now, on the real day of today'
];

type TryFile = { name: string; mime: string; bytes: Uint8Array<ArrayBuffer> };
type Saved = { income_documents: Row[]; document_scans: Row[]; proof_requests: Row[]; paper_sends: Row[] };
export type TryInput = {
   files: TryFile[];
   door: Door;
   paper: (typeof PAPERS)[number];
   note: string | null;
   amount: number;
   repay: number;
   name: string;
   earns: string | null;
   password: string | null;
   label: string;
   needed: unknown;
   /** Messenger: did we ask for it? It is all that differs there: the reader never gets the words of a chat. */
   asked: boolean;
   /** Only the questions for Claude's batch: no AI is asked. */
   questionOnly: boolean;
   /** The look for changed numbers (changedNumbers.ts) on or off for this try. Null = as the setting says. */
   numbersLook: boolean | null;
   /** Gemini reads as the backup, not in the place of the usual reader. */
   backupReader: boolean;
   /** Only that look, on these files, with these settings: the paper is not read and nothing else is asked. */
   numbersOnly: NumbersTry | null;
   /** Claude's answers to them. Null = Gemini reads, as before. */
   reads: GivenRead[] | null;
   before: Saved;
   /** The files already on the link of `before`, in its order: a link is read again with all its files. */
   earlier: TryFile[];
};
const SAVED_TABLES = ['income_documents', 'document_scans', 'proof_requests', 'paper_sends'] as const;

const words = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const money = (v: unknown, instead: number): number => (typeof v === 'number' && v > 0 && v < 100_000 ? v : instead);

/**
 * The list of somebody who starts a loan request (app_private.papers_check): each paper has its row, so the row asks for it and no fixed
 * question or AI question does. Only that they have a row matters there (fileAsks.ts listAsks). No second copy of the rule: nothing is worked out. Pure.
 */
const WORKS_FOR_THEMSELVES = /freelanc|self|business|gig|sari/i;
export const startList = (earn: string | null) => ({
   papers: [
      ['papers_history', 'One month of GCash or bank history'],
      ['papers_payslips', earn && WORKS_FOR_THEMSELVES.test(earn) ? 'Proof of what you earn' : 'Payslips for the whole month'],
      ['papers_electric', 'Your electric bill']
   ].map(([id, label]) => ({ id, label, done: false, state: 'missing', kind: null, account: null, have: [], missing: [], asked: 0 })),
   asks: []
});

/** The body, or what is wrong with it. Anything it does not know is refused: this door does one thing. Pure. */
export const tryInput = (raw: unknown): TryInput | string => {
   if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'paper_try takes an object';
   const b = raw as Row;
   const known = ['files', 'door', 'paper', 'kind', 'earn', 'words', 'label', 'amount', 'repay', 'name', 'earns', 'password', 'asked', 'question_only', 'numbers_look', 'backup_reader', 'reads', 'needed', 'before', 'earlier_files'];
   const odd = Object.keys(b).filter((k) => !known.includes(k));
   if (odd.length) return `not known: ${odd.slice(0, 5).join(', ')}`;
   const door = DOORS.find((d) => d === b.door);
   if (!door) return `door: one of ${DOORS.join(', ')}`;
   const paper = PAPERS.find((p) => p === b.paper);
   if (!paper) return `paper: one of ${PAPERS.join(', ')}`;
   if (door !== 'link' && !['papers_history', 'papers_payslips', 'papers_pay_lands'].includes(paper)) return `${paper} is read here only on a link: the form sends it another way (check-loan-input)`;
   if (!Array.isArray(b.files) || !b.files.length || b.files.length > TRY_MAX_FILES) return `files: 1 to ${TRY_MAX_FILES}`;
   const earlierCount = Array.isArray(b.earlier_files) ? b.earlier_files.length : 0;
   if (earlierCount + b.files.length > 30) return 'files and earlier_files: 30 together, as a link takes';
   const files: TryFile[] = [];
   let total = 0;
   for (const [i, f] of ([...(earlierCount ? (b.earlier_files as unknown[]) : []), ...b.files] as Array<Row | null>).entries()) {
      const mime = String(f?.mime ?? '').toLowerCase();
      if (!TYPES.has(mime)) return `file ${i + 1}: mime is not one the app takes`;
      const base64 = typeof f?.base64 === 'string' ? f.base64 : '';
      total += Math.floor((base64.length * 3) / 4);
      if (total > TRY_MAX_BYTES) return `over ${TRY_MAX_BYTES / 1024 / 1024} MB together`;
      try {
         const bytes = fromBase64(base64) as Uint8Array<ArrayBuffer>;
         if (!bytes.length) return `file ${i + 1} is empty`;
         files.push({ name: words(f?.name, 120) ?? `file-${i + 1}`, mime, bytes });
      } catch {
         return `file ${i + 1} is not base64`;
      }
   }
   const before: Saved = { income_documents: [], document_scans: [], proof_requests: [], paper_sends: [] };
   for (const s of Array.isArray(b.before) ? (b.before as Array<Row | null>) : [])
      for (const t of SAVED_TABLES) for (const r of Array.isArray(s?.[t]) ? (s[t] as Row[]) : []) before[t].push({ ...structuredClone(r), user_id: TRY_USER });
   const onLink = before.proof_requests[before.proof_requests.length - 1];
   const held = door === 'link' && Array.isArray(onLink?.files) ? onLink.files.length : 0;
   if (earlierCount !== held) return held ? `earlier_files: the ${held} files already on that link, in its order (a link is read again with all its files)` : 'earlier_files: only for a link with a send before this one';
   const numbers = b.numbers_look === undefined || typeof b.numbers_look === 'boolean' ? null : numbersTry(b.numbers_look);
   if (typeof numbers === 'string') return `numbers_look: ${numbers}`;
   if (b.question_only !== undefined && typeof b.question_only !== 'boolean') return 'question_only: true or false';
   if (b.backup_reader !== undefined && typeof b.backup_reader !== 'boolean') return 'backup_reader: true or false';
   const reads = b.reads === undefined ? null : givenReads(b.reads);
   if (typeof reads === 'string') return reads;
   if (b.backup_reader && (b.question_only || reads)) return 'backup_reader: not with question_only or reads, those are Claude';
   if (door === 'link' && (b.question_only || reads)) return 'question_only and reads: not for a link, Gemini reads those on live too';
   const amount = money(b.amount, 20);
   const typed = words(b.words, 250);
   const picked = [words(b.earn, 60) ?? 'I have a job', words(b.kind, 60)].filter(Boolean).join(' · ');
   return {
      files: files.slice(earlierCount),
      earlier: files.slice(0, earlierCount),
      door,
      paper,
      // As the apps write it: Documents keeps what they picked (incomeDocKinds.ts sendNote), Messenger its own words, the form nothing.
      note: door === 'documents' ? [picked, typed].filter(Boolean).join(' — ') : door === 'messenger' ? (b.asked === false ? MESSENGER_PHOTO_NOTE_UNASKED : MESSENGER_PHOTO_NOTE) : typed,
      amount,
      repay: money(b.repay, Math.round(amount * 110) / 100),
      name: words(b.name, 80) ?? 'Maria Santos',
      earns: words(b.earns, 40),
      password: words(b.password, 64),
      label: words(b.label, 120) ?? 'One month of GCash or bank history',
      // Not given = the list as the loan form starts with it; null = nobody has a list for them (paper rule off, another country).
      needed: b.needed === undefined ? startList(words(b.earn, 60)) : b.needed,
      asked: b.asked !== false,
      questionOnly: b.question_only === true,
      numbersLook: typeof b.numbers_look === 'boolean' ? b.numbers_look : null,
      backupReader: b.backup_reader === true,
      numbersOnly: numbers,
      reads,
      before
   };
};

export type TryDeps = {
   /** The real database, read only: the settings and the lessons of the readers. */
   svc: Pick<SupabaseClient, 'from' | 'rpc'>;
   apiKey: string | undefined;
   /** Tests only. */
   net?: typeof fetch;
   ms?: number;
};

const read = async (svc: TryDeps['svc'], table: string, cols: string): Promise<Row[]> => {
   const { data, error } = await svc.from(table).select(cols).limit(2000);
   // Never a guess: without the settings this would be another flow than the live one.
   if (error) throw new Error(`${table} not read: ${error.message}`);
   return (data ?? []) as unknown as Row[];
};
const asked = (list: unknown) =>
   (Array.isArray(list) ? (list as Array<{ id?: string; en?: string; kind?: string }>) : []).map((q) => ({ ...q, stops_the_request: !OPTIONAL_QUESTIONS.has(q.id ?? '') }));

/** What the flow loads while it runs, loaded before the try and outside of it (paperTryNet.ts apart says why). */
let warmed: Promise<unknown> | null = null;
const SMALL_PDF = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 9 9]>>endobj\ntrailer<</Root 1 0 R>>';
const warm = () =>
   (warmed ??= apart(() =>
      Promise.allSettled([
         getDocumentProxy(new TextEncoder().encode(SMALL_PDF)),
         import('npm:@cantoo/pdf-lib@2.11.1'),
         import('./payLanding.ts'),
         import('./paperChecksRun.ts'),
         import('./coeSalary.ts'),
         import('./claudeClient.ts'),
         import('./notAddingUpLoad.ts'),
         import('./videoRetry.ts'),
         import('./preScreening.ts'),
         import('./preScreeningAsk.ts'),
         import('./lockedPdfChat.ts'),
         import('./messengerSupport.ts'),
         import('./messengerIncomeDocReply.ts'),
         import('./messengerOwnOnly.ts'),
         import('./messengerDirect.ts'),
         import('./metaWhatsApp.ts'),
         import('./pageTyped.ts')
      ])
   ));

/** The switches a read depends on: kept with the answer, so it can be read later. */
const SWITCHES = ['paper_checks', 'paper_cut_off', 'sample_papers', 'unread_photo_blocks', 'payslip_month', 'document_scans', 'statement_photo_reader', 'history_dates', 'garbled_words', 'paper_reader', CHANGED_NUMBERS_KEY];

type Out = { status: number; ok: boolean } & Record<string, unknown>;

export async function paperTry(raw: unknown, deps: TryDeps): Promise<Out> {
   const input = tryInput(raw);
   if (typeof input === 'string') return { status: 400, ok: false, error: input };
   if (!deps.apiKey) return { status: 500, ok: false, error: 'no AI key' };
   const began = Date.now();
   if (input.numbersOnly) {
      const how = input.numbersOnly;
      const key = async () => (await deps.svc.rpc('gemini_api_key')).data as string | null;
      const t: Try = { said: [], refused: [], ai: 0, busy: 0, touched: began, net: deps.net };
      const said = await nothingLeaves(t, () => tryNumbers(photosForWords(input.files), how, key));
      return { status: said.ok ? 200 : 502, nothing_saved: true, numbers_look: true, ai_calls: t.ai, ...said };
   }
   let settings: Row[];
   let lessons: Row[];
   try {
      [settings, lessons] = await Promise.all([
         read(deps.svc, 'telegram_bot_settings', 'key, value'),
         read(deps.svc, 'ai_brain_lessons', 'lesson, area, status, decided_at')
      ]);
   } catch (err) {
      return { status: 502, ok: false, error: err instanceof Error ? err.message : String(err) };
   }
   const byLine = input.questionOnly || input.reads !== null;
   // The live settings, but for three (the third: who the usual reader is, see backup_reader): every post goes to a chat that does not exist, and a read that fails says so now instead of waiting
   // for another try (which is also what keeps it out of Claude's line). With the questions or answers of the line a paper may wait, as on live.
   const chats = settings.filter((s) => /_chat_id$/.test(String(s.key))).map((s) => ({ key: s.key, value: TEAM_CHAT }));
   const own = new Map<string, unknown>([...settings.map((s) => [s.key, s.value] as const), ...chats.map((s) => [s.key, s.value] as const), [PAPER_RETRY_KEY, byLine ? 'on' : 'off'], [PAPER_READER_KEY, byLine || input.backupReader ? 'claude' : 'gemini'], ['kyc_alert_chat_id', TEAM_CHAT], ...(input.numbersLook === null ? [] : [[CHANGED_NUMBERS_KEY, input.numbersLook ? 'on' : 'off'] as const])]);

   const now = new Date(began).toISOString();
   const id = crypto.randomUUID();
   const files = input.files.map((f, i) => ({ path: `${TRY_USER}/try-${id.slice(0, 8)}-${i + 1}`, name: f.name, mime: f.mime, size: f.bytes.length }));
   const bytes = new Map(files.map((f, i) => [f.path, input.files[i]]));
   const link = input.door === 'link';
   // A link they already used: the new files join the old ones, as submit_proof_request does.
   const old = link ? input.before.proof_requests[input.before.proof_requests.length - 1] : undefined;
   for (const [i, f] of input.earlier.entries()) bytes.set(String((old?.files as Row[])[i].path), f);
   const tables: Record<string, Row[]> = {
      telegram_bot_settings: [...own].map(([key, value]) => ({ key, value })),
      ai_brain_lessons: lessons,
      users: [
         {
            id: TRY_USER, username: 'paper_try', display_name: input.name, market: 'PH', preferred_locale: 'en', loan_access_status: 'approved', account_status: 'active',
            loan_requests_blocked: false, blocked_for_good_at: null, monthly_income: input.earns, chat_id: PERSON_CHAT, notif_account_activity: true, messenger_psid: null, email: null, created_at: now
         }
      ],
      kyc_identities: [{ user_id: TRY_USER, full_name: input.name, session_status: 'Approved', session_created_at: now }],
      income_documents: input.before.income_documents,
      document_scans: input.before.document_scans,
      paper_sends: input.before.paper_sends,
      proof_requests: input.before.proof_requests
   };
   if (link) {
      const mine = files.map((f) => ({ ...f, item: input.paper }));
      if (old) Object.assign(old, { files: [...(Array.isArray(old.files) ? old.files : []), ...mine], status: 'submitted', submitted_at: now, submit_count: (Number(old.submit_count) || 1) + 1 });
      else
         tables.proof_requests.push({
            id, user_id: TRY_USER, items: [{ id: input.paper, kind: 'proof', label: input.label }], answers: {}, files: mine, status: 'submitted', created_by: 'Papers rule', created_at: now, sent_at: now,
            sent_via: ['push'], submitted_at: now, submit_count: 1, review: null, reviewed_at: null, reviewed_by: null, ai_read: null, ai_ask: null, app_asks: 0
         });
   } else {
      tables.income_documents.push({
         id, user_id: TRY_USER, files, note: input.note, status: 'pending', requested_amount: input.amount, requested_repay: input.repay, created_at: now,
         decision: null, verdict: null, questions: null, answers: [], flags: null, checks: null, password_tries: 0
      });
      if (input.door === 'form') tables.paper_sends.push({ doc_id: id, user_id: TRY_USER, paper: input.paper, created_at: now });
   }
   const linkId = String(old?.id ?? id);

   const db = memoryDb(tables, {
      file: (path) => bytes.get(path) ?? null,
      rpc: {
         gemini_api_key: async () => (await deps.svc.rpc('gemini_api_key')).data,
         still_needed_for: () => input.needed,
         document_scan_save: (a, t) => {
            const scan = {
               id: crypto.randomUUID(), user_id: a.p_user_id, pre_screening_id: null, origin: a.p_origin, slot: a.p_slot, paths: a.p_paths, doc_type: a.p_doc_type, readable: a.p_readable, extracted: a.p_extracted,
               facts: a.p_facts ?? {}, model: a.p_model, reader_version: a.p_reader_version, file_hashes: a.p_file_hashes, doc_checks: null, created_at: new Date().toISOString()
            };
            t.document_scans.push(scan);
            return scan.id;
         },
         document_scan_checked: (a, t) => {
            const scan = t.document_scans.find((s) => s.id === a.p_id);
            if (scan) scan.doc_checks = a.p_checks;
            return null;
         }
      }
   });
   await warm();
   const t: Try = { said: [], refused: [], ai: 0, busy: 0, touched: began, net: deps.net, ...(input.questionOnly ? { heldBack: 0 } : {}) };
   const line = byLine ? tryLine(input.reads ?? [], input.files, () => void (t.touched = Date.now())) : null;
   if (line) t.line = line.store;
   const until = began + (deps.ms ?? TRY_MS);
   let late = false;
   let failed: string | null = null;
   try {
      await nothingLeaves(t, async () => {
         const work = (async () => {
            if (link) await rereadProof(db.svc, linkId);
            else {
               await analyseIncomeDocument(db.svc, id, deps.apiKey, input.password ? { typedPassword: input.password } : {});
               // The same next step as kyc-cross-check {"income_doc"}: a word about a photo nobody asked for.
               if (!input.asked) await ackUnaskedProof(db.svc, id);
            }
            // What the flow started and did not wait for.
            while (t.busy || Date.now() - Math.max(t.touched, db.touched()) < QUIET_MS) await new Promise((r) => setTimeout(r, 100));
         })();
         let timer: ReturnType<typeof setTimeout> | undefined;
         const stop = new Promise<void>((ok) => {
            timer = setTimeout(() => ok(void (late = true)), Math.max(0, until - Date.now()));
         });
         // Left behind when it is late: it goes on in there, and still nothing leaves.
         await Promise.race([work.catch((err) => void (failed = err instanceof Error ? err.message : String(err))), stop]);
         clearTimeout(timer);
      });
   } catch (err) {
      return { status: 500, ok: false, error: err instanceof Error ? err.message : String(err) };
   }

   const ofLine = await line?.result();
   if (input.questionOnly && ofLine) {
      const row = db.tables.income_documents.find((r) => r.id === id);
      return {
         status: late ? 504 : 200,
         ok: !late && !failed,
         ...(late ? { error: 'it took too long: these are the questions there were by then' } : failed ? { error: failed } : {}),
         nothing_saved: true,
         question_only: true,
         door: input.door,
         paper: input.paper,
         ai_calls: t.ai,
         held_back: t.heldBack ?? 0,
         ...ofLine,
         // No question = the flow did not get to a reader (a locked PDF, a file it can't open): this is what it said instead.
         ...(ofLine.ask.length ? {} : { verdict: row?.verdict ?? null, resend_reason: row?.resend_reason ?? null, why: row?.error ?? null })
      };
   }
   const waits = !!ofLine?.ask.length;
   const doc = link ? null : (db.tables.income_documents.find((r) => r.id === id) ?? null);
   const proof = link ? (db.tables.proof_requests.find((r) => r.id === linkId) ?? null) : null;
   const scans = db.tables.document_scans.filter((s) => s.origin === 'proof_request' && !input.before.document_scans.some((b) => b.id === s.id && b.created_at < now));
   const extracted = (link ? scans[scans.length - 1]?.extracted : doc?.extracted) ?? null;
   const say = (to: Said['to']) => t.said.filter((s) => s.to === to).map(({ to: _to, ...rest }) => rest);
   const saved: Saved = structuredClone({
      income_documents: doc ? [doc] : [],
      document_scans: scans,
      proof_requests: proof ? [proof] : [],
      paper_sends: db.tables.paper_sends.filter((s) => s.doc_id === id)
   });
   return {
      status: late ? 504 : 200,
      ok: !late && !failed && !waits,
      ...(late ? { error: 'it took too long: this is what was there by then' } : failed ? { error: failed } : waits ? { error: `the paper waits: ${ofLine.ask.length} question(s) in "ask" have no read. Give those too, with the ones before` } : {}),
      nothing_saved: true,
      read_by: byLine ? 'given' : input.backupReader ? 'the AIs directly, as the backup reader' : 'the AIs directly, never Claude’s line',
      ...(ofLine ?? {}),
      switches: Object.fromEntries(SWITCHES.map((k) => [k, settings.find((s) => s.key === k)?.value ?? null])),
      day: new Date(began + 8 * 3_600_000).toISOString().slice(0, 10),
      door: input.door,
      paper: input.paper,
      seconds: Math.round((Date.now() - began) / 1000),
      ai_calls: t.ai,
      // A Messenger photo that is no proof is taken away by the flow itself.
      dropped: !link && !doc,
      readable: extracted ? extracted.readable !== false : null,
      why: extracted?.unreadable_reason ?? doc?.error ?? null,
      doc_type: doc?.doc_type ?? extracted?.doc_type ?? null,
      extracted,
      verdict: doc?.verdict ?? null,
      resend_reason: doc?.resend_reason ?? null,
      decision: doc?.decision ?? null,
      decided_by: doc?.decided_by ?? null,
      account_after: db.tables.users[0].loan_access_status,
      flags: doc?.flags ?? null,
      checks: doc?.checks ?? null,
      paper_checks: (link ? scans[scans.length - 1]?.doc_checks : doc?.doc_checks) ?? null,
      // Did each look at the photos get an answer? answered under photos = nobody looked at the rest, and the flags say so.
      looks: ((doc?.checks ?? []) as Array<{ key: string; looks?: unknown[]; photos?: string }>).flatMap((c) => c.looks ?? (c.key === 'gambling' && c.photos ? [{ look: 'betting', photos: c.photos }] : [])),
      memo: doc?.memo ?? null,
      link_read: proof?.ai_read ?? null,
      questions: asked(link ? (proof?.ai_ask as Row | null)?.list : doc?.questions),
      to_person: say('person'),
      to_team: say('team'),
      saved,
      would_write: db.writes,
      refused: t.refused,
      not_run: NOT_RUN,
      asked_and_empty: { tables: [...db.empty].sort(), functions: [...db.rpcs].filter((f) => !['gemini_api_key', 'document_scan_save', 'document_scan_checked'].includes(f)).sort() }
   };
}
