import type { ComingDueLoan } from '@/app/admin/adminSupabase';
import { isNewBorrower, LAST_DAYS, notCounted } from '@/app/admin/moneyForecastModel';

/** A new borrower whose loan is still open in its last week: the loans that most often were not paid back. */
export const contactFirst = (loan: Pick<ComingDueLoan, 'days_until_due' | 'borrower'>): boolean =>
   loan.days_until_due >= 0 &&
   loan.days_until_due <= LAST_DAYS &&
   Boolean(loan.borrower) &&
   isNewBorrower(loan.borrower?.created_at) &&
   !notCounted(loan.borrower?.id ?? '');

/** Those on top; inside both parts the order stays as it came (by due date). Only the order: nothing is sent. */
export const contactOrder = <T extends Pick<ComingDueLoan, 'days_until_due' | 'borrower'>>(loans: T[]): T[] => [
   ...loans.filter(contactFirst),
   ...loans.filter((loan) => !contactFirst(loan))
];
