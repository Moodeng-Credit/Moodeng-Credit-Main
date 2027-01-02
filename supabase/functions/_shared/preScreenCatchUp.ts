// The AI finishing what it started (George 2026-12-02: "people … sent docs and other info and never got picked
// up by AI to approve or not approve" → "a sweep each night").
//
// Two ways a finished pre-screening fell through on 2026-12-01 (Gemini timeouts + an out-of-memory night):
//   sent, never graded: the grading call was killed half-way and nothing retried it (the 30-min sweep
//   only looked at graded / failed rows)
//   graded, but no team card: killed between saving the grade and posting the card, so no ✅/❌ buttons,
//   no auto-decide and no follow-up questions ever ran
// Not caught up here: auto_check 'approved' with no decision. That is also the normal state of a 80+ row with
// ⚠️ warnings that the AI is asking on Messenger (saveAutoCheck runs before the warnings check), so a ✅ here
// would skip their answers. Those show in the nightly list as undecided instead.
// Run by the 30-min prescreen-sweep (caught within the hour) and the 03:30 prescreen-daily (the night's list
// says who was caught up). Each row gets at most MAX_TRIES; after that the team gets its card with no score on it
// (noScoreCards), and the daily list asks the team.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { mainAiAnswers } from './mainAi.ts';
import { claudeScores } from './signupGrader.ts';

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

const MIN = 60_000;
const DAY = 86_400_000;
export const CATCH_UP_DAYS = 7;
export const MAX_TRIES = 3;
/** Card tries after the grading tries: Telegram down at that moment = a later sweep posts it. */
export const CARD_TRIES = 3;
/** Long enough that a slow grade (Gemini + DeepSeek fallback, ~3 min at worst) is never run twice. */
const STALE_MS = 10 * MIN;
const RETRY_GAP_MS = 20 * MIN;
const PER_RUN = 3;

export type CatchUpRow = {
   id: string;
   name: string;
   status: string;
   created_at: string;
   sent_at: string | null;
   graded_at: string | null;
   team_decision?: string | null;
   team_card: { chat: number | string; msg: number } | null;
   ai_retries: number | null;
   ai_retried_at: string | null;
};

export type CatchUpKind = 'regrade';

const olderThan = (at: string | null | undefined, ms: number, now: number) => !!at && now - Date.parse(at) >= ms;

/** What the AI still owes this pre-screening, or null. Pure. */
export const catchUpKind = (r: CatchUpRow, now: number): CatchUpKind | null => {
   if (r.team_decision) return null;
   if ((r.ai_retries ?? 0) >= MAX_TRIES) return null;
   if (r.ai_retried_at && !olderThan(r.ai_retried_at, RETRY_GAP_MS, now)) return null;
   if (now - Date.parse(r.created_at) > CATCH_UP_DAYS * DAY) return null;
   if (r.status === 'sent') return olderThan(r.sent_at ?? r.created_at, STALE_MS, now) ? 'regrade' : null;
   if ((r.status === 'graded' || r.status === 'failed') && !r.team_card) return olderThan(r.graded_at, STALE_MS, now) ? 'regrade' : null;
   return null;
};

/** The AI used up its tries, there is no score, and the team has no card. Pure. */
export const outOfTries = (r: Pick<CatchUpRow, 'status'> & Partial<Pick<CatchUpRow, 'team_decision' | 'team_card' | 'ai_retries'>>): boolean =>
   (r.status === 'sent' || r.status === 'failed') && !r.team_decision && !r.team_card && (r.ai_retries ?? 0) >= MAX_TRIES;

/** Does its no-score card go out now? Not while the last try may still be running, or still be posting its card. Pure. */
export const cardDue = (r: CatchUpRow, now: number): boolean =>
   outOfTries(r) &&
   (r.ai_retries ?? 0) < MAX_TRIES + CARD_TRIES &&
   now - Date.parse(r.created_at) <= CATCH_UP_DAYS * DAY &&
   olderThan(r.ai_retried_at ?? r.sent_at ?? r.created_at, STALE_MS, now) &&
   (r.status !== 'failed' || olderThan(r.graded_at, STALE_MS, now));

const callKyc = (body: Record<string, unknown>, timeoutMs: number): Promise<Response> => {
   const base = Deno.env.get('SUPABASE_URL') ?? '';
   const token = Deno.env.get('ADMIN_API_TOKEN') ?? '';
   return fetch(`${base}/functions/v1/kyc-cross-check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
   });
};
/** Grade it again in its own kyc-cross-check call (a grade can take minutes; this run can't wait for it). */
const callRegrade = (id: string): Promise<Response> => callKyc({ prescreen: id }, 140_000);
const fireRegrade = (id: string) => {
   const run = callRegrade(id)
      .then(async (r) => {
         if (!r.ok) console.error('prescreen catch-up: regrade call', id, r.status, (await r.text().catch(() => '')).slice(0, 200));
         else await r.body?.cancel();
      })
      .catch((err) => console.error('prescreen catch-up: regrade call failed', id, err instanceof Error ? err.message : err));
   if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(run);
};

const CATCH_UP_FIELDS =
   'id, name, status, created_at, sent_at, graded_at, team_decision, team_card, ai_retries, ai_retried_at';

/**
 * Finds what the AI left unfinished in the last CATCH_UP_DAYS and runs it again (PER_RUN at most; the next
 * run takes the rest). dry = only say what it would do. Never throws.
 */
export async function preScreenCatchUp(
   svc: SupabaseClient,
   opts: { dry?: boolean; now?: number; aiUp?: () => Promise<boolean>; giveUp?: (id: string) => Promise<unknown> } = {}
) {
   const now = opts.now ?? Date.now();
   const out = { regraded: [] as string[], no_score: [] as string[], waiting: 0, error: null as string | null };
   // Claude's batch scores them while Gemini is off: the ones that wait are asked about again, whatever else is due.
   await wakeSignups(svc, { dry: opts.dry, now, gap: ASK_AGAIN_MS });
   // Out of tries: the team gets the card without a score. No AI is needed for that, so it does not wait for ours to be up.
   const cards = await noScoreCards(svc, { dry: opts.dry, now, ask: opts.giveUp });
   out.no_score = cards.no_score;
   try {
      const { data, error } = await svc
         .from('pre_screenings')
         .select(CATCH_UP_FIELDS)
         .is('team_decision', null)
         .in('status', ['sent', 'graded', 'failed'])
         .gte('created_at', new Date(now - CATCH_UP_DAYS * DAY).toISOString())
         .order('created_at', { ascending: true })
         .limit(200);
      if (error) throw new Error(error.message);
      const due = ((data ?? []) as CatchUpRow[])
         .filter((r) => catchUpKind(r, now) != null)
         .map((r) => ({ r }));
      out.waiting = Math.max(0, due.length - PER_RUN);
      // Our AI being down uses up no try: they wait for the next run.
      if (due.length && !opts.dry && !(await (opts.aiUp ?? mainAiAnswers)())) {
         out.waiting = due.length;
         return out;
      }
      for (const { r } of due.slice(0, PER_RUN)) {
         out.regraded.push(r.name);
         if (opts.dry) continue;
         // Counted before the call: a run that gets killed again still uses up a try.
         const { data: claimed } = await svc
            .from('pre_screenings')
            .update({ ai_retries: (r.ai_retries ?? 0) + 1, ai_retried_at: new Date(now).toISOString() })
            .eq('id', r.id)
            .is('team_decision', null)
            .eq('ai_retries', r.ai_retries ?? 0)
            .select('id')
            .maybeSingle();
         if (!claimed) continue;
         fireRegrade(r.id);
      }
   } catch (err) {
      out.error = err instanceof Error ? err.message : String(err);
      console.error('prescreen catch-up failed', out.error);
   }
   return out;
}

/** A wake right after the batch: long enough that the run before it is over. Two runs at once would post a card twice. */
export const WAKE_GAP_MS = 5 * MIN;
/** The sweep asks too, for a wake that never came. */
const ASK_AGAIN_MS = 55 * MIN;
/** Graded one after the other: several heavy grades close together run a worker out of memory (546, seen 2027-01-02). The next wake takes the rest. */
const PER_WAKE = 3;
/**
 * Sent, not scored, not decided, not started a moment ago, and with a try left. Waiting uses up no try, a crash does: a sign-up too big for a
 * worker stops after MAX_TRIES. Then the team gets its card without a score (noScoreCards), and it is on the nightly list (gaveUpRows). Pure.
 */
export const waitsForScore = (r: CatchUpRow, now: number, gap = WAKE_GAP_MS): boolean =>
   r.status === 'sent' &&
   !r.team_decision &&
   (r.ai_retries ?? 0) < MAX_TRIES &&
   now - Date.parse(r.created_at) <= CATCH_UP_DAYS * DAY &&
   olderThan(r.sent_at ?? r.created_at, WAKE_GAP_MS, now) &&
   (!r.ai_retried_at || olderThan(r.ai_retried_at, gap, now));

/** What a grade that was asked for came to: does it wait for Claude's batch? Throws when there was no good answer (546, another 5xx, a timeout). */
const askRegrade = async (id: string): Promise<{ waits?: boolean }> => {
   const r = await callRegrade(id);
   if (!r.ok) throw new Error(`${r.status}: ${(await r.text().catch(() => '')).slice(0, 200)}`);
   return (await r.json()) as { waits?: boolean };
};

/**
 * One claimed sign-up graded again. The try is counted right before the call, so a run that is killed has used it, and one that never
 * started has not; the time is set again too, or a wake during a long chain would start the same one twice. It is given back when the
 * grade waits for Claude or is there. Never throws.
 */
const gradeClaimed = async (svc: SupabaseClient, r: CatchUpRow, claimedAt: string, clock: () => number, ask: (id: string) => Promise<{ waits?: boolean }>): Promise<void> => {
   try {
      const startedAt = new Date(clock()).toISOString();
      const tries = (r.ai_retries ?? 0) + 1;
      const { data: mine } = await svc
         .from('pre_screenings')
         .update({ ai_retries: tries, ai_retried_at: startedAt })
         .eq('id', r.id)
         .eq('status', 'sent')
         .is('team_decision', null)
         .eq('ai_retried_at', claimedAt)
         .select('id')
         .maybeSingle();
      if (!mine) return;
      let waits = false;
      try {
         waits = (await ask(r.id))?.waits === true;
      } catch (err) {
         console.error('sign-up that waits for Claude: the grade did not answer', r.id, err instanceof Error ? err.message : err);
      }
      if (!waits) {
         const { data: after } = await svc.from('pre_screenings').select('status').eq('id', r.id).maybeSingle();
         if ((after as { status?: string } | null)?.status !== 'graded') return;
      }
      // Only while nobody else has started it since.
      await svc.from('pre_screenings').update({ ai_retries: tries - 1 }).eq('id', r.id).eq('ai_retried_at', startedAt).eq('ai_retries', tries);
   } catch (err) {
      console.error('sign-up that waits for Claude: not graded', r.id, err instanceof Error ? err.message : err);
   }
};

/**
 * The sign-ups that wait for Claude's score (signupGrader.ts) are graded again: an answered question gives the score, one that is not
 * answered stays in the line and the row stays as it is. From {"claude_wake": true}, which the batch calls after it saved, and from the
 * sweep above. They run one after the other in the background. `dry` only counts. Never throws.
 */
export async function wakeSignups(
   svc: SupabaseClient,
   opts: { dry?: boolean; now?: number; gap?: number; ask?: (id: string) => Promise<{ waits?: boolean }> } = {}
): Promise<{ signups: number; signups_error?: string }> {
   const now = opts.now ?? Date.now();
   const claimed: CatchUpRow[] = [];
   try {
      if (!(await claudeScores(svc))) return { signups: 0 };
      const { data, error } = await svc
         .from('pre_screenings')
         .select(CATCH_UP_FIELDS)
         .is('team_decision', null)
         .eq('status', 'sent')
         .gte('created_at', new Date(now - CATCH_UP_DAYS * DAY).toISOString())
         .order('created_at', { ascending: true })
         .limit(100);
      if (error) throw new Error(error.message);
      const due = ((data ?? []) as CatchUpRow[]).filter((r) => waitsForScore(r, now, opts.gap)).slice(0, PER_WAKE);
      if (opts.dry) return { signups: due.length };
      const claimedAt = new Date(now).toISOString();
      for (const r of due) {
         // Claimed first: of two wakes at the same moment only one gets the row.
         const claim = svc.from('pre_screenings').update({ ai_retried_at: claimedAt }).eq('id', r.id).eq('status', 'sent').is('team_decision', null);
         const { data: mine } = await (r.ai_retried_at ? claim.eq('ai_retried_at', r.ai_retried_at) : claim.is('ai_retried_at', null)).select('id').maybeSingle();
         if (mine) claimed.push(r);
      }
      const chain = (async () => {
         for (const r of claimed) await gradeClaimed(svc, r, claimedAt, () => (opts.now === undefined ? Date.now() : now), opts.ask ?? askRegrade);
      })();
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(chain);
      else await chain;
      return { signups: claimed.length };
   } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      console.error('sign-ups that wait for Claude: not started', why);
      return { signups: claimed.length, signups_error: why };
   }
}

/** Saved as "no score" and posted in its own kyc-cross-check call (gradePreScreening with gaveUp). */
const askNoScore = async (id: string): Promise<void> => {
   const r = await callKyc({ prescreen_gave_up: id }, 60_000);
   if (!r.ok) throw new Error(`${r.status}: ${(await r.text().catch(() => '')).slice(0, 200)}`);
   await r.body?.cancel();
};

/**
 * The sign-ups whose grade crashed MAX_TRIES times and that have no team card: saved as "no score" and posted, so a person looks (gaveUp.ts).
 * Every card try counts on in ai_retries, CARD_TRIES at most. They run one after the other in the background. `no_score` = their names.
 * `dry` only names them. Never throws.
 */
export async function noScoreCards(
   svc: SupabaseClient,
   opts: { dry?: boolean; now?: number; ask?: (id: string) => Promise<unknown> } = {}
): Promise<{ no_score: string[]; no_score_error?: string }> {
   const now = opts.now ?? Date.now();
   const claimed: CatchUpRow[] = [];
   let why: string | null = null;
   try {
      const { data, error } = await svc
         .from('pre_screenings')
         .select(CATCH_UP_FIELDS)
         .is('team_decision', null)
         .is('team_card', null)
         .in('status', ['sent', 'failed'])
         .gte('ai_retries', MAX_TRIES)
         .gte('created_at', new Date(now - CATCH_UP_DAYS * DAY).toISOString())
         .order('created_at', { ascending: true })
         .limit(50);
      if (error) throw new Error(error.message);
      const due = ((data ?? []) as CatchUpRow[]).filter((r) => cardDue(r, now)).slice(0, PER_RUN);
      if (opts.dry) return { no_score: due.map((r) => r.name) };
      for (const r of due) {
         const tries = r.ai_retries ?? 0;
         // Claimed first: of two sweeps at the same moment only one gets the row.
         const { data: mine } = await svc
            .from('pre_screenings')
            .update({ ai_retries: tries + 1, ai_retried_at: new Date(now).toISOString() })
            .eq('id', r.id)
            .eq('ai_retries', tries)
            .is('team_decision', null)
            .is('team_card', null)
            .in('status', ['sent', 'failed'])
            .select('id')
            .maybeSingle();
         if (mine) claimed.push(r);
      }
   } catch (err) {
      // What was claimed before it went wrong still gets its card below.
      why = err instanceof Error ? err.message : String(err);
      console.error('sign-ups without a score: not all cards started', why);
   }
   const ask = opts.ask ?? askNoScore;
   const chain = (async () => {
      for (const r of claimed) {
         try {
            await ask(r.id);
         } catch (err) {
            console.error('sign-up without a score: the card call did not answer', r.id, err instanceof Error ? err.message : err);
         }
      }
   })();
   if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(chain);
   else await chain;
   return { no_score: claimed.map((r) => r.name), ...(why ? { no_score_error: why } : {}) };
}

/** Undecided pre-screenings the AI gave up on (MAX_TRIES used), last CATCH_UP_DAYS — for the nightly list. */
export async function gaveUpRows(svc: SupabaseClient, now = Date.now()) {
   const { data } = await svc
      .from('pre_screenings')
      .select('id, name, status, score, created_at, sent_at, user_id')
      .is('team_decision', null)
      .gte('ai_retries', MAX_TRIES)
      .gte('created_at', new Date(now - CATCH_UP_DAYS * DAY).toISOString())
      .order('created_at', { ascending: true })
      .limit(30);
   return (data ?? []) as Array<{ id: string; name: string; status: string; score: number | null; created_at: string; sent_at: string | null; user_id: string | null }>;
}
