// Words for the two screens right before the income questions: the first loan card and the agreement they sign.
// The agreement body itself is in agreementText.ts (and in the database). A few words per step.
// Never: how a limit grows, "approved", "guaranteed", "offer".

export type { DealLang } from '@/lib/firstLoanDeal';

/** What first loans usually are (43 of the last 52 were exactly this). Shown as "usually", never as a promise. */
export const FIRST_LOAN = { amount: 15, feePercent: 10, fee: 1.5, total: 16.5, minDays: 7, maxDays: 31 } as const;

export const usd = (n: number): string => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);

/** "≈ ₱878", or null when we have no rate (then no pesos are shown). */
export const pesos = (dollars: number, rate: number | null): string | null =>
   rate != null && Number.isFinite(rate) && rate > 0 ? `≈ ₱${Math.round(dollars * rate).toLocaleString('en-US')}` : null;

// FIL: native check
export const DEAL_COPY = {
   en: {
      card: {
         usually: 'First loans are usually',
         fee: `Fee (${FIRST_LOAN.feePercent}%)`,
         payBack: 'You pay back',
         day: `You pick the day: ${FIRST_LOAN.minDays} to ${FIRST_LOAN.maxDays} days`,
         next: 'Next',
         back: 'Back'
      },
      sign: {
         title: 'Read, then sign',
         language: 'Language',
         signature: 'Signature',
         name: 'Type your full name to sign',
         sameAsId: 'Same as on your ID',
         example: 'First name and last name',
         button: 'Sign and start',
         busy: 'Saving…',
         badName: 'Type your first and last name, same as on your ID.',
         failed: 'Not saved. Check your internet and try again.',
         openAll: 'Open all',
         closeAll: 'Close all',
         back: 'Back'
      }
   },
   fil: {
      card: {
         usually: 'Kadalasan, ang unang loan ay',
         fee: `Fee (${FIRST_LOAN.feePercent}%)`,
         payBack: 'Babayaran mo',
         day: `Ikaw ang pipili ng araw: ${FIRST_LOAN.minDays} hanggang ${FIRST_LOAN.maxDays} araw`,
         next: 'Susunod',
         back: 'Bumalik'
      },
      sign: {
         title: 'Basahin, tapos pumirma',
         language: 'Wika',
         signature: 'Pirma',
         name: 'I-type ang buong pangalan mo para pumirma',
         sameAsId: 'Kapareho ng nasa ID mo',
         example: 'Pangalan at apelyido',
         button: 'Pumirma at magsimula',
         busy: 'Sine-save…',
         badName: 'I-type ang pangalan at apelyido mo, kapareho ng nasa ID mo.',
         failed: 'Hindi na-save. I-check ang internet mo at subukan ulit.',
         openAll: 'Buksan lahat', // FIL: native check
         closeAll: 'Isara lahat', // FIL: native check
         back: 'Bumalik'
      }
   }
} as const;
