import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { oldLoanSplitLine } from '@/lib/oldLoanPlan';

/** Under the total in the loan forms: which part is this loan and which part pays the old one. */
export default function OldLoanLine({ total, extra }: { total: number; extra: number }) {
   const locale = useOptionalLocalization()?.locale ?? 'en';
   if (!(extra > 0)) return null;
   return (
      <p className="text-md-b3 font-semibold leading-[18px] text-md-heading" data-i18n-skip data-testid="old-loan-line">
         {oldLoanSplitLine(locale, total, extra)}
      </p>
   );
}
