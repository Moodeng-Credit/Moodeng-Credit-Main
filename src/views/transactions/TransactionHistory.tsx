import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { AlertCircle, ChevronLeft, ChevronRight, Gift, HelpCircle, Search } from 'lucide-react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import LoansNotLoaded from '@/components/LoansNotLoaded';
import BorrowerVerificationBadge from '@/components/BorrowerVerificationBadge';
import IndonesiaBadge from '@/components/IndonesiaBadge';
import { readSlotHeight, writeSlotHeight } from '@/components/ReservedSlot';
import UserAvatar from '@/components/UserAvatar';
import LoadFilm from '@/components/waiting/LoadFilm';

import { useClickOutside } from '@/hooks/useClickOutside';
import { useIsBorrower } from '@/hooks/useIsBorrower';
import { useMoneyHistoryContext } from '@/hooks/useMoneyHistory';

import { useLocalization } from '@/i18n';

import { fetchUserProfiles } from '@/store/slices/authSlice';
import { isIndonesianLoan } from '@/lib/loanMarket';
import { getUserLoans } from '@/store/slices/loanSlice';
import type { AppDispatch, RootState } from '@/store/store';
import { borrowerPaidTotal } from '@/lib/feeDiscount';
import type { Loan } from '@/types/loanTypes';
import {
   DEFAULT_TRANSACTION_HISTORY_FILTERS,
   filterTransactionHistoryLoans,
   getTransactionLoanStatus,
   type TransactionHistoryFilterState,
   type TransactionHistorySortBy,
   type TransactionHistoryStatusFilter,
   type TransactionHistoryTab,
   type TransactionLoanStatus
} from '@/views/transactions/transactionHistoryFilters';
import { currentDateLocale } from '@/utils/dateFormatters';
import MoneyHistory from '@/views/transactions/MoneyHistory';
import { MONEY_COPY, moneyLang } from '@/views/transactions/moneyHistoryCopy';

function formatCurrency(amount: number): string {
   return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
   }).format(amount);
}

function formatDate(dateStr: string | undefined | null): string {
   if (!dateStr) return '—';
   return new Date(dateStr).toLocaleDateString(currentDateLocale(), { month: 'short', day: '2-digit', year: 'numeric' });
}

function StatusChip({ status }: { status: TransactionLoanStatus }) {
   const map: Record<TransactionLoanStatus, { label: string; className: string; icon: React.ReactNode }> = {
      REPAID: {
         label: 'REPAID',
         className: 'border-md-green-700 text-md-green-700 bg-transparent',
         icon: (
            <span className="w-3 h-3 rounded-full bg-md-green-700 flex items-center justify-center shrink-0">
               <span className="text-white text-[8px] font-bold leading-none">&#10003;</span>
            </span>
         )
      },
      REFUNDED: {
         label: 'REFUNDED',
         className: 'border-md-primary-900 text-md-primary-900 bg-transparent',
         icon: (
            <span className="w-3 h-3 rounded-full bg-md-primary-900 flex items-center justify-center shrink-0">
               <span className="text-white text-[8px] font-bold leading-none">&#8617;</span>
            </span>
         )
      },
      ACTIVE: {
         label: 'ACTIVE',
         className: 'border-md-blue-500 text-md-blue-500 bg-transparent',
         icon: <AlertCircle className="w-3 h-3 shrink-0" strokeWidth={2.5} />
      },
      DEFAULT: {
         label: 'DEFAULT',
         className: 'border-md-red-500 text-md-red-500 bg-transparent',
         icon: <AlertCircle className="w-3 h-3 shrink-0" strokeWidth={2.5} />
      },
      PENDING: {
         label: 'PENDING',
         className: 'border-[#e65100] text-[#e65100] bg-transparent',
         icon: (
            <span className="w-3 h-3 rounded-full border-[1.5px] border-[#e65100] flex items-center justify-center shrink-0">
               <span className="text-[8px] font-bold leading-none">!</span>
            </span>
         )
      },
      PARTIAL: {
         label: 'PARTIAL',
         className: 'border-md-yellow-700 text-md-yellow-700 bg-md-yellow-700/15',
         icon: null
      }
   };
   const { label, className, icon } = map[status];
   return (
      <span className={`inline-flex items-center gap-1 px-md-1 py-md-0 rounded-[24px] border ${className}`}>
         {icon}
         <span className="text-md-b4 font-semibold">{label}</span>
      </span>
   );
}

interface TransactionRowProps {
   loan: Loan;
   counterpartyName: string;
   counterpartyAvatar?: string;
   variant: 'lender' | 'borrower';
   showOutOf: boolean;
   showBadge: boolean;
   showReturnInterestDot: boolean;
   onClick: () => void;
}

function TransactionRow({ loan, counterpartyName, counterpartyAvatar, variant, showOutOf, showBadge, showReturnInterestDot, onClick }: TransactionRowProps) {
   const status = getTransactionLoanStatus(loan);
   const isBorrower = variant === 'borrower';
   const interestReturned = !isBorrower && loan.interestReturnedAt
      ? Math.round((loan.totalRepaymentAmount - loan.loanAmount) * 100) / 100
      : null;
   // A still-"Requested" loan has no lender yet — don't claim it's "Lent by" anyone
   // or show the green "+received" framing as if money already arrived.
   const isFunded = loan.loanStatus !== 'Requested';
   const showReceived = isBorrower && showBadge && isFunded;
   const amountColor = showReceived ? (status === 'DEFAULT' ? 'text-md-red-500' : 'text-md-green-800') : 'text-md-primary-2000';
   const amountPrefix = showReceived ? '+' : '';
   const awaitingLender = isBorrower && !isFunded;

   const Content = (
      <div className="flex items-start gap-md-1 py-md-0">
         <div className="relative shrink-0">
            <UserAvatar src={counterpartyAvatar} alt={counterpartyName} size={48} />
            {showReturnInterestDot ? (
               <span
                  className="absolute -top-0.5 -right-0.5 h-3 w-3 rounded-full bg-md-green-700 border-2 border-white"
                  aria-label="Interest can be returned"
               />
            ) : null}
         </div>

         <div className="flex-1 min-w-0 flex flex-col gap-md-0 justify-center">
            <p className="text-md-b1 font-semibold text-md-primary-2000 line-clamp-2">
               {isIndonesianLoan(loan) ? <IndonesiaBadge compact className="mr-1 align-middle" /> : null}
               {loan.reason || 'Loan'}
            </p>
            {/* The dot between the two is outside the box (clipped) when the date starts its own line. */}
            <div className="overflow-hidden">
               <div className="-ml-3 flex flex-wrap items-center text-md-b3 text-md-neutral-1200">
                  <span className="pl-3">
                     {awaitingLender ? (
                        'Awaiting moo-lender'
                     ) : (
                        <>
                           <span>{isBorrower ? 'Lent by' : 'Borrowed by'}</span> <span data-i18n-skip="">{counterpartyName}</span>
                        </>
                     )}
                  </span>
                  <span className="relative shrink-0 pl-3 before:absolute before:left-1 before:top-1/2 before:h-1 before:w-1 before:-translate-y-1/2 before:rounded-full before:bg-md-neutral-600 before:content-['']">
                     {formatDate(loan.fundedAt ?? loan.updatedAt)}
                  </span>
               </div>
            </div>
            {interestReturned && interestReturned > 0.005 ? (
               <div className="flex items-center gap-1 mt-0.5">
                  <Gift className="h-3 w-3 shrink-0 text-md-green-900" aria-hidden="true" />
                  <span className="text-md-b3 text-md-green-900">
                     Returned {interestReturned.toFixed(2)} {loan.coin || 'USDC'}
                  </span>
               </div>
            ) : null}
         </div>

         <div className="flex flex-col items-end gap-md-0 shrink-0">
            <span className={`text-md-b1 font-semibold ${amountColor}`}>
               {amountPrefix}
               {formatCurrency(loan.loanAmount)}
            </span>
            {showOutOf && isFunded ? <span className="text-md-b3 text-md-neutral-1200">out of {formatCurrency(isBorrower ? borrowerPaidTotal(loan) : loan.totalRepaymentAmount)}</span> : null}
            {showBadge ? <StatusChip status={status} /> : null}
         </div>
      </div>
   );

   return (
      <button type="button" onClick={onClick} className="w-full text-left">
         {Content}
      </button>
   );
}

interface FilterModalProps {
   isOpen: boolean;
   filters: TransactionHistoryFilterState;
   onApply: (filters: TransactionHistoryFilterState) => void;
   dropdownRef: React.RefObject<HTMLDivElement>;
   openUpward: boolean;
}

function FilterModal({ isOpen, filters, onApply, dropdownRef, openUpward }: FilterModalProps) {
   if (!isOpen) return null;

   const sortOptions: { value: TransactionHistorySortBy; label: string }[] = [
      { value: 'low-to-high', label: 'Low to High' },
      { value: 'high-to-low', label: 'High to Low' },
      { value: 'new-to-old', label: 'New to Old' },
      { value: 'old-to-new', label: 'Old to New' }
   ];

   const statusOptions: { value: TransactionHistoryStatusFilter; label: string }[] = [
      { value: 'pending', label: 'Pending' },
      { value: 'active', label: 'Active' },
      { value: 'repaid', label: 'Repaid' },
      { value: 'default', label: 'Default' }
   ];

   const positionClass = openUpward ? 'bottom-full mb-2' : 'top-full mt-2';

   return (
      <div
         ref={dropdownRef}
         className={`absolute right-0 z-50 w-[200px] bg-md-neutral-100 rounded-md-xl shadow-[0_8px_32px_rgba(0,0,0,0.14)] border border-md-neutral-300 overflow-hidden ${positionClass}`}
      >
         <div className="px-4 pt-4 pb-2">
            <p className="text-md-b3 font-bold text-md-neutral-2000 mb-2 uppercase tracking-wide">Sort By</p>
            {sortOptions.map((opt) => (
               <button
                  key={opt.value}
                  onClick={() => onApply({ ...filters, sortBy: filters.sortBy === opt.value ? '' : opt.value })}
                  className={`w-full text-left px-3 py-2 rounded-md-md text-md-b2 transition-colors ${
                     filters.sortBy === opt.value
                        ? 'bg-md-primary-100 text-md-primary-1200 font-semibold'
                        : 'text-md-neutral-1400 font-medium hover:bg-md-neutral-200'
                  }`}
               >
                  {opt.label}
               </button>
            ))}
         </div>

         <div className="h-px bg-md-neutral-300 mx-4" />

         <div className="px-4 pt-3 pb-4">
            <p className="text-md-b3 font-bold text-md-neutral-2000 mb-2 uppercase tracking-wide">Status</p>
            {statusOptions.map((opt) => (
               <button
                  key={opt.value}
                  onClick={() => onApply({ ...filters, status: filters.status === opt.value ? '' : opt.value })}
                  className={`w-full text-left px-3 py-2 rounded-md-md text-md-b2 transition-colors ${
                     filters.status === opt.value
                        ? 'bg-md-primary-100 text-md-primary-1200 font-semibold'
                        : 'text-md-neutral-1400 font-medium hover:bg-md-neutral-200'
                  }`}
               >
                  {opt.label}
               </button>
            ))}
         </div>
      </div>
   );
}

function EmptyState({ variant }: { variant: 'lender' | 'borrower' }) {
   if (variant === 'borrower') {
      return (
         <div className="flex flex-col items-center justify-center gap-md-3 py-16 px-md-5">
            <p className="text-md-h5 font-semibold text-md-heading text-center">No transactions yet</p>
            <p className="text-md-b2 font-medium text-md-neutral-1000 text-center">
               Your loan activity will appear here once you start borrowing.
            </p>
            <Link
               to="/request-board?applyLoan=1"
               state={{ openLoanRequest: true }}
               className="flex items-center justify-center gap-2 bg-md-primary-1200 text-md-neutral-100 text-md-b1 font-semibold px-md-4 py-md-3 rounded-md-lg transition-all duration-150 hover:brightness-105 active:scale-[0.97] active:brightness-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-1200"
            >
               Request a loan
            </Link>
         </div>
      );
   }
   return (
      <div className="flex flex-col items-center justify-center gap-md-3 py-16 px-md-5">
         <p className="text-md-h5 font-semibold text-md-heading text-center">No transactions yet</p>
         <p className="text-md-b2 font-medium text-md-neutral-1000 text-center">
            Your transactions will appear here once you start lending.
         </p>
         <Link
            to="/request-board"
            className="flex items-center justify-center gap-2 bg-md-primary-1200 text-md-neutral-100 text-md-b1 font-semibold px-md-4 py-md-3 rounded-md-lg"
         >
            Go to Request Board
            <ChevronRight className="w-6 h-6 shrink-0" strokeWidth={2} />
         </Link>
      </div>
   );
}

const SECTION_TABS_SLOT = 'history-1';
const SECTION_TABS_HEIGHT = 44;

export default function TransactionHistory() {
   const navigate = useNavigate();
   const location = useLocation();
   const dispatch = useDispatch<AppDispatch>();
   const isBorrower = useIsBorrower();
   const user = useSelector((state: RootState) => state.auth.user);
   const gloans = useSelector((state: RootState) => state.loans.loans.gloans);
   const userProfiles = useSelector((state: RootState) => state.auth.userProfiles);
   // Their loans are here: read by any screen, or this page's own read came back (a failed one counts too: the page
   // then shows what it has instead of a spinner that never ends).
   const loansFetchedFor = useSelector((state: RootState) => state.loans.userLoansFetchedFor);
   const [loansSettledFor, setLoansSettledFor] = useState<string | null>(null);
   const [loansFailed, setLoansFailed] = useState(false);
   const [loadTries, setLoadTries] = useState(0);

   const [activeTab, setActiveTab] = useState<TransactionHistoryTab>('all');
   // "Money in and out" (switch money_history, borrowers only). While the switch is off, loading or failing, the
   // page below renders exactly as before.
   const { locale } = useLocalization();
   const { context: moneyContext, isLoading: isMoneySwitchLoading } = useMoneyHistoryContext(isBorrower ? user?.id : null);
   const moneyOn = isBorrower && moneyContext.on;
   // The "Loans / Money in and out" tabs stood here last time on this phone: keep their row while the switch answers.
   const holdSectionTabs = isBorrower && isMoneySwitchLoading && readSlotHeight(user?.id, SECTION_TABS_SLOT) > 0;
   useEffect(() => {
      if (isBorrower && !isMoneySwitchLoading) writeSlotHeight(user?.id, SECTION_TABS_SLOT, moneyOn ? SECTION_TABS_HEIGHT : 0);
   }, [isBorrower, isMoneySwitchLoading, moneyOn, user?.id]);
   const [section, setSection] = useState<'loans' | 'money'>('loans');
   const showMoney = moneyOn && section === 'money';
   const mlang = moneyLang(locale);
   const [searchQuery, setSearchQuery] = useState('');
   const [showFilter, setShowFilter] = useState(false);
   const [openUpward, setOpenUpward] = useState(false);
   const [appliedFilters, setAppliedFilters] = useState<TransactionHistoryFilterState>({
      ...DEFAULT_TRANSACTION_HISTORY_FILTERS
   });

   const filterBtnRef = useRef<HTMLButtonElement>(null);
   const filterDropdownRef = useClickOutside<HTMLDivElement>(
      () => setShowFilter(false),
      showFilter,
      filterBtnRef
   ) as React.RefObject<HTMLDivElement>;

   const handleFilterToggle = () => {
      if (!showFilter && filterBtnRef.current) {
         const rect = filterBtnRef.current.getBoundingClientRect();
         setOpenUpward(window.innerHeight - rect.bottom < 300);
      }
      setShowFilter((v) => !v);
   };

   useEffect(() => {
      if (!user?.id) return;
      const load = async () => {
         setLoansFailed(false);
         const loans = await dispatch(getUserLoans({ userId: user.id }))
            .unwrap()
            .catch((err: Error) => {
               setLoansFailed(true);
               throw err;
            })
            .finally(() => setLoansSettledFor(user.id));
         const mine = (loans as Loan[]).filter((l) => (isBorrower ? l.borrowerUser === user.id : l.lenderUser === user.id));
         const counterpartyField = isBorrower ? 'lenderUser' : 'borrowerUser';
         const ids = [...new Set(mine.map((l) => l[counterpartyField]).filter(Boolean))] as string[];
         if (ids.length > 0) await dispatch(fetchUserProfiles(ids)).unwrap();
      };
      load().catch((err: Error) => console.error('Error loading transactions:', err.message));
   }, [dispatch, user?.id, isBorrower, loadTries]);

   const myLoans = useMemo(
      () => gloans.filter((l) => (isBorrower ? l.borrowerUser === user?.id : l.lenderUser === user?.id)),
      [gloans, user?.id, isBorrower]
   );
   // Only while there is nothing of theirs to show yet: a refresh keeps the list on screen.
   const isListLoading =
      Boolean(user?.id) && myLoans.length === 0 && loansFetchedFor !== user?.id && loansSettledFor !== user?.id;

   const visibleLoans = useMemo(() => {
      return filterTransactionHistoryLoans({
         loans: myLoans,
         activeTab,
         searchQuery,
         filters: appliedFilters,
         isBorrower,
         userProfiles
      });
   }, [myLoans, activeTab, searchQuery, appliedFilters, userProfiles, isBorrower]);

   const handleApplyFilter = useCallback((filters: TransactionHistoryFilterState) => setAppliedFilters(filters), []);

   const TABS: { key: TransactionHistoryTab; label: string }[] = [
      { key: 'all', label: 'All Transactions' },
      { key: 'active', label: 'Active Loans' },
      { key: 'completed', label: 'Completed' }
   ];

   const firstName = (user?.displayName || user?.username || 'there').split(' ')[0];
   const accountEditPath = (edit: 'avatar' | 'name') => {
      const params = new URLSearchParams(location.search);
      params.set('edit', edit);
      return `/account/settings?${params.toString()}`;
   };

   return (
      <div className="min-h-screen bg-md-neutral-200">
         <div className="max-w-[440px] mx-auto pb-28">
            {/* ── Header ── */}
            {isBorrower ? (
               <div className="flex items-center justify-between px-md-5 py-md-3">
                  <div className="flex items-center gap-md-2">
                     <UserAvatar size={48} />
                     <div className="flex flex-col gap-1">
                        <button
                           type="button"
                           onClick={() => navigate(accountEditPath('name'))}
                           className="text-left text-md-h5 font-semibold text-md-primary-2000 underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-900 focus-visible:ring-offset-2 rounded-sm"
                           aria-label="Edit display name"
                        >
                           Hello, {firstName}
                        </button>
                        <BorrowerVerificationBadge />
                     </div>
                  </div>
                  <button
                     type="button"
                     onClick={() => navigate('/support')}
                     className="shrink-0 w-12 h-12 bg-white rounded-full shadow-md-card flex items-center justify-center"
                     aria-label="Help"
                  >
                     <HelpCircle className="w-6 h-6 text-md-primary-900" strokeWidth={1.5} />
                  </button>
               </div>
            ) : (
               <div className="flex items-center justify-between px-md-5 py-md-3">
                  <div className="flex flex-1 items-center gap-4">
                     <button
                        onClick={() => navigate(-1)}
                        className="shrink-0 w-6 h-6 flex items-center justify-center"
                        aria-label="Go back"
                     >
                        <ChevronLeft className="w-6 h-6 text-md-primary-2000" strokeWidth={2} />
                     </button>
                     <h1 className="text-md-h3 font-semibold text-md-primary-2000">Funding Transactions</h1>
                  </div>
                  <button
                     type="button"
                     onClick={() => navigate('/support')}
                     className="shrink-0 w-12 h-12 bg-white rounded-full shadow-md-card flex items-center justify-center"
                     aria-label="Help"
                  >
                     <HelpCircle className="w-6 h-6 text-md-primary-900" strokeWidth={1.5} />
                  </button>
               </div>
            )}

            {/* ── Content ── */}
            <div className="flex flex-col gap-md-3 px-md-4 py-md-3">
               {isBorrower ? <h1 className="text-md-h3 font-semibold text-md-neutral-2000">Transaction History</h1> : null}

               {moneyOn ? (
                  <div role="tablist" className="flex items-center rounded-[10px] bg-md-neutral-300 p-1" data-testid="history-sections">
                     {(['loans', 'money'] as const).map((key) => (
                        <button
                           key={key}
                           type="button"
                           role="tab"
                           aria-selected={section === key}
                           onClick={() => setSection(key)}
                           className={`flex-1 rounded-[8px] px-2 py-2 text-md-b2 font-semibold leading-5 ${
                              section === key ? 'bg-white text-md-heading shadow-[0_1px_4px_rgba(0,0,0,0.12)]' : 'text-md-neutral-1200'
                           }`}
                        >
                           {key === 'loans' ? MONEY_COPY[mlang].tabLoans : MONEY_COPY[mlang].tabMoney}
                        </button>
                     ))}
                  </div>
               ) : holdSectionTabs ? (
                  <div aria-hidden="true" className="rounded-[10px] bg-md-neutral-300" style={{ height: SECTION_TABS_HEIGHT }} />
               ) : null}

               {showMoney ? <MoneyHistory context={moneyContext} lang={mlang} /> : null}

               {/* Search + Filter (the loan history: hidden only while "Money in and out" is open) */}
               {showMoney ? null : (
               <>
               <div className="flex items-center gap-md-3">
                  <div className="min-w-0 flex-1 bg-md-neutral-100 border border-md-neutral-600 rounded-[12px] shadow-md-card flex items-center gap-[10px] p-3">
                     <Search className="w-6 h-6 text-md-neutral-800 shrink-0" strokeWidth={1.5} />
                     <input
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="flex-1 bg-transparent text-md-b1 text-md-neutral-2000 placeholder:text-md-neutral-800 outline-none"
                        placeholder="Search transaction history"
                        type="search"
                     />
                  </div>

                  <div className="relative shrink-0">
                     <button
                        ref={filterBtnRef}
                        onClick={handleFilterToggle}
                        className="w-[48px] h-[48px] rounded-[12px] flex items-center justify-center border border-md-primary-1200"
                        aria-label="Filter"
                     >
                        <img src="/icons/filter.svg" alt="Filter" className="w-6 h-6 object-contain" />
                     </button>

                     <FilterModal
                        isOpen={showFilter}
                        filters={appliedFilters}
                        onApply={handleApplyFilter}
                        dropdownRef={filterDropdownRef}
                        openUpward={openUpward}
                     />
                  </div>
               </div>

               {/* Tab bar */}
               <div className="bg-white border border-[#efedf1] rounded-[8px] p-2 flex items-center shadow-[inset_0px_4px_4px_0px_rgba(0,0,0,0.04)]">
                  {TABS.map(({ key, label }) => {
                     const isActive = key === activeTab;
                     return (
                        <button
                           key={key}
                           onClick={() => setActiveTab(key)}
                           className={`flex-1 px-2 py-1.5 rounded-[8px] text-md-b2 font-semibold transition-all ${
                              isActive
                                 ? 'bg-md-primary-800 text-md-neutral-100 opacity-80 shadow-[0px_4px_4px_0px_rgba(0,0,0,0.12)]'
                                 : 'text-md-heading opacity-40'
                           }`}
                        >
                           {label}
                        </button>
                     );
                  })}
               </div>

               {/* Transaction list */}
               {isListLoading ? (
                  <div className="flex justify-center py-8">
                     <LoadFilm film="receipt" label="Loading" />
                  </div>
               ) : visibleLoans.length > 0 ? (
                  <div className="bg-white rounded-md-lg px-md-2 py-md-3 shadow-md-card flex flex-col gap-md-4">
                     {visibleLoans.map((loan, i) => {
                        const counterpartyId = isBorrower ? loan.lenderUser : loan.borrowerUser;
                        const profile = userProfiles[counterpartyId ?? ''];
                        const loanStatus = getTransactionLoanStatus(loan);
                        const interestOwed = loan.totalRepaymentAmount - loan.loanAmount;
                        const showReturnInterestDot =
                           !isBorrower &&
                           loanStatus === 'REPAID' &&
                           interestOwed > 0.005 &&
                           !loan.interestReturnedAt;
                        return (
                           <div key={loan.id}>
                              <TransactionRow
                                 loan={loan}
                                 counterpartyName={profile?.username ?? 'Unknown'}
                                 counterpartyAvatar={profile?.avatarUrl}
                                 variant={isBorrower ? 'borrower' : 'lender'}
                                 showOutOf={activeTab === 'all'}
                                 showBadge={isBorrower || activeTab !== 'all'}
                                 showReturnInterestDot={showReturnInterestDot}
                                 onClick={() => navigate(`/history/${loan.id}`)}
                              />
                              {i < visibleLoans.length - 1 ? <div className="h-px bg-md-neutral-300 mt-md-4" /> : null}
                           </div>
                        );
                     })}
                  </div>
               ) : loansFailed && myLoans.length === 0 ? (
                  <LoansNotLoaded
                     onRetry={() => {
                        setLoansSettledFor(null);
                        setLoadTries((n) => n + 1);
                     }}
                  />
               ) : myLoans.length > 0 ? (
                  // They have loans, only not in this tab or search: never "No transactions yet".
                  <div className="flex flex-col items-center gap-md-3 px-md-5 py-16" data-testid="history-no-match">
                     <p className="text-center text-md-h5 font-semibold text-md-heading">Nothing here</p>
                     <button
                        className="min-h-[48px] rounded-md-lg px-md-4 text-md-b1 font-semibold text-md-primary-1200 underline underline-offset-4"
                        onClick={() => {
                           setActiveTab('all');
                           setSearchQuery('');
                           setAppliedFilters({ sortBy: '', status: '' });
                        }}
                        type="button"
                     >
                        Show all
                     </button>
                  </div>
               ) : (
                  <EmptyState variant={isBorrower ? 'borrower' : 'lender'} />
               )}
               </>
               )}
            </div>
         </div>
      </div>
   );
}
