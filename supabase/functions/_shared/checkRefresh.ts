import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { reviewBorrower } from './borrowerAiReview.ts';
import { type Extracted, type Flag, salaryFlags } from './incomeDocs.ts';

// Saved notes that went wrong later (2026-12-15).
//
// A document is graded once. "The pay doesn't show up in the bank" stays on it after the bank statement comes in, or
// after the check itself is fixed, and the saved Fund review repeats it. This looks at those notes again with today's
// rule, by code only: no AI reads the paper again, nothing is approved, nobody is messaged.
//
// ONLY the "pay not seen" flag is touched, and the list of flags never becomes empty (app_private.limit_ai_evidence
// counts a paper with no flags as proof). Score, risk, verdict, decision and the numbers stay as they were graded, so
// no limit moves.

const NOT_LANDED = 'salary_not_landed';
const DAY = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export type RefreshDoc = { id: string; user_id: string; flags: Flag[] | null; ai_note: string | null; extracted: Extracted | null };

/**
 * A document's flags and note once its "pay not seen" flag is proven wrong; null = leave it alone. The correction goes
 * right after the AI's verdict ("LEND (…): "), in front of the older words it corrects. Pure.
 */
export const correctedPayFlag = (doc: RefreshDoc, others: RefreshDoc[], today: string): { flags: Flag[]; ai_note: string | null } | null => {
   const saved = Array.isArray(doc.flags) ? doc.flags : [];
   if (!saved.some((f) => f.code === NOT_LANDED) || !doc.extracted || !Array.isArray(doc.extracted.transactions)) return null;
   const papers = others.map((o) => o.extracted).filter((e): e is Extracted => !!e && Array.isArray(e.transactions));
   const now = salaryFlags(doc.extracted, papers);
   if (now.some((f) => f.code === NOT_LANDED)) return null;
   const landed = now.find((f) => f.code === 'salary_landed');
   const flag: Flag = landed ?? {
      code: 'salary_not_checked',
      severity: 'info',
      detail: 'An earlier note said the pay doesn’t show up in the bank. That can’t be said: the papers we have don’t show it either way.'
   };
   const flags = [flag, ...saved.filter((f) => f.code !== NOT_LANDED && f.code !== flag.code)];
   const on = `${Number(today.slice(8, 10))} ${MONTHS[Number(today.slice(5, 7)) - 1]}`;
   const fix = `Checked again ${on}: ${landed ? landed.detail : 'we can’t tell yet if the pay landed.'} (the rest was written before this)`;
   const note = doc.ai_note?.trim() ?? '';
   const head = /^[A-Z ]+\([a-z, ]+\):\s*/.exec(note)?.[0] ?? '';
   return { flags, ai_note: note ? `${head}${fix} ${note.slice(head.length)}` : null };
};

/** users = people whose Fund review is written again as well (besides those whose papers changed). dry = only show it. */
export const refreshChecks = async (svc: SupabaseClient, opts: { dry: boolean; users: string[] }) => {
   const since = new Date(Date.now() - 120 * DAY).toISOString();
   const cols = 'id, user_id, flags, ai_note, extracted';
   const { data: wrong, error } = await svc
      .from('income_documents')
      .select(cols)
      .eq('status', 'done')
      .contains('flags', JSON.stringify([{ code: NOT_LANDED }]))
      .gte('created_at', since)
      .limit(40);
   if (error) return { ok: false, error: error.message };
   const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
   const changed: Array<{ id: string; user_id: string; before: string[]; after: string[]; note: string | null }> = [];
   const failed: string[] = [];
   for (const doc of (wrong ?? []) as RefreshDoc[]) {
      const { data: others, error: othersError } = await svc
         .from('income_documents')
         .select(cols)
         .eq('user_id', doc.user_id)
         .neq('id', doc.id)
         .eq('status', 'done')
         .gte('created_at', since)
         .order('created_at', { ascending: false })
         .limit(8);
      if (othersError) {
         failed.push(doc.id);
         continue;
      }
      const fixed = correctedPayFlag(doc, (others ?? []) as RefreshDoc[], today);
      if (!fixed) continue;
      if (!opts.dry) {
         const { error: saveError } = await svc.from('income_documents').update(fixed).eq('id', doc.id);
         if (saveError) {
            failed.push(doc.id);
            continue;
         }
      }
      changed.push({ id: doc.id, user_id: doc.user_id, before: (doc.flags ?? []).map((f) => f.code), after: fixed.flags.map((f) => f.code), note: fixed.ai_note });
   }
   // Only people who can borrow have a Fund review to put right.
   const ids = [...new Set([...changed.map((c) => c.user_id), ...opts.users])];
   const { data: active } = ids.length ? await svc.from('users').select('id').in('id', ids).eq('loan_access_status', 'approved') : { data: [] };
   const people = ((active ?? []) as Array<{ id: string }>).map((u) => u.id).slice(0, 12);
   const reviews: Array<{ user_id: string; ok: boolean; summary?: string; error?: string }> = [];
   if (!opts.dry) {
      for (const id of people) {
         const r = await reviewBorrower(svc, id, { madeBy: 'batch' });
         reviews.push(r.ok ? { user_id: id, ok: true, summary: r.review.summary } : { user_id: id, ok: false, error: r.error });
      }
   }
   return { ok: true, dry: opts.dry, looked_at: (wrong ?? []).length, changed, failed, people, reviews };
};
