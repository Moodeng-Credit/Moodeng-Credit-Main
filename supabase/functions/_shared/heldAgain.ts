// The automatic check, run again for people who were held by us and not by anything they did (heldAsk.ts, George
// 2026-12-24): our AI was down when the red-flag check ran, or a photo of theirs could not be read and since has been.
// Before this, one failed call left a good sign-up on "Your call" for good. The same check with the same rules: every
// red flag, hold and paper rule still applies, and it may ask them on Messenger, say ✅ or leave them to the team.
//
// The 30-min sweep starts it, each person in their own kyc-cross-check call ({"prescreen_held": id}).
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { heldDue, type HeldRow, RUN_AGAIN_DAYS } from './heldAsk.ts';
import { autoDecideOrAsk, heldPreview, rowRedFlags } from './preScreeningAsk.ts';
import { callSelf, closedUsers, mainAiUp } from './videoRetry.ts';

const PER_RUN = 3;
const FIELDS =
   'id, name, status, user_id, questions, answers, asks, grade, income_files, team_decision, team_card, graded_at, followup_sent_at, auto_check';
type FullRow = HeldRow & Parameters<typeof rowRedFlags>[0] & { id: string; name: string | null; team_card: { chat: number | string; msg: number } | null };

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
      const shut = await closedUsers(svc, due.flatMap((r) => r.user_id ?? []));
      const go = due.filter((r) => !shut.has(r.user_id!)).slice(0, PER_RUN);
      if (!go.length || !(await (opts.aiUp ?? (() => mainAiUp(svc)))())) return [];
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
   if ((await closedUsers(svc, [row.user_id])).has(row.user_id)) return { ok: false, why: 'account closed' };
   await autoDecideOrAsk(svc, id, row.team_card, { again: true });
   const after = (await svc.from('pre_screenings').select('team_decision, followup_sent_at, auto_check').eq('id', id).maybeSingle()).data;
   return { ok: true, name: row.name, after };
}
