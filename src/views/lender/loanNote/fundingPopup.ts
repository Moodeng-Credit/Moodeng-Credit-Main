import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { type LocaleCode, resolveLocaleCode } from '@/i18n/translations';
import { VISITOR_BORROWER_NAME } from '@/lib/visitor';

/**
 * sessionStorage key holding a loanId that should be funded via the post-login popup.
 *
 * Set when a logged-out lender clicks "Support" on a loan link. Its presence also signals
 * "this person arrived to fund a loan" — used to auto-assign the lender role during
 * onboarding and to open the funding popup (<LenderFundingPrompt />) once they're fully
 * onboarded, so they land on a popup for that borrower instead of the request board.
 */
export const PENDING_FUND_LOAN_KEY = 'pendingFundLoanId';

/** The loanId a link-arriving lender intends to fund, if any. */
export function getPendingFundLoanId(): string | null {
   try {
      return window.sessionStorage.getItem(PENDING_FUND_LOAN_KEY);
   } catch {
      return null;
   }
}

/** True when the current visitor arrived via a fund link (intends to be a lender). */
export function hasPendingFundIntent(): boolean {
   return Boolean(getPendingFundLoanId());
}

export function setPendingFundLoanId(loanId: string): void {
   try {
      window.sessionStorage.setItem(PENDING_FUND_LOAN_KEY, loanId);
   } catch {
      /* ignore storage errors */
   }
}

export function clearPendingFundLoanId(): void {
   try {
      window.sessionStorage.removeItem(PENDING_FUND_LOAN_KEY);
   } catch {
      /* ignore */
   }
}

interface FundingSentences {
   support: string;
   fundThis: string;
   ifRepays: string;
   funded: string;
}

// Sentences around the borrower's name, whole per language: the page translator can't reorder words around a name.
// "If", never "when": a repayment isn't certain. `name` is null when the name isn't shown to this reader.
const FUNDING_SENTENCES: Record<LocaleCode, (name: string | null) => FundingSentences> = {
   en: (name) => {
      const who = name ?? VISITOR_BORROWER_NAME;
      return {
         support: `Support ${who}`,
         fundThis: `Fund this loan and receive the repayment if ${who} pays back.`,
         ifRepays: `If ${who} repays, the repayment is automatically sent to your wallet — you don’t need to claim anything.`,
         funded: `You funded ${who}’s loan. If they repay, the repayment is sent straight to your wallet — no claim needed.`
      };
   },
   fil: (name) => ({
      support: name ? `Tulungan si ${name}` : 'Tulungan ang isang Moodeng borrower',
      fundThis: `Pondohan ang loan na ito at matatanggap mo ang bayad kung magbabayad ${name ? `si ${name}` : 'ang borrower'}.`,
      ifRepays: `Kung magbabayad ${name ? `si ${name}` : 'ang borrower'}, awtomatikong ipapadala ang bayad sa wallet mo — hindi mo na kailangang mag-claim.`,
      funded: `Napondohan mo ang loan ${name ? `ni ${name}` : 'ng isang Moodeng borrower'}. Kung magbabayad siya, diretsong ipapadala ang bayad sa wallet mo — hindi na kailangang mag-claim.`
   }),
   id: (name) => {
      const who = name ?? 'peminjam Moodeng';
      return {
         support: `Dukung ${who}`,
         fundThis: `Danai pinjaman ini dan terima pembayaran kembalinya jika ${who} membayar.`,
         ifRepays: `Jika ${who} membayar, pembayarannya otomatis dikirim ke dompetmu — kamu tidak perlu klaim apa pun.`,
         funded: `Kamu mendanai pinjaman ${who}. Jika dia membayar, pembayarannya langsung dikirim ke dompetmu — tanpa perlu klaim.`
      };
   },
   th: (name) => {
      const who = name ?? 'ผู้ยืมบน Moodeng';
      return {
         support: `ช่วยเหลือ ${who}`,
         fundThis: `ปล่อยกู้รายการนี้ และรับเงินชำระคืนหาก ${who} ชำระคืน`,
         ifRepays: `หาก ${who} ชำระคืน เงินจะถูกส่งเข้ากระเป๋าเงินของคุณโดยอัตโนมัติ โดยไม่ต้องกดรับ`,
         funded: `คุณปล่อยกู้ให้ ${who} แล้ว หากผู้ยืมชำระคืน เงินจะถูกส่งตรงเข้ากระเป๋าเงินของคุณ โดยไม่ต้องกดรับ`
      };
   },
   vi: (name) => {
      const who = name ?? 'người vay trên Moodeng';
      return {
         support: `Hỗ trợ ${who}`,
         fundThis: `Cấp vốn cho khoản vay này và nhận tiền trả nợ nếu ${who} trả nợ.`,
         ifRepays: `Nếu ${who} trả nợ, tiền sẽ tự động được gửi vào ví của bạn — bạn không cần làm gì thêm.`,
         funded: `Bạn đã cấp vốn cho khoản vay của ${who}. Nếu người vay trả nợ, tiền sẽ được gửi thẳng vào ví của bạn — bạn không cần làm gì thêm.`
      };
   }
};

/** The funding sentences for one borrower, in the reader's language. Show them inside `data-i18n-skip`. */
export function useFundingSentences(borrowerName: string): FundingSentences {
   const localization = useOptionalLocalization();
   const locale = localization?.locale ?? resolveLocaleCode(document.documentElement.lang) ?? 'en';
   return FUNDING_SENTENCES[locale](borrowerName === VISITOR_BORROWER_NAME ? null : borrowerName);
}
