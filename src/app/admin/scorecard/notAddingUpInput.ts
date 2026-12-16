import type { TeamPaperNote } from '@/app/admin/scorecard/paperNotes';
import type { ScorecardLoads } from '@/app/admin/scorecard/scorecardStore';

import type { DoubtInput } from '../../../../supabase/functions/_shared/notAddingUp';

// The profile's own reads, put in the shape notAddingUp.ts compares. The team's post builds the same shape from the
// database (_shared/notAddingUpLoad.ts), so the box and the post say the same thing. Pure.

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** admin_video_answers as it comes: `undefined` = never asked, `null` = not loaded (or an answer we cannot read). */
export function videoInput(raw: unknown): DoubtInput['video'] {
   const r = obj(raw);
   if (typeof r.on !== 'boolean') return null;
   if (!r.set || !Array.isArray(r.answers)) return undefined;
   return {
      decision: str(obj(r.set).decision),
      answers: r.answers
         .map(obj)
         .flatMap((a) =>
            typeof a.n === 'number' ? [{ n: a.n, kind: str(a.kind), paper: str(a.paper), path: str(a.path), read: a.read }] : []
         )
   };
}

/** The newest "Your money now" answers on the loan form and their sign-up answers, from the dossier's loan_checkin. */
function moneyNow(user: { loan_checkin?: unknown } | undefined): Pick<DoubtInput, 'loanForm' | 'signUp'> {
   // An older server sends no loan_checkin at all: not known, which is not the same as never answered.
   if (!user || !('loan_checkin' in user)) return { loanForm: null, signUp: null };
   const lc = obj(user.loan_checkin);
   const signUp = lc.sign_up ? { at: str(lc.sign_up_at), answers: lc.sign_up } : undefined;
   return { loanForm: lc.from === 'loan' ? { at: str(lc.at), answers: lc.answers } : undefined, signUp };
}

export function doubtInput(loaded: ScorecardLoads, video: DoubtInput['video'], notes: readonly TeamPaperNote[], now: number): DoubtInput {
   const { dossier: d, evidence, docs, aiRead } = loaded;
   return {
      now,
      market: str(d?.user?.market),
      idName: str(d?.kyc?.find((k) => k.session_status === 'Approved' && str(k.full_name))?.full_name),
      evidence: evidence?.rows ?? null,
      docs:
         docs?.map((x) => ({
            doc_type: x.doc_type,
            created_at: x.created_at,
            decision: x.decision,
            files: x.files,
            extracted: x.extracted
         })) ?? null,
      scans: evidence?.scans ?? null,
      ...moneyNow(d?.user),
      payAnswers: d?.user?.pay_answers,
      calls: d ? [...(d.call_screenings ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at)) : null,
      jobQuote: aiRead ? { quote: aiRead.job_time_quote, from: aiRead.job_time_from } : null,
      prescreenAt:
         d?.prescreens
            ?.map((p) => p.created_at)
            .sort()
            .at(-1) ?? null,
      video,
      billNote: notes.find((n) => n.paper === 'papers_bill')?.note ?? null
   };
}
