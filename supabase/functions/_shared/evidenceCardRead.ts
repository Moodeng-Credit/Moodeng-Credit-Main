// EVIDENCE dashboard cards (switch evidence_dashboard): the "electric bill" and "GScore" cards an APPROVED borrower sees
// on the dashboard ("Help Moodeng say yes", src/lib/evidence/helpCards.ts). check-loan-input kind evidence_card_read,
// body {card: 'bill' | 'gscore', path} (or {card: 'gscore', call: true} for "Show it to us in your call", which the
// phone offers after 3 GScore tries that did not work).
//
// The phone uploads ONE file to its own folder in the private income-docs bucket (<user id>/evidence/<card>-<id>.<ext>);
// this reads it with the SAME reader sign-up uses for that card and writes the result to public.borrower_evidence
// itself (service role, source 'dashboard'): the phone never writes a result, so nothing can be typed in.
//   bill   → the income reader with the bill note (incomeDocs.readIncomeDoc {bill: true}, as intakeRead.ts does for the
//            sign-up bill card; document_scans / income_definitions settings honoured the same way). Readable = the
//            reader could read it AND it shows an amount due or a due date (decided here in code, no prompt change).
//            Kept as bills:bill {status, readable, name, amount_due, due_date, biller, months_late, this_month, unpaid_before,
//            path, read_on, model}. this_month and unpaid_before = the two parts of amount_due, only when printed apart.
//   gscore → the GScore reader (gscoreRead.ts GSCORE_SYSTEM + normalizeGscore). The DeepSeek call is a copy of the few
//            lines in intakeRead.ts readGscoreUpload (not exported, and tied to an open pre-screening). Kept as the
//            same debts:gscore row sign-up writes (gscoreEvidenceValue: {status: 'read', score, …}).
// The gate (public.evidence_card_begin, migration 20261207183000): switch on for them, not the Indonesia track, the path
// inside their own folder, at most 6 reads per card per day. Every file let through gets an AI read; a file refused
// by the gate (off, or over the limit) is deleted so no upload sits there unread.
// Our own failure (AI down, no key, download or save failed) is not a bad photo: the attempt is marked failed, the file
// stays for the team and it uses up no try (20261216170000_papers_last_check.sql).
// The reply is ONLY {ok, readable, reason}: never the GScore number, the amounts, flags or the read itself.
// Papers rule (20261215250000): the loan form's bill row for a medical loan sends {card: 'bill', purpose: 'medical'}.
// A prescription has no amount due or due date, so the bill rule above would always answer not_bill and the borrower
// could never get past the row. With purpose 'medical' the read uses MEDICAL_PAPER_NOTE (no other read changes), a
// prescription / hospital / clinic / pharmacy paper is readable as such, and it is kept as need:loan_paper — never as
// bills:bill, so it never counts as their monthly bill (claims, raise proofs). The flag only picks the words and the
// key: papers_check counts need:loan_paper for a medical reason only.
//
// Electric bill (20261217220000): every loan request asks for it on its own row, sent as bill-elec-<id>. It is the one the
// team's sum needs, so it is kept as bills:bill; the bill the loan will pay (school, wifi) then goes next to it as
// bills:loan_bill, whichever was sent first, and neither takes the other's place (billSaves).
//
// Rent (switch rent_how, 20261215270000): the optional "Add a rent receipt or agreement" row under "How do you pay it?"
// sends {card: 'rent'}. Its own card, not a kind of bill: its tries never count as the bill's (the papers step reads the
// newest bill try), and it is kept as bills:rent_paper, never as bills:bill, so it never counts as a bill on file. Read
// with RENT_PAPER_NOTE. For the team's eyes only (src/app/admin/scorecard/answerChecks.ts); nothing decides on it.
import { toBase64 } from './base64.ts';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { keepDocumentScan, realHolderName } from './documentScans.ts';
import { GSCORE_IMAGE_TYPES, GSCORE_SYSTEM, gscoreEvidenceValue, normalizeGscore } from './gscoreRead.ts';
import { type ChatPart, deepseekJson, type Extracted, type IncomeProofRead, READER_MODEL, readIncomeDoc } from './incomeDocs.ts';
import { photoReaderIf } from './photoReader.ts';
import { loadIntakeSettings } from './intakeRead.ts';
import { whoseName } from './notAddingUp.ts';
import { nameWords } from './ownName.ts';

export const EVIDENCE_CARD_KINDS: ReadonlySet<string> = new Set(['evidence_card_read']);
export const EVIDENCE_CARD_BUCKET = 'income-docs';
export const EVIDENCE_CARDS = ['bill', 'gscore', 'rent'] as const;
export type EvidenceCard = (typeof EVIDENCE_CARDS)[number];

export type EvidenceCardReason =
   | 'read'
   | 'unreadable'
   | 'not_bill'
   | 'not_gscore'
   | 'not_rent'
   | 'failed'
   | 'call'
   | 'limit'
   | 'off'
   | 'bad_path'
   | 'bad_request'
   | 'too_soon'
   | 'signed_out'
   | 'bad_card';
export type EvidenceCardReply = { ok: boolean; readable: boolean; reason: EvidenceCardReason };

const PATH_EXT = /\.(jpg|png|webp|heic|heif|pdf)$/;

/** Is this upload path the caller's own, for this card (<user id>/evidence/<card>-<id>.<ext>)? Pure. */
export const cardPathOk = (userId: string, card: string, path: unknown): path is string =>
   typeof path === 'string' &&
   path.length <= 300 &&
   !path.includes('..') &&
   path.startsWith(`${userId}/evidence/${card}-`) &&
   /^[A-Za-z0-9-]{1,64}$/.test(path.slice(`${userId}/evidence/${card}-`.length).replace(PATH_EXT, '')) &&
   PATH_EXT.test(path);

/** The file's type: what storage says, else from the name. Pure. */
export const mimeOf = (stored: string | null | undefined, path: string): string => {
   const s = String(stored ?? '')
      .split(';')[0]
      .trim();
   if (s && s !== 'application/octet-stream') return s;
   return path.endsWith('.pdf')
      ? 'application/pdf'
      : path.endsWith('.png')
        ? 'image/png'
        : path.endsWith('.webp')
          ? 'image/webp'
          : path.endsWith('.heic')
            ? 'image/heic'
            : path.endsWith('.heif')
              ? 'image/heif'
              : 'image/jpeg';
};

const fieldOf = (doc: Pick<Extracted, 'fields'> | null, key: string): string | null => {
   const v = doc?.fields?.find((f) => f.key === key)?.value;
   return typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null;
};
const numOf = (v: string | null): number | null => {
   if (v == null) return null;
   const n = Number(v.replace(/[₱,\s]/g, ''));
   return Number.isFinite(n) && n >= 0 ? n : null;
};

export type BillFacts = {
   readable: boolean;
   name: string | null;
   amount_due: number | null;
   due_date: string | null;
   biller: string | null;
   months_late: number | null;
   /** The bill's own month, and what was not paid before it: as printed, null when it does not say. */
   this_month: number | null;
   unpaid_before: number | null;
};

/**
 * What a bill read shows, as the sign-up bill card keeps it (intakeRead.ts toIntakeRead 'bill': amount_due, due_date,
 * months_late) plus the name on it, the biller and the two parts of the amount. Readable only when the reader could read it AND an amount due or a
 * due date is printed on it (otherwise it is not a bill). Pure.
 */
export const billFacts = (
   read: Pick<IncomeProofRead, 'readable' | 'holder_name' | 'institution'> | null,
   doc: Pick<Extracted, 'fields' | 'institution'> | null,
   opts: { medical?: boolean } = {}
): BillFacts => {
   const amount = numOf(fieldOf(doc, 'amount_due'));
   const due = fieldOf(doc, 'due_date');
   const dueDate = due && /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null;
   const late = numOf(fieldOf(doc, 'months_late'));
   // A medical paper: a prescription (no amount) or a hospital, clinic or pharmacy paper also counts.
   const medicalKind = opts.medical === true ? medicalPaperKind(fieldOf(doc, 'paper_kind')) : null;
   const isBill = Boolean(read?.readable && doc && (amount != null || dueDate != null || medicalKind != null));
   return {
      readable: isBill,
      name: isBill ? ((fieldOf(doc, 'account_name') ?? read?.holder_name ?? null)?.slice(0, 80) ?? null) : null,
      amount_due: isBill ? amount : null,
      due_date: isBill ? dueDate : null,
      biller: isBill ? ((doc?.institution ?? read?.institution ?? null)?.slice(0, 80) ?? null) : null,
      months_late: isBill && late != null ? Math.round(late) : null,
      this_month: isBill ? numOf(fieldOf(doc, 'this_month')) : null,
      unpaid_before: isBill ? numOf(fieldOf(doc, 'unpaid_before')) : null
   };
};

/** The medical kinds that count without an amount due (MEDICAL_PAPER_NOTE's paper_kind). Pure. */
export const MEDICAL_PAPER_KINDS = ['prescription', 'hospital', 'clinic', 'pharmacy'] as const;
export const medicalPaperKind = (v: string | null): (typeof MEDICAL_PAPER_KINDS)[number] | null => {
   const k = String(v ?? '')
      .trim()
      .toLowerCase();
   return (MEDICAL_PAPER_KINDS as readonly string[]).includes(k) ? (k as (typeof MEDICAL_PAPER_KINDS)[number]) : null;
};

/** The reader's extra words for a medical loan's paper (instead of the electricity-bill note). */
export const MEDICAL_PAPER_NOTE = `

THIS UPLOAD SHOWS WHAT A LOAN WILL PAY FOR, sent for a medical need, not proof of income: a doctor's prescription, a hospital or clinic bill or statement of account, a pharmacy receipt or price quote, or a lab or check-up bill. It may also be a utility bill. For this upload only the "not proof of income" rule does not apply: read it (readable true when you can read it), doc_type other, transactions empty, and put these in fields (value as plain text, numbers without commas): {"key": "paper_kind", "value": one of prescription, hospital, clinic, pharmacy, utility, other}, {"key": "amount_due", "value": the total to pay when one is printed}, {"key": "due_date", "value": the due date as YYYY-MM-DD when one is printed}, {"key": "account_name", "value": the patient's or account name}. A prescription often shows no amount: leave amount_due out, never guess one. readable false when it is none of these (a selfie, an ID, a chat, a random photo).`;

/** The reader's extra words for a rent paper (instead of the electricity-bill note). */
export const RENT_PAPER_NOTE = `

THIS UPLOAD SHOWS THE RENT THEY PAY, not proof of income: a rent receipt (a printed or handwritten receipt, or an acknowledgement signed by the landlord) or a rental or lease agreement. For this upload only the "not proof of income" rule does not apply: read it (readable true when you can read it), doc_type other, transactions empty, and put these in fields (value as plain text, numbers without commas): {"key": "paper_kind", "value": one of receipt, agreement, other}, {"key": "rent_amount", "value": the rent for ONE month when one is printed or written, else the rent amount shown}, {"key": "paper_date", "value": the date on it as YYYY-MM-DD when one is shown}, {"key": "account_name", "value": the name of the person who rents}. Leave out what is not shown, never guess. Never copy the landlord's name, address or number. paper_kind other when it is neither (a utility bill, a shop receipt, a chat), and readable false when it is not a document at all (a selfie, an ID, a random photo).`;

const RENT_AGREEMENT = /\b(lease|agreement|contract|tenancy|kasunduan|kontrata)\b/;
const RENT_RECEIPT = /\b(receipt|resibo|acknowledge?ment)\b/;
/** The words a rent paper's kind may be made of. Any other word (shop, loan, utility, "not a …") = not a rent paper. */
const RENT_KIND_WORDS = new Set(
   'a the of for rent rental rented lease leasing tenancy house room apartment boarding bedspace residential landlord tenant monthly printed handwritten signed receipt resibo acknowledgement acknowledgment agreement contract kasunduan kontrata renta upa ng sa'.split(
      ' '
   )
);
/** The reader's paper_kind: the two words asked for, or the same thing said longer ("rent receipt", "lease"). Pure. */
export const rentPaperKind = (v: string | null): 'receipt' | 'agreement' | null => {
   const k = String(v ?? '')
      .toLowerCase()
      .replace(/[^a-z]+/g, ' ')
      .trim();
   if (!k || !k.split(' ').every((w) => RENT_KIND_WORDS.has(w))) return null;
   return RENT_RECEIPT.test(k) ? 'receipt' : RENT_AGREEMENT.test(k) ? 'agreement' : null;
};
/** An amount as the reader writes it: "3500", "₱3,500", "PHP 3,500.00", "3500.00 PHP", "3,500 / month". Pure. */
export const rentAmount = (v: string | null): number | null => {
   const m = /^(?:php|₱|p)?\s*(\d[\d,]*(?:\.\d+)?)\s*(?:php|₱|pesos?)?\s*(?:\/-)?\s*(?:(?:\/|per|a)\s*)?(?:month|mo|monthly)?\.?$/i.exec(
      String(v ?? '').trim()
   );
   const n = m ? Number(m[1].replace(/,/g, '')) : 0;
   return n > 0 ? n : null;
};

export type RentPaperFacts = {
   readable: boolean;
   kind: 'receipt' | 'agreement' | null;
   amount: number | null;
   dated_on: string | null;
   name: string | null;
};
/** What a rent paper shows. Readable only when the reader could read it AND says it is a receipt or an agreement. Pure. */
export const rentPaperFacts = (
   read: Pick<IncomeProofRead, 'readable' | 'holder_name'> | null,
   doc: Pick<Extracted, 'fields'> | null
): RentPaperFacts => {
   const kind = rentPaperKind(fieldOf(doc, 'paper_kind'));
   if (!read?.readable || !kind) return { readable: false, kind: null, amount: null, dated_on: null, name: null };
   const date = fieldOf(doc, 'paper_date');
   return {
      readable: true,
      kind,
      amount: rentAmount(fieldOf(doc, 'rent_amount')),
      dated_on: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
      name: (fieldOf(doc, 'account_name') ?? read.holder_name ?? null)?.slice(0, 80) ?? null
   };
};

/**
 * Whose name a bill is in, against the names we know them by (the same rule as "What doesn't add up"):
 *   own · other = somebody else's · unsure = we hold no name to compare with · none = no name on it we could read.
 * The loan form asks who it is for all but "own" (20261218020000); another name on a bill is normal. Pure.
 */
export type BillNameIs = 'own' | 'other' | 'unsure' | 'none';
export const billNameIs = (name: string | null, known: { id: string | null; profile: string | null }): BillNameIs => {
   // One word, or the form's own label ("Residential", "Account name"): not a name to ask about.
   if (!name || nameWords(name).length < 2) return 'none';
   // The profile name is typed by them: only without an ID name, and only a full one.
   const own =
      known.id && nameWords(known.id).length ? known.id : known.profile && nameWords(known.profile).length > 1 ? known.profile : null;
   if (!own) return whoseName(name, null, name) === null ? 'none' : 'unsure';
   const whose = whoseName(name, null, own);
   return whose === 'theirs' ? 'own' : (whose ?? 'none');
};

/** The evidence record row for a bill read from the dashboard (written by the server only). Null when not readable. Pure. */
export const billEvidenceValue = (
   path: string,
   f: BillFacts,
   readOn: string,
   nameIs: BillNameIs = 'none'
): Record<string, unknown> | null =>
   f.readable
      ? {
           status: 'read',
           readable: true,
           name: f.name,
           name_is: nameIs,
           amount_due: f.amount_due,
           due_date: f.due_date,
           biller: f.biller,
           months_late: f.months_late,
           this_month: f.this_month,
           unpaid_before: f.unpaid_before,
           path,
           read_on: readOn,
           model: READER_MODEL
        }
      : null;

/** Sent on the loan form's "Your electric bill" row (src/lib/evidence/cardSend.ts names it so). Pure. */
export const isElectricSend = (path: unknown): boolean => typeof path === 'string' && path.includes('/evidence/bill-elec-');
/** As long as the papers rule counts a bill (app_private.papers_check). */
export const BILL_COUNTS_DAYS = 90;

/**
 * Where a bill that was just read is kept, next to the one on file. Pure.
 *   electric row   bills:bill; a fresh other bill that was there moves to bills:loan_bill.
 *   any other      bills:bill, or bills:loan_bill while a fresh electric-row bill is there.
 */
export function billSaves(
   value: Record<string, unknown>,
   onFile: Record<string, unknown> | null,
   today: string
): Array<{ key: 'bills:bill' | 'bills:loan_bill'; value: Record<string, unknown> }> {
   const age = (Date.parse(today) - Date.parse(String(onFile?.read_on ?? ''))) / 86_400_000;
   const fresh = onFile?.readable === true && age <= BILL_COUNTS_DAYS;
   if (isElectricSend(value.path))
      return [
         ...(fresh && onFile && !isElectricSend(onFile.path) ? [{ key: 'bills:loan_bill' as const, value: onFile }] : []),
         { key: 'bills:bill', value }
      ];
   return [{ key: fresh && isElectricSend(onFile?.path) ? 'bills:loan_bill' : 'bills:bill', value }];
}

export type CardFile = { name: string; mime: string; bytes: Uint8Array<ArrayBuffer> };

/** Everything the read touches, so tests can pass fakes. */
export type EvidenceCardDeps = {
   begin: (userId: string, card: EvidenceCard, path: string) => Promise<{ ok: boolean; id?: number; reason?: string }>;
   call: (userId: string) => Promise<{ ok: boolean; reason?: string }>;
   /** 'missing' = nothing was ever uploaded there (their side); null = we could not fetch it (ours). */
   download: (path: string) => Promise<CardFile | 'missing' | null>;
   remove: (path: string) => Promise<void>;
   /** The sign-up bill reader (null = no key, or it failed). Keeps a document copy when that setting is on, never of a rent upload. */
   readBill: (
      userId: string,
      path: string,
      file: CardFile,
      opts?: { medical?: boolean; rent?: boolean }
   ) => Promise<{ read: IncomeProofRead; doc: Extracted | null } | null>;
   /** The GScore reader's raw json (null = no key, or it failed). */
   readGscore: (file: CardFile) => Promise<unknown | null>;
   /** Forget this send: there was no file, so no try is used up and nobody waits for it. */
   forget: (attemptId: number) => Promise<void>;
   /** 'failed' = we could not read it (AI down, download or save failed): the file waits for the team, no try is used up. */
   finish: (attemptId: number, readable: boolean | 'failed') => Promise<void>;
   save: (
      userId: string,
      claim: 'bills' | 'debts' | 'need',
      key: 'bills:bill' | 'bills:loan_bill' | 'bills:rent_paper' | 'debts:gscore' | 'need:loan_paper',
      value: Record<string, unknown>
   ) => Promise<boolean>;
   /** The bill on file now (bills:bill); null = none; 'failed' = we could not look. */
   billOnFile: (userId: string) => Promise<Record<string, unknown> | null | 'failed'>;
   /** The name on their approved ID check and the one on their profile; null when there is none, or it could not be looked up. */
   ownNames: (userId: string) => Promise<{ id: string | null; profile: string | null }>;
   today: () => string;
};

const reply = (ok: boolean, readable: boolean, reason: EvidenceCardReason): EvidenceCardReply => ({ ok, readable, reason });
const KNOWN_GATE: ReadonlySet<string> = new Set(['limit', 'off', 'bad_path', 'signed_out', 'bad_card', 'too_soon']);
const gateReason = (r: string | undefined): EvidenceCardReason => (r && KNOWN_GATE.has(r) ? (r as EvidenceCardReason) : 'failed');

/** One dashboard card read. Never throws. */
export async function readEvidenceCard(deps: EvidenceCardDeps, userId: string, body: Record<string, unknown>): Promise<EvidenceCardReply> {
   let attempt: number | null = null;
   /** Our side broke: kept for the team, never a bad photo (app_private.paper_states waiting_team). */
   const ourFailure = async (id: number) => {
      await deps.finish(id, 'failed');
      return reply(true, false, 'failed');
   };
   try {
      const card = body.card;
      if (card !== 'bill' && card !== 'gscore' && card !== 'rent') return reply(false, false, 'bad_request');
      // "Show it to us in your call" (GScore only; the phone offers it after 3 tries that did not work).
      if (body.call === true) {
         if (card !== 'gscore') return reply(false, false, 'bad_request');
         const r = await deps.call(userId);
         return r.ok ? reply(true, false, 'call') : reply(false, false, gateReason(r.reason));
      }
      const path = body.path;
      if (!cardPathOk(userId, card, path)) return reply(false, false, 'bad_path');
      const gate = await deps.begin(userId, card, path);
      if (!gate.ok || typeof gate.id !== 'number') {
         // Every upload gets an AI read: a file the gate turned away is not left there unread.
         if (gate.reason === 'limit' || gate.reason === 'off') await deps.remove(path);
         return reply(false, false, gateReason(gate.reason));
      }
      attempt = gate.id;
      const file = await deps.download(path);
      if (file === 'missing') {
         await deps.forget(attempt);
         return reply(false, false, 'failed'); // the phone says "It didn't send. Try again."
      }
      if (!file) return await ourFailure(attempt);
      if (card === 'rent') {
         const out = await deps.readBill(userId, path, file, { rent: true });
         if (!out) return await ourFailure(attempt);
         const facts = rentPaperFacts(out.read, out.doc);
         const saved = facts.readable
            ? await deps.save(userId, 'bills', 'bills:rent_paper', {
                 status: 'read',
                 ...facts,
                 path,
                 read_on: deps.today(),
                 model: READER_MODEL
              })
            : false;
         if (facts.readable && !saved) return await ourFailure(attempt);
         await deps.finish(attempt, saved);
         if (saved) return reply(true, true, 'read');
         return reply(true, false, out.read.readable ? 'not_rent' : 'unreadable');
      }
      if (card === 'bill') {
         const medical = body.purpose === 'medical';
         const out = medical ? await deps.readBill(userId, path, file, { medical: true }) : await deps.readBill(userId, path, file);
         if (!out) return await ourFailure(attempt);
         const facts = billFacts(out.read, out.doc, { medical });
         const nameIs = facts.readable ? billNameIs(facts.name, await deps.ownNames(userId)) : 'none';
         const value = billEvidenceValue(path, facts, deps.today(), nameIs);
         let saved = false;
         if (value && medical)
            saved = await deps.save(userId, 'need', 'need:loan_paper', {
               ...value,
               kind: medicalPaperKind(fieldOf(out.doc, 'paper_kind')) ?? 'other'
            });
         else if (value) {
            const onFile = await deps.billOnFile(userId);
            if (onFile === 'failed') return await ourFailure(attempt);
            for (const s of billSaves(value, onFile, deps.today())) {
               saved = await deps.save(userId, 'bills', s.key, s.value);
               if (!saved) break;
            }
         }
         if (value && !saved) return await ourFailure(attempt);
         await deps.finish(attempt, saved);
         if (saved) return reply(true, true, 'read');
         return reply(true, false, out.read.readable ? 'not_bill' : 'unreadable');
      }
      // GScore: a picture only.
      if (!GSCORE_IMAGE_TYPES.has(file.mime)) {
         await deps.finish(attempt, false);
         return reply(true, false, 'not_gscore');
      }
      const raw = await deps.readGscore(file);
      if (raw == null) return await ourFailure(attempt);
      const value = gscoreEvidenceValue(normalizeGscore(raw));
      const saved = value ? await deps.save(userId, 'debts', 'debts:gscore', value) : false;
      if (value && !saved) return await ourFailure(attempt);
      await deps.finish(attempt, saved);
      return saved ? reply(true, true, 'read') : reply(true, false, 'not_gscore');
   } catch (err) {
      console.warn('evidence card read failed', err instanceof Error ? err.message : String(err));
      if (attempt !== null) await deps.finish(attempt, 'failed').catch(() => undefined);
      return reply(true, false, 'failed');
   }
}

/** Storage says the object is not there (400 or 404 "Object not found"), not that storage or the bucket is down. Pure. */
export const isNoFile = (error: { message?: string } | null | undefined): boolean =>
   /^object not found$/i.test(error?.message?.trim() ?? '');

/** Today in Manila (YYYY-MM-DD). */
const manilaDay = () => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);

/** The real dependencies: the service-role client and the DeepSeek key. */
export function evidenceCardDeps(svc: SupabaseClient, apiKey: string | undefined): EvidenceCardDeps {
   return {
      begin: async (userId, card, path) => {
         const { data, error } = await svc.rpc('evidence_card_begin', { p_user: userId, p_card: card, p_path: path });
         if (error) return { ok: false, reason: 'failed' };
         return (data as { ok: boolean; id?: number; reason?: string } | null) ?? { ok: false, reason: 'failed' };
      },
      call: async (userId) => {
         const { data, error } = await svc.rpc('evidence_card_call', { p_user: userId });
         if (error) return { ok: false, reason: 'failed' };
         return (data as { ok: boolean; reason?: string } | null) ?? { ok: false, reason: 'failed' };
      },
      download: async (path) => {
         const file = await svc.storage.from(EVIDENCE_CARD_BUCKET).download(path);
         if (file.error) return isNoFile(file.error) ? 'missing' : null;
         if (!file.data) return null;
         return {
            name: path.split('/').pop() ?? 'file',
            mime: mimeOf(file.data.type, path),
            bytes: new Uint8Array(await file.data.arrayBuffer())
         };
      },
      remove: async (path) => {
         const { error } = await svc.storage.from(EVIDENCE_CARD_BUCKET).remove([path]);
         if (error) console.warn('evidence card: unread file not removed', error.message);
      },
      readBill: async (userId, path, file, opts) => {
         if (!apiKey) return null;
         // The same settings the sign-up bill read uses (document_scans, income_definitions).
         const { scans: scansOn, definitions, photos } = await loadIntakeSettings(svc);
         // The optional rent row keeps no copy: whatever is sent there (a GCash page, a payslip) would otherwise be read
         // as their money history (payLanding.ts, app_private.pay_lands_from) and could hold a request. A rent paper's
         // own facts are kept as bills:rent_paper.
         const scans = scansOn && !opts?.rent;
         const out = await readIncomeDoc(apiKey, [file], {
            ...(opts?.rent
               ? { note: RENT_PAPER_NOTE, feature: 'rent_paper_read' }
               : opts?.medical
                 ? { note: MEDICAL_PAPER_NOTE, feature: 'loan_paper_read' }
                 : { bill: true, feature: 'bill_read_dashboard' }),
            ...(scans ? { scan: true } : {}),
            ...(definitions ? { definitions: true } : {}),
            // A photo a phone saved as PDF: the AI looks at the PDF itself when the picture can't be taken out of it.
            wholePdf: true,
            ...photoReaderIf(photos === true, svc)
         }).catch(() => null);
         // The AI was down or gave nothing usable: ours, never "a bad photo".
         if (out?.failed) return null;
         if (scans && out?.doc) {
            // A copy of the read, as the sign-up bill read keeps (origin income_doc: a document sent from the app after
            // sign-up; slot dashboard_bill tells it apart). The real name from their ID check, in the background.
            const holder = Promise.resolve(
               svc
                  .from('kyc_identities')
                  .select('full_name')
                  .eq('user_id', userId)
                  .not('full_name', 'is', null)
                  .order('session_created_at', { ascending: false })
                  .limit(1)
                  .maybeSingle()
            ).then(
               ({ data }) => realHolderName((data as { full_name?: unknown } | null)?.full_name, null),
               () => null
            );
            keepDocumentScan(svc, {
               userId,
               preScreeningId: null,
               origin: 'income_doc',
               slot: 'dashboard_bill',
               paths: [path],
               doc: out.doc,
               holderName: holder,
               bytes: [file.bytes]
            });
         }
         return out;
      },
      readGscore: async (file) => {
         if (!apiKey) return null;
         // The GScore reader, as intakeRead.ts readGscoreUpload calls it (same prompt, same question, same limits).
         const content: ChatPart[] = [
            { type: 'image_url', image_url: { url: `data:${file.mime};base64,${toBase64(file.bytes)}`, detail: 'high' } },
            { type: 'text', text: 'Is this the GCash GScore screen? Reply in json.' }
         ];
         return await deepseekJson<unknown>(apiKey, GSCORE_SYSTEM, content, 400, {
            feature: 'gscore_read_dashboard',
            timeoutMs: 18_000
         }).catch((err) => {
            console.warn('gscore read failed', err instanceof Error ? err.message : err);
            return null;
         });
      },
      forget: async (attemptId) => {
         const { error } = await svc.from('evidence_card_attempts').delete().eq('id', attemptId);
         if (error) console.warn('evidence card: attempt not removed', error.message);
      },
      finish: async (attemptId, readable) => {
         // Failed: readable stays null, and a database without the failed column yet waits for the team just the same.
         const patch = readable === 'failed' ? { failed: true } : { readable };
         const { error } = await svc.from('evidence_card_attempts').update(patch).eq('id', attemptId);
         if (error) console.warn('evidence card: attempt not updated', error.message);
      },
      save: async (userId, claim, key, value) => {
         // No pre_screening_id: an approved borrower's card is not tied to a pre-screening (and an existing one is kept).
         const { error } = await svc
            .from('borrower_evidence')
            .upsert(
               { user_id: userId, claim, key, value, source: 'dashboard', updated_at: new Date().toISOString() },
               { onConflict: 'user_id,key' }
            );
         if (error) console.warn('evidence card: not saved', error.message);
         return !error;
      },
      billOnFile: async (userId) => {
         const { data, error } = await svc
            .from('borrower_evidence')
            .select('value')
            .eq('user_id', userId)
            .eq('key', 'bills:bill')
            .maybeSingle();
         if (error) return 'failed';
         return (data as { value: Record<string, unknown> | null } | null)?.value ?? null;
      },
      ownNames: async (userId) => {
         const one = async (q: PromiseLike<{ data: unknown }>, field: string) => {
            try {
               const name = ((await q).data as Record<string, unknown> | null)?.[field];
               return typeof name === 'string' && name.trim() ? name.trim() : null;
            } catch {
               return null;
            }
         };
         const [id, profile] = await Promise.all([
            // As notAddingUpLoad.ts idNameRows: the approved check only.
            one(
               svc
                  .from('kyc_identities')
                  .select('full_name')
                  .eq('user_id', userId)
                  .eq('session_status', 'Approved')
                  .not('full_name', 'is', null)
                  .order('session_created_at', { ascending: false })
                  .limit(1)
                  .maybeSingle(),
               'full_name'
            ),
            one(svc.from('users').select('display_name').eq('id', userId).maybeSingle(), 'display_name')
         ]);
         return { id, profile };
      },
      today: manilaDay
   };
}
