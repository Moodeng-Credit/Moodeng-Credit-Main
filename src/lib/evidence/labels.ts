// FIL: native check (Filipino lines below written 2026-12-07; still need a native speaker's read)
//
// Words for the claims model (src/lib/evidence/claims.ts). TEAM labels are plain English for the admin pages.
// BORROWER labels are short and safe to show a borrower: never a score, a tier, a pass mark, and the betting claim
// never says betting or gambling (it is "A month of history"). src/test/evidenceClaims.test.ts checks the list.
import type { ClaimId, ClaimStatus } from '@/lib/evidence/claims';

export const CLAIM_TEAM_LABEL: Record<ClaimId, string> = {
   identity: 'Identity',
   job: 'Job or work',
   job_start: 'Time in this work',
   pay: 'Pay',
   pay_lands: 'Where pay lands',
   payday: 'Payday',
   business: 'Business',
   side_income: 'Side income',
   bills: 'Bills',
   debts: 'Debts',
   betting: 'Betting (money history)',
   gaming: 'Gaming (not betting)',
   apps: 'Apps on their phone',
   need: 'What the loan is for'
};

export const CLAIM_STATUS_LABEL: Record<ClaimStatus, string> = {
   none: 'Nothing yet',
   said: 'Said',
   shown: 'Shown',
   checked: 'Checked',
   off: 'Doesn’t fit'
};

export const CLAIM_BORROWER_LABEL: Record<ClaimId, { en: string; fil: string }> = {
   identity: { en: 'Your ID', fil: 'Ang ID mo' },
   job: { en: 'Your job', fil: 'Trabaho mo' },
   job_start: { en: 'When you started', fil: 'Kailan ka nagsimula' },
   pay: { en: 'Your pay', fil: 'Sahod mo' },
   pay_lands: { en: 'Where it lands', fil: 'Saan ito pumapasok' },
   payday: { en: 'Your payday', fil: 'Araw ng sahod mo' },
   business: { en: 'Your business', fil: 'Negosyo mo' },
   side_income: { en: 'Extra income', fil: 'Dagdag na kita' },
   bills: { en: 'One bill', fil: 'Isang bill' },
   debts: { en: 'What you owe', fil: 'Mga utang mo' },
   betting: { en: 'A month of history', fil: 'Isang buwang history' },
   gaming: { en: 'Games', fil: 'Mga laro' },
   apps: { en: 'Your apps', fil: 'Mga app mo' },
   need: { en: 'What it’s for', fil: 'Para saan ito' }
};
