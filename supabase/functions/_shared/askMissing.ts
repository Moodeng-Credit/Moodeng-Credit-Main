// A paper on a link is still missing: the app asks again by itself (George, 2026-12-28: "no more manual ever", then
// "Build it"). Before this a link with something missing waited for a person to tap "Ask again" and type what to send.
//
// Which links: app_private.links_ask_missing (every 30 minutes, 8 am to 9 pm in Manila) picks the links that
// app_private.link_mark calls "missing". Never a link with a problem found, about betting, or where they say they can't
// get the paper: a person decides those.
// The words: fixed sentences only (missingNote below), never the AI's own words, so they can be read and approved once.
// What goes out is the "Ask again" message the team's tap sends today ("We need a bit more from you"), with our sentence
// in the place of the note a person typed. At most twice for one link (public.link_ask_again_by_app); then a person.
// Never while a team member is writing in their chat.
// Switch telegram_bot_settings.links_ask_missing: on | off (no row = off).
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import type { ItemMark, MarkNeed } from './callFollowups.ts';
import { fetchStillNeeded, HISTORY, historyAccount, type HistoryAccount, historyAsk, itemTakes, paperOf } from './stillNeeded.ts';

type Item = { id: string; kind?: string; label?: string };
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

const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/**
 * The note for the "Ask again" message: one fixed sentence for each missing paper, the first two only (the page shows
 * the rest). Null = we cannot say it in fixed words (a question, a betting item, a label we would not show, nothing to
 * name): the link then stays with a person. `history` = the sentence with the exact missing days of the history
 * (stillNeeded.ts), in the place of "send all of it" when only a part of it arrived; `account` = the account those
 * days are of. An item that asks for another account ("GCash or Maya history" when the days are a bank's) keeps the
 * old words: nobody is asked for a bank's days under a wallet's name. Pure.
 */
export const missingNote = (
   row: { items: unknown; answers?: unknown; files?: unknown; marks?: unknown },
   code: MissingCode | null | undefined,
   history: string | null = null,
   account: HistoryAccount | null = null
): string | null => {
   const items = list<Item>(row.items).filter((i) => i && typeof i.id === 'string');
   if (!code || !MISSING_CODES.includes(code) || !items.length) return null;
   const histories = items.filter((i) => paperOf(i) === HISTORY);
   if (code === 'history' && history && histories.length && histories.every((i) => itemTakes(i.id, account))) return history;
   if (code === 'history' || code === 'payslips' || code === 'unreadable') return OWN[code];
   if (code === 'nothing') {
      const answers = (row.answers && typeof row.answers === 'object' ? row.answers : {}) as Record<string, Answer>;
      const files = list<FileRow>(row.files);
      const empty = items.filter((i) => !files.some((f) => f?.item === i.id && f.path) && !(answers[i.id]?.text ?? '').trim());
      const names = empty.map(nameOf);
      if (!names.length || names.some((n) => !n)) return null;
      return names
         .slice(0, 2)
         .map((n) => SENTENCE.nothing(n!))
         .join(' ');
   }
   // Only the link's own papers: a mark on the answer to one of the AI's own questions (ai_1_q1) is not one, and
   // link_mark does not count it either.
   const missing = list<ItemMark>(row.marks).filter((m) => m?.mark === 'missing' && items.some((i) => i.id === m.item));
   if (!missing.length) return null;
   const out: string[] = [];
   for (const m of missing) {
      const item = items.find((i) => i.id === m.item);
      const name = nameOf(item);
      if (!name) return null;
      const days = history && m.need === 'part' && item && paperOf(item) === HISTORY && itemTakes(item.id, account) ? history : null;
      if (!days || !out.includes(days)) out.push(days ?? SENTENCE[m.need ?? 'other'](name));
   }
   return out.slice(0, 2).join(' ');
};

/**
 * Is every file they sent for the history on this link in a copy we keep (document_scans)? The days of the list count
 * only those. A file with no copy (it came after the tenth, or its copy failed) was sent and not counted: the app
 * must not ask for it again, a person looks. True when the link has no history file, or when it can't be told.
 */
const historyCounted = async (supabase: SupabaseClient, id: string, items: unknown, files: unknown): Promise<boolean> => {
   const histories = list<Item>(items).filter((i) => i && i.kind === 'proof' && paperOf(i) === HISTORY);
   const paths = list<FileRow>(files)
      .filter((f) => f?.path && histories.some((i) => i.id === f.item))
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

type Senders = {
   stepIn: (supabase: SupabaseClient, psid: string, since: string) => Promise<boolean>;
   send: (supabase: SupabaseClient, id: string) => Promise<{ ok: boolean; sent?: string[]; error?: string }>;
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
         .select('id, user_id, items, answers, files, ai_read')
         .eq('id', id)
         .maybeSingle();
      if (!row) return { ok: false, why: 'not found' };
      const marks = (row.ai_read as { marks?: unknown } | null)?.marks;
      const link = { items: row.items, answers: row.answers, files: row.files, marks };
      // The exact missing days, asked of the database only when this link misses a part of the history.
      const partOfHistory =
         m.code === 'history' ||
         (m.code === 'read' &&
            list<ItemMark>(marks).some((x) => x?.mark === 'missing' && x.need === 'part' && list<Item>(row.items).some((i) => i?.id === x.item && paperOf(i) === HISTORY)));
      if (partOfHistory && !(await historyCounted(supabase, id, row.items, row.files))) {
         // They sent a file for the history that was never counted: what looks missing may be in it.
         if (!opts.dry) await supabase.rpc('link_ask_skip', { p_id: id });
         return { ok: false, why: 'a person looks: a file they sent for the history was not counted', code: m.code ?? null };
      }
      const needed = partOfHistory ? await fetchStillNeeded(supabase, row.user_id) : null;
      const note = missingNote(link, m.code, historyAsk(needed)?.en ?? null, historyAccount(needed));
      if (!note) {
         // Not something fixed words can ask for: a person does, and we don't try this send again.
         if (!opts.dry) await supabase.rpc('link_ask_skip', { p_id: id });
         return { ok: false, why: 'a person asks: no fixed words fit', code: m.code ?? null };
      }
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
