import type { LocaleCode } from '@/i18n/translations';
import type { DealLang } from '@/lib/firstLoanDeal';
import { fixedRepayment } from '@/lib/loanPricing';
import { OLD_LOAN_CONTRACT_SAMPLE } from '@/lib/oldLoanContractSample';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// The old loan plan (20261224100000_old_loan_plan.sql): some borrowers never kept their loan money. Moodeng closes the
// old loan and each new loan pays back $1 more until the old one is paid. Only people the team added have a plan.
// They start at the beginning: $15, or their own limit when it is lower (20261224180000_old_loan_start_at_15.sql).
// They sign a contract for it: with their yes, or before the next request (20261225130000_old_loan_contract.sql).

export type OldLoanPlan = {
   /** offered = waiting for their yes. done = the old loan is paid off. */
   status: 'offered' | 'active' | 'done';
   owed: number;
   paid: number;
   left: number;
   perLoan: number;
   /** What the next request (or the one being edited) pays back on top. 0 = nothing. */
   extra: number;
   /** Their limit now, and what they can borrow (before their yes: right after it). null = the server didn't say. */
   limit: number | null;
   borrow: number | null;
   /** The contract they still have to read and sign, in the server's words. null = nothing to sign. */
   contract: Record<DealLang, string> | null;
};

const amount = (value: unknown): number | null => {
   const n = typeof value === 'number' || typeof value === 'string' ? Number(value) : Number.NaN;
   return Number.isFinite(n) && n >= 0 ? n : null;
};

const contractOf = (raw: unknown): OldLoanPlan['contract'] => {
   const { en, fil } = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
   if (typeof en !== 'string' || !en.trim()) return null;
   return { en, fil: typeof fil === 'string' && fil.trim() ? fil : en };
};

/** public.my_old_loan_plan()'s answer. Anything unexpected = null: no card, and the server still checks the total. */
export const parseOldLoanPlan = (raw: unknown): OldLoanPlan | null => {
   if (!raw || typeof raw !== 'object') return null;
   const r = raw as Record<string, unknown>;
   if (r.status !== 'offered' && r.status !== 'active' && r.status !== 'done') return null;
   const [owed, paid, left, perLoan, extra] = [r.owed, r.paid, r.left, r.per_loan, r.extra].map(amount);
   if (owed === null || paid === null || left === null || perLoan === null || extra === null) return null;
   return {
      status: r.status,
      owed,
      paid,
      left,
      perLoan,
      extra,
      limit: amount(r.limit),
      borrow: amount(r.borrow),
      contract: contractOf(r.contract)
   };
};

export const OLD_LOAN_PLAN_KEY = ['my-old-loan-plan'];

/** `loanId`: the request being edited, so its own extra is not counted as used. */
export async function fetchOldLoanPlan(loanId?: string | null): Promise<OldLoanPlan | null> {
   const { data, error } = await getSupabaseBrowserClient().rpc('my_old_loan_plan' as never, { p_loan: loanId ?? null } as never);
   return error ? null : parseOldLoanPlan(data);
}

/** Their yes. Closes the old loan; throws the server's words when it could not. */
export async function acceptOldLoanPlan(): Promise<OldLoanPlan | null> {
   const { data, error } = await getSupabaseBrowserClient().rpc('accept_old_loan_plan' as never);
   if (error) throw new Error((error as { message: string }).message);
   return parseOldLoanPlan(data);
}

export type SignResult = { ok: true; plan: OldLoanPlan | null } | { ok: false; problem: 'name' | 'other' };
/** Their full name under the contract. For somebody who has not started yet this is their yes: it closes the old loan. */
export async function signOldLoanContract(name: string, lang: DealLang): Promise<SignResult> {
   const { data, error } = await getSupabaseBrowserClient().rpc('sign_old_loan_contract' as never, { p_name: name, p_lang: lang } as never);
   const answer = (data ?? {}) as { ok?: unknown; reason?: unknown; plan?: unknown };
   if (!error && answer.ok === true) return { ok: true, plan: parseOldLoanPlan(answer.plan) };
   return { ok: false, problem: !error && answer.reason === 'name' ? 'name' : 'other' };
}

/** The fixed total plus the extra for the old loan. Never on a 2-part loan (same rule as enforce_new_loan_terms). */
export const withOldLoanExtra = (total: number | null, extra: number, split: boolean): number | null =>
   total === null || split || !(extra > 0) ? total : Math.round((total + extra) * 100) / 100;

const usd = (n: number) => `$${n.toFixed(2).replace(/\.00$/, '')}`;
/** "Borrow $15, pay back $17.50", with what this person can borrow. $60: a bigger loan can be in 2 parts, without the extra. */
const exampleOf = (copy: Copy, plan: OldLoanPlan): string | null => {
   const borrow = Math.min(plan.borrow ?? 0, 60);
   const extra = plan.status === 'offered' ? Math.min(plan.perLoan, plan.left) : plan.extra;
   const back = borrow > 0 ? withOldLoanExtra(fixedRepayment(borrow), extra, false) : null;
   return back !== null && extra > 0 ? copy.example(usd(borrow), usd(back)) : null;
};

type Copy = {
   title: string;
   body: (owed: string, step: string) => string;
   example: (borrow: string, back: string) => string;
   restart: (limit: string) => string;
   yes: string;
   busy: string;
   failed: string;
   left: (left: string) => string;
   each: (step: string) => string;
   closed: string;
   why: (extra: string) => string;
   split: (loan: string, extra: string) => string;
   signTitle: string;
   signWhy: string;
   sign: string;
};

// FIL, ID, TH, VI: NEEDS A NATIVE SPEAKER CHECK.
const COPY: Record<LocaleCode, Copy> = {
   en: {
      title: "Let's close your old loan",
      body: (owed, step) => `You don't pay the ${owed} now. Each new loan pays back ${step} more, until the ${owed} is paid.`,
      example: (borrow, back) => `Borrow ${borrow}, pay back ${back}`,
      restart: (limit) => `Your limit starts again at ${limit}.`,
      yes: 'OK, close it',
      busy: 'Closing...',
      failed: 'That did not work. Try again.',
      left: (left) => `Old loan: ${left} left`,
      each: (step) => `${step} of it is paid with each new loan.`,
      closed: 'Your old loan is closed',
      why: (extra) => `The extra ${extra} pays your old loan.`,
      split: (loan, extra) => `${loan} for this loan + ${extra} for your old loan`,
      signTitle: 'Sign your agreement',
      signWhy: 'Your old loan is closed. Read and sign this before your next loan.',
      sign: 'Read and sign'
   },
   fil: {
      title: 'Isara na natin ang old loan mo',
      body: (owed, step) =>
         `Hindi mo muna babayaran ang ${owed}. May dagdag na ${step} sa bayad ng bawat bagong loan, hanggang mabayaran ang ${owed}.`,
      example: (borrow, back) => `Humiram ng ${borrow}, magbayad ng ${back}`,
      restart: (limit) => `Magsisimula ulit sa ${limit} ang limit mo.`,
      yes: 'OK, isara na',
      busy: 'Isinasara...',
      failed: 'Hindi gumana. Subukan ulit.',
      left: (left) => `Old loan: ${left} na lang`,
      each: (step) => `${step} ang nababayaran sa bawat bagong loan.`,
      closed: 'Sarado na ang old loan mo',
      why: (extra) => `Para sa old loan mo ang dagdag na ${extra}.`,
      split: (loan, extra) => `${loan} para sa loan na ito + ${extra} para sa old loan mo`,
      signTitle: 'Pirmahan ang kasunduan mo',
      signWhy: 'Sarado na ang old loan mo. Basahin at pirmahan ito bago ang susunod mong loan.',
      sign: 'Basahin at pirmahan'
   },
   id: {
      title: 'Ayo tutup pinjaman lamamu',
      body: (owed, step) =>
         `Kamu tidak perlu membayar ${owed} sekarang. Di setiap pinjaman baru, kamu bayar tambahan ${step}, sampai ${owed} lunas.`,
      example: (borrow, back) => `Pinjam ${borrow}, bayar ${back}`,
      restart: (limit) => `Limitmu mulai lagi dari ${limit}.`,
      yes: 'OK, tutup',
      busy: 'Menutup...',
      failed: 'Tidak berhasil. Coba lagi.',
      left: (left) => `Pinjaman lama: sisa ${left}`,
      each: (step) => `${step} dibayar lewat setiap pinjaman baru.`,
      closed: 'Pinjaman lamamu sudah ditutup',
      why: (extra) => `Tambahan ${extra} untuk membayar pinjaman lamamu.`,
      split: (loan, extra) => `${loan} untuk pinjaman ini + ${extra} untuk pinjaman lamamu`,
      signTitle: 'Tanda tangani perjanjianmu',
      signWhy: 'Pinjaman lamamu sudah ditutup. Baca dan tanda tangani ini sebelum pinjaman berikutnya.',
      sign: 'Baca dan tanda tangani'
   },
   th: {
      title: 'ปิดเงินกู้เก่าของคุณกันเถอะ',
      body: (owed, step) => `คุณยังไม่ต้องจ่าย ${owed} ตอนนี้ เงินกู้ใหม่แต่ละครั้งชำระคืนเพิ่ม ${step} จนครบ ${owed}`,
      example: (borrow, back) => `กู้ ${borrow} ชำระคืน ${back}`,
      restart: (limit) => `วงเงินของคุณเริ่มใหม่ที่ ${limit}`,
      yes: 'ตกลง ปิดเลย',
      busy: 'กำลังปิด...',
      failed: 'ไม่สำเร็จ ลองอีกครั้ง',
      left: (left) => `เงินกู้เก่า: เหลือ ${left}`,
      each: (step) => `จ่าย ${step} พร้อมเงินกู้ใหม่แต่ละครั้ง`,
      closed: 'ปิดเงินกู้เก่าของคุณแล้ว',
      why: (extra) => `ส่วนที่เพิ่ม ${extra} ใช้จ่ายเงินกู้เก่า`,
      split: (loan, extra) => `${loan} สำหรับเงินกู้นี้ + ${extra} สำหรับเงินกู้เก่า`,
      signTitle: 'ลงชื่อในข้อตกลงของคุณ',
      signWhy: 'ปิดเงินกู้เก่าของคุณแล้ว อ่านและลงชื่อก่อนกู้ครั้งต่อไป',
      sign: 'อ่านและลงชื่อ'
   },
   vi: {
      title: 'Hãy đóng khoản vay cũ của bạn',
      body: (owed, step) => `Bạn chưa phải trả ${owed} bây giờ. Mỗi khoản vay mới trả thêm ${step}, cho đến khi đủ ${owed}.`,
      example: (borrow, back) => `Vay ${borrow}, trả ${back}`,
      restart: (limit) => `Hạn mức của bạn bắt đầu lại từ ${limit}.`,
      yes: 'OK, đóng lại',
      busy: 'Đang đóng...',
      failed: 'Chưa được. Hãy thử lại.',
      left: (left) => `Khoản vay cũ: còn ${left}`,
      each: (step) => `Mỗi khoản vay mới trả bớt ${step}.`,
      closed: 'Khoản vay cũ của bạn đã đóng',
      why: (extra) => `${extra} trả thêm là cho khoản vay cũ.`,
      split: (loan, extra) => `${loan} cho khoản vay này + ${extra} cho khoản vay cũ`,
      signTitle: 'Ký thỏa thuận của bạn',
      signWhy: 'Khoản vay cũ của bạn đã đóng. Hãy đọc và ký trước khoản vay tiếp theo.',
      sign: 'Đọc và ký'
   }
};

/** Every line of the cards, with the numbers in. */
export const oldLoanWords = (locale: LocaleCode, plan: OldLoanPlan) => {
   const copy = COPY[locale] ?? COPY.en;
   const step = usd(plan.perLoan);
   return {
      title: copy.title,
      body: copy.body(usd(plan.owed), step),
      example: exampleOf(copy, plan),
      /** Only when saying yes lowers their limit: they read it before they tap. */
      restart: plan.limit !== null && plan.borrow !== null && plan.limit > plan.borrow ? copy.restart(usd(plan.borrow)) : null,
      yes: copy.yes,
      busy: copy.busy,
      failed: copy.failed,
      left: copy.left(usd(plan.left)),
      each: copy.each(step),
      closed: copy.closed,
      why: copy.why(usd(plan.extra)),
      signTitle: copy.signTitle,
      signWhy: copy.signWhy,
      sign: copy.sign
   };
};

/** "$16.50 for this loan + $1 for your old loan", under the total in the loan form. */
export const oldLoanSplitLine = (locale: LocaleCode, total: number, extra: number): string =>
   (COPY[locale] ?? COPY.en).split(usd(total - extra), usd(extra));

/** Sample cards on /dashboard-v2-preview?oldloan=offered|high|active|sign (high = their limit is above the start, sign = started, not signed). */
export const oldLoanSample = (kind: string | null): OldLoanPlan => {
   const contract = OLD_LOAN_CONTRACT_SAMPLE;
   if (kind === 'sign') return { status: 'active', owed: 16.5, paid: 0, left: 16.5, perLoan: 1, extra: 1, limit: 15, borrow: 15, contract };
   return kind === 'active'
      ? { status: 'active', owed: 16.5, paid: 4, left: 12.5, perLoan: 1, extra: 1, limit: 15, borrow: 15, contract: null }
      : {
           status: 'offered',
           owed: 16.5,
           paid: 0,
           left: 16.5,
           perLoan: 1,
           extra: 0,
           limit: kind === 'high' ? 25 : 15,
           borrow: 15,
           contract
        };
};
