// The AI finishing what it started (George 2026-12-02: "people … sent docs and other info and never got picked
// up by AI to approve or not approve" → "a sweep each night").
//
// Three ways a finished pre-screening fell through on 2026-12-01 (Gemini timeouts + an out-of-memory night):
//   regrade      sent, never graded: the grading call was killed half-way and nothing retried it
//                (the 30-min sweep only looked at graded / failed rows)
//   regrade      graded, but no team card: killed between saving the grade and posting the card, so no
//                ✅/❌ buttons, no auto-decide and no follow-up questions ever ran
//   apply_good   the AI check said "approved" (auto_check) but the ✅ Good fit never saved
// Run by the 30-min prescreen-sweep (caught within the hour) and the 03:30 prescreen-daily (the night's list
// says who was caught up). Each row gets at most MAX_TRIES; after that the daily list asks the team.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

const MIN = 60_000;
const DAY = 86_400_000;
export const CATCH_UP_DAYS = 7;
export const MAX_TRIES = 3;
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
   auto_check: { result?: string; at?: string } | null;
   asks?: { _loop?: { failed?: number } } | null;
   ai_retries: number | null;
   ai_retried_at: string | null;
};

export type CatchUpKind = 'regrade' | 'apply_good';

const olderThan = (at: string | null | undefined, ms: number, now: number) => !!at && now - Date.parse(at) >= ms;

/** What the AI still owes this pre-screening, or null. Pure. */
export const catchUpKind = (r: CatchUpRow, now: number): CatchUpKind | null => {
   if (r.team_decision) return null;
   if ((r.ai_retries ?? 0) >= MAX_TRIES) return null;
   if (r.ai_retried_at && !olderThan(r.ai_retried_at, RETRY_GAP_MS, now)) return null;
   if (now - Date.parse(r.created_at) > CATCH_UP_DAYS * DAY) return null;
   if (r.status === 'sent') return olderThan(r.sent_at ?? r.created_at, STALE_MS, now) ? 'regrade' : null;
   if ((r.status === 'graded' || r.status === 'failed') && !r.team_card) return olderThan(r.graded_at, STALE_MS, now) ? 'regrade' : null;
   // Not when they've since failed follow-up rounds: the ✅ would overrule what the loop found (the team decides).
   if (r.team_card && r.auto_check?.result === 'approved' && olderThan(r.auto_check.at, 5 * MIN, now) && !(r.asks?._loop?.failed ?? 0))
      return 'apply_good';
   return null;
};

/** Grade it again in its own kyc-cross-check call (a grade can take minutes; this run can't wait for it). */
const fireRegrade = (id: string) => {
   const base = Deno.env.get('SUPABASE_URL') ?? '';
   const token = Deno.env.get('ADMIN_API_TOKEN') ?? '';
   const run = fetch(`${base}/functions/v1/kyc-cross-check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token },
      body: JSON.stringify({ prescreen: id }),
      signal: AbortSignal.timeout(140_000)
   })
      .then((r) => r.body?.cancel())
      .catch((err) => console.error('prescreen catch-up: regrade call failed', id, err instanceof Error ? err.message : err));
   if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(run);
};

const CATCH_UP_FIELDS =
   'id, name, status, created_at, sent_at, graded_at, team_decision, team_card, auto_check, asks, ai_retries, ai_retried_at';

/**
 * Finds what the AI left unfinished in the last CATCH_UP_DAYS and runs it again (PER_RUN at most; the next
 * run takes the rest). dry = only say what it would do. Never throws.
 */
export async function preScreenCatchUp(svc: SupabaseClient, opts: { dry?: boolean; now?: number } = {}) {
   const now = opts.now ?? Date.now();
   const out = { regraded: [] as string[], applied_good: [] as string[], waiting: 0, error: null as string | null };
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
         .map((r) => ({ r, kind: catchUpKind(r, now) }))
         .filter((x): x is { r: CatchUpRow; kind: CatchUpKind } => x.kind != null);
      out.waiting = Math.max(0, due.length - PER_RUN);
      for (const { r, kind } of due.slice(0, PER_RUN)) {
         (kind === 'regrade' ? out.regraded : out.applied_good).push(r.name);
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
         if (kind === 'regrade') fireRegrade(r.id);
         else {
            const { reapplyAutoGood } = await import('./preScreeningAsk.ts');
            await reapplyAutoGood(svc, r.id);
         }
      }
   } catch (err) {
      out.error = err instanceof Error ? err.message : String(err);
      console.error('prescreen catch-up failed', out.error);
   }
   return out;
}

/** Undecided pre-screenings the AI gave up on (MAX_TRIES used), last CATCH_UP_DAYS — for the nightly list. */
export async function gaveUpRows(svc: SupabaseClient, now = Date.now()) {
   const { data } = await svc
      .from('pre_screenings')
      .select('id, name, status, score, created_at, sent_at')
      .is('team_decision', null)
      .gte('ai_retries', MAX_TRIES)
      .gte('created_at', new Date(now - CATCH_UP_DAYS * DAY).toISOString())
      .order('created_at', { ascending: true })
      .limit(30);
   return (data ?? []) as Array<{ id: string; name: string; status: string; score: number | null; created_at: string; sent_at: string | null }>;
}
