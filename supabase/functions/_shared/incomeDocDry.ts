// One paper through the live reader, always dry: kyc-cross-check {"income_doc_read_dry": "<income_documents id>"} or
// {"income_doc_read_dry": {"id": "<income_documents id>", "signup": true}} (read as the sign-up statement step reads it), or
// {"income_doc_read_dry": {"files": [{"mime": "image/webp", "base64": "…"}]}} (1 to 6 pictures, 5 MB each).
//
// Made to try the cut-off refusal (paperCutOff.ts) on real papers before it refuses anyone. The options are the ones
// analyseIncomeDocument reads with today, the photo reader's setting included. Nothing is saved, posted or sent; the only
// trace is the usual ai_usage line. No name, description or reference of a row is given back.
import { fromBase64 } from './base64.ts';
import { allRows } from './docAccounts.ts';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import type { DryPictures } from './changedNumbers.ts';
import { DOCUMENT_SCANS_KEY, scansFromRows } from './documentScans.ts';
import { INCOME_DEFINITIONS_KEY, incomeDefinitionsFromRows } from './incomeDefinitions.ts';
import { type Extracted, cutOffRefused, normalizeExtracted, photosForWords, PAYSLIP_LIST_NOTE, PAYSLIP_MONTH_SWITCH, readIncomeDoc, readPdfInfo } from './incomeDocs.ts';
import { geminiKeyOf } from './incomeDocPapers.ts';
import { dateDoubt } from './historyDates.ts';
import { chatPasswords, openPathOf } from './lockedPdfs.ts';
import { PAPER_CUT_OFF_KEY, paperCutOffOn } from './paperCutOff.ts';
import { STATEMENT_NOTE } from './statementRead.ts';
import { photoUnread, UNREAD_PHOTOS_KEY, unreadPhotosOn } from './unreadPhotos.ts';
import { loadPasswordAccount, opensWith, unlockLockedPdfs } from './pdfUnlock.ts';
import { pageTop } from './listTop.ts';
import { makePhotoReader, PHOTO_READER_KEY, photoReaderOnValue } from './photoReader.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PICTURES = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const DRY_MAX_FILES = 6;
export const DRY_MAX_BYTES = 5 * 1024 * 1024;

type DryFile = { name: string; mime: string; bytes: Uint8Array<ArrayBuffer> };
type Answer = { raw: Record<string, unknown>; text: boolean };

/** The pictures in the body, or what is wrong with them. Pure. */
export const dryFiles = (input: unknown): DryFile[] | string => {
   const list = (input as { files?: unknown } | null)?.files;
   if (!Array.isArray(list) || !list.length || list.length > DRY_MAX_FILES) return `send 1 to ${DRY_MAX_FILES} files`;
   const out: DryFile[] = [];
   for (const [i, f] of (list as Array<{ mime?: unknown; base64?: unknown } | null>).entries()) {
      const mime = String(f?.mime ?? '').toLowerCase();
      if (!PICTURES.has(mime)) return `file ${i + 1}: JPEG, PNG or WebP only`;
      const base64 = typeof f?.base64 === 'string' ? f.base64 : '';
      if (base64.length > Math.ceil(DRY_MAX_BYTES / 3) * 4) return `file ${i + 1} is over 5 MB`;
      let bytes: Uint8Array<ArrayBuffer>;
      try {
         bytes = fromBase64(base64);
      } catch {
         return `file ${i + 1} is not base64`;
      }
      if (!bytes.length) return `file ${i + 1} is empty`;
      out.push({ name: `photo-${i + 1}`, mime, bytes });
   }
   return out;
};

/** What the reader listed, counted: rows, rows with no amount, the first 5 as date + amount + balance. Pure. */
export const dryRows = (answers: Answer[]) => {
   const rows = answers
      .flatMap((a) => (Array.isArray(a.raw.transactions) ? (a.raw.transactions as Array<Record<string, unknown> | null>) : []))
      .filter((t): t is Record<string, unknown> => !!t && typeof t === 'object')
      .map((t) => ({
         date: String(t.date ?? '').match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? null,
         // Numbers as the live read takes them ("1,234.50" too).
         amount: normalizeExtracted({ transactions: [t] }).transactions[0]?.amount ?? null,
         balance: normalizeExtracted({ transactions: [{ ...t, amount: 0 }] }).transactions[0]?.balance ?? null
      }));
   return { rows: rows.length, rows_no_amount: rows.filter((r) => r.amount === null).length, first_rows: rows.slice(0, 5) };
};

/** Would this send be refused with the switch on: one marked page is enough (incomeDocs.mergeExtracted). Pure. */
export const wouldRefuse = (answers: Answer[]): boolean => answers.some((a) => cutOffRefused(normalizeExtracted(a.raw, { refuseCutOff: true, text: a.text })));

/**
 * What the reader said about one picture: read or not, why, how many rows, first and last date, the bank whose name shows
 * (`bank`), or the one it only looks like (`bank_guess`: never said to anyone). Pure.
 */
export const dryAnswer = (a: Answer) => {
   const d: Extracted = normalizeExtracted(a.raw, { text: a.text });
   const days = d.transactions.map((t) => t.date).filter((x) => /^\d{4}-\d{2}-\d{2}/.test(x)).sort();
   return { readable: d.readable, unread: !a.text && photoUnread(d), doc_type: d.doc_type, why: d.unreadable_reason?.slice(0, 160) ?? null, rows: d.transactions.length, from: days[0] ?? null, to: days[days.length - 1] ?? null, bank: d.institution, bank_guess: d.institution_guess ?? null };
};

type Out = { status: number; ok: boolean } & Record<string, unknown>;
const no = (status: number, error: string): Out => ({ status, ok: false, error });

/** A saved send's files, opened the way the live read opens them. Nothing is noted about a locked one. */
export const savedFiles = async (svc: SupabaseClient, id: string): Promise<{ files: DryFile[]; passwords: Record<string, string> } | Out> => {
   const { data: row } = await svc.from('income_documents').select('id, user_id, files').eq('id', id).maybeSingle();
   if (!row) return no(404, 'not found');
   const files: DryFile[] = [];
   const passwords: Record<string, string> = {};
   for (const f of (row.files ?? []) as Array<{ path: string; name?: string; mime?: string }>) {
      const { data: blob } = await svc.storage.from('income-docs').download(f.path);
      if (!blob) return no(404, 'a file could not be opened (removed?)');
      let bytes = new Uint8Array(await blob.arrayBuffer());
      const mime = f.mime && (f.mime === 'application/pdf' || PICTURES.has(f.mime) || f.mime === 'image/gif') ? f.mime : blob.type;
      const name = f.name ?? f.path;
      if (mime === 'application/pdf' && readPdfInfo(bytes).encrypted && !(await opensWith(bytes, ''))) {
         const { data: open } = await svc.storage.from('income-docs').download(openPathOf(f.path));
         if (open) bytes = new Uint8Array(await open.arrayBuffer());
         else {
            const rule = await unlockLockedPdfs([{ name, bytes }], () => true, await loadPasswordAccount(svc, row.user_id), 'unknown');
            let password: string | null = rule.passwords[name] ?? null;
            if (!password) for (const pw of await chatPasswords(svc, row.user_id)) if (!password && (await opensWith(bytes, pw))) password = pw;
            // The live read stops here too: it asks for the password and reads nothing.
            if (!password) return no(409, 'a PDF in it is locked: the live read would ask for its password');
            passwords[name] = password;
         }
      }
      files.push({ name, mime, bytes });
   }
   return files.length ? { files, passwords } : no(404, 'no files');
};

/** The pictures of a saved send, or the given ones, for {"numbers_look_dry": …} (changedNumbers.ts). */
export const dryPictures: DryPictures = async (svc, input) => {
   const id = (input as { id?: unknown } | null)?.id;
   if (id !== undefined) {
      if (typeof id !== 'string' || !UUID_RE.test(id)) return no(400, 'bad id');
      const saved = await savedFiles(svc, id);
      if ('status' in saved) return saved;
      const { data } = await svc.from('income_documents').select('doc_type, model, decided_by, decision').eq('id', id).maybeSingle();
      return { photos: photosForWords(saved.files), of: { id: id.slice(0, 8), ...(data as Record<string, unknown> | null) } };
   }
   const given = dryFiles(input);
   return typeof given === 'string' ? no(400, given) : { photos: photosForWords(given), of: {} };
};

export async function incomeDocReadDry(svc: SupabaseClient, input: unknown, apiKey: string | undefined, read: typeof readIncomeDoc = readIncomeDoc): Promise<Out> {
   if (!apiKey) return no(500, 'no AI key');
   let files: DryFile[];
   let passwords: Record<string, string> = {};
   const asked = (input ?? {}) as { id?: unknown; signup?: unknown };
   const id = typeof input === 'string' ? input : typeof asked.id === 'string' ? asked.id : null;
   const signup = typeof input !== 'string' && asked.signup === true;
   if (id !== null) {
      if (!UUID_RE.test(id)) return no(400, 'bad income_doc_read_dry id');
      const saved = await savedFiles(svc, id);
      if ('status' in saved) return saved;
      ({ files, passwords } = saved);
   } else {
      const given = dryFiles(input);
      if (typeof given === 'string') return no(400, given);
      files = given;
   }
   const { data, error } = await svc
      .from('telegram_bot_settings')
      .select('key, value')
      .in('key', [INCOME_DEFINITIONS_KEY, DOCUMENT_SCANS_KEY, PHOTO_READER_KEY, PAYSLIP_MONTH_SWITCH, PAPER_CUT_OFF_KEY, UNREAD_PHOTOS_KEY]);
   // Never a guess: with the settings unread this would be another reader than the live one.
   if (error) return no(500, `settings not read: ${error.message}`);
   const rows = (data ?? []) as Array<{ key: string; value: string | null }>;
   const valueOf = (key: string) => rows.find((r) => r.key === key)?.value;
   const switchOn = paperCutOffOn(rows);
   const answers: Answer[] = [];
   const out = await read(apiKey, files, {
      note: signup ? STATEMENT_NOTE : String(valueOf(PAYSLIP_MONTH_SWITCH) ?? '').trim().toLowerCase() === 'on' ? PAYSLIP_LIST_NOTE : '',
      ...(scansFromRows(rows) ? { scan: true } : {}),
      ...(incomeDefinitionsFromRows(rows) ? { definitions: true } : {}),
      passwords,
      splitAccounts: true,
      // The live photo reader with the date check always on (it is tried here first), without its "Gemini is failing" post to the team.
      ...(photoReaderOnValue(valueOf(PHOTO_READER_KEY)) ? { photoReader: makePhotoReader({ key: () => geminiKeyOf(svc), dates: () => Promise.resolve(true), alert: () => Promise.resolve() }) } : {}),
      ...(switchOn ? { refuseCutOff: true } : {}),
      // Always on here: this door is where the refusal is tried before it is switched on.
      refuseUnread: true,
      onRaw: (raw, text) => void answers.push({ raw, text })
   });
   if (out.failed) return no(502, `read failed: ${out.read.problem ?? 'no answer'}`);
   return {
      status: 200,
      ok: true,
      readable: out.read.readable,
      unreadable_reason: out.doc?.unreadable_reason ?? out.read.problem,
      doc_type: out.doc?.doc_type ?? null,
      // null = the usual reader.
      read_by: out.doc?.read_by ?? null,
      money_cut_off: out.doc?.money_cut_off === true,
      // Is the newest end of the list in the photos (listTop.ts): the whole send, then what each photo says.
      list_top: out.doc?.list_top ?? null,
      as_of: out.doc?.as_of ?? null,
      tops: answers.filter((a) => !a.text).map((a) => pageTop(a.raw)),
      ...dryRows(answers),
      would_refuse_cut_off: wouldRefuse(answers),
      switch_on: switchOn,
      // One line per answer, in the order they came back; a photo that could not be read has a second one at the end.
      answers: answers.map((a) => dryAnswer(a)),
      would_refuse_unread: (out.doc?.photo_unread ?? null) !== null || out.doc === null,
      // Which pages show no day, or a day two looks did not agree on (historyDates.ts); and the date lines each photo shows.
      dates: dateDoubt(out.doc ? allRows(out.doc) : []),
      row_dates: (out.doc ? allRows(out.doc) : []).slice(0, 120).map((t) => [t.page, t.date, t.date_unsure ?? 'ok']),
      date_lines: answers.filter((a) => !a.text).map((a) => (Array.isArray(a.raw.date_lines) ? a.raw.date_lines.slice(0, 40).map((x) => String(x).slice(0, 40)) : null)),
      left_out: (out.doc?.left_out ?? []).length,
      unread_switch_on: unreadPhotosOn(rows)
   };
}
