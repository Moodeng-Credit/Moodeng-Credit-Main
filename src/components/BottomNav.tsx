import { useSelector } from 'react-redux';
import { Link, useLocation } from 'react-router-dom';

import { type BottomNavPrimaryAction, useBottomNavActionState } from '@/components/BottomNavActionContext';

import { useIsBorrower } from '@/hooks/useIsBorrower';

import { shouldShowCashOutTab } from '@/lib/bottomNavCashOut';

import type { RootState } from '@/store/store';

interface NavTab {
   label: string;
   path: string;
   icon: string;
   requiresRole?: boolean;
}

type NavItem = NavTab | { type: 'primary-action' };

const BORROWER_TABS: NavTab[] = [
   { label: 'Request Board', path: '/request-board', icon: 'request-board.svg' },
   { label: 'Repay', path: '/repay', icon: 'repay.svg', requiresRole: true },
   { label: 'Dashboard', path: '/dashboard', icon: 'dashboard.svg', requiresRole: true },
   { label: 'History', path: '/history', icon: 'history.svg', requiresRole: true },
   { label: 'Account', path: '/account', icon: 'account.svg' }
];

// Shown in Repay's slot for the first 24h after a loan is funded (see shouldShowCashOutTab).
const CASH_OUT_TAB: NavTab = { label: 'Cash out', path: '/withdraw', icon: 'wallet.svg', requiresRole: true };

const LENDER_TABS: NavTab[] = [
   { label: 'Request Board', path: '/request-board', icon: 'request-board.svg' },
   { label: 'Dashboard', path: '/lender/dashboard', icon: 'dashboard.svg' },
   { label: 'History', path: '/history', icon: 'history.svg' },
   { label: 'Account', path: '/account', icon: 'account.svg' }
];

const REPAY_ACTION_TABS: NavItem[] = [BORROWER_TABS[0], BORROWER_TABS[2], { type: 'primary-action' }, BORROWER_TABS[3], BORROWER_TABS[4]];

const MASK_BASE: React.CSSProperties = {
   WebkitMaskSize: 'contain',
   maskSize: 'contain',
   WebkitMaskRepeat: 'no-repeat',
   maskRepeat: 'no-repeat',
   WebkitMaskPosition: 'center',
   maskPosition: 'center'
};

function PrimaryActionSlot({ action }: { action: BottomNavPrimaryAction }) {
   const isDisabled = Boolean(action.disabled);

   return (
      <div className="relative flex w-full flex-col items-center">
         <span className="pointer-events-none absolute -top-9 left-1/2 z-0 h-[82px] w-[104px] -translate-x-1/2 rounded-t-[60px] bg-md-neutral-100" />
         <button
            type="button"
            onClick={action.onClick}
            disabled={isDisabled}
            aria-label={action.ariaLabel}
            style={{ pointerEvents: isDisabled ? 'none' : 'auto' }}
            className={[
               'bottom-nav-primary-button relative z-50 -mt-8 flex h-16 w-16 items-center justify-center rounded-md-pill border-[6px] border-md-neutral-100 shadow-none transition focus:outline-none focus:ring-2 focus:ring-md-primary-300',
               isDisabled
                  ? 'pointer-events-none cursor-not-allowed bg-md-neutral-600 text-md-neutral-50'
                  : 'pointer-events-auto bg-md-primary-1200 text-md-neutral-50 hover:bg-md-primary-1500 active:translate-y-0.5'
            ].join(' ')}
         >
            <span
               className="h-7 w-7 bg-current"
               aria-hidden="true"
               style={{
                  ...MASK_BASE,
                  WebkitMaskImage: `url('/icons/${action.icon}')`,
                  maskImage: `url('/icons/${action.icon}')`
               }}
            />
         </button>
         <span
            className={[
               'relative z-40 mt-1 text-center text-xs font-semibold leading-tight',
               isDisabled ? 'text-md-neutral-1000' : 'text-md-primary-1200'
            ].join(' ')}
         >
            {action.isProcessing ? 'Paying' : action.label}
         </span>
      </div>
   );
}

function isActiveTab(pathname: string, tabPath: string) {
   if (tabPath === '/account' || tabPath === '/history') return pathname === tabPath || pathname.startsWith(`${tabPath}/`);
   return pathname === tabPath;
}

function StandardTab({ tab, isActive, isBorrower, isLocked }: { tab: NavTab; isActive: boolean; isBorrower: boolean; isLocked: boolean }) {
   const showBg = isActive && isBorrower && !isLocked;
   const destination = isLocked ? '/onboarding/role' : tab.path;

   return (
      <Link
         key={tab.path}
         to={destination}
         aria-current={isActive && !isLocked ? 'page' : undefined}
         aria-disabled={isLocked ? true : undefined}
         title={isLocked ? 'Choose a role first' : undefined}
         className="relative z-40 flex w-full flex-1 flex-col items-center gap-1 self-stretch border-0 bg-transparent p-0 pointer-events-auto"
      >
         <div className={`flex h-9 w-9 shrink-0 items-center justify-center ${showBg ? 'rounded-md-md bg-md-primary-900' : ''}`}>
            <div
               className={[
                  'h-6 w-6 shrink-0',
                  isLocked ? 'bg-md-neutral-600' : showBg ? 'bg-white' : isActive ? 'bg-md-primary-900' : 'bg-md-neutral-1000'
               ].join(' ')}
               style={{
                  ...MASK_BASE,
                  WebkitMaskImage: `url('/icons/${tab.icon}')`,
                  maskImage: `url('/icons/${tab.icon}')`
               }}
            />
         </div>
         <span
            className={[
               // Five words in one row: at large phone text they ran into each other, so these keep their size.
               'w-full text-center text-md-b4 font-medium leading-[11px] [-webkit-text-size-adjust:100%] [text-size-adjust:100%]',
               isLocked ? 'text-md-neutral-700' : isActive ? 'text-md-primary-900' : 'text-md-neutral-1000'
            ].join(' ')}
         >
            {tab.label}
         </span>
      </Link>
   );
}

/** payOnly: no tabs, only the Pay button a page sets (overdue borrowers on /repay: every tab led back to
 *  /account-restricted). Renders nothing when the page sets none. See src/lib/bottomNavMode.ts. */
export default function BottomNav({ payOnly = false }: { payOnly?: boolean }) {
   const isBorrower = useIsBorrower();
   const userRole = useSelector((state: RootState) => state.auth.user?.userRole);
   const userId = useSelector((state: RootState) => state.auth.user?.id);
   const loans = useSelector((state: RootState) => state.loans.loans.gloans);
   const location = useLocation();
   const { primaryAction } = useBottomNavActionState();
   const activePrimaryAction =
      isBorrower && location.pathname === '/repay' && primaryAction?.path === location.pathname ? primaryAction : null;
   const showCashOut = isBorrower && shouldShowCashOutTab(loans || [], userId);
   const borrowerTabs = showCashOut ? BORROWER_TABS.map((tab) => (tab.path === '/repay' ? CASH_OUT_TAB : tab)) : BORROWER_TABS;
   const navItems: NavItem[] = activePrimaryAction ? REPAY_ACTION_TABS : isBorrower ? borrowerTabs : LENDER_TABS;
   const needsRoleSelection = !userRole;

   if (payOnly) {
      if (!activePrimaryAction) return null;
      return (
         <nav
            aria-label="Pay"
            className="bottom-nav-shell fixed left-1/2 z-50 w-[calc(100%-40px)] max-w-[400px] -translate-x-1/2 overflow-visible rounded-md-pill bg-md-neutral-100 px-5 py-3 shadow-md-nav"
         >
            <div className="relative h-[60px]">
               <div className="pointer-events-none absolute bottom-1 left-1/2 z-50 w-20 -translate-x-1/2">
                  <PrimaryActionSlot action={activePrimaryAction} />
               </div>
            </div>
         </nav>
      );
   }

   return (
      <nav className="bottom-nav-shell fixed left-1/2 z-50 w-[calc(100%-40px)] max-w-[400px] -translate-x-1/2 overflow-visible rounded-md-pill bg-md-neutral-100 px-5 py-3 shadow-md-nav">
         <div className={['relative h-[60px] items-end justify-center', activePrimaryAction ? 'grid grid-cols-5' : 'flex'].join(' ')}>
            {navItems.map((item) => {
               if ('type' in item) {
                  return <div key="bottom-nav-primary-action-spacer" aria-hidden="true" className="pointer-events-none" />;
               }

               return (
                  <StandardTab
                     key={item.path}
                     tab={item}
                     isActive={isActiveTab(location.pathname, item.path)}
                     isBorrower={isBorrower}
                     isLocked={needsRoleSelection ? Boolean(item.requiresRole) : false}
                  />
               );
            })}
            {activePrimaryAction ? (
               <div className="pointer-events-none absolute bottom-1 left-1/2 z-50 w-20 -translate-x-1/2">
                  <PrimaryActionSlot action={activePrimaryAction} />
               </div>
            ) : null}
         </div>
      </nav>
   );
}
