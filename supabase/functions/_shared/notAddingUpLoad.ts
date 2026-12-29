// The "What doesn't add up" lines for the team's post about a loan request: the same comparison as the box on the profile
// (notAddingUp.ts), read here with the service role. Kept apart so the page never pulls in a server import.
import { betsSeen } from './betFind.ts';
import { type DoubtInput, doubtPostLines, type Doubts, landedFromSelf, notAddingUp, othersPaper } from './notAddingUp.ts';
import { payLandedOf } from './payLanded.ts';
import { whosePaperAnswer } from './whosePaper.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** A read that failed is null ("not loaded"), never an empty list. */
const rows = async (what: string, q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Json[] | null> => {
   try {
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      return (Array.isArray(data) ? data : data ? [data] : []) as Json[];
   } catch (err) {
      console.error('not adding up:', what, err instanceof Error ? err.message : err);
      return null;
   }
};

/** The name on their approved ID check, and their newest papers. */
export const idNameRows = (svc: Svc, userId: string) =>
   rows(
      'id name',
      svc
         .from('kyc_identities')
         .select('full_name')
         .eq('user_id', userId)
         .eq('session_status', 'Approved')
         .not('full_name', 'is', null)
         .order('session_created_at', { ascending: false })
         .limit(1)
   );
const paperRows = (svc: Svc, userId: string) =>
   rows(
      'papers',
      svc
         .from('income_documents')
         .select('doc_type, created_at, decision, decided_by, flags, files, extracted, questions, answers, doc_checks')
         .eq('user_id', userId)
         .order('created_at', { ascending: false })
         .limit(12)
   );

/**
 * A pay_landings row, with `from_self` when that pay came in under their own name: the same answer as the "What doesn't add
 * up" line, so the risk check and the pay line word the sender the same way. Only a yes is written; on any failure the row
 * comes back as it was ("not checked"). A yes or no, never the name: the risk check's facts go to an AI.
 */
export const withSender = async (svc: Svc, userId: string, landing: unknown): Promise<unknown> => {
   if (!payLandedOf(landing)) return landing;
   try {
      const [kyc, docs] = await Promise.all([idNameRows(svc, userId), paperRows(svc, userId)]);
      const self = landedFromSelf({ docs: docs as DoubtInput['docs'], idName: str(kyc?.[0]?.full_name), landing });
      return self ? { ...obj(landing), from_self: true } : landing;
   } catch (err) {
      console.error('landing sender:', err instanceof Error ? err.message : err);
      return landing;
   }
};

/** The grader's own words for "the name on this paper is not the name on their ID" (incomeDocs.ts). */
const NAME_FLAGS = ['name_mismatch', 'name_mismatch_after_id'];
const flagged = (d: Json) =>
   d.team_decision !== 'approved' && Array.isArray(d.flags) && d.flags.some((x) => NAME_FLAGS.includes(String(x)));
/** withOthersPapers' own part: a paper is found again by its day and kind, and one not found again keeps its flag. Pure. */
export const markOthersPapers = (facts: Json, idName: string | null, docs: DoubtInput['docs']): Json => {
   const key = (at: unknown, type: unknown) => `${String(at).slice(0, 10)}|${type}`;
   const seen = new Map<string, boolean>();
   const asked = new Map<string, 'asked' | 'answered'>();
   for (const d of idName ? (docs ?? []) : []) {
      const k = key(d.created_at, d.doc_type);
      const others = othersPaper(d, idName);
      seen.set(k, seen.get(k) === true || others);
      const { asked: open, said } = others ? whosePaperAnswer(d) : { asked: false, said: null };
      // Two such papers on one day: the one still open says it for both.
      if (open && asked.get(k) !== 'asked') asked.set(k, said ? 'answered' : 'asked');
   }
   return {
      ...facts,
      income_documents: (Array.isArray(facts.income_documents) ? facts.income_documents : []).map((raw) => {
         const d = obj(raw);
         if (!flagged(d) || seen.get(key(d.at, d.type)) === false) return raw;
         const { monthly_php: _monthly, net_pay: _net, ...rest } = d;
         const how = asked.get(key(d.at, d.type));
         return { ...rest, other_name: true, ...(how ? { other_name_asked: how } : {}) };
      })
   };
};
/**
 * The risk check's facts with `other_name` on each paper in somebody else's name, and the pay on it taken out: it is not
 * their pay, for the rules or for the AI that reads the facts. The paper was flagged when it was graded; the name rule
 * every screen uses has the last word (it knows a form's label from a name).
 * A yes or no (and whether the app asked them, never their words), never the name. One the team approved counts as theirs.
 */
export const withOthersPapers = async (svc: Svc, userId: string, facts: Json): Promise<Json> => {
   const list = Array.isArray(facts.income_documents) ? facts.income_documents.map(obj) : [];
   if (!list.some(flagged)) return facts;
   const [kyc, docs] = await Promise.all([idNameRows(svc, userId), paperRows(svc, userId)]);
   const idName = str(kyc?.[0]?.full_name);
   return markOthersPapers(facts, idName, docs as DoubtInput['docs']);
};

export async function loadDoubtInput(svc: Svc, userId: string, now = Date.now()): Promise<DoubtInput> {
   const [kyc, evidence, docs, scans, form, pre, user, calls, ai, sets, notes, landings, links, statements, receipts] = await Promise.all([
      idNameRows(svc, userId),
      rows(
         'evidence',
         svc.from('borrower_evidence').select('key, value').eq('user_id', userId).in('key', ['bills:bill', 'bills:loan_bill']).limit(2)
      ),
      paperRows(svc, userId),
      rows(
         'reads',
         svc
            .from('document_scans')
            .select('doc_type, created_at, origin, paths, facts')
            .eq('user_id', userId)
            // Payslips, and any history with payments that carry no name (unnamedPays.ts, webPays.ts).
            .or('doc_type.eq.payslip,facts->unnamed_pays.not.is.null,facts->web_pays.not.is.null')
            .order('created_at', { ascending: false })
            .limit(20)
      ),
      rows(
         'loan form',
         svc.from('loan_checkins').select('answers, created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(1)
      ),
      rows(
         'sign-up',
         svc
            .from('pre_screenings')
            .select('intake, created_at, payslip_month')
            .eq('user_id', userId)
            .order('created_at', { ascending: false })
            .limit(5)
      ),
      rows('your pay', svc.from('users').select('pay_answers, pay_route, market, monthly_income').eq('id', userId).limit(1)),
      rows(
         'calls',
         svc
            .from('call_screenings')
            .select('call_starts_at, created_at, answers, notes')
            .eq('user_id', userId)
            .order('created_at', { ascending: false })
            .limit(3)
      ),
      rows('job quote', svc.from('borrower_ai_reads').select('job_time_quote, job_time_from').eq('user_id', userId).limit(1)),
      rows(
         'video',
         svc.from('video_question_sets').select('id, decision').eq('user_id', userId).order('created_at', { ascending: false }).limit(1)
      ),
      rows(
         'bill note',
         svc
            .from('paper_notes')
            .select('note, updated_at')
            .eq('user_id', userId)
            .in('paper', ['papers_bill', 'papers_electric'])
            .order('updated_at', { ascending: false })
            .limit(1)
      ),
      rows('pay landing', svc.from('pay_landings').select('status, payslip_net, currency, landed_on, landed_in').eq('user_id', userId).limit(1)),
      rows(
         'proof links',
         svc
            .from('proof_requests')
            .select('bet_find, items, files, review, reviewed_by, reviewed_at')
            .eq('user_id', userId)
            .not('bet_find', 'is', null)
            .order('created_at', { ascending: false })
            .limit(5)
      ),
      rows(
         'money histories',
         svc
            .from('borrower_statements')
            .select('bet_names, bet_total_php, page_capped, files, holder_match, status')
            .eq('user_id', userId)
            .order('created_at', { ascending: false })
            .limit(5)
      ),
      // Betting on photos from Messenger that were not proof (receiptBets.ts).
      rows('messenger photos', svc.from('receipt_bets').select('bet_find').eq('user_id', userId).order('created_at', { ascending: false }).limit(5))
   ]);
   const set = sets?.[0];
   const answers = set
      ? await rows('video answers', svc.from('video_answers').select('n, kind, paper, path, read').eq('set_id', set.id).order('n'))
      : [];
   const signUp = pre?.[0];
   const added = pre?.find((p) => p.payslip_month);
   return {
      now,
      market: str(user?.[0]?.market),
      idName: str(kyc?.[0]?.full_name),
      evidence: evidence as DoubtInput['evidence'],
      docs: docs as DoubtInput['docs'],
      scans: scans as DoubtInput['scans'],
      loanForm: form === null ? null : form[0] ? { at: str(form[0].created_at), answers: form[0].answers } : undefined,
      signUp:
         pre === null
            ? null
            : signUp && Object.keys(obj(signUp.intake)).length
              ? { at: str(signUp.created_at), answers: signUp.intake }
              : undefined,
      monthlyIncome: user?.[0]?.monthly_income,
      payAnswers: user?.[0]?.pay_answers,
      payRoute: user?.[0]?.pay_route,
      landing: landings === null ? null : landings[0],
      payslipMonth: pre === null ? null : added ? { at: str(added.created_at), month: added.payslip_month } : undefined,
      calls: calls as DoubtInput['calls'],
      jobQuote: ai?.[0] ? { quote: str(ai[0].job_time_quote), from: str(ai[0].job_time_from) } : null,
      prescreenAt: str(signUp?.created_at),
      video:
         sets === null || answers === null
            ? null
            : set
              ? { decision: str(set.decision), answers: answers as unknown as NonNullable<DoubtInput['video']>['answers'] }
              : undefined,
      billNote: str(notes?.[0]?.note),
      bets: betsSeen({ links, statements, papers: docs, receipts })
   };
}

/** The lines for the post; none when nothing was found or on any failure: the request's post must always go out. */
export const loadDoubts = async (svc: Svc, userId: string | null | undefined): Promise<Doubts | null> => {
   if (!userId) return null;
   try {
      return notAddingUp(await loadDoubtInput(svc, userId));
   } catch (err) {
      console.error('not adding up: no lines', err instanceof Error ? err.message : err);
      return null;
   }
};
export const loadDoubtLines = async (svc: Svc, userId: string | null | undefined): Promise<string[]> => {
   const doubts = await loadDoubts(svc, userId);
   return doubts ? doubtPostLines(doubts) : [];
};
