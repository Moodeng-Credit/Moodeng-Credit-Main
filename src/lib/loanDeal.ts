import type { LocaleCode } from '@/i18n/translations';
import type { DealLang } from '@/lib/firstLoanDeal';
import { LOAN_DEAL_CONTRACT_SAMPLE } from '@/lib/loanDealSample';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// A small extra one borrower agreed to pay back on their next loan (20261225235000_loan_deal.sql). Not an old loan: that
// is src/lib/oldLoanPlan.ts. They sign the agreement before the loan form opens. Nearly everyone has no deal: null.

export type LoanDeal = {
   /** Added to what the next request (or the one being edited) pays back. */
   extra: number;
   /** The agreement still to read and sign, in the server's words. null = signed. */
   contract: Record<DealLang, string> | null;
};

/** public.my_loan_deal()'s answer. Anything unexpected = null: the server still checks the total and the signature. */
export const parseLoanDeal = (raw: unknown): LoanDeal | null => {
   const r = (raw && typeof raw === 'object' ? raw : {}) as { extra?: unknown; contract?: { en?: unknown; fil?: unknown } | null };
   const extra = Number(r.extra);
   if (!(extra > 0)) return null;
   const { en, fil } = r.contract ?? {};
   if (typeof en !== 'string' || !en.trim()) return { extra, contract: null };
   return { extra, contract: { en, fil: typeof fil === 'string' && fil.trim() ? fil : en } };
};

export const LOAN_DEAL_KEY = ['my-loan-deal'];

/** `loanId`: the request being edited, so its own extra is not counted as used. */
export async function fetchLoanDeal(loanId?: string | null): Promise<LoanDeal | null> {
   const { data, error } = await getSupabaseBrowserClient().rpc('my_loan_deal' as never, { p_loan: loanId ?? null } as never);
   return error ? null : parseLoanDeal(data);
}

export type SignLoanDealResult = { ok: true; deal: LoanDeal | null } | { ok: false; problem: 'name' | 'other' };
export async function signLoanDeal(name: string, lang: DealLang): Promise<SignLoanDealResult> {
   const { data, error } = await getSupabaseBrowserClient().rpc('sign_loan_deal' as never, { p_name: name, p_lang: lang } as never);
   const answer = (data ?? {}) as { ok?: unknown; reason?: unknown; deal?: unknown };
   if (!error && answer.ok === true) return { ok: true, deal: parseLoanDeal(answer.deal) };
   return { ok: false, problem: !error && answer.reason === 'name' ? 'name' : 'other' };
}

const usd = (n: number) => `$${n.toFixed(2).replace(/\.00$/, '')}`;

type Copy = { title: string; why: string; sign: string; split: (loan: string, extra: string) => string };

// FIL, ID, TH, VI: NEEDS A NATIVE SPEAKER CHECK.
const COPY: Record<LocaleCode, Copy> = {
   en: {
      title: 'Sign your agreement',
      why: 'Read and sign this before your next loan.',
      sign: 'Read and sign',
      split: (loan, extra) => `${loan} for this loan + the ${extra} you agreed to`
   },
   fil: {
      title: 'Pirmahan ang kasunduan mo',
      why: 'Basahin at pirmahan ito bago ang susunod mong loan.',
      sign: 'Basahin at pirmahan',
      split: (loan, extra) => `${loan} para sa loan na ito + ang ${extra} na napagkasunduan`
   },
   id: {
      title: 'Tanda tangani perjanjianmu',
      why: 'Baca dan tanda tangani ini sebelum pinjaman berikutnya.',
      sign: 'Baca dan tanda tangani',
      split: (loan, extra) => `${loan} untuk pinjaman ini + ${extra} yang kamu setujui`
   },
   th: {
      title: 'ลงชื่อในข้อตกลงของคุณ',
      why: 'อ่านและลงชื่อก่อนกู้ครั้งต่อไป',
      sign: 'อ่านและลงชื่อ',
      split: (loan, extra) => `${loan} สำหรับเงินกู้นี้ + ${extra} ที่คุณตกลงไว้`
   },
   vi: {
      title: 'Ký thỏa thuận của bạn',
      why: 'Hãy đọc và ký trước khoản vay tiếp theo.',
      sign: 'Đọc và ký',
      split: (loan, extra) => `${loan} cho khoản vay này + ${extra} bạn đã đồng ý`
   }
};

export const loanDealWords = (locale: LocaleCode): Omit<Copy, 'split'> => COPY[locale] ?? COPY.en;

/** "$16.50 for this loan + the $1 you agreed to", under the total in the loan forms. */
export const loanDealSplitLine = (locale: LocaleCode, total: number, extra: number): string =>
   (COPY[locale] ?? COPY.en).split(usd(total - extra), usd(extra));

/** Preview: /loan-request-preview?deal (signed) and ?deal=sign. */
export const loanDealSample = (kind: string | null): LoanDeal => ({
   extra: 1,
   contract: kind === 'sign' ? LOAN_DEAL_CONTRACT_SAMPLE : null
});
