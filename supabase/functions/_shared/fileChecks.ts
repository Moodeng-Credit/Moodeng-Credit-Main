// Is this file real? Three answers for every photo and PDF, shown when the team opens it (George, 2026-12-29: "when i tap
// on it, it should have 1) not ai 2) not fake address or numbers 3) not fake due dates").
//
//   ai        a stamp or a maker's name in the file (fileForensics.ts)
//   numbers   the name, employee number and address (paperFake.ts), "SAMPLE" printed on it (samplePaper.ts), GCash references
//   dates     days that can't be (paperFake.ts). A due date in the future is normal
//
// The paper checks (paperChecks.ts) judge a SEND: a payslip in three photos is one paper. Here every FILE gets its own answer:
//   ok       only when this very file was looked at. Not looked at = no answer, and the page says "Not checked yet"
//   bad      the find is on this file
//   look     the find is on one of the files sent together and nobody knows which, or an AI stamp alone (Remini leaves one too)
//   cannot   looked at, could not tell
//
// No new AI call: it only sorts what the readers of that send already found. For the team's eyes, it decides nothing, and it
// is never for the borrower. Saved by content in public.file_checks (20261229230000). What the team reads for each state is in
// src/app/admin/user/files/fileChecksModel.ts. Pure but for saveFileChecks.
import type { CheckKind, CheckState, OneCheck } from './fileCheckKinds.ts';
import { ENHANCER_NOTE, fileMarkers, gcashRefIssues } from './fileForensics.ts';
import { type MadeUpFind, type MadeUpKind, madeUpFinds, type Printed } from './paperFake.ts';
import type { PaperPrint, SampleFound } from './samplePaper.ts';

export type FileResult = Partial<Record<CheckKind, OneCheck>>;
/** A new number lets a later, better rule take back what this one said (save_file_checks). */
export const FILE_CHECKS_VERSION = 1;

export type SendFile = { path: string; mime: string; bytes: Uint8Array; /** It came with a password on it. */ locked?: boolean };
export type SendRead = {
   files: readonly SendFile[];
   docType: string | null;
   /** Our reader's whole output for the send (incomeDocs.ts Extracted). */
   extracted: unknown;
   /** What the shared reader copied. null = it did not look. */
   print: PaperPrint | null;
   /** The day we got it (Manila). */
   sentDay: string;
   account?: string | null;
};

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.map(obj) : []);
const isPdf = (f: SendFile) => f.mime === 'application/pdf';

const IS_DATE: Record<MadeUpKind, boolean> = { name: false, address: false, paid: true, period: true, payment: true, made: true, 'no day': true };
const WORST: CheckState[] = ['bad', 'look', 'cannot', 'ok'];
/** The worst of what was found, with the words of all of that kind. Nothing found = null. Pure. */
const worst = (found: readonly OneCheck[]): OneCheck | null => {
   const state = WORST.find((s) => found.some((f) => f.state === s));
   if (!state) return null;
   const reason = [...new Set(found.filter((f) => f.state === state).flatMap((f) => f.reason ?? []))].join(' ');
   return reason ? { state, reason: reason.length > 400 ? `${reason.slice(0, 399).trimEnd()}…` : reason } : { state };
};

const aiOf = (f: SendFile): OneCheck => {
   const m = fileMarkers(f.bytes);
   if (m.generator) return { state: 'bad', reason: `The file itself says it was made with ${m.generator}.` };
   if (m.aiLabel) return { state: 'look', reason: `The file has an AI stamp. ${ENHANCER_NOTE}.` };
   if (m.editor) return { state: 'look', reason: `No AI stamp, but the file was saved by ${m.editor}, a photo editor.` };
   return f.locked ? { state: 'cannot', reason: 'The PDF is locked with a password, so a stamp in it can’t be seen.' } : { state: 'ok' };
};

const sampleSays = (s: SampleFound | null | undefined): OneCheck[] =>
   s ? [{ state: s.level === 'fake' ? 'bad' : 'look', reason: `${s.level === 'fake' ? 'It says itself that it is not real' : 'It may be a sample'}. Printed on it: “${(s.words[0] ?? '').slice(0, 110)}”.` }] : [];

/** GCash numbers its payments: 13 digits, and never the same twice. */
const refsSay = (x: Json): OneCheck[] =>
   [x, ...list(x.accounts)]
      .filter((a) => a.doc_type === 'gcash_history')
      .flatMap((a) => {
         const refs = gcashRefIssues(list(a.transactions).map((t) => ({ source_text: String(t.source_text ?? '') })));
         return [
            ...(refs.repeated.length ? [{ state: 'bad' as const, reason: `The same GCash reference number is on two different rows: ${refs.repeated[0]}.` }] : []),
            ...(refs.wrongLength.length ? [{ state: 'look' as const, reason: `A GCash reference number does not have 13 digits: ${refs.wrongLength[0]}.` }] : [])
         ];
      });

/** Photos our reader could not use, by their place in the send. null = there are some, but a PDF between them hides which. */
const leftOut = (x: Json, files: readonly SendFile[]): Set<number> | null => {
   const pages = list(x.left_out).flatMap((l) => (typeof l.page === 'number' ? [l.page - 1] : []));
   return pages.length && files.some(isPdf) ? null : new Set(pages);
};
const saysSomething = (p: Printed | null | undefined): boolean => !!p && (p.addresses.length > 0 || !!p.company || !!p.name || !!p.employeeNo || !!p.paid);

/** The answers for each file of one send. A part that is missing = nobody looked at that. Pure. */
export const fileResults = (s: SendRead): Array<{ path: string } & FileResult> => {
   const x = obj(s.extracted);
   const asked = Object.keys(x).length > 0;
   const read = asked && x.readable !== false;
   const seen = { docType: s.docType, extracted: asked ? x : { readable: false }, sentDay: s.sentDay, account: s.account };
   const inSend = madeUpFinds({ ...seen, printed: s.print?.printed });
   const pdfs = s.files.filter(isPdf);
   const own = s.files.map((f, i) => ({
      photos: (s.print?.photos ?? []).filter((p) => p.file === i),
      text: isPdf(f) ? s.print?.texts?.[pdfs.indexOf(f)] : undefined
   }));
   const onFile = own.map(({ photos, text }) => {
      const printed = [...(text ? [text.printed] : []), ...photos.flatMap((p) => p.printed ?? [])];
      // Alone a file can look worse than the send: the company may be named on the next photo. Only what the send has counts.
      return madeUpFinds({ ...seen, printed, printOnly: true }).filter((f) => inSend.some((g) => g.kind === f.kind));
   });
   const alone = s.files.length === 1;
   const somewhere = (c: OneCheck): OneCheck => (alone ? c : { state: 'look', reason: `On one of the ${s.files.length} files sent together: ${c.reason ?? ''}` });
   const bad = (f: MadeUpFind): OneCheck => ({ state: 'bad', reason: f.words });
   // Read off the whole send, on no file's own print.
   const loose = inSend.filter((g) => !onFile.some((finds) => finds.some((f) => f.kind === g.kind)));
   const refs = read ? refsSay(x) : [];
   const unused = leftOut(x, s.files);

   return s.files.map((f, i) => {
      const { photos, text } = own[i];
      const finds = [...onFile[i].map((g) => ({ kind: g.kind, check: bad(g) })), ...loose.map((g) => ({ kind: g.kind, check: somewhere(bad(g)) }))];
      const numbers = worst([
         ...finds.filter((g) => !IS_DATE[g.kind]).map((g) => g.check),
         ...[text?.sample, ...photos.map((p) => p.sample)].flatMap(sampleSays),
         ...refs.map(somewhere)
      ]);
      const dates = worst(finds.filter((g) => IS_DATE[g.kind]).map((g) => g.check));
      const looked = photos.length ? photos.every((p) => p.read) : !!text?.words;
      const photoOut = !isPdf(f) && (unused === null || unused.has(i));
      const something = (read && !photoOut) || saysSomething(text?.printed) || photos.some((p) => saysSomething(p.printed));
      return {
         path: f.path,
         ai: aiOf(f),
         ...(numbers ? { numbers } : looked ? { numbers: something ? { state: 'ok' as const } : { state: 'cannot' as const, reason: 'Our reader could not read it.' } } : {}),
         ...(dates ? { dates } : !asked || (photoOut && unused === null) ? {} : { dates: read && !photoOut ? { state: 'ok' as const } : { state: 'cannot' as const, reason: 'Our reader could not read the dates on it.' } })
      };
   });
};

type Rpc = { rpc: (name: string, args: Json) => PromiseLike<{ error: { message: string } | null }> };
/** Saves the answers in the background: never throws, and the read of the paper does not wait for it (returned for tests). */
export const saveFileChecks = (svc: unknown, send: () => SendRead): Promise<void> => {
   const work = (async () => {
      try {
         await Promise.resolve();
         const { error } = await (svc as Rpc).rpc('save_file_checks', { p_rows: fileResults(send()), p_by: 'code', p_version: FILE_CHECKS_VERSION });
         if (error) console.warn('file checks: not saved', error.message);
      } catch (err) {
         console.warn('file checks: not saved', err instanceof Error ? err.message : String(err));
      }
   })();
   if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
   return work;
};

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;
