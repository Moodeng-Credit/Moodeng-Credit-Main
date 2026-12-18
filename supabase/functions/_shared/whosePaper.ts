// "Whose paper is this?": asked in the app when a proof of income has somebody else's name on it (George, 2026-12-18:
// "can we just ask them why within the app?"). Until then a different name made the read red, and a red read asked nothing
// of its own, so the borrower got the standard payslip questions and only the team was told to ask.
// The rule for whose name it is lives in notAddingUp.ts (otherNameOn). No imports: the admin page reads this file too.

type Json = Record<string, unknown>;
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []) as Json[];

/** One of the fixed questions, like p1 to p5: every screen that shows questions shows it, and the loan form waits for it. */
export const WHOSE_PAPER_ID = 'n1';

const cut = (s: string) => (s.length > 60 ? `${s.slice(0, 59).trimEnd()}…` : s);

/**
 * The question, with the name exactly as printed. It accuses nobody: a name from before marriage, or a wife's bank
 * account, is a normal answer. Pure.
 */
export const whosePaperQuestion = (holder: string, country: 'Philippines' | 'Indonesia') => {
   const name = cut(holder.trim());
   return {
      id: WHOSE_PAPER_ID,
      team: `The paper is in the name of ${name}. Whose is it, and why did they send it?`,
      en: `This paper has the name ${name}, not the name on your ID. Whose name is it, and why did you send this paper?`,
      local:
         country === 'Indonesia'
            ? `Di dokumen ini tertulis nama ${name}, bukan nama di KTP-mu. Itu nama siapa, dan kenapa kamu mengirim dokumen ini?`
            : `${name} ang pangalan sa papel na ito, hindi ang pangalan sa ID mo. Kaninong pangalan ito, at bakit mo ito sinend?`,
      kind: 'text' as const
   };
};

/** A business permit is in the name of the business: nothing on it says it is theirs. Pure. */
export const whoseBusinessQuestion = (business: string, country: 'Philippines' | 'Indonesia') => {
   const name = cut(business.trim());
   return {
      id: WHOSE_PAPER_ID,
      team: `The permit is in the name of ${name}. Is the business theirs?`,
      en: `This permit has the name ${name}. Is it your business, or whose is it?`,
      local:
         country === 'Indonesia'
            ? `Izin ini atas nama ${name}. Ini usaha kamu, atau usaha siapa?`
            : `${name} ang pangalan sa permit na ito. Sa iyo ba ang negosyo, o kanino ito?`,
      kind: 'text' as const
   };
};

/** What came of it: not asked, asked and still open, or their own words. Pure. */
export const whosePaperAnswer = (doc: { questions?: unknown; answers?: unknown } | null | undefined): { asked: boolean; said: string | null } => {
   const said = list(doc?.answers).find((a) => a.id === WHOSE_PAPER_ID)?.a;
   return {
      asked: list(doc?.questions).some((q) => q.id === WHOSE_PAPER_ID),
      said: typeof said === 'string' && said.trim() ? said.trim() : null
   };
};

/**
 * The same question put on a paper that was read before it existed, or before their ID was checked. Null = leave it: asked
 * already, or the team decided (that closes the questions). The answers then go through one more read, so the team gets
 * them. Pure.
 */
export const withWhosePaper = <Q extends { id: string }>(
   doc: { questions?: Q[] | null; answers?: unknown; decision?: string | null; verdict?: string | null; status?: string | null },
   question: Q
): { questions: Q[]; answers_reviewed_at: null } | null =>
   doc.decision || doc.verdict === 'resend' || (doc.status != null && doc.status !== 'done') || whosePaperAnswer(doc).asked
      ? null
      : { questions: [question, ...(doc.questions ?? [])], answers_reviewed_at: null };
