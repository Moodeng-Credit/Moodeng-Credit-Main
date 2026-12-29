import type { AdminIncomeDocument, AdminProofRequest } from '@/app/admin/adminSupabase';
import { paperWaitsForClaude, WAITS_FOR_CLAUDE } from '@/app/admin/incomeDocModel';
import type { EvidenceStatement } from '@/app/admin/user/evidenceInput';
import {
   docTitle,
   factsOf,
   type HelpLevel,
   helpOf,
   type MessengerFile,
   paperLines,
   proofCards,
   slipLine,
   sourceOf,
   statementCard
} from '@/app/admin/user/proofOfIncome/proofOfIncomeModel';
import { type ScanRow, typeLabel } from '@/lib/evidence/teamView';

// "Files they sent" on the person page and the call page: every paper, photo and video, from every place it can come
// in, as one list. For each: what it is labelled, what they sent it as, what read it, and whether the two agree, so a
// person can check the label. One entry is one label: several photos read as one payslip are one entry, and pages of
// one send that were read as different things are separate entries. A team mark (file_label_checks) is a note only; no
// label here is ever written back to the paper. Pure: no I/O, no clock.

type Json = Record<string, unknown>;

// ── Labels ───────────────────────────────────────────────────────────────────────────────────────────────────
/** What kind of thing a label is. A paper sent as one kind and read as another is worth a look. */
export type Family = 'pay' | 'history' | 'bill' | 'lending' | 'work' | 'id' | 'receipt' | 'other';

// The reader knows the first eleven. It has no word for the rest: it calls a bill, an ID or a GScore "other".
const FAMILY: Record<string, Family> = {
   payslip: 'pay',
   coe: 'pay',
   job_paper: 'pay',
   gig_earnings: 'pay',
   seller_payout: 'pay',
   freelance_earnings: 'pay',
   sss_contributions: 'pay',
   gcash_history: 'history',
   maya_history: 'history',
   bank_statement: 'history',
   remittance: 'history',
   business_permit: 'work',
   bill: 'bill',
   gscore: 'lending',
   lending_app: 'lending',
   work_photo: 'work',
   id_card: 'id',
   receipt: 'receipt',
   app_screenshot: 'other',
   wallet_screen: 'other',
   other_paper: 'other',
   not_a_paper: 'other',
   other: 'other'
};
const OWN_NAME: Record<string, string> = {
   gscore: 'GScore screenshot',
   lending_app: 'Lending app screen',
   work_photo: 'Work or business photo',
   id_card: 'ID, visa or contract',
   receipt: 'Payment receipt',
   job_paper: 'Job contract or salary notice',
   app_screenshot: 'App screenshot',
   wallet_screen: 'Wallet balance screen',
   other_paper: 'Letter, form or other paper',
   not_a_paper: 'Not a paper',
   video: 'Video',
   money_history: 'Bank or wallet history',
   pay_paper: 'Payslip or pay paper',
   income_paper: 'Proof of income'
};
/** "gcash_history" → "GCash history"; null = no label. Pure. */
export const labelName = (key: string | null): string => (key ? (OWN_NAME[key] ?? typeLabel(key)) : 'No label');
/** What the team can say a wrong label really is. */
export const LABEL_CHOICES = Object.keys(FAMILY).filter((k) => k !== 'other');

const inner = (s: string) => (/^(GCash|GScore|SSS|ID)/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));

// What they were asked for, by the slot it came in through.
const PAPER_SLOT: Record<string, string> = {
   papers_history: 'money_history',
   papers_pay_lands: 'money_history',
   papers_payslips: 'pay_paper',
   dashboard_bill: 'bill'
};
const PROOF_ITEM: Record<string, string> = {
   work: 'work_photo',
   visa: 'id_card',
   school: 'id_card',
   business: 'business_permit',
   remittance: 'remittance',
   wallet: 'money_history',
   address: 'bill',
   cf_bank: 'money_history',
   cf_bills: 'bill',
   papers_bill: 'bill',
   papers_electric: 'bill',
   cf_payslips: 'pay_paper',
   cf_gscore: 'gscore'
};
const INTAKE_SLOT: Record<string, string> = { proof: 'income_paper', gcash: 'money_history', bill: 'bill', extra: 'income_paper' };
const MESSENGER: Record<string, string> = {
   // One label for every money screen until 2026-12-19; older rows were sorted again by hand.
   proof_of_income: 'income_paper',
   payslip: 'payslip',
   job_paper: 'job_paper',
   money_history: 'money_history',
   remittance: 'remittance',
   wallet_screen: 'wallet_screen',
   bill: 'bill',
   work_or_business: 'work_photo',
   screenshot: 'app_screenshot',
   payment_proof: 'receipt',
   document: 'other_paper',
   id: 'id_card',
   other_photo: 'not_a_paper',
   meme_or_sticker: 'not_a_paper',
   person_photo: 'not_a_paper'
};
const MONEY_PAPERS = ['income_paper', 'payslip', 'job_paper', 'money_history', 'remittance'];
/** Two AIs sorted a chat picture: worth a look only when they name different kinds (a payslip and an ID), not near ones. */
const chatKind = (label: string): string =>
   label === 'money_history' ? 'history' : label === 'income_paper' ? 'pay' : (FAMILY[label] ?? 'other');
const APP_LABEL: Record<string, string> = { gcash: 'gcash_history', maya: 'maya_history' };

/** Which kinds may follow from what they sent it as; null = anything goes (they were asked for "proof of income"). */
const EXPECTS: Record<string, Family[] | null> = { money_history: ['history'], pay_paper: ['pay'], income_paper: null };
const fits = (sentAs: string, readAs: string): boolean => {
   const ok = sentAs in EXPECTS ? EXPECTS[sentAs] : [FAMILY[sentAs] ?? 'other'];
   return ok === null || ok.includes(FAMILY[readAs] ?? 'other');
};
/** The reader has no word for these: "other" is what it says when one is right. */
const NO_WORD: Family[] = ['bill', 'lending', 'work', 'id'];

// ── Groups ───────────────────────────────────────────────────────────────────────────────────────────────────
export type FileGroup = 'pay' | 'history' | 'bill' | 'lending' | 'person' | 'receipt' | 'other';
export const GROUP_NAME: Record<FileGroup, string> = {
   pay: 'Payslips and pay papers',
   history: 'Bank and wallet history',
   bill: 'Bills',
   lending: 'GScore and lending apps',
   person: 'Work, business and ID',
   receipt: 'Payment receipts',
   other: 'Everything else'
};
const GROUP_ORDER = Object.keys(GROUP_NAME) as FileGroup[];
const groupOf = (key: string | null): FileGroup => {
   if (key === 'pay_paper' || key === 'income_paper') return 'pay';
   if (key === 'money_history') return 'history';
   const f = key ? (FAMILY[key] ?? 'other') : 'other';
   return f === 'work' || f === 'id' ? 'person' : f;
};

// ── One entry ────────────────────────────────────────────────────────────────────────────────────────────────
export type SentFile = {
   path: string;
   name: string | null;
   /** photo = shows in the page; heic = a photo browsers cannot show. */
   kind: 'photo' | 'heic' | 'pdf' | 'video' | 'file';
   /** Where the file is stored, for its link (teamView.ts evidenceBucketOf); Messenger files come with their own link. */
   origin: string | null;
   url: string | null;
};
/** Not here: the chat says they sent it, but no copy was saved (path `messenger:<id>`). There is nothing to open. Pure. */
export const notSaved = (f: Pick<SentFile, 'path'>): boolean => f.path.startsWith('messenger:');
export const notSavedText = (f: Pick<SentFile, 'kind'>): string =>
   `We have no copy of this ${f.kind === 'video' ? 'video' : f.kind === 'photo' ? 'photo' : 'file'}. Look for it in their chat in the Page inbox.`;
export type LabelCheck = { path: string; shown: string; verdict: 'right' | 'wrong'; correct: string | null; by: string | null; at: string };
/** Why a label needs a person. */
export type CheckWhy = 'differs' | 'unread' | 'unknown' | 'not_checked';
export type SentItem = {
   /** The first file: what a team mark is kept under. */
   key: string;
   files: SentFile[];
   at: string;
   /** Where it came in: "Proof page", "Messenger"… */
   place: string;
   /** Their words for it, when the way it came in says one. */
   sentAs: string | null;
   /** What it is labelled now (the team's word when a person corrected it). */
   label: string | null;
   name: string;
   /** The label before a person corrected it. */
   was: string | null;
   /** How the label came about: "Read by DeepSeek", "Sorted by the AI, not read"… */
   how: string;
   why: CheckWhy | null;
   whyText: string | null;
   facts: string[];
   /** The team's mark on the label as it stands; a mark on an older label is not shown. */
   mark: LabelCheck | null;
   docId: string | null;
   group: FileGroup;
   again: string[];
   /** The group of what the reader called it; null = no reader named it. */
   readGroup: FileGroup | null;
   /** Whether a reader got through it. */
   read: 'read' | 'reading' | 'failed' | 'not_read';
   /** The loan-form paper it was sent for (papers_payslips…); null = it came in another way. */
   slot: string | null;
   /** How far it goes as proof of income (helpOf); null = not scored. */
   help: HelpLevel | null;
   helpWhy: string | null;
};

const kindOf = (path: string, mime: string | null | undefined): SentFile['kind'] => {
   const m = mime ?? '';
   if (/hei[cf]/i.test(m) || /\.hei[cf]$/i.test(path)) return 'heic';
   if (m === 'application/pdf' || /\.pdf$/i.test(path)) return 'pdf';
   if (m.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(path)) return 'video';
   return m.startsWith('image/') || /\.(jpe?g|png|webp|gif)$/i.test(path) ? 'photo' : 'file';
};
const fileOf = (
   f: { path: string; name?: string | null; mime?: string | null },
   origin: string | null,
   url: string | null = null
): SentFile => ({
   path: f.path,
   name: f.name ?? null,
   kind: kindOf(f.path, f.mime),
   origin,
   url
});
const readerName = (model: string | null | undefined): string | null =>
   !model ? null : /deepseek/i.test(model) ? 'DeepSeek' : /gemini/i.test(model) ? 'Gemini' : /claude/i.test(model) ? 'Claude' : model;

type Draft = Omit<
   SentItem,
   'key' | 'name' | 'was' | 'why' | 'whyText' | 'mark' | 'group' | 'readGroup' | 'how' | 'again' | 'read' | 'slot' | 'help' | 'helpWhy'
> & {
   /** What a reader called it; null = no reader did. */
   readAs: string | null;
   by: string | null;
   state: 'read' | 'reading' | 'failed' | 'not_read';
   /** In the line for Claude's next batch: not read yet, and nothing for the team to check. */
   waits?: boolean;
   /** What the second AI called a chat picture, when both looked. */
   second?: string | null;
   how?: string;
   again?: string[];
   slot?: string | null;
   help?: HelpLevel | null;
   helpWhy?: string | null;
};

function finish(d: Draft, checks: Map<string, LabelCheck>): SentItem {
   const { readAs, by, state, second, waits, ...rest } = d;
   const sentFamily = d.sentAs ? (FAMILY[d.sentAs] ?? null) : null;
   // The reader's "other" for a bill, an ID or a GScore: it has no word for those, so the label is what they sent it as.
   const named = (!readAs || readAs === 'other') && d.sentAs && sentFamily && NO_WORD.includes(sentFamily) ? d.sentAs : null;
   const label = d.label ?? named ?? readAs ?? (state === 'reading' ? null : (d.sentAs ?? null));
   let why: CheckWhy | null = null;
   let whyText: string | null = null;
   if (waits) whyText = WAITS_FOR_CLAUDE;
   else if (state === 'reading') whyText = 'The AI is still reading this';
   else if (second && d.label && chatKind(second) !== chatKind(d.label)) {
      why = 'differs';
      whyText = `The two AIs disagree: ${inner(labelName(d.label))} or ${inner(labelName(second))}`;
   } else if (readAs && readAs !== 'other' && d.sentAs && !fits(d.sentAs, readAs)) {
      why = 'differs';
      whyText = `Sent as ${inner(labelName(d.sentAs))}, read as ${inner(labelName(readAs))}`;
   } else if (d.label && readAs && readAs !== d.label && !named) {
      why = 'differs';
      whyText =
         readAs === 'other'
            ? `Labelled ${inner(labelName(d.label))}, but the AI did not recognise it`
            : `Labelled ${inner(labelName(d.label))}, read as ${inner(labelName(readAs))}`;
   } else if (state === 'failed') {
      why = 'unread';
      whyText = 'The AI could not read this';
   } else if (named) {
      why = 'not_checked';
      whyText =
         state === 'read'
            ? 'Named by what they sent it as. The AI read it but did not say what it is'
            : 'Named by what they sent it as. No AI checked it';
   } else if (!label || label === 'other') {
      why = 'unknown';
      whyText = state === 'not_read' ? 'No AI looked at this yet' : 'The AI only said it is not an income paper';
   } else if (state === 'not_read') {
      why = 'not_checked';
      whyText = d.sentAs === label ? 'Named by what they sent it as. No AI read it' : 'Sorted from the picture only. No AI read it';
   }
   const shown = label ?? 'none';
   const mark = d.files.length ? (checks.get(d.files[0].path) ?? null) : null;
   const current = mark && mark.shown === shown ? mark : null;
   const now = current?.verdict === 'wrong' ? current.correct : label;
   const reader = readerName(by);
   return {
      ...rest,
      key: d.files[0]?.path ?? d.at,
      label: now,
      name: labelName(now),
      was: current?.verdict === 'wrong' ? labelName(label) : null,
      how:
         d.how ??
         (state === 'read'
            ? `Read by ${reader ?? 'our AI'}`
            : state === 'failed'
              ? 'The AI could not read it'
              : state === 'reading'
                ? 'Being read'
                : 'Not read by an AI'),
      why: current ? null : why,
      whyText: current ? null : whyText,
      mark: current,
      group: groupOf(now),
      readGroup: readAs && readAs !== 'other' ? groupOf(readAs) : null,
      again: d.again ?? [],
      // Sorted from the picture in the chat is not read.
      read: d.how ? 'not_read' : state,
      slot: d.slot ?? null,
      help: d.help ?? null,
      helpWhy: d.helpWhy ?? null
   };
}
/** The label a mark is made against (what admin_check_file_label saves as `shown`). Pure. */
export const shownLabel = (x: SentItem): string => x.mark?.shown ?? x.label ?? 'none';

// ── Where files come from ────────────────────────────────────────────────────────────────────────────────────
export type PrescreenFiles = {
   id: string;
   created_at: string;
   files_removed_at: string | null;
   income_files: Array<{ path: string; name?: string | null; mime?: string | null; kind?: string | null }> | null;
   answers: Array<{ q: string; photo?: string | null; doc?: string | null; uploaded_at?: string | null }> | null;
   questions: Array<{ id: string; text: string }> | null;
   intake_reads: Record<string, { path?: string | null; doc_type?: string | null; readable?: boolean | null } | null> | null;
   /** Photos they sent during the questions and then left out, with their gambling mark (supabase _shared/leftOutPhotos.ts). */
   left_out?: { files?: Array<{ path: string; ok?: boolean; names?: string[]; ai?: string[]; locked?: boolean }> } | null;
};
export type FilesInput = {
   docs: AdminIncomeDocument[];
   dossierDocs: Array<{ created_at: string; metrics: unknown }>;
   proofs: AdminProofRequest[];
   statements: EvidenceStatement[];
   prescreens: PrescreenFiles[];
   messenger: MessengerFile[];
   scans: ScanRow[];
   checks: LabelCheck[];
   /** income_documents id → which loan-form paper it was sent for. */
   sentFor: Record<string, string>;
   /** Bill and GScore photos sent from the loan form or the home card (evidence_card_attempts). */
   cards?: CardPhoto[];
};
export type CardPhoto = { path: string; card: 'bill' | 'gscore' | string; readable: boolean | null; failed: boolean | null; at: string };
export type FilesView = {
   items: SentItem[];
   groups: Array<{ group: FileGroup; name: string; items: SentItem[] }>;
   files: number;
   toCheck: number;
   /** Messenger pictures left out because the same file is already in the list as a paper. */
   same: number;
   /** Pre-screening files that were deleted. */
   removed: number;
};

/** Files split by what each page was read as, so one odd page is not hidden inside a good send. */
function byRead<F extends { path: string }>(
   files: F[],
   scanOf: (path: string) => ScanRow | undefined
): Array<{ files: F[]; scan: ScanRow | undefined }> {
   const out = new Map<string, { files: F[]; scan: ScanRow | undefined }>();
   for (const f of files) {
      const scan = scanOf(f.path);
      const k = scan ? `${scan.doc_type ?? ''}:${scan.readable === false}` : 'none';
      const at = out.get(k);
      if (at) at.files.push(f);
      else out.set(k, { files: [f], scan });
   }
   return [...out.values()];
}
/** The loan form names a bill photo by the paper it is for (cardSend.ts): bill-med-… and bill-elec-…. */
const billSlot = (path: string): string | null =>
   /\/evidence\/bill-med-/.test(path) ? 'papers_bill' : /\/evidence\/bill-elec-/.test(path) ? 'papers_electric' : null;
/** How far it goes toward proving the income (helpOf); an older score had another meaning, so it gets no word. */
const UNUSABLE = 'Could not be used as proof of income';
const HELP: Partial<Record<HelpLevel, string>> = {
   strong: 'Strong proof of income',
   some: 'Some help as proof of income',
   little: 'Little help as proof of income'
};
/** A fact that only says how much it proves (the Requests page says that on its own line). Pure. */
export const isHelpFact = (f: string): boolean => f.startsWith(UNUSABLE) || Object.values(HELP).includes(f);
const stateOf = (scan: ScanRow | undefined): Draft['state'] => (!scan ? 'not_read' : scan.readable === false ? 'failed' : 'read');

const SCAN_PLACE: Record<string, string> = {
   intake_card: 'Sign-up questions',
   prescreen_grade: 'Sign-up questions',
   statement: 'Statement step',
   proof_request: 'Proof link',
   income_doc: 'Loan form'
};
const prescreenGone = (s: ScanRow, prescreens: PrescreenFiles[]) =>
   (s.origin === 'intake_card' || s.origin === 'prescreen_grade') &&
   prescreens.length > 0 &&
   prescreens.every((p) => p.files_removed_at !== null);

/** Every file, newest first, in groups. A file that came in more than one way is listed once. Pure. */
export function filesTheySent(input: FilesInput): FilesView {
   const checks = new Map(input.checks.map((c) => [c.path, c]));
   const scans = [...input.scans].sort((a, b) => b.created_at.localeCompare(a.created_at));
   const scanOf = (path: string) => scans.find((s) => (s.paths ?? []).includes(path));
   const metrics = new Map(input.dossierDocs.map((d) => [Date.parse(d.created_at), (d.metrics ?? null) as Json | null]));
   const drafts: Draft[] = [];
   const listed = new Set<string>();
   const fresh = <F extends { path: string }>(files: F[] | null | undefined): F[] =>
      (files ?? []).filter((f) => {
         if (!f || typeof f.path !== 'string' || listed.has(f.path)) return false;
         listed.add(f.path);
         return true;
      });

   for (const { doc, again } of proofCards(input.docs)) {
      const files = fresh(doc.files);
      for (const a of again) for (const f of a.files) listed.add(f.path);
      if (!files.length) continue;
      const m = metrics.get(Date.parse(doc.created_at)) ?? null;
      const scan = scanOf(files[0].path);
      const slot = input.sentFor[doc.id];
      const typed = Boolean(doc.doc_type && doc.doc_type !== 'other');
      const waits = doc.status === 'failed' && paperWaitsForClaude(doc);
      const failed = doc.status === 'failed' || doc.status === 'skipped' || (doc.verdict === 'resend' && !typed);
      const reading = !failed && (doc.status === 'pending' || doc.status === 'processing');
      // A certificate sent alone is typed "other" by the reader; its own title says what it is.
      const coe = doc.doc_type === 'other' && docTitle(doc, m) !== 'Not an income paper';
      const help = helpOf(doc, m);
      const from = sourceOf(doc.files);
      drafts.push({
         files: files.map((f) => fileOf(f, 'income_doc')),
         at: doc.created_at,
         place: slot
            ? 'Loan form'
            : from === 'Messenger'
              ? 'Messenger'
              : files[0].path.includes('/team-')
                ? 'Added by the team'
                : 'Proof page',
         sentAs: slot ? (PAPER_SLOT[slot] ?? 'income_paper') : 'income_paper',
         label: coe ? 'coe' : typed ? doc.doc_type : null,
         readAs: coe ? null : (scan?.doc_type ?? doc.doc_type),
         by: scan?.model ?? null,
         state: waits ? 'not_read' : reading ? 'reading' : failed ? 'failed' : 'read',
         waits,
         facts: [
            ...factsOf(doc, m),
            ...(help.level === 'unusable'
               ? [`${UNUSABLE}${help.reason ? `: ${help.reason}` : ''}`]
               : HELP[help.level]
                 ? [HELP[help.level] as string]
                 : []),
            ...[slipLine(doc, m)].filter((x): x is string => x !== null),
            ...paperLines(m, coe).map((p) => p.text)
         ],
         docId: doc.id,
         slot: slot ?? null,
         help: help.level,
         helpWhy: help.reason,
         again: again.map((a) => a.created_at)
      });
   }
   for (const r of input.proofs) {
      const named = new Map(r.items.map((i) => [i.id, i.label]));
      const items = new Map<string, AdminProofRequest['files']>();
      for (const f of fresh(r.files)) items.set(f.item, [...(items.get(f.item) ?? []), f]);
      for (const [item, files] of items)
         for (const part of byRead(files, scanOf))
            drafts.push({
               files: part.files.map((f) => fileOf(f, 'proof_request')),
               at: r.submitted_at ?? r.created_at,
               // Emailed to support@ and put here by itself (supabase/functions/_shared/emailPapers.ts).
               place: r.created_by === 'Email' ? 'Sent by email' : 'Proof link',
               sentAs: PROOF_ITEM[item] ?? null,
               label: null,
               readAs: part.scan?.doc_type ?? null,
               by: part.scan?.model ?? null,
               state: stateOf(part.scan),
               facts: named.get(item) && r.created_by !== 'Email' ? [`Asked for: ${named.get(item)}`] : [],
               docId: null,
               slot: item.startsWith('papers_') ? item : null
            });
   }
   for (const s of input.statements) {
      const files = fresh(s.files);
      const label = s.source_app && s.source_app !== 'other' ? (APP_LABEL[s.source_app] ?? 'bank_statement') : null;
      const card = statementCard(s);
      const read = s.status === 'complete' || s.status === 'partial';
      for (const part of byRead(files, scanOf))
         drafts.push({
            files: part.files.map((f) => fileOf(f, 'statement')),
            at: s.submitted_at ?? s.created_at ?? '',
            place: 'Statement step',
            sentAs: 'money_history',
            label,
            readAs: part.scan?.doc_type ?? null,
            by: part.scan?.model ?? null,
            state: part.scan ? stateOf(part.scan) : read ? 'read' : 'not_read',
            facts: read ? [card.facts.join(', '), HELP[card.help.level] ?? '', card.lock ?? ''].filter(Boolean) : [],
            docId: null,
            help: read ? card.help.level : null,
            helpWhy: read ? card.help.reason : null
         });
   }
   let removed = 0;
   for (const p of input.prescreens) {
      const add = (
         files: Array<{ path: string; name?: string | null; mime?: string | null }>,
         sentAs: string | null,
         label: string | null,
         facts: string[],
         at?: string | null
      ) => {
         const left = fresh(files);
         if (p.files_removed_at) {
            removed += left.length;
            return;
         }
         for (const part of byRead(left, scanOf)) {
            const read = Object.values(p.intake_reads ?? {}).find((r) => r?.path && part.files.some((f) => f.path === r.path));
            drafts.push({
               files: part.files.map((f) => fileOf(f, 'prescreen_grade')),
               at: at ?? p.created_at,
               place: 'Sign-up questions',
               sentAs,
               label,
               readAs: part.scan?.doc_type ?? read?.doc_type ?? null,
               by: part.scan?.model ?? null,
               state: part.scan ? stateOf(part.scan) : read ? (read.readable === false ? 'failed' : 'read') : 'not_read',
               facts,
               docId: null
            });
         }
      };
      for (const [slot, r] of Object.entries(p.intake_reads ?? {}))
         if (r?.path && INTAKE_SLOT[slot]) add([{ path: r.path }], INTAKE_SLOT[slot], null, []);
      const incomeFiles = p.income_files ?? [];
      add(
         incomeFiles.filter((f) => f.kind === 'gcash'),
         'money_history',
         null,
         []
      );
      add(
         incomeFiles.filter((f) => f.kind !== 'gcash'),
         'income_paper',
         null,
         []
      );
      // Sent, then replaced or left out: not in the final send, so each one says so, with what the gambling check saw.
      for (const f of p.left_out?.files ?? []) {
         const seen = [...(f.names ?? []), ...(f.ai ?? [])];
         add([{ path: f.path }], /\/intake-proof-/.test(f.path) ? 'income_paper' : 'money_history', null, [
            'They sent this during sign-up, then left it out',
            ...(seen.length
               ? [`${f.names?.length ? 'Gambling on it' : 'May be betting'}: ${seen.slice(0, 4).join(', ')}`]
               : f.ok || f.locked
                 ? []
                 : ['Couldn’t be checked for gambling'])
         ]);
      }
      for (const a of p.answers ?? []) {
         const q = p.questions?.find((x) => x.id === a.q)?.text;
         const asked = q ? [`Asked: ${q}`] : [];
         if (a.photo) add([{ path: a.photo }], 'work_photo', null, asked, a.uploaded_at);
         if (a.doc) add([{ path: a.doc }], 'pay_paper', null, asked, a.uploaded_at);
      }
   }
   // A picture sent in the chat is copied when it becomes a paper: the same size means it is already listed above.
   const copied = new Set(
      input.docs
         .filter((d) => sourceOf(d.files) === 'Messenger')
         .flatMap((d) => d.files.map((f) => f.size))
         .filter((n): n is number => typeof n === 'number' && n > 0)
   );
   let same = 0;
   for (const f of input.messenger) {
      if (f.size && copied.has(f.size)) {
         same += 1;
         continue;
      }
      const video = f.kind === 'video';
      const label = video ? 'video' : ((f.category && MESSENGER[f.category]) ?? null) || null;
      const second = (!video && f.second_category && MESSENGER[f.second_category]) || null;
      const agree = second !== null && label !== null && chatKind(second) === chatKind(label);
      // The chat only sorts pictures into kinds. That is a label, but a paper that says what they earn still needs a read.
      const sorted = label !== null && !MONEY_PAPERS.includes(label);
      drafts.push({
         files: [
            { ...fileOf({ path: f.path ?? `messenger:${f.id}`, mime: f.mime }, null, f.url), ...(video ? { kind: 'video' as const } : {}) }
         ],
         at: f.sent_at,
         place: 'Messenger',
         sentAs: null,
         label,
         readAs: null,
         by: null,
         state: sorted ? 'read' : 'not_read',
         second,
         how: video
            ? 'Not read by an AI'
            : agree
              ? 'Two AIs looked at the picture and agree'
              : second
                ? 'Two AIs looked at the picture'
                : label
                  ? 'Sorted by the AI from the picture'
                  : 'Not sorted yet',
         facts: f.url ? [] : [`The ${video ? 'video' : 'file'} itself is not saved here`],
         docId: null
      });
   }
   // Papers kept only as a read: a bill sent from the dashboard card, or a sign-up card whose answer was replaced later.
   for (const s of scans) {
      const files = fresh((s.paths ?? []).map((path) => ({ path })));
      if (!files.length || prescreenGone(s, input.prescreens)) continue;
      drafts.push({
         files: files.map((f) => fileOf(f, s.origin)),
         at: s.created_at,
         place: /\/bill-elec-mail-/.test(files[0].path) ? 'Sent by email' : (SCAN_PLACE[s.origin] ?? 'Proof page'),
         sentAs: s.slot ? (PAPER_SLOT[s.slot] ?? INTAKE_SLOT[s.slot] ?? null) : null,
         label: null,
         readAs: s.doc_type,
         by: s.model,
         state: stateOf(s),
         facts: [],
         docId: null,
         slot: billSlot(files[0].path)
      });
   }

   // The rest of the bill and GScore photos: a GScore read keeps only the number, and a failed read keeps nothing.
   for (const c of input.cards ?? []) {
      const files = fresh([{ path: c.path }]);
      if (!files.length) continue;
      const kind = c.card === 'gscore' ? 'gscore' : 'bill';
      drafts.push({
         files: files.map((f) => fileOf(f, 'income_doc')),
         at: c.at,
         place: /\/(bill-elec|gscore)-mail-/.test(c.path) ? 'Sent by email' : 'Loan form',
         sentAs: kind,
         label: c.readable ? kind : null,
         readAs: c.readable ? kind : null,
         by: null,
         state: c.readable ? 'read' : 'failed',
         facts: [],
         docId: null,
         slot: kind === 'gscore' ? 'papers_gscore' : billSlot(c.path)
      });
   }

   const items = drafts.map((d) => finish(d, checks)).sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
   return {
      items,
      groups: GROUP_ORDER.map((group) => ({ group, name: GROUP_NAME[group], items: items.filter((i) => i.group === group) })).filter(
         (g) => g.items.length
      ),
      files: items.reduce((n, i) => n + i.files.length, 0),
      toCheck: items.filter((i) => i.why).length,
      same,
      removed
   };
}
