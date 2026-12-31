import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { reviewBorrower } from './borrowerAiReview.ts';
import { otherAccounts } from './docAccounts.ts';
import { buildSections, type CheckSection, type Extracted, type Flag, salaryFlags } from './incomeDocs.ts';
import { recheckProof } from './proofRequests.ts';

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

export type RefreshDoc = {
   id: string;
   user_id: string;
   flags: Flag[] | null;
   ai_note: string | null;
   extracted: Extracted | null;
   /** The card's list of findings and its named checks: both repeat each flag's sentence. */
   memo?: string | null;
   checks?: CheckSection[] | null;
};

/** salaryCheck's sentence for "not landed", as the memo, the checks and the flags keep it. */
const STALE = /^(?:🟠 )?Payslip net pay .* doesn['’]t show up in /;
/** The same thing in the AI's own words, in its list of what doesn't fit. */
const STALE_STORY = /\bpay\b.*\b(?:not|isn['’]t|never)\b.*\bland/i;
const STORY = "Doesn't fit across their answers: ";

/**
 * A document's flags and note once its "pay not seen" flag is proven wrong; null = leave it alone. The correction goes
 * right after the AI's verdict ("LEND (…): "), in front of the older words it corrects. Pure.
 */
export const correctedPayFlag = (
   doc: RefreshDoc,
   others: RefreshDoc[],
   today: string
): { flags: Flag[]; ai_note: string | null; memo?: string; checks?: CheckSection[] } | null => {
   const saved = Array.isArray(doc.flags) ? doc.flags : [];
   const said = saved.some((f) => f.code === NOT_LANDED) || (doc.memo ?? '').split('\n').some((l) => STALE.test(l));
   if (!said || !doc.extracted || !Array.isArray(doc.extracted.transactions)) return null;
   // Two accounts in one send (docAccounts.ts): the pay may be in the second one.
   const papers = [
      ...otherAccounts(doc.extracted),
      ...others
         .flatMap((o) => [o.extracted, ...otherAccounts(o.extracted)])
         .filter((e): e is Extracted => !!e && Array.isArray(e.transactions))
   ];
   const now = salaryFlags(doc.extracted, papers);
   if (now.some((f) => f.code === NOT_LANDED)) return null;
   const landed = now.find((f) => f.code === 'salary_landed');
   const flag: Flag = landed ?? {
      code: 'salary_not_checked',
      severity: 'info',
      detail: 'An earlier note said the pay doesn’t show up in the bank. That can’t be said: the papers we have don’t show it either way.'
   };
   // "Doesn't fit across their answers" keeps its other points; only this one goes, and only when the pay was found.
   const fits = (f: Flag): Flag[] => {
      if (!landed || f.code !== 'story_mismatch' || !f.detail.startsWith(STORY)) return [f];
      const left = f.detail
         .slice(STORY.length)
         .split(' · ')
         .filter((s) => !STALE_STORY.test(s));
      return left.length ? [{ ...f, detail: STORY + left.join(' · ') }] : [];
   };
   const flags = [flag, ...saved.filter((f) => f.code !== NOT_LANDED && f.code !== flag.code).flatMap(fits)];
   const icon = landed ? '✅' : 'ℹ️';
   const line = `${icon} ${flag.detail.replace(/ ✅$/, '')}`;
   let put = false;
   const memo = doc.memo
      ?.split('\n')
      .flatMap((l) => (!STALE.test(l) ? [l] : put ? [] : ((put = true), [line])))
      .join('\n');
   const fresh = buildSections(flags, { ok: true }).find((c) => c.key === 'income');
   const checks = Array.isArray(doc.checks)
      ? doc.checks.map((c): CheckSection => {
           if (c.key === 'income' && c.notes.some((n) => STALE.test(n))) {
              const rest = c.notes.filter((n) => !STALE.test(n));
              return {
                 ...c,
                 status: c.status === 'warn' && !rest.length && fresh ? fresh.status : c.status,
                 notes: [...rest, flag.detail]
              };
           }
           if (landed && c.key === 'consistent' && c.notes.some((n) => STALE_STORY.test(n))) {
              const rest = c.notes.filter((n) => !STALE_STORY.test(n));
              return { ...c, status: rest.length ? c.status : 'pass', notes: rest };
           }
           return c;
        })
      : undefined;
   const on = `${Number(today.slice(8, 10))} ${MONTHS[Number(today.slice(5, 7)) - 1]}`;
   const fix = `Checked again ${on}: ${landed ? landed.detail : 'we can’t tell yet if the pay landed.'} (the rest was written before this)`;
   const note = doc.ai_note?.trim() ?? '';
   const head = /^[A-Z ]+\([a-z, ]+\):\s*/.exec(note)?.[0] ?? '';
   const ai_note = !note ? null : note.slice(head.length).startsWith('Checked again ') ? note : `${head}${fix} ${note.slice(head.length)}`;
   return { flags, ai_note, ...(memo != null ? { memo } : {}), ...(checks ? { checks } : {}) };
};

const HISTORIES = ['gcash_history', 'maya_history', 'bank_statement'];

type SentLink = {
   id: string;
   user_id: string;
   files: unknown;
   submitted_at: string;
   ai_read: { at?: string; worry?: string; unchecked?: boolean; marks?: unknown } | null;
   ai_ask?: { done_at?: string | null } | null;
};
/** From then on a read gives each thing we asked for its own mark (callFollowups.ts ItemMark). */
const MARKS_SINCE = Date.parse('2026-12-28T00:00:00Z');
/** Until then a bill in somebody else's name alone made a read red. */
const OLD_BILL_RULE = Date.parse('2026-12-15T15:00:00Z');
/**
 * Not read at all, or not since they sent it again or answered our questions, or read without our sums, or red under the old bill rule, or read
 * before each paper got its own mark (once: a link without marks can never close by itself). Without files there is
 * nothing to read (the papers came another way). Pure.
 */
export const unreadLinks = (rows: SentLink[]): SentLink[] =>
   rows.filter(
      (r) =>
         Array.isArray(r.files) &&
         r.files.length > 0 &&
         (!r.ai_read ||
            r.ai_read.unchecked === true ||
            (!!r.ai_read.at &&
               (Date.parse(r.ai_read.at) < Date.parse(r.submitted_at) ||
                  Date.parse(r.ai_read.at) < Date.parse(r.ai_ask?.done_at ?? '') ||
                  (r.ai_read.worry === 'serious' && Date.parse(r.ai_read.at) < OLD_BILL_RULE) ||
                  (!Array.isArray(r.ai_read.marks) && Date.parse(r.ai_read.at) < MARKS_SINCE))))
   );

/**
 * Proof links whose papers had a warning and whose owner sent a bank or wallet history after that read ("ask for the
 * statement" is out of date once it is here). The papers are read again quietly. At most 3 a run (each is heavy on the function's CPU limit). Returns whose changed.
 * First the links the AI never read (it was busy or out of credit when they were sent), from the last 3 weeks, at most 2.
 */
const recheckProofs = async (svc: SupabaseClient, dry: boolean): Promise<Array<{ id: string; user_id: string; ok: boolean }>> => {
   const { data } = await svc
      .from('proof_requests')
      .select('id, user_id, ai_read')
      .contains('ai_read', { checks: [{ tone: 'warn' }] })
      .or('review.is.null,review.neq.ok')
      .gte('submitted_at', new Date(Date.now() - 60 * DAY).toISOString())
      .order('submitted_at', { ascending: false })
      .limit(40);
   const { data: sent } = await svc
      .from('proof_requests')
      .select('id, user_id, files, submitted_at, ai_read, ai_ask')
      .eq('status', 'submitted')
      .gte('submitted_at', new Date(Date.now() - 21 * DAY).toISOString())
      .lte('submitted_at', new Date(Date.now() - 3_600_000).toISOString())
      .order('submitted_at', { ascending: false })
      .limit(100);
   // Another start each day: a link that can't be read never keeps the others waiting.
   const turn = <T>(list: T[], each: number): T[] => {
      const from = list.length > each ? (Math.floor(Date.now() / DAY) * each) % list.length : 0;
      return [...list.slice(from), ...list.slice(0, from)];
   };
   // Each takes up to 130 s and the function is stopped at about 400 s: none starts late, the reviews come after.
   const late = Date.now() + 120_000;
   const unread = unreadLinks((sent ?? []) as SentLink[]);
   const out: Array<{ id: string; user_id: string; ok: boolean }> = [];
   for (const row of turn(unread, 2).slice(0, 2)) {
      if (Date.now() > late) break;
      out.push({ id: row.id, user_id: row.user_id, ok: dry ? true : (await recheckProof(svc, row.id, { dry: false })).ok });
   }
   for (const row of turn((data ?? []) as Array<{ id: string; user_id: string; ai_read: { at?: string } }>, 1)) {
      if (out.length >= 3 || Date.now() > late) break;
      if (out.some((o) => o.id === row.id)) continue;
      if (!row.ai_read?.at) continue;
      const { data: newer } = await svc
         .from('income_documents')
         .select('id')
         .eq('user_id', row.user_id)
         .eq('status', 'done')
         .in('doc_type', HISTORIES)
         .gt('analyzed_at', row.ai_read.at)
         .limit(1);
      if (!newer?.length) continue;
      out.push({ id: row.id, user_id: row.user_id, ok: dry ? true : (await recheckProof(svc, row.id, { dry: false })).ok });
   }
   return out;
};

/** users = people whose Fund review is written again as well (besides those whose papers changed). dry = only show it. */
export const refreshChecks = async (svc: SupabaseClient, opts: { dry: boolean; users: string[] }) => {
   const since = new Date(Date.now() - 120 * DAY).toISOString();
   const cols = 'id, user_id, flags, ai_note, extracted, memo, checks';
   const saved = () => svc.from('income_documents').select(cols).eq('status', 'done').gte('created_at', since);
   // The flag, or only its sentence left on the card.
   const [flagged, worded] = await Promise.all([
      saved()
         .contains('flags', JSON.stringify([{ code: NOT_LANDED }]))
         .limit(40),
      saved().like('memo', "%Payslip net pay %doesn't show up in %").limit(40)
   ]);
   const error = flagged.error ?? worded.error;
   if (error) return { ok: false, error: error.message };
   const wrong = [
      ...new Map([...(flagged.data ?? []), ...(worded.data ?? [])].map((d) => [(d as RefreshDoc).id, d as RefreshDoc])).values()
   ];
   const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
   const changed: Array<{
      id: string;
      user_id: string;
      before: string[];
      after: string[];
      note: string | null;
      memo: string | null;
      checks: CheckSection[] | null;
   }> = [];
   const failed: string[] = [];
   for (const doc of wrong) {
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
      changed.push({
         id: doc.id,
         user_id: doc.user_id,
         before: (doc.flags ?? []).map((f) => f.code),
         after: fixed.flags.map((f) => f.code),
         note: fixed.ai_note,
         memo: fixed.memo?.split('\n').find((l) => l.includes('landed on')) ?? null,
         checks: fixed.checks?.filter((c) => c.key === 'income' || c.key === 'consistent') ?? null
      });
   }
   const proofs = await recheckProofs(svc, opts.dry);
   // Only people who can borrow have a Fund review to put right.
   const ids = [...new Set([...changed.map((c) => c.user_id), ...proofs.filter((p) => p.ok).map((p) => p.user_id), ...opts.users])];
   const { data: active } = ids.length
      ? await svc.from('users').select('id').in('id', ids).eq('loan_access_status', 'approved')
      : { data: [] };
   const people = ((active ?? []) as Array<{ id: string }>).map((u) => u.id).slice(0, 12);
   const reviews: Array<{ user_id: string; ok: boolean; summary?: string; error?: string }> = [];
   if (!opts.dry) {
      for (const id of people) {
         const r = await reviewBorrower(svc, id, { madeBy: 'batch' });
         reviews.push(r.ok ? { user_id: id, ok: true, summary: r.review.summary } : { user_id: id, ok: false, error: r.error });
      }
   }
   return { ok: true, dry: opts.dry, looked_at: wrong.length, changed, failed, proofs, people, reviews };
};
