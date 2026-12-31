// The team's Discord post for a proof of income: one post per paper, when it has been read (until 2026-12-16 there were
// two, the second with up to 3,900 characters of AI opinion, score sums and "[T22, T56]" row numbers). What the paper
// says, in its own currency and for its own dates; what the checks in code found; what is missing; what we asked them.
// The AI's opinion is one word in the footer. Everything else is behind "Open and decide". Telegram's income cards are
// not changed by this. Pure, words only: nothing here decides or saves anything.
import { docName } from './preScreenCard.ts';
import { dateRange, money, short, type TeamCard } from './teamCard.ts';

type Flag = { code: string; severity: string; detail: string };
type Patch = {
   doc_type?: string | null;
   extracted?: {
      holder_name?: string | null;
      institution?: string | null;
      currency?: string | null;
      period_start?: string | null;
      period_end?: string | null;
      payslip?: { employer?: string | null } | null;
   } | null;
   metrics?: {
      total_in?: number;
      total_out?: number;
      net_pay?: number | null;
      gross_pay?: number | null;
      one_time_pay?: number | null;
      pay?: { amount: number; description: string } | null;
   } | null;
   flags?: Flag[] | null;
   questions?: Array<{ en: string }> | null;
   score?: number | null;
   verdict?: string | null;
   decision?: string | null;
   decided_by?: string | null;
   error?: string | null;
   ai_note?: string | null;
};
export type IncomePostInput = {
   who: string;
   url: string;
   /** "@user · ID name: …" and "Asking $40 → repay $44", as the Telegram post says them. */
   account?: string | null;
   loan?: string | null;
   patch: Patch;
   /** Waits for the team's approve / reject. */
   waiting: boolean;
   /** Turned down for gambling by the automatic rule. */
   gamblingClosed?: boolean;
   /** Closed because the paper says itself it is not real (samplePaperReject.ts). */
   sampleClosed?: boolean;
   /** A rejected or blocked borrower: they are not messaged. */
   blocked?: boolean;
   /** Why they were asked to send it again, in the words they got. */
   resendText?: string | null;
   missing?: string[];
   onFile?: string | null;
   buttons: TeamCard['buttons'];
};

const MAX_CHECKS = 5;
/** Flags an AI's eye or opinion made, not a check in code. */
const AI_FLAGS = new Set(['visual_anomaly', 'story_mismatch']);
/** Notes worth a line although they are not a warning. */
export const SAID_INFO = new Set(['one_big_deposit', 'several_accounts', 'payslip_half_month', 'other_account_not_sent', 'earnings_part_month', 'spending_account_not_sent']);
const PLAIN: Record<string, string> = {
   running_balance: 'The balance printed on the paper doesn’t add up on some lines',
   no_regular_income: 'No deposit that looks like regular pay',
   read_unreliable: 'The photos could not be read properly, so don’t trust the totals. Open the files, or ask for the PDF.',
   payslip_half_month: 'Only half a month of pay'
};

/** "2026-03-01 to 2026-05-31" → "Mar 1 to May 31". Pure. */
const plainDates = (text: string) =>
   text.replace(/\b(20\d\d-\d\d-\d\d) to (20\d\d-\d\d-\d\d)\b/g, (all, from, to) => dateRange(from, to) ?? all);

/** A check's sentence without row numbers, long decimals or computer dates. Pure. */
export const plainDetail = (f: Flag): string => {
   if (PLAIN[f.code]) return PLAIN[f.code];
   return short(
      f.detail
         .replace(/\s*[[(]\s*T\d+(?:\s*[,–-]\s*T\d+)*\s*…?\s*[\])]/g, '')
         .replace(/\s+(?:at|on)\s+T\d+(?:,\s*T\d+)*….?/g, '')
         .replace(/\b\d{4,}\.\d+\b/g, (n) => Math.round(Number(n)).toLocaleString('en-US'))
         .replace(/\b(20\d\d-\d\d-\d\d)\b/g, (d) => dateRange(d, d) ?? d)
         .replace(/^[\p{Extended_Pictographic}\u{FE0F}\s]+|[✅\s]+$/gu, '')
         .replace(/\s+—\s+/g, ', '),
      190
   );
};

const LEANING: Array<[RegExp, string]> = [
   [/^LEAN LEND/i, 'leans yes'],
   [/^LEND/i, 'yes'],
   [/^MAYBE/i, 'not sure'],
   [/^LEAN DECLINE/i, 'leans no'],
   [/^DECLINE/i, 'no']
];
export const leaning = (aiNote: string | null | undefined): string | null => LEANING.find(([re]) => re.test(aiNote ?? ''))?.[1] ?? null;

const paperFact = (p: Patch): string | null => {
   const d = p.extracted;
   if (!d || !p.doc_type || p.doc_type === 'other') return null;
   const from = d.payslip?.employer ?? d.institution;
   const when = dateRange(d.period_start, d.period_end);
   const name = docName(p.doc_type);
   return `${name}${from && !name.toLowerCase().startsWith(from.toLowerCase()) ? ` from ${short(from, 50)}` : ''}${when ? `, ${when}` : ''}`;
};

const showsFact = (p: Patch): string | null => {
   const m = p.metrics;
   const c = p.extracted?.currency;
   if (!m) return null;
   if (m.net_pay != null || m.gross_pay != null)
      return [
         m.net_pay != null ? `${money(m.net_pay, c)} take-home` : null,
         m.gross_pay != null ? `${money(m.gross_pay, c)} before deductions` : null,
         m.one_time_pay ? `${money(m.one_time_pay, c)} of 13th-month or bonus pay not counted` : null
      ]
         .filter(Boolean)
         .join(', ');
   if (!m.total_in && !m.total_out) return null;
   return `${money(m.total_in ?? 0, c)} came in, ${money(m.total_out ?? 0, c)} went out${m.pay ? `. Regular pay seen: ${money(m.pay.amount, c)} (“${short(m.pay.description, 50)}”)` : ''}`;
};

export const incomePost = (input: IncomePostInput): TeamCard => {
   const { patch } = input;
   const all = (patch.flags ?? []).filter((f, i, list) => list.findIndex((x) => x.detail === f.detail) === i);
   const code = all.filter((f) => !AI_FLAGS.has(f.code));
   const fraud = all.some((f) => f.severity === 'red' && f.code !== 'gambling' && f.code !== 'ai_label');
   const order = ['red', 'orange', 'info'];
   // Betting, or photos nobody could check for it (incomeDocPhotos.ts), is never the line that falls off the end.
   const betting = (f: Flag) => (f.code.startsWith('gambling') ? 0 : 1);
   const checks = code
      .filter((f) => f.severity === 'red' || f.severity === 'orange' || SAID_INFO.has(f.code))
      .sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity) || betting(a) - betting(b))
      .map(plainDetail);
   const landed = code.find((f) => f.code === 'salary_landed');
   const resend = patch.verdict === 'resend';
   const asked = (patch.questions ?? []).map((q) => q.en);
   const title = input.gamblingClosed
      ? '🚫 Turned down for gambling'
      : input.sampleClosed
        ? code.some((f) => f.code === 'sample_paper' && f.detail.includes('made with ChatGPT'))
           ? '🚫 Turned down: the photo was made with ChatGPT'
           : '🚫 Turned down: the paper itself says it is not real'
      : patch.decision === 'approved'
        ? '✅ Proof approved automatically'
        : resend
          ? fraud
             ? '🚨 Possible fake, asked for a new one'
             : input.blocked
               ? '↩️ Proof can’t be used'
               : '↩️ Asked to send it again'
          : '⚠️ Proof needs your decision';
   const holder = patch.extracted?.holder_name?.trim();
   const facts = [
      { label: 'Account', value: input.account },
      { label: 'Loan', value: input.loan },
      { label: 'Note', value: input.blocked ? 'They are rejected or blocked, so they get no message about this' : null },
      { label: 'Paper', value: paperFact(patch) },
      { label: 'It shows', value: showsFact(patch) },
      { label: 'Pay arrived', value: landed ? plainDetail(landed) : null },
      { label: 'Name on it', value: patch.extracted && patch.metrics ? (holder ? short(holder, 60) : 'none printed') : null },
      { label: 'Problem', value: !resend && patch.error ? short(patch.error, 160) : null },
      { label: 'Why', value: resend ? short(input.resendText, 200) : null },
      { label: 'Still missing', value: (input.missing ?? []).join(', ') || null },
      { label: 'We asked them', value: asked.length ? `${short(asked[0], 160)}${asked.length > 1 ? ` (and ${asked.length - 1} more)` : ''}` : null },
      ...(input.onFile ?? '')
         .split('\n')
         .filter(Boolean)
         .slice(0, 2)
         .map((value) => ({ label: 'Already on file', value: short(plainDates(value), 170) }))
   ].filter((f): f is { label: string; value: string } => Boolean(f.value));
   const lean = leaning(patch.ai_note);
   return {
      title: `${title}: ${input.who}`,
      url: input.url,
      tone: input.gamblingClosed || input.sampleClosed || all.some((f) => f.severity === 'red') ? 'bad' : patch.decision === 'approved' ? 'good' : input.waiting ? 'check' : 'plain',
      facts,
      checks: [...new Set(checks)].slice(0, MAX_CHECKS),
      aiNotes: all.filter((f) => AI_FLAGS.has(f.code)).slice(0, 2).map(plainDetail),
      footer: [patch.score != null ? `Score ${patch.score}/100` : null, lean ? `AI opinion: ${lean}` : null].filter(Boolean).join(' · ') || null,
      buttons: input.buttons
   };
};

/** Their answers to our questions: the question, then what they said. Pure. */
export const answersPost = (input: {
   who: string;
   url: string;
   pairs: Array<{ asked_them: string; answer?: string | null }>;
   aiNote?: string | null;
   approved: boolean;
   checks: string[];
   buttons: TeamCard['buttons'];
}): TeamCard => {
   const lean = leaning(input.aiNote);
   return {
      title: `${input.approved ? '✅ Approved automatically after their answers' : '💬 They answered our questions'}: ${input.who}`,
      url: input.url,
      tone: input.approved ? 'good' : input.checks.length ? 'bad' : 'check',
      facts: input.pairs.slice(0, 6).map((p) => ({ label: short(p.asked_them, 160).replace(/[?:.]+$/, ''), value: short(p.answer, 250) || 'no answer' })),
      checks: input.checks,
      footer: lean ? `AI opinion with these answers: ${lean}` : null,
      buttons: input.buttons
   };
};
