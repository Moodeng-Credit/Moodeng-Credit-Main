import type { EmmaChecklist } from '@/app/admin/scorecard/emmaChecklist';
import type { TeamPaperNote } from '@/app/admin/scorecard/paperNotes';
import type { ScorecardLoads } from '@/app/admin/scorecard/scorecardStore';
import { idNameOf } from '@/app/admin/user/evidenceInput';

import { betsSeen } from '../../../../supabase/functions/_shared/betFind';
import { nameWords } from '../../../../supabase/functions/_shared/ownName';
import { type DoubtInput, type Doubts, landedFromSelf } from '../../../../supabase/functions/_shared/notAddingUp';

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

/**
 * Their time in the job, with what the box found against it: the row never says "only what they said" under a line that
 * has the other side. A row a paper already answers keeps the paper's words. Pure.
 */
export function withJobDoubt(checklist: EmmaChecklist | null, doubts: Doubts | null): EmmaChecklist | null {
   const other = doubts?.lines.find((l) => l.key === 'job_time')?.other;
   if (!checklist || !other) return checklist;
   return {
      ...checklist,
      answers: checklist.answers.map((a) =>
         a.key === 'jobstart' && a.status === 'ok' && (!a.check || a.check.mark === 'said')
            ? {
                 ...a,
                 check: { mark: 'not_seen', text: `${a.check?.text.split(' · ')[0] ?? `Says ${a.text.toLowerCase()}`}, but ${other}` }
              }
            : a
      )
   };
}

/** The names they go by: the one on their approved ID check, and the ones on the profile. */
export const ownNamesOf = (d: ScorecardLoads['dossier']): Array<string | null> => [idNameOf(d), str(d?.user?.display_name)];

/**
 * The name they use here against the one on their approved ID, when the two share no word. Everywhere else the display name counts as
 * their own name, so this is the one place that says it. A line to read, never a finding: a nickname is normal. "mariasantos" shares
 * a word with Maria. Pure.
 */
export function displayNameNote(d: ScorecardLoads['dossier'] | undefined): string | null {
   const id = idNameOf(d ?? null);
   const shown = str(d?.user?.display_name);
   if (!id || !shown) return null;
   const words = (name: string) => nameWords(name).map((w) => w.letters);
   const [a, b] = [words(shown), words(id)];
   if (!b.length || a.some((x) => b.some((y) => x === y || (x.length >= 4 && y.includes(x)) || (y.length >= 4 && x.includes(y))))) return null;
   return `The name they use here is “${shown}”. Their ID says ${id}. No word is the same.`;
}

/**
 * The dossier with `from_self` on its pay landing when that pay came in under their own name, as the server does for the
 * team's post (_shared/notAddingUpLoad.ts withSender): every line that words the landing then words the sender the same. Pure.
 */
export function withSender<D extends ScorecardLoads['dossier']>(d: D, docs: DoubtInput['docs'] | undefined): D {
   const papers = obj(d?.user?.screening_papers);
   if (!d || !docs?.length || !landedFromSelf({ docs, idName: idNameOf(d), landing: papers.landing })) return d;
   return { ...d, user: { ...d.user, screening_papers: { ...papers, landing: { ...obj(papers.landing), from_self: true } } } };
}

export function doubtInput(loaded: ScorecardLoads, video: DoubtInput['video'], notes: readonly TeamPaperNote[], now: number): DoubtInput {
   const { dossier: d, evidence, docs, aiRead } = loaded;
   const added = d?.prescreens?.find((p) => p.payslip_month);
   return {
      now,
      market: str(d?.user?.market),
      idName: idNameOf(d),
      evidence: evidence?.rows ?? null,
      docs:
         docs?.map((x) => ({
            doc_type: x.doc_type,
            created_at: x.created_at,
            decision: x.decision,
            files: x.files,
            extracted: x.extracted,
            questions: x.questions,
            answers: x.answers,
            // The loans the paper's own check found on a payslip (_shared/notAddingUp.ts slipsOf).
            doc_checks: x.doc_checks
         })) ?? null,
      scans: evidence?.scans ?? null,
      ...moneyNow(d?.user),
      monthlyIncome: d?.user?.monthly_income,
      payAnswers: d?.user?.pay_answers,
      payRoute: d?.user?.pay_route,
      // An older server sends no papers at all: not known, which is not the same as no landing.
      landing: d?.user && 'screening_papers' in d.user ? (obj(d.user.screening_papers).landing ?? undefined) : null,
      payslipMonth: d ? (added ? { at: added.created_at, month: added.payslip_month } : undefined) : null,
      calls: d ? [...(d.call_screenings ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at)) : null,
      jobQuote: aiRead ? { quote: aiRead.job_time_quote, from: aiRead.job_time_from } : null,
      prescreenAt:
         d?.prescreens
            ?.map((p) => p.created_at)
            .sort()
            .at(-1) ?? null,
      video,
      // The bill on file can be the electric bill or the one the loan is for: the newest words about either.
      billNote:
         notes.filter((n) => n.paper === 'papers_bill' || n.paper === 'papers_electric').sort((a, b) => b.at.localeCompare(a.at))[0]
            ?.note ?? null,
      bets: betsSeen({
         links: evidence?.proofRequests ?? null,
         statements: evidence?.statements ?? null,
         papers: docs,
         receipts: evidence?.receiptBets
      })
   };
}
