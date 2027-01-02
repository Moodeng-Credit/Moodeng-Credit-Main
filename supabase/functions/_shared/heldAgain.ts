// The automatic check, run again for people who were held by us and not by anything they did (heldAsk.ts, George
// 2026-12-24): our AI was down when the red-flag check ran, or a photo of theirs could not be read and since has been.
// Before this, one failed call left a good sign-up on "Your call" for good. The same check with the same rules: every
// red flag, hold and paper rule still applies, and it may ask them on Messenger, say ✅ or leave them to the team.
//
// The 30-min sweep starts it, each person in their own kyc-cross-check call ({"prescreen_held": id}).
//
// Gemini off (George 2027-01-02): the red-flag check waits in Claude's line (signupGrader.ts claudeChecksFlags). wakeHeld runs
// the check again for the people whose question was in the line, right after the batch saved its answers ({"claude_wake": true}),
// and the sweep does so once an hour for a wake that never came.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { heldDue, type HeldRow, RUN_AGAIN_DAYS, waitsForCheck } from './heldAsk.ts';
import { autoDecideOrAsk, heldPreview, rowRedFlags } from './preScreeningAsk.ts';
import { claudeChecksFlags } from './signupGrader.ts';
import { callSelf, mainAiUp } from './videoRetry.ts';

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

const PER_RUN = 3;
const FIELDS =
   'id, name, status, user_id, questions, answers, asks, grade, income_files, team_decision, team_card, graded_at, followup_sent_at, auto_check';
type FullRow = HeldRow & Parameters<typeof rowRedFlags>[0] & { id: string; name: string | null; team_card: { chat: number | string; msg: number } | null };

/** Accounts with nothing left to decide: turned down, blocked for good, or already let in another way. */
export const settledUsers = async (svc: SupabaseClient, ids: string[]): Promise<Set<string>> => {
   if (!ids.length) return new Set();
   const { data } = await svc.from('users').select('id, loan_access_status, blocked_for_good_at').in('id', ids);
   return new Set(
      ((data ?? []) as Array<{ id: string; loan_access_status: string | null; blocked_for_good_at: string | null }>)
         .filter((u) => u.loan_access_status === 'rejected' || u.loan_access_status === 'approved' || u.blocked_for_good_at)
         .map((u) => u.id)
   );
};

/** Who is due → one call each. Names, for the sweep's answer. Our AI down = nobody, and no try is used. Never throws. */
export async function startHeldAgain(
   svc: SupabaseClient,
   opts: { dry?: boolean; now?: number; aiUp?: () => Promise<boolean>; start?: (id: string) => void } = {}
): Promise<string[]> {
   const now = opts.now ?? Date.now();
   try {
      const { data, error } = await svc
         .from('pre_screenings')
         .select(FIELDS)
         .eq('status', 'graded')
         .is('team_decision', null)
         .is('followup_sent_at', null)
         .not('auto_check', 'is', null)
         .gte('graded_at', new Date(now - RUN_AGAIN_DAYS * 86_400_000).toISOString())
         .order('graded_at', { ascending: true })
         .limit(100);
      if (error) throw new Error(error.message);
      const due = ((data ?? []) as unknown as FullRow[]).filter((r) => heldDue(r, rowRedFlags(r), now));
      if (!due.length) return [];
      const shut = await settledUsers(svc, due.flatMap((r) => r.user_id ?? []));
      const go = due.filter((r) => !shut.has(r.user_id!)).slice(0, PER_RUN);
      // Claude's line answers the check while Gemini is off: then Gemini is not asked whether it is there.
      if (!go.length || !(await (opts.aiUp ?? (async () => (await claudeChecksFlags(svc)) || (await mainAiUp(svc))))())) return [];
      if (!opts.dry) for (const r of go) (opts.start ?? ((id: string) => callSelf({ prescreen_held: id })))(r.id);
      return go.map((r) => r.name ?? 'Someone');
   } catch (err) {
      console.error('held again: sweep failed', err instanceof Error ? err.message : err);
      return [];
   }
}

/** One person's check, run again. dry = what stops them today and what we would ask; nothing is sent, saved or decided. */
export async function runHeldAgain(svc: SupabaseClient, id: string, opts: { dry?: boolean } = {}) {
   if (opts.dry) return await heldPreview(svc, id);
   const { data } = await svc.from('pre_screenings').select(FIELDS).eq('id', id).maybeSingle();
   const row = data as unknown as FullRow | null;
   if (!row) return { ok: false, why: 'not found' };
   if (row.team_decision || row.followup_sent_at || !row.team_card || !row.user_id) return { ok: false, why: 'decided, already asked, or no card / account' };
   if ((await settledUsers(svc, [row.user_id])).has(row.user_id)) return { ok: false, why: 'account closed or already approved' };
   await autoDecideOrAsk(svc, id, row.team_card, { again: true });
   const after = (await svc.from('pre_screenings').select('team_decision, followup_sent_at, auto_check').eq('id', id).maybeSingle()).data;
   return { ok: true, name: row.name, after };
}

/** Run one after the other: each is a call of its own, and the next wake takes the rest. */
const PER_WAKE = 5;
/** The sweep asks too, for a wake that never came. */
export const CHECK_ASK_AGAIN_MS = 55 * 60_000;

/** One person's check in its own call. Throws when the call gave no good answer. */
const askHeld = async (id: string): Promise<void> => {
   const r = await fetch(`${Deno.env.get('SUPABASE_URL') ?? ''}/functions/v1/kyc-cross-check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Token': Deno.env.get('ADMIN_API_TOKEN') ?? '' },
      body: JSON.stringify({ prescreen_held: id }),
      signal: AbortSignal.timeout(140_000)
   });
   if (!r.ok) throw new Error(`${r.status}: ${(await r.text().catch(() => '')).slice(0, 200)}`);
   await r.body?.cancel();
};

/**
 * The people whose red-flag check waits in Claude's line (heldAsk.ts waitsForCheck): the check runs again. An answered question
 * gives the flags, and the same code as always says ✅, asks or leaves them to the team; one that is not answered stays in the
 * line and the row stays as it is. Each is claimed first, so of two wakes at the same moment only one starts a person (two runs
 * would post under the card twice). They run one after the other in the background. `dry` only counts. Never throws.
 */
export async function wakeHeld(
   svc: SupabaseClient,
   opts: { dry?: boolean; now?: number; gap?: number; run?: (id: string) => Promise<unknown> } = {}
): Promise<{ checks: number; checks_error?: string }> {
   const now = opts.now ?? Date.now();
   const claimed: string[] = [];
   try {
      if (!(await claudeChecksFlags(svc))) return { checks: 0 };
      const { data, error } = await svc
         .from('pre_screenings')
         .select(FIELDS)
         .eq('status', 'graded')
         .is('team_decision', null)
         .is('followup_sent_at', null)
         .not('auto_check', 'is', null)
         .gte('graded_at', new Date(now - RUN_AGAIN_DAYS * 86_400_000).toISOString())
         .order('graded_at', { ascending: true })
         .limit(100);
      if (error) throw new Error(error.message);
      // `was` = the time of the run before, as read here: the claim below only holds while nobody has started the row since.
      const due = ((data ?? []) as unknown as FullRow[]).filter((r) => waitsForCheck(r, now, opts.gap)).map((r) => ({ r, was: r.auto_check?.at }));
      if (!due.length) return { checks: 0 };
      const shut = await settledUsers(svc, due.flatMap(({ r }) => r.user_id ?? []));
      const go = due.filter(({ r }) => !shut.has(r.user_id!)).slice(0, PER_WAKE);
      if (opts.dry) return { checks: go.length };
      const at = new Date(now).toISOString();
      for (const { r, was } of go) {
         // Claimed first: only one wake gets the row.
         const claim = svc.from('pre_screenings').update({ auto_check: { ...r.auto_check, at } }).eq('id', r.id).is('team_decision', null);
         const { data: mine } = await (was ? claim.eq('auto_check->>at', was) : claim.is('auto_check->>at', null)).select('id').maybeSingle();
         if (mine) claimed.push(r.id);
      }
      const chain = (async () => {
         for (const id of claimed)
            await (opts.run ?? askHeld)(id).catch((err) => console.error('check that waits for Claude: not run', id, err instanceof Error ? err.message : err));
      })();
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(chain);
      else await chain;
      return { checks: claimed.length };
   } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      console.error('checks that wait for Claude: not started', why);
      return { checks: claimed.length, checks_error: why };
   }
}
