import { useCallback, useState } from 'react';

import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router-dom';

import IndonesiaBadge from '@/components/IndonesiaBadge';
import { ConfirmationModal } from '@/components/ui/ConfirmationModal';
import Modal from '@/components/ui/Modal';
import UserPay from '@/components/UserPay';

import { formatDate } from '@/utils/dateFormatters';
import { formatNumber, toNumber } from '@/utils/decimalHelpers';
import { isLoanPastDue } from '@/utils/loanOverdue';
import { getLoanBadgeStyles } from '@/utils/loanStatusFormatters';

import { DEFAULT_LOAN_TIMEZONE, getDaysUntilDueDay, getLoanTimezone } from '@/lib/loanDeadline';
import { formatIdr, isIndonesianLoan, remainingIdr } from '@/lib/loanMarket';

import { deleteLoan, getUserLoans } from '@/store/slices/loanSlice';
import type { AppDispatch, RootState } from '@/store/store';
import { borrowerPaidTotal } from '@/lib/feeDiscount';
import type { Loan } from '@/types/loanTypes';

export default function Card({ type, loan }: { type: boolean; loan: Loan }) {
   const userId = useSelector((state: RootState) => state.auth.user.id);
   const userProfiles = useSelector((state: RootState) => state.auth.userProfiles);
   const [showDel, setShowDel] = useState(false);
   const [showPay, setShowPay] = useState(false);
   const dispatch = useDispatch<AppDispatch>();

   // Date only (no clock time); days counted to the end of the borrower's due day in their zone.
   const differenceInDays = getDaysUntilDueDay(loan.dueDate, getLoanTimezone(loan, DEFAULT_LOAN_TIMEZONE));
   const dueDate = new Date(loan.dueDate).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
   const postedDate = formatDate(loan.createdAt);
   const badgeStyles = getLoanBadgeStyles(loan.loanStatus, loan.repaymentStatus, differenceInDays);
   const borrowerUsername = loan.borrowerUser ? userProfiles[loan.borrowerUser]?.username : undefined;

   const handleDelete = async () => {
      const id = loan.id;
      await dispatch(deleteLoan(id))
         .unwrap()
         .then(async () => {
            await dispatch(getUserLoans({ userId }));
         })
         .catch((error: Error) => {
            console.error('Error deleting loan:', error.message || error);
         });
   };

   const handleClosePayModal = useCallback(() => {
      setShowPay(false);
   }, []);

   const handleCloseDelModal = useCallback(() => {
      setShowDel(false);
   }, []);

   return type && loan.loanStatus === 'Lent' ? (
      <div className="bg-white rounded-xl max-w-[320px] w-full h-full flex flex-col shadow-md">
         <div className="p-5 pb-3 flex justify-between items-start">
            <div>
               <h3 className="font-extrabold text-[15px] leading-[18px] text-[#0B1033]">
                  {isIndonesianLoan(loan) ? <IndonesiaBadge compact className="mr-1 align-middle" /> : null}
                  {loan.reason}
               </h3>
               <p className="text-[13px] leading-[16px] text-[#6B7280] mt-2">
                  You Funded <span className="font-extrabold">${formatNumber(loan.loanAmount)}</span> to{' '}
                  <em>
                     {borrowerUsername ? (
                        <Link data-i18n-skip to={`/user/${borrowerUsername}`} className="text-[#2563EB] underline">
                           {borrowerUsername}
                        </Link>
                     ) : (
                        'Unknown'
                     )}
                  </em>
               </p>
            </div>
         </div>
         <div className="bg-[#DBEAFE] text-[#2563EB] text-center text-[14px] leading-[18px] font-normal py-2 border-t border-b border-[#BFDBFE]">
            <i className="fas fa-info-circle mr-1"></i>
            Due on <strong>{dueDate}</strong> (
            {loan.repaymentStatus === 'Paid'
               ? 'Fully Repaid'
               : differenceInDays > 0
                 ? `${differenceInDays} ${differenceInDays > 1 ? 'Days' : 'Day'} Left`
                 : differenceInDays === 0 || !isLoanPastDue(loan.dueDate, new Date(), loan.dueTimezone)
                   ? 'Due Today'
                   : 'Past Due'}
            )
         </div>
         <div className="p-5 pt-4">
            <p className="text-[13px] leading-[16px] font-normal text-[#6B7280] mb-1">Repayment Progress</p>
            <p className="text-[36px] font-extrabold text-[#2563EB] leading-[44px]">
               ${formatNumber(loan.totalRepaymentAmount)}
               <span className="text-[#6B7280] font-normal text-[24px]">/${formatNumber(loan.repaidAmount)}</span>
            </p>
            <p className="text-[12px] leading-[15px] font-semibold text-[#6B7280] mt-1">
               <span className="font-extrabold">${formatNumber(toNumber(loan.totalRepaymentAmount) - toNumber(loan.repaidAmount))}</span>{' '}
               Remaining for Complete Payback
            </p>
            <div className="w-full h-4 rounded-full bg-[#D9D9D9] mt-3 overflow-hidden">
               <div
                  className="h-4 rounded-l-full bg-[#15803D]"
                  style={{ width: `${(toNumber(loan.repaidAmount) * 100) / toNumber(loan.totalRepaymentAmount)}%` }}
               ></div>
            </div>
         </div>
         {borrowerUsername ? (
            <Link
               to={`/user/${borrowerUsername}`}
               className="bg-[#2563EB] text-white font-extrabold text-[14px] leading-[18px] py-3 rounded-b-xl w-full flex items-center justify-center gap-2"
            >
               Borrow Insight
               <i className="fas fa-external-link-alt text-white text-sm"></i>
            </Link>
         ) : null}
      </div>
   ) : (
      <div className="bg-white rounded-xl max-w-[320px] w-full h-full flex flex-col shadow-md">
         <div className="p-5 pb-3 flex justify-between items-start">
            <div>
               <h3 className="font-extrabold text-[15px] leading-[18px] text-[#0B1033]">
                  {isIndonesianLoan(loan) ? <IndonesiaBadge compact className="mr-1 align-middle" /> : null}
                  {loan.reason}
               </h3>
               <p className="text-[12px] leading-[15px] text-[#6B7280] mt-1">posted on {postedDate}</p>
            </div>
         </div>
         <div
            className={`text-center text-[14px] leading-[18px] font-normal py-2 border-t border-b ${badgeStyles.bgClass} ${badgeStyles.textClass} ${badgeStyles.borderClass}`}
         >
            <i className="fas fa-exclamation-circle mr-1"></i>
            {loan.loanStatus === 'Requested'
               ? 'Waiting for Funding'
               : loan.repaymentStatus === 'Paid'
                 ? 'Fully Repaid'
                 : loan.repaymentStatus === 'Partial'
                   ? `Partially Repaid - ${differenceInDays > 0 ? differenceInDays : '0'} ${differenceInDays === 1 ? 'Day' : 'Days'} Left`
                   : `Due in ${differenceInDays > 0 ? differenceInDays : '0'} ${differenceInDays === 1 ? 'Day' : 'Days'}`}
         </div>
         <div className="p-5 pt-4 border-b border-[#E5E7EB] grid grid-cols-3 text-center text-[13px] leading-[16px] font-normal text-[#6B7280]">
            <div>
               <p>Asking</p>
               <p className="mt-1 text-[18px] font-normal text-[#0B1033]">${formatNumber(loan.loanAmount)}</p>
            </div>
            <div className="flex items-center justify-center space-x-1 text-[#6B7280]">
               <span>→</span>
            </div>
            <div>
               <p>Payback</p>
               {loan.repayIdr != null ? (
                  // Rupiah peg: they owe fixed rupiah; the USD floats with the rate.
                  <>
                     <p className="mt-1 text-[16px] font-normal text-[#166534]">{formatIdr(loan.repayIdr)}</p>
                     {loan.repaymentStatus !== 'Paid' && (remainingIdr(loan) ?? 0) < loan.repayIdr ? (
                        <p className="text-[11px] text-[#6B7280]">Remaining {formatIdr(remainingIdr(loan) ?? 0)}</p>
                     ) : null}
                     <p className="text-[11px] text-[#6B7280]">≈ ${formatNumber(loan.totalRepaymentAmount)}</p>
                  </>
               ) : (
                  <p className="mt-1 text-[16px] font-normal text-[#166534]">${formatNumber(borrowerPaidTotal(loan))}</p>
               )}
            </div>
            <div></div>
            <div>
               <p>Due on</p>
               <p className="mt-1 text-[16px] font-normal text-[#B91C1C]">{dueDate}</p>
            </div>
            <div></div>
         </div>
         <button
            onClick={() =>
               loan.loanStatus === 'Requested'
                  ? setShowDel(true)
                  : loan.repaymentStatus !== 'Paid'
                    ? setShowPay(true)
                    : console.log('Fully Repaid')
            }
            className={`${loan.loanStatus === 'Requested' ? 'bg-red-600' : loan.repaymentStatus !== 'Paid' ? 'bg-blue-600' : 'bg-green-600'} text-white font-extrabold text-[14px] leading-[18px] py-3 rounded-b-xl w-full`}
            type="button"
         >
            {loan.loanStatus === 'Requested' ? 'Delete Loan' : loan.repaymentStatus !== 'Paid' ? 'Repay Loan' : 'Repaid Loan'}
         </button>
         <Modal isOpen={Boolean(showPay && loan.repaymentStatus !== 'Paid')} onClose={handleClosePayModal} showCloseButton>
            <UserPay loan={loan} />
         </Modal>
         <ConfirmationModal
            isOpen={showDel}
            onClose={handleCloseDelModal}
            onConfirm={handleDelete}
            title="Delete Loan Request?"
            message="Are you sure you want to delete this loan request? This action cannot be undone."
            confirmText="Delete Request"
            cancelText="Cancel"
            confirmButtonClass="bg-red-500 text-white"
         />
      </div>
   );
}
