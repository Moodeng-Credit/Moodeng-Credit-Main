// Papers waiting for another read (paperWait.ts says why and when). Started by the 30-min prescreen-sweep as its own
// kyc-cross-check call: {"paper_retry": true}; with "dry": true it only says what it would do.
//
// One paper per call (a read can take two of the 2.5 minutes a call has), then it calls itself for the next one. Our AI is
// asked a tiny question first, so an outage costs nothing and uses up no try. Nothing between 22:00 and 07:00 in Manila:
// a read can message the borrower. The files and "Proof of income from …" are not posted again, only the result.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { waitsForClaude, WAITS_WORDS } from './claudeLine.ts';
import { incomeDocUrl } from './incomeDocCards.ts';
import { analyseIncomeDocument, deepseekJson } from './incomeDocs.ts';
import { DecidedMeanwhile, KILLED_AFTER_MS, MAX_READ_TRIES, PAPER_RETRY_KEY, paperRetryOn, settledError, WAIT_DAYS } from './paperWait.ts';
import { refreshPayLandingAfterRead } from './payLanding.ts';
import { sendTelegramMessage } from './telegram.ts';
import { callSelf, closedUsers, mainAiUp } from './videoRetry.ts';

const DAY = 86_400_000;

export type WaitingPaper = {
   id: string;
   user_id: string;
   status: string;
   error: string | null;
   file_hashes: string[] | null;
   read_tries: number;
   created_at: string;
};
export type Todo = { read: WaitingPaper[]; drop: WaitingPaper[]; giveUp: WaitingPaper[] };

const sameFiles = (a: string[] | null, b: string[] | null) => Boolean(a?.length && b && a.length === b.length && a.every((h) => b.includes(h)));

type LaterFiles = Pick<WaitingPaper, 'id' | 'user_id' | 'file_hashes' | 'created_at'> & { status?: string | null; verdict?: string | null; read_retry_at?: string | null };
/**
 * What to do with each waiting paper. drop = nothing to read: the account is closed, or the same files were sent again
 * later (that newer send is the one that counts). giveUp = too old or out of tries. `sends`: all recent sends of these
 * people. Pure.
 *
 * A closed account only drops a paper our own AI FAILED on. One that waits for Claude's batch (claudeLine.ts) did not fail: that
 * is how every paper is read now, and before the batch a closed account's paper was read in a minute, for the team. Dropped, its
 * answers lay in claude_line and the row said "read failed: … waits for Claude" for ever (2026-12-31: 10 sends of 5 people).
 */
export const sortPapers = (due: WaitingPaper[], sends: LaterFiles[], closed: Set<string>, now: number): Todo => {
   const out: Todo = { read: [], drop: [], giveUp: [] };
   // The newer send only counts when it was read or will be: one that failed for good says nothing about these files.
   const speaks = (s: LaterFiles) => s.status !== 'failed' || s.verdict === 'resend' || Boolean(s.read_retry_at) || due.some((d) => d.id === s.id);
   for (const p of [...due].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))) {
      const newer = sends.some((s) => s.id !== p.id && s.user_id === p.user_id && Date.parse(s.created_at) > Date.parse(p.created_at) && sameFiles(p.file_hashes, s.file_hashes) && speaks(s));
      if ((closed.has(p.user_id) && !waitsForClaude(p.error)) || newer) out.drop.push(p);
      else if (p.read_tries >= MAX_READ_TRIES || now - Date.parse(p.created_at) > WAIT_DAYS * DAY) out.giveUp.push(p);
      else out.read.push(p);
   }
   return out;
};

type LaterSend = Pick<WaitingPaper, 'id' | 'user_id' | 'created_at'> & { error?: string | null; read_retry_at?: string | null };
/** A send of theirs, as retryPapers loads it. */
type SendRow = Pick<WaitingPaper, 'id' | 'user_id' | 'status' | 'file_hashes' | 'created_at'> & { error: string | null; read_retry_at: string | null; verdict: string | null };
/**
 * Is this read late: did they send another paper since, one we have already read and answered? Then this read is for
 * the team only. Papers that wait for the same Claude batch are not late for each other: they are read one after the
 * other, oldest first, and each is handled in full, as if it had been read the minute it came. Pure.
 */
export const lateRead = (p: Pick<WaitingPaper, 'id' | 'user_id' | 'created_at' | 'error'>, sends: LaterSend[]): boolean =>
   sends.some(
      (s) =>
         s.id !== p.id &&
         s.user_id === p.user_id &&
         Date.parse(s.created_at) > Date.parse(p.created_at) &&
         !(waitsForClaude(p.error) && s.read_retry_at && waitsForClaude(s.error))
   );

/** 07:00–22:00 in Manila (UTC+8). Pure. */
export const awake = (now: number): boolean => {
   const h = new Date(now + 8 * 3_600_000).getUTCHours();
   return h >= 7 && h < 22;
};

const deepseekUp = async (key: string | undefined): Promise<boolean> => {
   if (!key) return false;
   try {
      await deepseekJson(key, 'Reply with this JSON only: {"ok": true}', 'ping', 50, { timeoutMs: 15_000, feature: 'paper_retry_ping' });
      return true;
   } catch (err) {
      console.warn('paper retry: DeepSeek not answering', err instanceof Error ? err.message : err);
      return false;
   }
};

export type PaperRetryDeps = {
   now: () => number;
   /** Both AIs a paper may need: the photo reader (Gemini) only when that is what failed. */
   up: (needsPhotoReader: boolean) => Promise<boolean>;
   /**
    * teamOnly: they sent another paper since, so the late read must not approve, ask or turn down anything.
    * closed: their account is closed. The same: the team gets the result, the person nothing.
    */
   read: (id: string, tries: number, teamOnly: boolean, closed: boolean) => Promise<unknown>;
   again: () => void;
};
export const paperRetryDeps = (svc: SupabaseClient): PaperRetryDeps => {
   const key = Deno.env.get('DEEPSEEK_API_KEY');
   return {
      now: () => Date.now(),
      up: async (photos) => (await deepseekUp(key)) && (!photos || (await mainAiUp(svc))),
      read: (id, tries, teamOnly, closed) => analyseIncomeDocument(svc, id, key, { retry: tries, teamOnly, closed }),
      again: () => callSelf({ paper_retry: true })
   };
};

const FIELDS = 'id, user_id, status, error, file_hashes, read_tries, created_at';
const short = (p: WaitingPaper) => p.id.slice(0, 8);

export async function retryPapers(svc: SupabaseClient, opts: { dry?: boolean } = {}, deps: PaperRetryDeps = paperRetryDeps(svc)) {
   const { data: settings } = await svc.from('telegram_bot_settings').select('key, value').in('key', [PAPER_RETRY_KEY, 'kyc_alert_chat_id']);
   if (!paperRetryOn(settings)) return { off: true };
   const now = deps.now();
   if (!opts.dry && !awake(now)) return { night: true };
   const { data, error } = await svc
      .from('income_documents')
      .select(FIELDS)
      .lte('read_retry_at', new Date(now).toISOString())
      .is('decision', null)
      .in('status', ['failed', 'processing', 'pending'])
      .order('created_at', { ascending: true })
      .limit(50);
   if (error) return { error: error.message };
   const due = (data ?? []) as WaitingPaper[];
   if (!due.length) return { waiting: 0 };
   const users = [...new Set(due.map((p) => p.user_id))];
   const [closed, { data: sends }] = await Promise.all([
      closedUsers(svc, users),
      svc.from('income_documents').select('id, user_id, status, verdict, file_hashes, created_at, error, read_retry_at').in('user_id', users).gte('created_at', due[0].created_at).limit(500)
   ]);
   const later = (sends ?? []) as SendRow[];
   const todo = sortPapers(due, later, closed, now);
   const out: Record<string, unknown> = { waiting: due.length, dropped: todo.drop.map(short), gave_up: todo.giveUp.map(short) };
   if (opts.dry) return { ...out, would_read: todo.read.map(short) };

   // No longer waiting: a failed read like before, for the team.
   const settle = (p: WaitingPaper, words: string) =>
      svc
         .from('income_documents')
         .update({ status: 'failed', verdict: 'needs_review', error: words, read_retry_at: null })
         .eq('id', p.id)
         .eq('status', p.status)
         .is('decision', null)
         .select('id');
   for (const p of todo.drop) await settle(p, `${settledError(p.error)}${closed.has(p.user_id) && !waitsForClaude(p.error) ? ' (their account is closed)' : ' (they sent the same files again later)'}`);
   const chat = ((settings ?? []) as Array<{ key: string; value: string | null }>).find((r) => r.key === 'kyc_alert_chat_id')?.value;
   for (const p of todo.giveUp) {
      const { data: done } = await settle(p, settledError(p.error));
      if (!done?.length || !chat) continue;
      await sendTelegramMessage(chat, '📄 Our move: our AI could not read a proof of income. Their page says our team will check it. Please open it by hand.', {
         inlineKeyboard: [[{ text: '👀 Open and decide', url: incomeDocUrl(p.id) }]]
      }).catch((err) => console.error('paper retry: post failed', p.id, err instanceof Error ? err.message : err));
   }

   if (!todo.read.length) return out;
   // A paper that waits for Claude's batch (claudeLine.ts) needs no AI of ours to be up: its answers are saved already.
   // So an outage, or an AI we stopped paying for, never holds those back.
   const others = todo.read.filter((p) => !waitsForClaude(p.error));
   const up = !others.length || (await deps.up(others.some((p) => /photo reader/i.test(p.error ?? ''))));
   const next = up ? todo.read[0] : todo.read.find((p) => waitsForClaude(p.error));
   if (!next) return { ...out, down: true };
   // Counted before the read: one that gets killed still uses up a try, and is found again by the same column.
   const { data: claimed } = await svc
      .from('income_documents')
      .update({ status: 'pending', read_tries: next.read_tries + 1, read_retry_at: new Date(now + KILLED_AFTER_MS).toISOString() })
      .eq('id', next.id)
      .eq('status', next.status)
      .eq('read_tries', next.read_tries)
      .is('decision', null)
      .select('id');
   if (!claimed?.length) return { ...out, taken: short(next) };
   let status = '';
   try {
      const newer = lateRead(next, later);
      await deps.read(next.id, next.read_tries + 1, newer, closed.has(next.user_id));
      const { data: after } = await svc.from('income_documents').select('status, read_retry_at, error').eq('id', next.id).maybeSingle();
      const a = after as { status: string; read_retry_at: string | null; error: string | null } | null;
      // Waiting for Claude's next batch is not a failed read: the others are still read now.
      status = !a ? 'removed' : a.read_retry_at ? (waitsForClaude(a.error) ? 'waits for Claude' : 'waits') : a.status;
      if (status === 'done') void refreshPayLandingAfterRead(svc, 'income_documents', next.id);
   } catch (err) {
      if (!(err instanceof DecidedMeanwhile)) throw err;
      status = 'decided';
      await svc.from('income_documents').update({ status: 'failed', read_retry_at: null }).eq('id', next.id);
   }
   // Still waiting = it failed again: the next one can wait for the next sweep too.
   if (status !== 'waits' && todo.read.length > 1) deps.again();
   return { ...out, read: short(next), status };
}

/**
 * {"claude_wake": true}: Claude's batch has answered (claudeLine.ts), so the papers that wait for it are read now, not at
 * the 7-hour fallback. At night they stay due and the next sweep of the day reads them. `dry` only counts.
 */
export async function wakeClaudePapers(svc: SupabaseClient, opts: { dry?: boolean } = {}, deps: PaperRetryDeps = paperRetryDeps(svc)) {
   const now = new Date(deps.now()).toISOString();
   const waiting = svc.from('income_documents').select('id', { count: 'exact', head: true }).gt('read_retry_at', now).is('decision', null).ilike('error', `%${WAITS_WORDS}%`);
   if (opts.dry) return { would_wake: (await waiting).count ?? 0 };
   const { data, error } = await svc.from('income_documents').update({ read_retry_at: now }).gt('read_retry_at', now).is('decision', null).ilike('error', `%${WAITS_WORDS}%`).select('id');
   if (error) return { error: error.message };
   return { woke: (data ?? []).length, ...(await retryPapers(svc, {}, deps)) };
}
