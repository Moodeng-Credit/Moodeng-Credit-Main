// A paper on a link is still missing: the app asks again by itself (George, 2026-12-28: "no more manual ever", then
// "Build it"). Before this a link with something missing waited for a person to tap "Ask again" and type what to send.
//
// Which links: app_private.links_ask_missing (every 30 minutes, 8 am to 9 pm in Manila) picks the links that
// app_private.link_mark calls "missing". Never a link with a problem found or about betting, and never a paper they say
// they can't get: a person decides those. The other papers on that link are still asked for (2027-01-01).
// The words: fixed sentences only (missingNote below), never the AI's own words, so they can be read and approved once.
// What goes out is the "Ask again" message the team's tap sends today ("We need a bit more from you"), with our sentence
// in the place of the note a person typed. At most twice for one link (public.link_ask_again_by_app); then a person.
// Never while a team member is writing in their chat.
// Before any ask the ONE list of what we still need is read (stillNeeded.ts): a paper we hold, whichever door it came in
// by (Messenger, the app, another link), is not asked for. Words they typed about the paper = a person reads them.
// Changing a sentence here needs George's yes.
// Switch telegram_bot_settings.links_ask_missing: on | off (no row = off).
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import type { ItemMark, MarkNeed } from './callFollowups.ts';
import { type Extracted, otherHalfQuestion, slipsOf } from './incomeDocs.ts';
import { loadPayLandingInputs } from './payLanding.ts';
import { halfAskOf, payMonth } from './payslipMonth.ts';
import { BILL_MINE, BILL_OTHER } from './proofChecks.ts';
import { manilaToday } from './proofGaps.ts';
import {
   fetchStillNeeded,
   fileHere,
   HISTORY,
   historyAccount,
   type HistoryAccount,
   historyAsk,
   historyMonths,
   itemTakes,
   mayBeIn,
   paperOf,
   type StillNeeded,
   waitsWithUs,
   weHold
} from './stillNeeded.ts';

type Item = { id: string; kind?: string; label?: string; paper_kind?: string | null };
type Answer = { text?: string; missing?: boolean };
type FileRow = { item?: string; path?: string };
/** What link_mark found missing: "read" = the AI's mark on a paper; the others are our own look. */
export type MissingCode = 'read' | 'nothing' | 'unreadable' | 'history' | 'payslips';
export const MISSING_CODES: readonly MissingCode[] = ['read', 'nothing', 'unreadable', 'history', 'payslips'];

/** A team member wrote in their chat this recently: they are talking, we stay quiet. The next run looks again. */
const TEAM_QUIET_MS = 2 * 60 * 60 * 1000;

/** Not papers: a question from the team, betting and agent items, and the answers to the AI's own questions. A person reads those. */
const NOT_A_PAPER = /^(applicant_ask$|bet_|agent_|ai_\d)/;
/** A label with one of these never goes into a message: it shows on a locked phone. */
const NEVER_SHOWN =
   /\b(gambl\w*|casino|bets?|betting|games?|gaming|sabong|bingo|slots?|lotto|fraud\w*|fake\w*|edited|suspicio\w*|loans?|debts?|lenders?|sick\w*|hospital\w*|medical)\b/i;

/** How we name a paper to them: its own label from the link, in quotes. Null = we can't name it safely, so a person asks. Pure. */
export const nameOf = (item: Item | undefined): string | null => {
   const label = (item?.label ?? '').replace(/\s+/g, ' ').trim();
   if (!item || item.kind !== 'proof' || NOT_A_PAPER.test(item.id)) return null;
   if (label.length < 3 || label.length > 70 || label.includes('?') || NEVER_SHOWN.test(label)) return null;
   return `“${label}”`;
};

const SENTENCE: Record<MarkNeed | 'other', (name: string) => string> = {
   nothing: (name) => `We did not get ${name}. Please send it.`,
   other_paper: (name) => `What you sent for ${name} is a different paper. Please send the right one.`,
   unclear: (name) => `We could not read what you sent for ${name}. Please send a clear photo of the whole page, or the PDF file.`,
   part: (name) => `Only part of ${name} arrived. Please send all of it, every page.`,
   answer: (name) => `What you sent for ${name} was not enough. Please send it again, clear and complete.`,
   other: (name) => `What you sent for ${name} was not enough. Please send it again, clear and complete.`
};
/** Our own look found it: these name no paper, the words say which one. */
const OWN: Record<Exclude<MissingCode, 'read' | 'nothing'>, string> = {
   history: 'The history you sent does not show the whole last month. Please send every day of the last 30 days, all pages.',
   payslips: 'The payslips you sent do not cover the whole last month. Please send every payslip of the last month.',
   unreadable: 'One of the files you sent could not be read. Please send a clear photo of the whole page, or the PDF file.'
};

const PAYSLIPS = 'papers_payslips';
/** The database keeps this many letters of a note (link_ask_again_by_app). */
const NOTE_MAX = 500;
/** How long the ask waits for the list. Nobody is waiting on a screen here. */
const LIST_WAIT_MS = 8_000;
/** A row that asks for payslips by that word, not the seller's "Proof of what you earn". */
const isPayslipRow = (i: Item) => paperOf(i) === PAYSLIPS && /payslip/i.test(i.label ?? '');
/** They sent another paper on the payslips row: which papers count, and that having none is fine. */
const OTHER_PAYSLIPS =
   'Thank you for what you sent. For this one we need a payslip, a COE that shows your pay, or your contract. Don’t have any of these? Tell us on the same page, that is okay.';
/**
 * They sent another paper on a history row. `days` = the sentence with the exact days (stillNeeded.ts historyAsk), when
 * this row may be asked for them. Without it the account is named by the row, and the length only on the rule's own
 * row, by the rule's own label.
 */
const otherHistory = (item: Item, days: string | null, months: 1 | 2 | null): string => {
   if (days) return `Thank you for what you sent. Here we need something else. ${days}`;
   const what =
      item.id === 'wallet'
         ? 'your GCash or Maya history'
         : item.id === 'bank'
           ? 'your bank history'
           : 'the history of the account your pay goes into (GCash, Maya or your bank)';
   const long =
      item.id !== HISTORY || !months ? '' : months === 2 ? ', every day of the last two months' : ', every day of the last 30 days';
   return `Thank you for what you sent. Here we need something else: ${what}${long}. It is the list of money coming in and going out, with the dates.`;
};
const twoAtMost = (sentences: string[]): string => {
   const two = sentences.slice(0, 2).join(' ');
   return two.length <= NOTE_MAX ? two : sentences[0];
};

const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** "I don't have this" on the row: a person decides that one, the app asks only for the rest. Pure. */
const cantGet = (answers: unknown, i: Item): boolean =>
   ((answers && typeof answers === 'object' ? answers : {}) as Record<string, Answer>)[i.id]?.missing === true;

/** The rows of the link an ask for this code would be about. Pure. */
export const rowsAsked = (
   row: { items: unknown; answers?: unknown; files?: unknown; marks?: unknown },
   code: MissingCode | null | undefined
): Item[] => {
   const items = list<Item>(row.items).filter((i) => i && typeof i.id === 'string');
   const files = list<FileRow>(row.files);
   const hasFile = (i: Item) => files.some((f) => f?.item === i.id && f.path);
   if (code === 'read') {
      const missing = list<ItemMark>(row.marks).filter((m) => m?.mark === 'missing');
      return items.filter((i) => !cantGet(row.answers, i) && missing.some((m) => m.item === i.id));
   }
   if (code === 'nothing') {
      const answers = (row.answers && typeof row.answers === 'object' ? row.answers : {}) as Record<string, Answer>;
      return items.filter((i) => !cantGet(row.answers, i) && !hasFile(i) && !(answers[i.id]?.text ?? '').trim());
   }
   if (code === 'history') return items.filter((i) => paperOf(i) === HISTORY);
   if (code === 'payslips') return items.filter((i) => paperOf(i) === PAYSLIPS);
   if (code === 'unreadable') return items.filter((i) => hasFile(i) && [HISTORY, PAYSLIPS, 'papers_pay_lands'].includes(paperOf(i) ?? ''));
   return [];
};

/**
 * Not ours to ask for, by the one list: we hold the paper complete, whichever door it came in by; or this row is empty
 * on this link and the paper waits with a person or our reader ("waiting" is also said of a file on this very link, so
 * it counts only for a row with no file here). Pure.
 */
export const notToAsk = (needed: StillNeeded, item: Item, files: unknown): boolean => {
   const paper = paperOf(item);
   if (weHold(needed, paper)) return true;
   return !fileHere(item, files) && waitsWithUs(needed, paper);
};

type AskedRound = {
   list?: Array<{ id?: string; item?: string | null }>;
   answers?: Array<{ id?: string; a?: string }>;
   past?: AskedRound[];
};
/**
 * They wrote to us about this row: under it on the link, or as an answer to one of our questions about it. Whose name
 * is on a bill is the page's own question (BILL_MINE, BILL_OTHER): not words about the paper. Pure.
 */
export const wroteAbout = (itemId: string, answers: unknown, aiAsk: unknown): boolean => {
   const typed = (answers && typeof answers === 'object' ? answers : {}) as Record<string, Answer>;
   const said = (typed[itemId]?.text ?? '').trim();
   if (said && !said.startsWith(BILL_MINE) && !said.startsWith(BILL_OTHER.trim())) return true;
   const ask = (aiAsk && typeof aiAsk === 'object' ? aiAsk : null) as AskedRound | null;
   const rounds = ask ? [...list<AskedRound>(ask.past), ask] : [];
   return rounds.some((r) =>
      list<{ id?: string; item?: string | null }>(r.list).some(
         (q) => q?.item === itemId && list<{ id?: string; a?: string }>(r.answers).some((a) => a?.id === q.id && (a.a ?? '').trim())
      )
   );
};

export type NoteMore = {
   /** The words about the payslips we hold and the one still missing (payslipWords), or null. */
   payslips?: string | null;
   /** One month of history or two, by the papers rule (stillNeeded.ts historyMonths). */
   months?: 1 | 2 | null;
   /** Only these rows are asked about: the others we hold, by the one list. Not given = every row. */
   only?: ReadonlySet<string> | null;
};

/**
 * The note for the "Ask again" message: one fixed sentence for each missing paper, the first two only (the page shows
 * the rest). Null = we cannot say it in fixed words (a question, a betting item, a label we would not show, nothing to
 * name): the link then stays with a person. `history` = the sentence with the exact missing days of the history
 * (stillNeeded.ts), in the place of "send all of it" when only a part of it arrived; `account` = the account those
 * days are of. An item that asks for another account ("GCash or Maya history" when the days are a bank's) keeps the
 * old words: nobody is asked for a bank's days under a wallet's name. `more.only` leaves out the rows we hold already;
 * payslips with a part missing take `more.payslips`; "a different paper" on a history or a payslips row says which
 * papers count. Pure.
 */
export const missingNote = (
   row: { items: unknown; answers?: unknown; files?: unknown; marks?: unknown },
   code: MissingCode | null | undefined,
   history: string | null = null,
   account: HistoryAccount | null = null,
   more: NoteMore = {}
): string | null => {
   const items = list<Item>(row.items).filter((i) => i && typeof i.id === 'string');
   if (!code || !MISSING_CODES.includes(code) || !items.length) return null;
   const open = (i: Item) => !more.only || more.only.has(i.id);
   const histories = items.filter((i) => paperOf(i) === HISTORY);
   if (code === 'history' && history && histories.length && histories.every((i) => itemTakes(i.id, account))) return history;
   if (code === 'payslips' && more.payslips) return more.payslips;
   if (code === 'history' || code === 'payslips' || code === 'unreadable') return OWN[code];
   if (code === 'nothing') {
      const names = rowsAsked(row, 'nothing').filter(open).map(nameOf);
      if (!names.length || names.some((n) => !n)) return null;
      return twoAtMost(names.map((n) => SENTENCE.nothing(n!)));
   }
   // Only the link's own papers: a mark on the answer to one of the AI's own questions (ai_1_q1) is not one, and
   // link_mark does not count it either. Never the one they say they can't get.
   const missing = list<ItemMark>(row.marks).filter(
      (m) => m?.mark === 'missing' && items.some((i) => i.id === m.item && open(i) && !cantGet(row.answers, i))
   );
   if (!missing.length) return null;
   const out: string[] = [];
   for (const m of missing) {
      const item = items.find((i) => i.id === m.item)!;
      const name = nameOf(item);
      if (!name) return null;
      const isHistory = paperOf(item) === HISTORY;
      const days = history && isHistory && itemTakes(item.id, account) ? history : null;
      const words =
         m.need === 'part' && days
            ? days
            : m.need === 'part' && isPayslipRow(item) && more.payslips
              ? more.payslips
              : m.need === 'other_paper' && isHistory && item.id !== 'web_pay_pdf' // its own name says it: the PDF
                ? otherHistory(item, days, more.months ?? null)
                : m.need === 'other_paper' && isPayslipRow(item)
                  ? OTHER_PAYSLIPS
                  : SENTENCE[m.need ?? 'other'](name);
      if (!out.includes(words)) out.push(words);
   }
   return twoAtMost(out);
};

/**
 * Is every file they sent for this paper on this link in a copy we keep (document_scans)? What we count as held comes
 * only from those. A file with no copy (its copy failed, or it was left out of the read) was sent and not counted: the
 * app must not ask for it again, a person looks. True when the link has no file for the paper, or when it can't be told.
 */
const paperCounted = async (supabase: SupabaseClient, id: string, items: unknown, files: unknown, paper: string): Promise<boolean> => {
   const rows = list<Item>(items).filter((i) => i && i.kind === 'proof' && paperOf(i) === paper);
   const paths = list<FileRow>(files)
      .filter((f) => f?.path && rows.some((i) => i.id === f.item))
      .map((f) => f.path as string);
   if (!paths.length) return true;
   try {
      const { data, error } = await supabase.from('document_scans').select('paths').eq('origin', 'proof_request').eq('slot', id);
      if (error || !Array.isArray(data)) return true;
      const seen = new Set(data.flatMap((s: { paths?: unknown }) => list<string>(s?.paths)));
      return paths.every((p) => seen.has(p));
   } catch {
      return true;
   }
};

/**
 * The words for payslips that are not a whole month yet: which ones we hold and the one cut-off still missing. The
 * sentence is otherHalfQuestion's (incomeDocs.ts), the one the Documents page asks with: one place for it. The payslips
 * come from the loader the pay check reads (payLanding.ts): this link's copies and everything they sent another way.
 * When our own sum already makes a month, no day is named. Null = it could not be worked out, or we read no payslip at
 * all ("Got your payslip" would not be true). Never throws.
 */
export const payslipWords = async (
   supabase: SupabaseClient,
   userId: string,
   linkId: string,
   today: string = manilaToday()
): Promise<string | null> => {
   try {
      const { reads, slips: signUp, failed } = await loadPayLandingInputs(supabase, userId);
      if (failed) return null;
      const here = (r: { source: string; group: string }) => r.source === 'scan:proof_request' && r.group.endsWith(`|${linkId}`);
      const slips = (rs: typeof reads) =>
         rs.flatMap((r) => {
            const e = r.extracted;
            return e && e.readable !== false && e.doc_type === 'payslip' && (e.currency ?? 'PHP').toUpperCase() === 'PHP'
               ? slipsOf(e as Extracted)
               : [];
         });
      const own = slips(reads.filter(here));
      const onFile = [...slips(reads.filter((r) => !here(r))), ...signUp];
      if (!own.length && !onFile.length) return null;
      const ask = payMonth([...own, ...onFile]).status === 'full' ? null : halfAskOf(own, onFile, today);
      return otherHalfQuestion('Philippines', ask?.got.length ? ask : null).en;
   } catch (err) {
      console.warn('ask missing: payslip words not worked out', err instanceof Error ? err.message : err);
      return null;
   }
};

type Senders = {
   stepIn: (supabase: SupabaseClient, psid: string, since: string) => Promise<boolean>;
   send: (supabase: SupabaseClient, id: string) => Promise<{ ok: boolean; sent?: string[]; error?: string }>;
   /** The words about the payslips we hold (payslipWords); tests give their own. */
   payslips?: (supabase: SupabaseClient, userId: string, linkId: string) => Promise<string | null>;
};
const senders = async (): Promise<Senders> => {
   const [{ teamStepIn }, { sendProofRequest }] = await Promise.all([import('./messengerIncomeDocReply.ts'), import('./proofRequests.ts')]);
   return { stepIn: teamStepIn, send: sendProofRequest };
};

/**
 * One link. `dry`: the words it would send, nothing saved or sent. Otherwise: the link opens again with our note and the
 * "Ask again" message goes out. Never throws.
 */
export const askMissing = async (supabase: SupabaseClient, id: string, opts: { dry?: boolean } = {}, out?: Senders) => {
   try {
      const { data: mark, error } = await supabase.rpc('link_missing', { p_id: id });
      if (error) throw new Error(error.message);
      const m = (mark ?? {}) as { mark?: string; code?: MissingCode; why?: string; app_asks?: number; skip?: boolean };
      if (m.mark !== 'missing') return { ok: false, why: 'nothing missing', mark: m.mark ?? null };
      if (m.skip) return { ok: false, why: 'left to a person' };
      const { data: row } = await supabase
         .from('proof_requests')
         .select('id, user_id, items, answers, files, ai_read, ai_ask')
         .eq('id', id)
         .maybeSingle();
      if (!row) return { ok: false, why: 'not found' };
      const marks = (row.ai_read as { marks?: unknown } | null)?.marks;
      const link = { items: row.items, answers: row.answers, files: row.files, marks };
      /** This send stays with a person, and the job does not come back to it. */
      const person = async (why: string) => {
         if (!opts.dry) await supabase.rpc('link_ask_skip', { p_id: id });
         return { ok: false, why, code: m.code ?? null };
      };
      const partOf = (paper: string) =>
         m.code === 'read' &&
         list<ItemMark>(marks).some(
            (x) => x?.mark === 'missing' && x.need === 'part' && list<Item>(row.items).some((i) => i?.id === x.item && paperOf(i) === paper)
         );
      const partOfHistory = m.code === 'history' || partOf(HISTORY);
      const partOfPayslips = m.code === 'payslips' || partOf(PAYSLIPS);
      // They sent a file for it that was never counted: what looks missing may be in it.
      if (partOfHistory && !(await paperCounted(supabase, id, row.items, row.files, HISTORY)))
         return await person('a person looks: a file they sent for the history was not counted');
      if (partOfPayslips && !(await paperCounted(supabase, id, row.items, row.files, PAYSLIPS)))
         return await person('a person looks: a file they sent for the payslips was not counted');
      // The one list, before any ask: what we hold from every door. No list = no ask by the app.
      const needed = await fetchStillNeeded(supabase, row.user_id, LIST_WAIT_MS);
      if (!needed) return await person('a person asks: the list of what we hold could not be read');
      const rows = rowsAsked(link, m.code);
      const open = rows.filter((i) => !notToAsk(needed, i, row.files));
      // An unread file may be the paper. Not left to a person: the next run looks again, and by then the read says what it is.
      if (!open.length && rows.some((i) => mayBeIn(needed, paperOf(i)))) return { ok: false, why: 'a file of theirs is not read yet', mark: 'wait' };
      if (rows.length && !open.length) return await person('nothing to ask: the list says we hold it, or it came in another way');
      if (open.some((i) => wroteAbout(i.id, row.answers, row.ai_ask)))
         return await person('a person reads it: they wrote to us about this paper');
      const payslips =
         partOfPayslips && open.some((i) => paperOf(i) === PAYSLIPS)
            ? await (out?.payslips ?? payslipWords)(supabase, row.user_id, id)
            : null;
      const note = missingNote(link, m.code, historyAsk(needed)?.en ?? null, historyAccount(needed), {
         payslips,
         months: historyMonths(needed),
         only: rows.length ? new Set(open.map((i) => i.id)) : null
      });
      // Not something fixed words can ask for: a person does, and we don't try this send again.
      if (!note) return await person('a person asks: no fixed words fit');
      const message = { title: 'We need a bit more from you', body: `${note} Tap below to add it — it only takes a minute.` };
      if (opts.dry) return { ok: true, dry: true, code: m.code, asked_before: m.app_asks ?? 0, message };
      const { data: user } = await supabase.from('users').select('messenger_psid').eq('id', row.user_id).maybeSingle();
      const o = out ?? (await senders());
      if (user?.messenger_psid && (await o.stepIn(supabase, user.messenger_psid, new Date(Date.now() - TEAM_QUIET_MS).toISOString()))) {
         return { ok: false, held: 'a team member is in their chat' };
      }
      // The database checks once more that it is still missing and still waiting, so two runs never ask twice.
      const { data: opened, error: failed } = await supabase.rpc('link_ask_again_by_app', { p_id: id, p_note: note });
      if (failed) throw new Error(failed.message);
      if (opened !== true) return { ok: false, why: 'changed meanwhile' };
      const sent = await o.send(supabase, id);
      console.log(JSON.stringify({ event: 'link_asked_again_by_app', link: id, code: m.code, sent: sent.sent ?? [], ok: sent.ok }));
      return { ok: true, code: m.code, message, sent: sent.sent ?? [], send_ok: sent.ok };
   } catch (err) {
      console.error('askMissing failed', id, err);
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
   }
};
