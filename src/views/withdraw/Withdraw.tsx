import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import {
   AlertTriangle,
   ArrowRight,
   Check,
   ChevronDown,
   ChevronLeft,
   ChevronRight,
   ClipboardCheck,
   Copy,
   Download,
   Info,
   Landmark,
   Loader2,
   MessageCircle,
   PlayCircle,
   ShieldAlert,
   X
} from 'lucide-react';
import posthog from 'posthog-js';
import { useSelector } from 'react-redux';
import { useLocation, useNavigate } from 'react-router-dom';
import { erc20Abi } from 'viem';
import { useAccount, useReadContract, useWaitForTransactionReceipt } from 'wagmi';

import GuideCards, { type GuideCard } from '@/components/guide/GuideCards';
import { OPEN_WORD } from '@/components/guide/openWord';
import { useReplayClass } from '@/components/motion/TapDelight';
import MyAppOffer from '@/components/MyAppOffer';
import OtherAccountCashout, { useOtherAccountCashout } from '@/components/OtherAccountCashout';
import SlideToSend from '@/components/slide/SlideToSend';
import { useMoneySlide } from '@/components/slide/useMoneySlide';
import { openSupportContacts } from '@/components/support/supportContacts';
import { TOAST_TYPES } from '@/components/ToastSystem/config/toastConfig';
import { useToast } from '@/components/ToastSystem/hooks/useToast';
import { FILMS } from '@/components/waiting/films';
import { preloadFilms } from '@/components/waiting/filmLoad';
import { FlightStage } from '@/components/waiting/FlightStage';
import { MoodengFilm } from '@/components/waiting/MoodengFilm';
import { isFlying, SEND_FILM_NAMES, SEND_LATER_FILM_NAMES, sendFilmName } from '@/components/waiting/sendFilm';

import { useGeoCheck } from '@/hooks/useGeoCheck';
import { useWalletMadeAtSend } from '@/hooks/useWalletMadeAtSend';
import { useIdOnboarding } from '@/hooks/useIdOnboarding';
import { useLoanData } from '@/hooks/useLoanData';
import { useMyApp } from '@/hooks/useMyApp';
import useWallet, { type PaymentMethod, useActivePaymentMethod } from '@/hooks/useWallet';

import { parseDateSafely } from '@/utils/dateFormatters';

import { COINS_PH_SUSPENDED, COINS_PH_SUSPENDED_MESSAGE, COINS_PH_SUSPENDED_TITLE } from '@/config/paymentRails';
import { ALLOWED_CHAIN_ID, BASE_USDC_ADDRESS } from '@/config/wagmiConfig';
import { type LocaleCode, useLocalization } from '@/i18n';
import { clearPendingBasePayment, registerPendingBasePayment } from '@/lib/basePayReconciliation';
import { cashOutRepayFigure } from '@/lib/feeDiscount';
import { rememberCashout, usedLastTime } from '@/lib/myApp';
import type { CashCard } from '@/lib/payAbroadCashOut';
import { readKept, writeKept } from '@/lib/keptField';
import { recordWithdrawal } from '@/lib/recordWithdrawal';
import { clearStep, readStep, writeStep } from '@/lib/stepMemory';
import { estimateCost } from '@/lib/pesoCashOut';
import { useUsdcRate } from '@/lib/useUsdcRate';
import { getBaseWalletLockStatus } from '@/lib/walletProvider';
import { CashoutGateError, startCashoutFaceCheck } from '@/lib/withdraw/cashoutFaceGate';
import type { RootState } from '@/store/store';
// Base lessons hook (base-lessons branch): off = this flow is unchanged.
import { BaseLessonGate, useBaseLessons, useCashOutBaseTick } from '@/views/baseLessons/BaseLessonGate';
import { cashoutVariant } from '@/views/baseLessons/placement';
import { CONNECT_HIPPOS, StepCelebration } from '@/views/dashboard/components/connectKit';
import { StepDoneFilm } from '@/views/dashboard/components/StepDoneFilm';
import { DoneRow, GoldButton, Card as GoldCard, SoftButton, StepHead, WaitRow } from '@/views/indonesia/ui';
import WaltCashoutFlow from '@/views/indonesia/walt/WaltCashoutFlow';
import { WaltIcon } from '@/views/indonesia/walt/waltUi';
import BankPayoutFlow from '@/views/withdraw/BankPayoutFlow';
import CashOutVideo from '@/views/withdraw/CashOutVideo';
import type { VideoApp } from '@/views/withdraw/cashOutVideos';
import CashOutAbroadCard, { type CashShown } from '@/views/withdraw/CashOutAbroadCard';
import MayaCashoutFlow, { MayaIcon, useMayaEnabled } from '@/views/withdraw/MayaCashoutFlow';
import { useBankPayoutAvailable } from '@/views/withdraw/useBankPayoutAvailable';

import './withdraw-theme.css';
import { RepayHelpRow } from '@/views/repay/RepayStory';

/** "Open" in front of a bold tap path. */
function OpenWord() {
   return <span data-i18n-skip="">{OPEN_WORD[useLocalization().locale]}</span>;
}

const FONT = `-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Inter", sans-serif`;

// Withdraw-funnel analytics. PostHog only initialises in production (see main.tsx),
// so this is a no-op in dev/preview — capture() is safe to call regardless.
function track(event: string, props?: Record<string, unknown>) {
   if (import.meta.env.PROD) posthog.capture(event, props);
}

type Screen = 'celebrate' | 'withdraw';
// 'walt' = Indonesia track: to their saved Walt (Telegram wallet) address through Relay (WaltCashoutFlow).
// 'maya' = Philippines: to their saved Maya address (USDC on Solana) through Relay (MayaCashoutFlow).
// 'bank' = Philippines: pesos straight to their bank account through Stableyard (BankPayoutFlow, switch peso_cashout).
type Provider = 'binance' | 'coinsph' | 'gcash' | 'pdax' | 'kraken' | 'coinbase' | 'walt' | 'maya' | 'bank';

// Indonesia-track borrowers (users.market = 'ID'). Preview: /withdraw-preview?market=id.
function useIsIndo(isPreview: boolean) {
   const { isIndo } = useIdOnboarding();
   if (isPreview) return new URLSearchParams(window.location.search).get('market') === 'id';
   return isIndo;
}

// Real data + actions provided by the page root and consumed by the ported
// prototype components. `available` replaces the prototype's hardcoded
// LOAN_USDC; `send` replaces the simulated transfer with a real on-chain USDC
// Transfer; `repayUsdc`/`dueDate` come from the borrower's funded loan.
type WithdrawData = {
   // Illustrative amount for estimate/instructional copy only (e.g. "once your X USDC shows in
   // Binance…"). Falls back to the funded-loan amount when the real balance isn't known, so it
   // MUST NEVER be shown as the wallet's available balance — that's what `spendable` is for.
   // Showing this as "available" told a borrower she had 15 USDC when her wallet held 0.
   available: number;
   // Hard cap for the amount field + Max button AND the source of every "available balance"
   // display: the *verified* on-chain balance, never the loan estimate. `null` while it's still
   // loading — send stays disabled until we can prove the wallet holds the funds, so we can't
   // authorise an over-send.
   spendable: number | null;
   // Whether there's a wallet whose balance we can actually read. False when no wallet is
   // connected/linked, so the UI can say "connect your wallet" instead of spinning on
   // "Checking your balance…" forever or, worse, showing a fabricated balance.
   walletConnected: boolean;
   repayUsdc: number | null;
   dueDate: string | null;
   walletAddress: string;
   /** The signed-in borrower ('preview' on /withdraw-preview); keys the remembered cash-out addresses. */
   userId: string;
   isPreview: boolean;
   // True when the borrower cashes out from an Openfort instant wallet: the send is gasless and
   // backend-signed, so button copy must not tell them to "Confirm in your wallet" (no popup).
   isInstantWallet: boolean;
   // Returns the on-chain tx hash (or null if the send failed / was rejected).
   // `exchange` labels the destination for the withdrawal record + notification.
   // `confirmed` is true when the payment already settled on-chain before returning (Base Pay),
   // so the caller can resolve the UI immediately instead of watching for a tx receipt.
   // `onSubmitted` fires the instant the payment is approved/broadcast (before on-chain
   // confirmation), so the button can flip "Confirm in your wallet…" → "Confirming on Base…".
   send: (
      toAddress: string,
      amount: string,
      exchange: string,
      onSubmitted?: () => void
   ) => Promise<{ hash: string; confirmed: boolean } | null>;
};
const WithdrawDataContext = createContext<WithdrawData | null>(null);
function useWithdrawData(): WithdrawData {
   const ctx = useContext(WithdrawDataContext);
   if (!ctx) throw new Error('useWithdrawData must be used within Withdraw');
   return ctx;
}

function isValidAddress(a: string) {
   return /^0x[0-9a-fA-F]{40}$/.test(a.trim());
}

/* ─── primitives ─────────────────────────────────────────────────── */
function Card({ children, className = '', radius = '16px' }: { children: React.ReactNode; className?: string; radius?: string }) {
   return (
      <div className={`bg-[var(--surface)] relative ${className}`} style={{ boxShadow: 'var(--card-shadow)', borderRadius: radius }}>
         <div
            aria-hidden
            className="absolute inset-0 border border-[var(--border-card-2)] pointer-events-none"
            style={{ borderRadius: radius }}
         />
         {children}
      </div>
   );
}

function PrimaryBtn({
   children,
   disabled,
   onClick,
   className = ''
}: {
   children: React.ReactNode;
   disabled?: boolean;
   onClick?: () => void;
   className?: string;
}) {
   return (
      <button
         disabled={disabled}
         onClick={onClick}
         className={`w-full rounded-[16px] px-[20px] py-[16px] flex items-center justify-center gap-[8px] text-[16px] font-semibold leading-[24px] tracking-[-0.32px] text-white transition-all active:scale-[0.98] ${
            disabled ? 'bg-[var(--disabled)] cursor-not-allowed' : 'bg-[var(--primary)] hover:bg-[var(--primary-hover)]'
         } ${className}`}
      >
         {children}
      </button>
   );
}

/* Live USDC → fiat rate — shared hook (also powers the balance card's peso line). */

function ReceiveEstimate({ currency, usdcAmount }: { currency: string; usdcAmount: number }) {
   const lower = currency.toLowerCase();
   const cur = lower === 'php' || lower === 'eur' ? lower : 'usd';
   const symbol = cur === 'php' ? '₱' : cur === 'eur' ? '€' : '$';
   const { value, live } = useUsdcRate(cur);
   const val = usdcAmount * value;
   return (
      <>
         <p className="text-[19px] font-semibold text-[var(--ink)] tracking-[-0.4px] mt-[4px]">
            ≈ {symbol}
            {val.toLocaleString(undefined, { maximumFractionDigits: 0 })}
         </p>
         <p className="text-[11px] text-[var(--text-faint)] leading-[15px] mt-[2px]">
            1 USDC ≈ {symbol}
            {value.toLocaleString(undefined, { maximumFractionDigits: cur === 'eur' ? 2 : 0 })} · {currency}
            {live ? '' : ' (est.)'}
         </p>
      </>
   );
}

/* ─── Brand / flag SVGs ──────────────────────────────────────────── */
function BinanceMarkGold({ className = '' }: { className?: string }) {
   return (
      <svg viewBox="0 0 24 24" className={className} xmlns="http://www.w3.org/2000/svg">
         <path
            fill="#F3BA2F"
            d="m16.624 13.92 2.717 2.716-7.353 7.353-7.352-7.352 2.717-2.717 4.636 4.66 4.635-4.66zm4.637-4.636L24 12l-2.715 2.716L18.568 12l2.693-2.716zm-9.272 0 2.716 2.692-2.717 2.717L9.272 12l2.716-2.715zm-9.273 0L5.41 12l-2.692 2.692L0 12l2.716-2.716zM11.99.01l7.352 7.33-2.717 2.715-4.636-4.636-4.635 4.66-2.717-2.716L11.989.011z"
         />
      </svg>
   );
}

function GCashMark({ className = '' }: { className?: string }) {
   return (
      <svg viewBox="0 0 100 100" className={className} xmlns="http://www.w3.org/2000/svg">
         <path d="M64 22 A30 30 0 1 0 64 78" fill="none" stroke="#1C84FF" strokeWidth="11" strokeLinecap="round" />
         <path
            d="M56 35 A18 18 0 1 0 56 65 L56 50 L43 50"
            fill="none"
            stroke="#0A2FA8"
            strokeWidth="11"
            strokeLinecap="round"
            strokeLinejoin="round"
         />
         <path d="M76 39 A16 16 0 0 1 76 61" fill="none" stroke="#45C7FF" strokeWidth="6.5" strokeLinecap="round" />
         <path d="M85 31 A25 25 0 0 1 85 69" fill="none" stroke="#45C7FF" strokeWidth="6.5" strokeLinecap="round" />
      </svg>
   );
}

function PdaxMark({ className = '' }: { className?: string }) {
   return (
      <svg viewBox="0 0 100 100" className={className} xmlns="http://www.w3.org/2000/svg">
         <rect width="100" height="100" fill="#0A2756" />
         <path d="M47 22 H76 L64 52 H52 L40 78 H24 L36 50 H36 Z" fill="#6FD65A" />
      </svg>
   );
}

function UsdcMark({ className = '' }: { className?: string }) {
   return (
      <svg viewBox="0 0 24 24" className={className} xmlns="http://www.w3.org/2000/svg">
         <circle cx="12" cy="12" r="12" fill="#2775CA" />
         <svg x="5" y="4" width="14" height="16" viewBox="0 0 14 16">
            <path
               fill="#FFFFFF"
               fillRule="evenodd"
               d="M5.5 13.47c0 .19-.15.29-.33.24a5.995 5.995 0 0 1 0-11.42c.18-.06.33.05.33.24v.46c0 .13-.1.27-.22.31C3.37 4 2 5.84 2 7.99s1.37 3.99 3.28 4.69c.12.04.22.19.22.31v.47Z"
            />
            <path
               fill="#FFFFFF"
               fillRule="evenodd"
               d="M7.5 11.75c0 .14-.11.25-.25.25h-.5c-.14 0-.25-.11-.25-.25v-.79c-1.09-.15-1.62-.76-1.77-1.59c-.03-.14.09-.27.23-.27h.57c.12 0 .22.08.24.2c.11.5.39.87 1.27.87c.65 0 1.1-.36 1.1-.9s-.27-.74-1.22-.9c-1.4-.19-2.06-.61-2.06-1.71c0-.85.64-1.5 1.63-1.65v-.77c0-.14.11-.25.25-.25h.5c.14 0 .25.11.25.25v.8c.81.14 1.32.6 1.48 1.36c.03.14-.08.28-.23.28h-.53c-.11 0-.21-.08-.24-.18c-.14-.48-.49-.69-1.08-.69c-.66 0-1 .32-1 .77c0 .47.19.71 1.21.86c1.37.19 2.08.58 2.08 1.75c0 .89-.66 1.61-1.69 1.77v.79Z"
            />
            <path
               fill="#FFFFFF"
               fillRule="evenodd"
               d="M8.83 13.71c-.18.06-.33-.05-.33-.24v-.46c0-.14.08-.27.22-.31C10.63 12 12 10.16 12 8.01s-1.37-3.99-3.28-4.69a.36.36 0 0 1-.22-.31v-.46c0-.19.15-.3.33-.24C11.25 3.08 13 5.35 13 8.02s-1.75 4.93-4.17 5.71Z"
            />
         </svg>
      </svg>
   );
}

function BaseMark({ className = '' }: { className?: string }) {
   return (
      <svg viewBox="0 0 512 512" className={className} xmlns="http://www.w3.org/2000/svg">
         <rect width="512" height="512" rx="96" fill="#0957FF" />
         <circle cx="256" cy="256" r="180" fill="#FFFFFF" />
         <rect x="198" y="198" width="116" height="116" rx="12" fill="#0957FF" />
      </svg>
   );
}

/* ── App-icon tiles ── */
function BinanceAppIcon({ className = '' }: { className?: string }) {
   return (
      <div className={`rounded-[16px] bg-[#181A20] flex items-center justify-center ${className}`}>
         <BinanceMarkGold className="w-[52%] h-[52%]" />
      </div>
   );
}
function GCashAppIcon({ className = '' }: { className?: string }) {
   return (
      <div className={`rounded-[16px] bg-white flex items-center justify-center ${className}`}>
         <GCashMark className="w-[85%] h-[85%]" />
      </div>
   );
}
function PdaxAppIcon({ className = '' }: { className?: string }) {
   return (
      <div className={`rounded-[16px] bg-[#0A2756] flex items-center justify-center overflow-hidden ${className}`}>
         <PdaxMark className="w-full h-full" />
      </div>
   );
}
function CoinsPhAppIcon({ className = '' }: { className?: string }) {
   return (
      <div className={`rounded-[16px] overflow-hidden flex items-center justify-center ${className}`}>
         <svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" className="w-full h-full">
            <circle cx="50" cy="50" r="50" fill="#F0A500" />
            <circle cx="50" cy="50" r="41" fill="#3B6CC8" />
            <path d="M62 36 A18 18 0 1 0 62 64" fill="none" stroke="#FFFFFF" strokeWidth="11" strokeLinecap="round" />
         </svg>
      </div>
   );
}

function KrakenAppIcon({ className = '' }: { className?: string }) {
   return (
      <div className={`rounded-[16px] bg-[#7132F5] flex items-center justify-center ${className}`}>
         <svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" className="w-[62%] h-[62%]">
            <path
               d="M50 14C28 14 12 31 12 52v18a6 6 0 0 0 12 0V54a4 4 0 0 1 8 0v16a6 6 0 0 0 12 0V54a4 4 0 0 1 8 0v16a6 6 0 0 0 12 0V54a4 4 0 0 1 8 0v16a6 6 0 0 0 12 0V52c0-21-16-38-38-38Z"
               fill="#FFFFFF"
            />
         </svg>
      </div>
   );
}
function CoinbaseAppIcon({ className = '' }: { className?: string }) {
   return (
      <div className={`rounded-[16px] bg-[#0052FF] flex items-center justify-center ${className}`}>
         <svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" className="w-[64%] h-[64%]">
            <circle cx="50" cy="50" r="42" fill="#FFFFFF" />
            <rect x="37" y="37" width="26" height="26" rx="4" fill="#0052FF" />
         </svg>
      </div>
   );
}

// The app's own logo on the "Sent!" screen's To tile, keyed by the flow's exchange name.
const SENT_TO_LOGOS: Record<string, (props: { className?: string }) => React.JSX.Element> = {
   Binance: BinanceAppIcon,
   GCrypto: GCashAppIcon,
   PDAX: PdaxAppIcon,
   'Coins.ph': CoinsPhAppIcon,
   Kraken: KrakenAppIcon,
   Coinbase: CoinbaseAppIcon
};

function AmountCard({ receive, payout }: { receive: React.ReactNode; payout: React.ReactNode }) {
   const { available: LOAN_USDC } = useWithdrawData();
   return (
      <Card className="overflow-hidden">
         <div className="flex">
            <div className="flex-1 px-[14px] py-[12px]">
               <p className="text-[12px] text-[var(--text-muted)]">You're sending</p>
               <div className="flex items-center gap-[7px] mt-[4px]">
                  <span className="text-[19px] font-semibold text-[var(--ink)] tracking-[-0.4px]">{LOAN_USDC} USDC</span>
                  <UsdcMark className="w-[19px] h-[19px]" />
               </div>
            </div>
            <div className="w-px bg-[var(--divider-2)] my-[12px]" />
            <div className="flex-1 px-[14px] py-[12px]">
               <p className="text-[12px] text-[var(--text-muted)]">You'll receive</p>
               {receive}
            </div>
         </div>
         <div className="border-t border-[var(--divider-2)] px-[14px] py-[9px] flex items-center justify-center gap-[7px]">
            <Landmark className="w-[14px] h-[14px] text-[var(--accent)]" />
            <p className="text-[12px] text-[var(--text-2)]">{payout}</p>
         </div>
      </Card>
   );
}

/** video: a YouTube id. spoken: our own video with a voice, Tagalog or English (CashOutVideo). */
type Guide = { title: string; steps: string[]; video?: string; spoken?: { app: VideoApp; fromCashOut?: boolean }; link?: { label: string; url: string } };
type FlowStep = {
   icon?: React.ReactNode;
   title: string;
   desc: string;
   guide?: Guide;
   extra?: React.ReactNode;
   /** A screenshot for the step-by-step cash-out (public/cashout-guides/<app>/). */
   img?: string;
   /** The "paste it below" step: the step-by-step cash-out shows its own paste box instead. */
   pasteStep?: boolean;
};

function HowToButton({ guide, big = false }: { guide: Guide; big?: boolean }) {
   const [open, setOpen] = useState(false);
   return (
      <>
         {big ? (
            <SoftButton onClick={() => setOpen(true)}>
               <PlayCircle className="size-5" aria-hidden="true" /> Show me how
            </SoftButton>
         ) : (
            <button
               onClick={() => setOpen(true)}
               className="inline-flex items-center gap-[5px] mt-[6px] text-[12px] font-semibold text-[var(--accent)] hover:text-[var(--primary)] transition-colors"
            >
               <PlayCircle className="w-[14px] h-[14px]" /> Show me how
            </button>
         )}
         {open && <HowToModal guide={guide} onClose={() => setOpen(false)} />}
      </>
   );
}

function HowToModal({ guide, onClose }: { guide: Guide; onClose: () => void }) {
   return (
      <div className="absolute inset-0 bg-black/40 flex items-end justify-center z-[60]" onClick={onClose}>
         <div
            className="w-full bg-[var(--surface)] rounded-t-[24px] p-[20px] space-y-[16px] pb-[max(20px,env(safe-area-inset-bottom))]"
            style={{ boxShadow: 'var(--sheet-shadow)' }}
            onClick={(e) => e.stopPropagation()}
         >
            <div className="flex items-start justify-between gap-[12px]">
               <p className="text-[18px] font-semibold leading-[1.25] tracking-[-0.4px] text-[var(--ink)] pr-[8px]">{guide.title}</p>
               <button onClick={onClose} className="opacity-50 hover:opacity-100 transition-opacity shrink-0 mt-[2px]">
                  <X className="w-5 h-5 text-[var(--ink)]" />
               </button>
            </div>
            {guide.spoken ? (
               <CashOutVideo {...guide.spoken} title={guide.title} />
            ) : guide.video ? (
               <div className="rounded-[16px] overflow-hidden bg-black aspect-video">
                  <iframe
                     className="w-full h-full"
                     src={`https://www.youtube-nocookie.com/embed/${guide.video}`}
                     title={guide.title}
                     loading="lazy"
                     allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                     allowFullScreen
                  />
               </div>
            ) : (
               <div className="rounded-[16px] bg-[var(--surface-1)] border border-[var(--border-3)] aspect-video flex flex-col items-center justify-center gap-[8px]">
                  <div
                     className="w-[50px] h-[50px] rounded-full bg-white/90 flex items-center justify-center"
                     style={{ boxShadow: '0px 4px 12px rgba(96,16,210,0.15)' }}
                  >
                     <PlayCircle className="w-[26px] h-[26px] text-[var(--primary)]" />
                  </div>
                  <p className="text-[12px] font-semibold text-[var(--accent)] tracking-[-0.24px]">Video guide coming soon</p>
               </div>
            )}
            <div className="space-y-[12px]">
               {guide.steps.map((s, i) => (
                  <div key={i} className="flex gap-[10px]">
                     <div className="w-[22px] h-[22px] rounded-full bg-[var(--surface-1)] text-[var(--accent)] text-[12px] font-semibold flex items-center justify-center shrink-0 mt-[1px]">
                        {i + 1}
                     </div>
                     <p className="text-[14px] leading-[21px] tracking-[-0.28px] text-[var(--ink-2)]">{s}</p>
                  </div>
               ))}
            </div>
            {guide.link && (
               <a
                  href={guide.link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-[6px] w-full rounded-[14px] py-[12px] text-[14px] font-semibold text-[var(--primary)] bg-[var(--surface-1)] hover:bg-[var(--hover-1)] transition-colors"
               >
                  {guide.link.label} <ArrowRight className="w-[15px] h-[15px]" />
               </a>
            )}
            <PrimaryBtn onClick={onClose}>Got it</PrimaryBtn>
         </div>
      </div>
   );
}

function StepList({ steps, bare = false }: { steps: FlowStep[]; bare?: boolean }) {
   const rows = steps.map((s, i) => (
      <div key={i} className="flex gap-[13px]">
         <div className="flex flex-col items-center shrink-0">
            <div className="w-[24px] h-[24px] rounded-full bg-[var(--surface-1)] border border-[var(--border-2)] text-[var(--primary)] text-[11px] font-bold flex items-center justify-center shrink-0">
               {i + 1}
            </div>
            {i < steps.length - 1 && <div className="w-[2px] flex-1 bg-[var(--divider-2)] min-h-[14px] my-[5px]" />}
         </div>
         <div className={`flex-1 min-w-0 ${i < steps.length - 1 ? 'pb-[16px]' : ''}`}>
            <div className="flex items-center gap-[7px] pt-[2px]">
               <p className="text-[15px] text-[var(--ink)] leading-[20px]" style={{ fontWeight: 590 }}>
                  {s.title}
               </p>
            </div>
            <p className="text-[13px] text-[var(--text-muted)] leading-[18px] mt-[3px]">{s.desc}</p>
            {s.extra}
            {s.guide && <HowToButton guide={s.guide} />}
         </div>
      </div>
   ));
   return bare ? <>{rows}</> : <Card className="p-[18px]">{rows}</Card>;
}

function TimelineStep({
   n,
   title,
   last,
   done,
   children
}: {
   n: number;
   title: React.ReactNode;
   last?: boolean;
   done?: boolean;
   children?: React.ReactNode;
}) {
   return (
      <div className="flex gap-[14px]">
         <div className="flex flex-col items-center shrink-0">
            <div
               className={`w-[26px] h-[26px] rounded-full text-[12px] font-bold flex items-center justify-center z-10 transition-colors border ${
                  done
                     ? 'bg-[var(--green)] border-[var(--green)] text-white'
                     : 'bg-[var(--surface-1)] border-[var(--border-2)] text-[var(--primary)]'
               }`}
            >
               {done ? <Check className="w-[13px] h-[13px]" strokeWidth={3} /> : n}
            </div>
            {!last && <div className="w-[2px] flex-1 bg-[var(--border-2)] min-h-[20px]" />}
         </div>
         <div className={`flex-1 min-w-0 ${last ? 'pb-[2px]' : 'pb-[20px]'}`}>
            <p className="text-[15px] font-semibold text-[var(--ink)] leading-[1.3] tracking-[-0.3px] pt-[4px]">{title}</p>
            {children && <div className="mt-[10px]">{children}</div>}
         </div>
      </div>
   );
}

// "USDC on Base": the little word between the two, which can't be translated on its own.
const ON_NETWORK: Record<LocaleCode, string> = { en: 'on', fil: 'sa', id: 'di jaringan', th: 'บนเครือข่าย', vi: 'trên mạng' };

function BaseOnlyNotice({ className = '' }: { className?: string }) {
   const { locale } = useLocalization();
   return (
      <div
         className={`rounded-[16px] bg-[var(--surface-2)] border border-[var(--border-1)] p-[16px] flex items-start gap-[12px] ${className}`}
      >
         <ShieldAlert className="w-[20px] h-[20px] text-[var(--accent)] shrink-0 mt-[1px]" />
         <p className="text-[13px] leading-[21px] text-[var(--text-2)]">
            Send only <UsdcMark className="inline-block w-[15px] h-[15px] align-[-3px] mx-[1px]" />{' '}
            <span className="font-semibold text-[var(--ink)]">USDC</span> <span data-i18n-skip="">{ON_NETWORK[locale]}</span>{' '}
            <BaseMark className="inline-block w-[14px] h-[14px] align-[-3px] mx-[1px]" />{' '}
            <span className="font-semibold text-[var(--ink)]">Base</span>. A different coin or network can't be recovered.
         </p>
      </div>
   );
}

/* ─── Region detection ───────────────────────────────────────────── */
type Region = 'ph' | 'other' | 'loading';
function useRegion(): Region {
   const [region, setRegion] = useState<Region>('loading');
   useEffect(() => {
      fetch('https://ipapi.co/json/')
         .then((r) => r.json())
         .then((d) => setRegion(d.country_code === 'PH' ? 'ph' : 'other'))
         .catch(() => setRegion('ph'));
   }, []);
   return region;
}

// EU + EEA + UK + Switzerland: where Kraken and Coinbase pay out to a local bank.
const EUROPE_COUNTRIES = new Set([
   'AT',
   'BE',
   'BG',
   'HR',
   'CY',
   'CZ',
   'DK',
   'EE',
   'FI',
   'FR',
   'DE',
   'GR',
   'HU',
   'IE',
   'IT',
   'LV',
   'LT',
   'LU',
   'MT',
   'NL',
   'PL',
   'PT',
   'RO',
   'SK',
   'SI',
   'ES',
   'SE',
   'IS',
   'LI',
   'NO',
   'GB',
   'CH'
]);

// True when check-geo puts this visitor's IP in Europe. Only ever used to ADD the European
// exchanges, never to hide another rail. /withdraw-preview?region=eu forces it on.
function useInEurope(isPreview: boolean): boolean {
   const { countryCode } = useGeoCheck(isPreview);
   if (isPreview) return new URLSearchParams(window.location.search).get('region') === 'eu';
   return countryCode != null && EUROPE_COUNTRIES.has(countryCode);
}

/* ─── SCREEN 1: Withdraw your USDC ────────────────────────────────── */
// Tapping a row opens that provider straight away (no select-then-Continue): a wrong tap is one back
// arrow away, and nothing is sent before the provider's own confirm step.
type PickerRowProps = {
   id: Provider;
   onSelect: (id: Provider) => void;
   icon: React.ReactNode;
   name: string;
   line1: string;
   line2: string;
   recommended?: boolean;
   warn?: boolean;
   /** Greyed out and never selected; a tap still calls onSelect so the screen can explain why. */
   paused?: boolean;
   /** "You used GCash last time", under the name. */
   used?: string;
};

function PickerRow({ id, onSelect, icon, name, line1, line2, recommended, warn, paused, used }: PickerRowProps) {
   return (
      <button
         onClick={() => onSelect(id)}
         aria-disabled={paused || undefined}
         className={`relative w-full text-left outline-none ${paused ? 'opacity-50 grayscale' : ''}`}
      >
         {paused && (
            <div className="absolute -top-[9px] left-[14px] z-10 bg-[var(--text-faint)] rounded-full px-[7px] py-[2px] shadow-sm flex items-center justify-center">
               <span className="text-[10.5px] font-bold text-white tracking-[0.2px] leading-none">Temporarily paused</span>
            </div>
         )}
         {recommended && !paused && (
            <div className="absolute -top-[9px] left-[14px] z-10 bg-[var(--primary)] rounded-full px-[7px] py-[2px] shadow-sm flex items-center justify-center">
               <span className="text-[10.5px] font-bold text-white tracking-[0.2px] leading-none">Recommended</span>
            </div>
         )}
         {warn && !recommended && !paused && (
            <div className="absolute -top-[9px] left-[14px] z-10 bg-[var(--amber-icon)] rounded-full px-[7px] py-[2px] shadow-sm flex items-center justify-center">
               <span className="text-[10.5px] font-bold text-white tracking-[0.2px] leading-none">Verify Base first</span>
            </div>
         )}
         <div
            className="rounded-[18px] p-[14px] border-2 flex items-center gap-[14px] transition-all bg-[var(--surface)] border-[var(--border-card)] hover:border-[var(--border-4)] active:scale-[0.99]"
            style={{ boxShadow: '0px 1px 3px rgba(27,28,29,0.05)' }}
         >
            <div className="shrink-0">{icon}</div>
            <div className="flex-1 min-w-0">
               <p className="text-[16px] text-[var(--ink)] leading-[20px]" style={{ fontWeight: 590 }}>
                  {name}
               </p>
               {used ? <p className="text-[13px] font-semibold text-[var(--ink)] leading-[17px] mt-[2px]">{used}</p> : null}
               <p className="text-[12px] text-[var(--text-muted)] leading-[16px] mt-[2px]">{line1}</p>
               <p className="text-[12px] text-[var(--text-faint)] leading-[16px]">{line2}</p>
            </div>
            {!paused && <ChevronRight className="w-[20px] h-[20px] text-[var(--text-faint)] shrink-0" />}
         </div>
      </button>
   );
}

// Styled after the Figma "Milestone_9.23version" screens: the level card's black-italic purple
// headline, white cards with a 2px lavender border, the lavender banner.

/** Cash-out page header in the Milestone banner style (copy left, Moodeng art right). Not tappable: nothing on it looks like a button. */
// Balance only: no repay amount or due date here. A borrower funded minutes earlier read
// the repay line as the next step and paid the loan straight back (Nov 2026). The dashboard shows the due date.
function CashoutBanner({ balanceLine, title }: { balanceLine: string; title: string }) {
   return (
      <div className="relative w-full h-[112px] mb-[16px] rounded-[12px] overflow-hidden text-left bg-[linear-gradient(100deg,#efeaff_0%,#ddd5ff_100%)] dark:bg-[linear-gradient(100deg,#252035_0%,#30285a_100%)]">
         <img
            src="/dashboard-v2/moo-cashout.webp"
            alt=""
            aria-hidden="true"
            className="absolute right-[-10px] bottom-[-30px] h-[142px] w-auto pointer-events-none select-none"
         />
         <div className="relative flex h-full flex-col justify-center pl-[16px] pr-[136px]">
            <h1 className="text-[22px] font-black italic leading-[1.1] tracking-[-0.5px] text-[#6b55f7] dark:text-[#b3a6ff]">{title}</h1>
            <p className="mt-[4px] text-[14px] leading-[18px] text-[#594d65] dark:text-[#e6def0] font-semibold">{balanceLine}</p>
         </div>
      </div>
   );
}

/** What the bank cash-out costs, in pesos and dollars on a $20 loan. Without a real rate of these days: only the share. */
function useBankCostLine(isPreview: boolean): string {
   const { value, live } = useUsdcRate('php');
   // /withdraw-preview?rate=58.5 shows the line with that rate, ?rate=none the line without one.
   const asked = isPreview ? new URLSearchParams(window.location.search).get('rate') : null;
   const rate = asked !== null ? Number(asked) || null : live ? value : null;
   if (rate === null) return 'No other app · costs about 3% · a few minutes';
   const cost = estimateCost(20, rate);
   return `No other app · costs about ₱${cost.pesos} ($${cost.usd.toFixed(2)}) on $20 · a few minutes`;
}

function CelebrateScreen({ onWithdraw, onLater }: { onWithdraw: (p: Provider) => void; onLater: () => void }) {
   const { spendable, walletConnected, isPreview, userId } = useWithdrawData();
   const walletAtSend = useWalletMadeAtSend();
   const navigate = useNavigate();
   const isIndo = useIsIndo(isPreview);
   const inEurope = useInEurope(isPreview);
   // Order for everyone in the Philippines (owner, 2026-12-04): 1 GCrypto (recommended), 2 PDAX, then Maya.
   const gcryptoFirst = !inEurope;
   // Send to Maya (USDC on Solana through Relay): only once the server switch opens it for this account.
   const mayaOn = useMayaEnabled(isPreview) && !isIndo;
   // Straight to their bank account: only when the server says it is open and can pay out right now.
   const bankOn = useBankPayoutAvailable(isPreview) && !isIndo;
   const bankCost = useBankCostLine(isPreview);
   // No region/IP check here (deliberately removed): `useRegion()` is an IP-based guess, not
   // the user's actual location or nationality — a Filipino traveling or living abroad still
   // has working Coins.ph/GCash/PDAX accounts, and a client-side IP lookup routinely misreads
   // a PH mobile carrier as another country anyway. So every provider is always shown below,
   // Coins.ph stays the recommended default for everyone, and a user genuinely abroad can still
   // pick Binance themselves — location must never hide a rail or auto-switch the default.
   // While Coins.ph is suspended (config/paymentRails) PDAX takes its place as the default.
   // The one exception only ADDS rails: a European IP also gets Kraken + Coinbase on top (cash
   // out to EUR over SEPA), since none of the PH apps work for them. The PH rows stay below.
   const [showCoinsPaused, setShowCoinsPaused] = useState(false);
   const [showMore, setShowMore] = useState(false);
   const selectProvider = (id: Provider) => {
      if (id === 'coinsph' && COINS_PH_SUSPENDED) {
         setShowCoinsPaused(true);
         return;
      }
      onWithdraw(id);
   };

   // Our own cash-out comes first and is THE recommended one wherever it is offered (owner, 2027-01-02). Only when it is
   // not offered to this person right now does GCrypto (or Kraken, in Europe) carry the label, and never both at once.
   const [ownCashOut, setOwnCashOut] = useState<CashShown>(isIndo ? 'none' : 'asking');
   const othersLead = isIndo || ownCashOut === 'none';

   // Each app's row, written once: the list and "You used … last time" show the same one.
   const rows: Record<Provider, Omit<PickerRowProps, 'id' | 'onSelect'>> = {
      coinsph: {
         recommended: othersLead && !COINS_PH_SUSPENDED && !inEurope,
         paused: COINS_PH_SUSPENDED,
         icon: <CoinsPhAppIcon className="w-[46px] h-[46px]" />,
         name: 'Coins.ph',
         line1: 'Sell for pesos, withdraw to bank or GCash',
         line2: 'Lowest fees · bank or GCash · ~30 min'
      },
      kraken: {
         recommended: othersLead,
         icon: <KrakenAppIcon className="w-[46px] h-[46px]" />,
         name: 'Kraken',
         line1: 'Sell for euros, withdraw to your bank',
         line2: 'SEPA bank transfer · same day'
      },
      coinbase: {
         icon: <CoinbaseAppIcon className="w-[46px] h-[46px]" />,
         name: 'Coinbase',
         line1: 'Sell for euros, withdraw to your bank',
         line2: 'SEPA bank transfer · same day'
      },
      walt: {
         recommended: true,
         icon: <WaltIcon />,
         name: 'Kirim ke Walt (Telegram)',
         line1: 'Jual USDT ke rupiah di Walt P2P',
         line2: 'Biaya ≈ $0.07 · beberapa detik'
      },
      pdax: {
         icon: <PdaxAppIcon className="w-[46px] h-[46px]" />,
         name: 'PDAX',
         line1: 'Sell for pesos, withdraw to bank or e-wallet',
         line2: 'Bank, GCash or Maya · ~30 min'
      },
      gcash: {
         recommended: othersLead && gcryptoFirst,
         icon: <GCashAppIcon className="w-[46px] h-[46px]" />,
         name: 'GCrypto',
         line1: 'Cash out straight to your GCash',
         line2: gcryptoFirst ? 'No fees · GCash balance · ~5 min' : 'GCash balance · ~5 min'
      },
      maya: {
         icon: <MayaIcon />,
         name: 'Maya',
         line1: 'Send USDC to Maya, sell for pesos there',
         line2: 'Fee ≈ $0.03 · a few seconds'
      },
      bank: {
         icon: (
            <span className="flex size-[46px] items-center justify-center rounded-[12px] bg-[#6b55f7] text-white">
               <Landmark aria-hidden="true" className="size-[26px]" strokeWidth={2} />
            </span>
         ),
         name: 'Straight to your bank',
         line1: 'Pesos land in your bank account',
         line2: bankCost
      },
      binance: {
         icon: <BinanceAppIcon className="w-[46px] h-[46px]" />,
         name: 'Binance',
         line1: 'Sell for local currency via P2P marketplace',
         line2: isIndo ? 'Send on Base · 30 min–hours' : 'GCash, Maya or Bank · 30 min–hours'
      }
   };
   const row = (id: Provider, extra?: Partial<PickerRowProps>) => <PickerRow {...rows[id]} onSelect={selectProvider} id={id} {...extra} />;

   // The app they cashed out to last time comes first (src/lib/myApp.ts); one tap away, today's whole list.
   // (A bank account is not an app: it is never offered as "the app you used last time".)
   const offered: Exclude<Provider, 'bank'>[] = isIndo
      ? ['walt', 'binance']
      : [
           ...(inEurope ? (['kraken', 'coinbase'] as const) : []),
           ...(COINS_PH_SUSPENDED ? [] : (['coinsph'] as const)),
           'gcash',
           'pdax',
           ...(mayaOn ? (['maya'] as const) : []),
           'binance'
        ];
   const myApp = useMyApp({
      flow: 'cashout',
      userId,
      isPreview,
      active: true,
      visit: 'list',
      offered,
      // Still being read when the list opens: Maya's switch, the country, the Indonesia track.
      maybe: isIndo ? [] : ['maya', 'kraken', 'coinbase', 'walt'],
      track
   });
   const offeredApp = myApp.offer?.app;
   const showList = !myApp.waiting && !offeredApp;
   const pickMine = (id: Provider) => {
      myApp.onContinue();
      selectProvider(id);
   };

   const balanceLine = !walletConnected
      ? walletAtSend.later
         ? 'Your loan shows here when it arrives'
         : 'Connect your wallet to see your balance'
      : spendable == null
        ? 'Checking your balance…'
        : `$${spendable} available`;

   return (
      <div className="absolute inset-0 bg-[var(--surface)] flex flex-col">
         <div className="flex-1 overflow-y-auto px-[22px] pt-[max(44px,env(safe-area-inset-top))]">
            <div className="relative flex flex-col items-center text-center pt-[8px] pb-[6px]">
               {[
                  { top: '8%', left: '16%', s: 5, c: '#FCD116', o: 0.7 },
                  { top: '20%', left: '82%', s: 4, c: '#34D981', o: 0.6 },
                  { top: '46%', left: '10%', s: 4, c: 'var(--dot-1)', o: 0.6 },
                  { top: '38%', left: '88%', s: 4, c: 'var(--accent)', o: 0.5 }
               ].map((d, i) => (
                  <div
                     key={i}
                     className="absolute rounded-full pointer-events-none"
                     style={{ top: d.top, left: d.left, width: d.s, height: d.s, background: d.c, opacity: d.o }}
                  />
               ))}
               {/* Moodeng banner on every cash-out list (the old wallet-arrow icon looked bad, 2026-11-19).
                   Balance only: a repay line here read as the next step right after funding (Nov 2026). */}
               <CashoutBanner
                  balanceLine={balanceLine}
                  title={isIndo ? 'Tarik uang kamu' : inEurope ? 'Cash out your USDC' : 'Cash out to pesos'}
               />
            </div>

            <p className="text-[18px] text-[var(--ink)] mt-[10px] mb-[6px]" style={{ fontWeight: 590, letterSpacing: '-0.02em' }}>
               {isIndo ? 'Mau dicairkan ke mana?' : 'How would you like to cash out?'}
            </p>
            <p className="text-[13px] text-[var(--text-muted)] leading-[18px] mb-[14px]">
               {isIndo ? 'Kirim ke Walt di Telegram, lalu jual ke rupiah.' : 'Pick where to get your cash.'}
            </p>
            {/* Every provider is shown to everyone — see the note on `region` above for why
                location must never hide or reorder these based on an IP guess. Coins.ph stays
                the recommended default for everyone; a user genuinely abroad can still pick
                Binance themselves. */}
            <div className="space-y-[10px]">
               {/* Ours: to their own bank account or GCash, or abroad in the money of the country they are in. It shows
                   when the server offers it (CashOutAbroadCard.tsx): enough in the wallet, and somebody who pays today. */}
               {!isIndo ? <CashAbroad onShown={setOwnCashOut} /> : null}
               {myApp.waiting ? <WaitRow>Loading…</WaitRow> : null}
               {offeredApp ? (
                  <MyAppOffer
                     app={offeredApp}
                     onContinue={() => pickMine(offeredApp)}
                     onOther={myApp.onOther}
                     otherClassName="flex min-h-[44px] w-full items-center justify-center text-[14px] font-semibold text-[var(--text-muted)]"
                  >
                     {row(offeredApp, { recommended: false, used: usedLastTime(offeredApp), onSelect: pickMine })}
                  </MyAppOffer>
               ) : null}
               {showList && inEurope && !isIndo && (
                  <>
                     {row('kraken')}
                     {row('coinbase')}
                  </>
               )}
               {showList && isIndo && (
                  <>
                     {row('walt')}
                     {row('binance')}
                  </>
               )}
               {showList && !isIndo && (
                  <>
                     {!COINS_PH_SUSPENDED && row('coinsph')}
                     {/* Order (2026-12-04): GCrypto (recommended, "No fees"), PDAX, then Maya.
                         In Europe Kraken leads, so PDAX comes before GCrypto there. */}
                     {COINS_PH_SUSPENDED && !gcryptoFirst && row('pdax')}
                     {row('gcash')}
                     {(!COINS_PH_SUSPENDED || gcryptoFirst) && row('pdax')}
                     {/* Third, after the two cheapest: GCrypto and PDAX. */}
                     {bankOn ? row('bank') : null}
                     {/* Maya is listed after PDAX and GCrypto (Nov 2026). */}
                     {mayaOn && row('maya')}
                     {/* Binance P2P is the hardest route, so it waits behind "More options". A paused Coins.ph
                         isn't listed at all: a greyed-out row nobody can use only adds noise. */}
                     {showMore ? (
                        row('binance')
                     ) : (
                        <button
                           type="button"
                           onClick={() => setShowMore(true)}
                           className="flex min-h-[44px] w-full items-center justify-center gap-[4px] text-[14px] font-semibold text-[var(--text-muted)]"
                        >
                           More options <ChevronDown className="w-[16px] h-[16px]" strokeWidth={2.4} />
                        </button>
                     )}
                  </>
               )}
               {showCoinsPaused && (
                  <div
                     role="status"
                     className="rounded-[14px] border border-[var(--border-card)] bg-[var(--surface-2)] px-[14px] py-[12px] flex gap-[10px]"
                  >
                     <Info className="w-[16px] h-[16px] text-[var(--text-muted)] shrink-0 mt-[1px]" />
                     <div>
                        <p className="text-[13px] font-semibold text-[var(--ink)]">{COINS_PH_SUSPENDED_TITLE}</p>
                        <p className="text-[12px] text-[var(--text-muted)] leading-[17px] mt-[2px]">{COINS_PH_SUSPENDED_MESSAGE}</p>
                     </div>
                  </div>
               )}
            </div>

            {/* Always shown (owner, 2026-12-28): it used to wait behind "More options", where few people found it. */}
            {!isIndo && (
               <button
                  onClick={() => navigate('/support/guides/withdrawing-to-your-bank')}
                  className="w-full text-center text-[13px] font-semibold text-[var(--accent)] py-[10px] hover:underline"
               >
                  Read the cash-out guide
               </button>
            )}
            <div className="h-[12px]" />
         </div>

         <div className="px-[22px] pt-[12px] pb-[max(14px,env(safe-area-inset-bottom))] bg-[var(--surface)] border-t border-[var(--divider)] space-y-[6px]">
            <button
               onClick={onLater}
               className="w-full min-h-11 text-center text-[14px] font-semibold text-[var(--primary)] py-[6px] hover:underline"
            >
               I'll do this later
            </button>
         </div>
      </div>
   );
}

/* ─── Send confirmation (real on-chain receipt watch) ───────────── */
type SentStatus = 'idle' | 'in-progress' | 'delayed' | 'arrived' | 'failed';

// After ~40s with no receipt we soften "Processing…" to "taking longer than
// usual". The transfer is already broadcast by then, so this is reassurance —
// never a failure, and never a retry (that would risk a double-send).
const CONFIRM_SLOW_MS = 40000;

// Tracks a withdrawal send through to on-chain confirmation. The send button
// broadcasts the transfer and calls `onSent(hash)`; we then watch the receipt on
// Base. Outcomes:
//   • mined OK            → "arrived"  (→ celebration)
//   • mined but reverted  → "failed"   (nothing moved — safe to retry)
//   • no receipt yet >40s → "delayed"  (sent, just unconfirmed — keep watching)
// A receipt-fetch *error* (RPC hiccup) is NOT treated as failure: the tx is out
// there, so we let the timeout move us to "delayed" rather than offer a retry.
function useSendStatus(isPreview: boolean) {
   const [status, setStatus] = useState<SentStatus>('idle');
   const [txHash, setTxHash] = useState<string | null>(null);
   // Base Pay confirms the payment on-chain before it returns, and its id is a userOp hash —
   // which eth_getTransactionReceipt (useWaitForTransactionReceipt) never resolves. So when the
   // send came from Base Pay we skip the receipt watch entirely and resolve to "arrived"
   // immediately; only the wagmi path (a real, just-broadcast tx hash) needs the receipt watch.
   const [preConfirmed, setPreConfirmed] = useState(false);

   // Preview-only: ?sim=delayed|failed exercises the non-happy states locally.
   const sim = isPreview && typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('sim') : null;

   const { data: receipt } = useWaitForTransactionReceipt({
      hash: !isPreview && !preConfirmed && txHash ? (txHash as `0x${string}`) : undefined,
      chainId: ALLOWED_CHAIN_ID,
      query: { enabled: !isPreview && !preConfirmed && Boolean(txHash) }
   });

   // Resolve once we have a mined receipt (works from in-progress or delayed).
   useEffect(() => {
      if (isPreview) {
         if (status !== 'in-progress') return;
         const next: SentStatus = sim === 'failed' ? 'failed' : sim === 'delayed' ? 'delayed' : 'arrived';
         const t = setTimeout(() => setStatus(next), sim ? 1500 : 2500);
         return () => clearTimeout(t);
      }
      if (status !== 'in-progress' && status !== 'delayed') return;
      if (receipt) setStatus(receipt.status === 'success' ? 'arrived' : 'failed');
   }, [status, isPreview, receipt, sim]);

   // Soften the copy if the receipt still hasn't landed (real chain only).
   useEffect(() => {
      if (status !== 'in-progress' || isPreview) return;
      const t = setTimeout(() => setStatus((s) => (s === 'in-progress' ? 'delayed' : s)), CONFIRM_SLOW_MS);
      return () => clearTimeout(t);
   }, [status, isPreview]);

   return {
      status,
      txHash,
      // Only a wagmi/instant-wallet send gives a real Base transaction hash an exchange can look up;
      // Base Pay's id is a userOp hash, so the "not arrived" help doesn't offer it to copy.
      chainTxHash: txHash && !preConfirmed && !isPreview ? txHash : null,
      onSent: (hash: string, confirmed = false) => {
         setTxHash(hash);
         setPreConfirmed(confirmed);
         // Base Pay already settled on-chain, so jump straight to "arrived"; wagmi still needs
         // its receipt, so it starts "in-progress" and the watcher above resolves it.
         setStatus(confirmed ? 'arrived' : 'in-progress');
      },
      reset: () => {
         setTxHash(null);
         setPreConfirmed(false);
         setStatus('idle');
      }
   };
}

function shortRef(hash: string) {
   return `${hash.slice(0, 6)}…${hash.slice(-4)}`;
}

function SentStatusCard({
   exchange,
   amount,
   status,
   txHash,
   isPreview,
   onRetry
}: {
   exchange: string;
   amount: number;
   status: 'in-progress' | 'delayed' | 'failed';
   txHash: string | null;
   isPreview: boolean;
   onRetry: () => void;
}) {
   const navigate = useNavigate();
   const failed = status === 'failed';
   const [copied, setCopied] = useState(false);
   const reference = txHash && !isPreview ? txHash : null;

   const copyRef = () => {
      if (!reference) return;
      navigator.clipboard
         ?.writeText(reference)
         .then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
         })
         .catch(() => {
            /* clipboard blocked — non-critical */
         });
   };

   return (
      <Card className="p-[18px]">
         <div className="flex items-center gap-[14px]">
            <div
               className={`w-[44px] h-[44px] rounded-full flex items-center justify-center shrink-0 ${failed ? 'bg-[var(--danger-bg)]' : 'bg-[var(--surface-1)]'}`}
            >
               {failed ? (
                  <AlertTriangle className="w-[22px] h-[22px] text-[var(--danger)]" />
               ) : (
                  <MoodengFilm scene={FILMS.coin} size={30} />
               )}
            </div>
            <div className="flex-1 min-w-0">
               <p className="text-[16px] font-semibold text-[var(--ink)] tracking-[-0.4px]">
                  {failed ? "Transfer didn't go through" : `Sending ${amount} USDC to ${exchange}`}
               </p>
               <p className="text-[13px] text-[var(--text-muted)] leading-[18px] mt-[3px]">
                  {failed
                     ? 'Nothing left your wallet — you can try again.'
                     : status === 'delayed'
                       ? 'Still processing — this is taking a little longer than usual. Your transfer is on its way.'
                       : 'Processing…'}
               </p>
            </div>
         </div>

         {/* Failure only: a safe retry — the reverted transfer moved no funds. */}
         {failed && (
            <button
               onClick={onRetry}
               className="mt-[14px] w-full rounded-[12px] py-[11px] text-[14px] font-semibold text-[var(--primary)] border border-[var(--border-2)] bg-[var(--surface-1)] hover:bg-[var(--hover-1)] transition-colors active:scale-[0.98]"
            >
               Try again
            </button>
         )}

         {/* Delayed: the money is already sent, so let the user leave gracefully. */}
         {status === 'delayed' && (
            <button
               onClick={() => navigate('/dashboard')}
               className="mt-[14px] w-full rounded-[12px] py-[11px] text-[14px] font-semibold text-[var(--primary)] border border-[var(--border-2)] bg-[var(--surface-1)] hover:bg-[var(--hover-1)] transition-colors active:scale-[0.98]"
            >
               Done
            </button>
         )}

         {/* Delayed or failed: get help, with a copyable reference (no block explorer). */}
         {(status === 'delayed' || failed) && (
            <div className="mt-[12px] flex items-center justify-between gap-[10px] flex-wrap">
               <button
                  onClick={() => openSupportContacts('general')}
                  className="inline-flex items-center gap-[5px] text-[12px] font-semibold text-[var(--accent)] hover:text-[var(--primary)] transition-colors"
               >
                  <MessageCircle className="w-[13px] h-[13px]" /> Contact support
               </button>
               {reference && (
                  <button
                     onClick={copyRef}
                     className="inline-flex items-center gap-[5px] text-[12px] text-[var(--text-muted)] hover:text-[var(--ink)] transition-colors"
                  >
                     {copied ? (
                        <>
                           <Check className="w-[12px] h-[12px] text-[var(--green-2)]" strokeWidth={3} /> Copied
                        </>
                     ) : (
                        <>
                           <Copy className="w-[12px] h-[12px]" /> Ref {shortRef(reference)}
                        </>
                     )}
                  </button>
               )}
            </div>
         )}
      </Card>
   );
}

/* ─── Inline success banner shown after on-chain confirmation ───── */
const PROVIDER_NAMES: Record<Provider, string> = {
   binance: 'Binance',
   coinsph: 'Coins.ph',
   gcash: 'GCrypto',
   pdax: 'PDAX',
   kraken: 'Kraken',
   coinbase: 'Coinbase'
};

function SuccessBanner({ exchange, amount, help }: { exchange: string; amount: number; help?: React.ReactNode }) {
   return (
      <Card className="overflow-hidden">
         <div className="bg-[var(--green-bg)] px-[16px] py-[14px] flex items-center gap-[14px]">
            <div
               className="w-[44px] h-[44px] rounded-full flex items-center justify-center shrink-0"
               style={{ background: 'var(--green)' }}
            >
               <Check className="w-[22px] h-[22px] text-white" strokeWidth={3} />
            </div>
            <div className="flex-1 min-w-0">
               <p className="text-[16px] font-semibold text-[var(--ink)] tracking-[-0.4px]">Sent to {exchange}!</p>
               <p className="text-[13px] text-[var(--text-muted)] leading-[18px] mt-[2px]">
                  {amount} USDC is on its way — arriving in a few minutes.
               </p>
            </div>
         </div>
         {help ? <div className="px-[16px] py-[12px] border-t border-[var(--border-card-2)]">{help}</div> : null}
      </Card>
   );
}

/* ─── "Not in my exchange yet?" help (after a send) ────────────── */
// The send is confirmed on Base, but the exchange hasn't credited it. Almost always the address
// was copied from the exchange's USDC wallet on another network (PDAX, for one, keeps USDC and
// USDC on Base as separate wallets), or the exchange is holding the deposit for review. Either
// way only the exchange's support can find it, and they need the transaction ID.
function NotArrivedHelp({
   exchange,
   address,
   txHash,
   asked = 0
}: {
   exchange: string;
   address: string;
   txHash: string | null;
   /** "Not yet" on the last card: each tap opens the help and brings it into view. */
   asked?: number;
}) {
   const [open, setOpen] = useState(false);
   const box = useRef<HTMLDivElement>(null);
   useEffect(() => {
      if (!asked) return;
      setOpen(true);
      window.requestAnimationFrame(() => box.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }));
   }, [asked]);
   const [copied, setCopied] = useState(false);
   const ending = isValidAddress(address) ? address.slice(-4) : null;

   const copyTx = () => {
      if (!txHash) return;
      track('withdraw_not_arrived_copy_tx', { exchange });
      navigator.clipboard
         ?.writeText(txHash)
         .then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
         })
         .catch(() => {
            /* clipboard blocked — non-critical */
         });
   };

   if (!open) {
      return (
         <button
            onClick={() => {
               setOpen(true);
               track('withdraw_not_arrived_help_opened', { exchange });
            }}
            className="w-full inline-flex items-center justify-center gap-[6px] text-[13px] font-semibold text-[var(--accent)] hover:text-[var(--primary)] transition-colors"
         >
            <Info className="w-[14px] h-[14px]" /> Not showing up after 10 minutes?
         </button>
      );
   }

   const stepBadge = (n: number) => (
      <span className="shrink-0 w-[20px] h-[20px] rounded-full bg-[var(--surface-1)] text-[11px] font-semibold text-[var(--text-muted)] flex items-center justify-center">
         {n}
      </span>
   );
   const stepText = 'text-[13px] leading-[18px] text-[var(--text-muted)]';
   // PDAX often credits USDC on Base straight into the peso balance, so "0 USDC" there can mean it
   // already arrived (a borrower's USDC showed up as PHP). Check that first, on PDAX only.
   const pesoFirst = exchange === 'PDAX';
   const n = pesoFirst ? 1 : 0;

   return (
      <div className="text-left space-y-[10px]" data-testid="not-arrived-help" ref={box}>
         <p className="text-[14px] font-semibold text-[var(--ink)] tracking-[-0.3px]">Not there yet? Your money is safe.</p>
         {pesoFirst ? (
            <div className="flex gap-[10px]">
               {stepBadge(1)}
               <p className={stepText}>Check your peso (PHP) balance first. PDAX often changes USDC on Base into pesos for you.</p>
            </div>
         ) : null}
         <div className="flex gap-[10px]">
            {stepBadge(n + 1)}
            <p className={stepText}>
               Open your USDC receiving address for the Base network.
               {ending ? (
                  <>
                     {' '}
                     It should end in <span className="font-semibold text-[var(--ink)]">{ending}</span>.
                  </>
               ) : null}
            </p>
         </div>
         <div className="flex gap-[10px]">
            {stepBadge(n + 2)}
            <p className={stepText}>
               {txHash
                  ? "If it matches, message the exchange's support and send them this transaction ID."
                  : "If it matches, message the exchange's support — they can find your deposit."}
            </p>
         </div>
         {txHash ? (
            <button
               onClick={copyTx}
               className="w-full rounded-[12px] py-[10px] text-[13px] font-semibold text-[var(--primary)] border border-[var(--border-2)] bg-[var(--surface-1)] hover:bg-[var(--hover-1)] transition-colors active:scale-[0.98] inline-flex items-center justify-center gap-[6px]"
            >
               {copied ? (
                  <>
                     <Check className="w-[14px] h-[14px] text-[var(--green-2)]" strokeWidth={3} /> Copied
                  </>
               ) : (
                  <>
                     <Copy className="w-[14px] h-[14px]" /> Copy transaction ID
                  </>
               )}
            </button>
         ) : null}
         <div className="flex gap-[10px]">
            {stepBadge(n + 3)}
            <p className={stepText}>
               {ending ? "Doesn't match, or not sure? Message us — we'll help you get it back." : "Not sure? Message us — we'll help."}
            </p>
         </div>
         <button
            onClick={() => openSupportContacts('general')}
            className="inline-flex items-center gap-[5px] text-[13px] font-semibold text-[var(--accent)] hover:text-[var(--primary)] transition-colors"
         >
            <MessageCircle className="w-[14px] h-[14px]" /> Message Moodeng
         </button>
      </div>
   );
}

/* ─── Staged send progress overlay (instant-wallet cash-out) ─────── */
// A first cash-out from a fresh Openfort smart account deploys the account AND transfers in one
// sponsored userOp — that can take a couple of minutes with no granular progress events from the
// SDK (only "start" and "resolved/threw"). Rather than a single indefinite "Sending…" spinner,
// we walk the user through three ordered steps whose visual auto-advances on a timer; the final
// step holds "in progress" until the send actually resolves, then flips to a success state.
const SEND_STEPS = ['Preparing your wallet', 'Sending your USDC', 'Confirming on Base'] as const;
const SEND_STEP_2_AT_MS = 2500; // advance to "Sending your USDC"
const SEND_STEP_3_AT_MS = 5500; // then to "Confirming on Base" (+3000ms)
const SEND_SLOW_AT_MS = 20_000; // still going: the hippo gets the popcorn out
// One small film that follows the steps: the hippo puts the coin in the envelope and folds it into a
// paper plane → the plane grows and the hippo hops on → it flies through the clouds for as long as the
// send takes → it gets the popcorn out when a send is slow. The landing with the happy jump is kept for
// the "Sent!" screen, which shows only once the app knows the send went through (sendFilmName).
const SEND_FILMS = SEND_FILM_NAMES.map((name) => FILMS[name]);
const SEND_LATER_FILMS = SEND_LATER_FILM_NAMES.map((name) => FILMS[name]);
/** Fetches the cash-out films when Send is about to be tapped (never on the first page load). */
function usePreloadSendFilms(when: boolean) {
   useEffect(() => {
      if (!when) return;
      // A moment later, so it never competes with the screen they are looking at.
      const timer = setTimeout(() => preloadFilms(SEND_FILMS), 1200);
      return () => clearTimeout(timer);
   }, [when]);
}

type SendPhase = 'progress' | 'success';

function SendProgressOverlay({
   phase,
   exchange,
   amount,
   onDone,
   help,
   continueLabel = 'Done'
}: {
   phase: SendPhase;
   exchange: string;
   amount: number;
   onDone: () => void;
   help?: React.ReactNode;
   continueLabel?: string;
}) {
   const succeeded = phase === 'success';
   const ToLogo = SENT_TO_LOGOS[exchange];
   const [activeStep, setActiveStep] = useState(0);
   // Past SEND_SLOW_AT_MS: the hippo gets the popcorn out + "taking a bit longer", so a slow first send still shows life.
   const [slow, setSlow] = useState(false);
   // The hippo hops on the paper plane once per send; after that it flies.
   const [boarded, setBoarded] = useState(false);

   // Auto-advance the first two steps on a timer while the send is in flight. Reset + rearm
   // whenever we (re)enter the progress phase; the success view ignores this.
   useEffect(() => {
      if (succeeded) return;
      setActiveStep(0);
      setSlow(false);
      setBoarded(false);
      const timers = [
         setTimeout(() => setActiveStep(1), SEND_STEP_2_AT_MS),
         setTimeout(() => setActiveStep(2), SEND_STEP_3_AT_MS),
         setTimeout(() => setSlow(true), SEND_SLOW_AT_MS)
      ];
      return () => timers.forEach(clearTimeout);
   }, [succeeded]);

   const filmName = sendFilmName({ phase, activeStep, slow, boarded });
   const flying = isFlying(filmName);
   // In the air: now fetch the two films that may come next (the happy end, the slow wait).
   useEffect(() => {
      if (flying) preloadFilms(SEND_LATER_FILMS);
   }, [flying]);

   // Done: the same celebration as the other "you did it" moments (confetti, cheering hippo, popping
   // check). The paper-plane hippo says "sent"; the step ticks are gone, they were progress detail.
   if (succeeded) {
      return (
         <div
            className="fixed inset-0 z-[60] overflow-y-auto bg-gradient-to-b from-[#fff1c2] via-[#fffaf0] to-[#fffaf0] dark:from-[#2a2110] dark:via-[#16120c] dark:to-[#100d17]"
            style={{ fontFamily: FONT }}
         >
            <div className="mx-auto flex min-h-full w-full max-w-[480px] flex-col">
               <StepCelebration
                  image={FILMS.landed.still}
                  art={<MoodengFilm scene={FILMS[filmName]} size={190} />}
                  title="Sent!"
                  subtitle="Lands in a few minutes."
                  stats={[
                     ...(amount > 0 ? [{ label: 'Sent', value: `${amount} USDC`, tone: 'green' as const }] : []),
                     {
                        label: 'To',
                        value: (
                           <span className="flex items-center gap-2">
                              {ToLogo ? <ToLogo className="size-8 shrink-0 !rounded-[9px]" /> : null}
                              <span>{exchange}</span>
                           </span>
                        ),
                        tone: 'amber' as const
                     }
                  ]}
                  continueLabel={continueLabel}
                  onDone={onDone}
                  footer={help}
                  tone="gold"
               />
            </div>
         </div>
      );
   }

   return (
      <div
         className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto px-[24px] bg-gradient-to-b from-[#fff1c2] via-[#fffaf0] to-[#fffaf0] dark:from-[#2a2110] dark:via-[#16120c] dark:to-[#100d17]"
         style={{ fontFamily: FONT }}
      >
         <div className="my-auto flex w-full max-w-[360px] flex-col items-center py-[24px] text-center" aria-live="polite">
            {/* A sky of one fixed size. The films share one frame, so hippo and plane keep their spot from film to film. */}
            <FlightStage calm={filmName === 'snack'} flying={flying}>
               <MoodengFilm onEnd={filmName === 'board' ? () => setBoarded(true) : undefined} scene={FILMS[filmName]} size={198} />
            </FlightStage>
            <h2 className="mt-[16px] text-[28px] font-extrabold leading-[1.15] tracking-[-0.02em] text-[#2b2116] dark:text-[#f5efe3]">
               {amount > 0 ? `Sending ${amount} USDC…` : 'Sending your USDC…'}
            </h2>
            <p className="mt-[4px] text-[15px] leading-[20px] text-[#7a6a4f] dark:text-[#bfb29a]">{`To ${exchange}. Keep this screen open.`}</p>
            {/* One bar in three parts + one line for the step we're on (was three tick rows). */}
            <div className="mt-[22px] flex w-full max-w-[260px] gap-[6px]" aria-hidden="true">
               {SEND_STEPS.map((label, i) => (
                  <span
                     key={label}
                     className={`h-[8px] flex-1 rounded-full transition-colors duration-500 ${
                        i < activeStep ? 'bg-[#22a35a]' : i === activeStep ? 'animate-pulse bg-[#ffbe1a]' : 'bg-[#efe6cc] dark:bg-[#2a2335]'
                     }`}
                  />
               ))}
            </div>
            <p className="mt-[10px] inline-flex items-center gap-[6px] text-[15px] font-semibold text-[#2b2116] dark:text-[#f5efe3]">
               <Loader2 className="h-[15px] w-[15px] animate-spin text-[#d99a00]" />
               {slow ? 'Taking a bit longer. It’s on its way.' : SEND_STEPS[activeStep]}
            </p>
         </div>
      </div>
   );
}

/* ─── Shared address + amount form ──────────────────────────────── */
type AppFlowConfig = {
   name: string;
   short: string;
   /** The coin to pick when the app lists Base USDC as its own coin (GCrypto, PDAX: "USDCBASE")
    *  instead of asking for a network. Plain USDC / USDCPOL / USDCAVAX there are other networks. */
   coinName?: string;
   howItWorks: string;
   payout: string;
   receiveCurrency: string;
   steps: FlowStep[];
   cashOutTitle: string;
   cashOutIntro: string;
   cashOutVideo?: string;
   /** Our own spoken video of the whole cash-out, Tagalog or English. */
   spokenVideo?: VideoApp;
   /** img: a screenshot under the step (public/cashout-guides/<app>/). */
   cashOutSteps: { title: React.ReactNode; helper?: React.ReactNode; danger?: React.ReactNode; img?: string }[];
   topWarning?: React.ReactNode;
   /** Opens the exchange (the "Open <app>" button on the first card). */
   appUrl?: string;
};

// Step-by-step cash-out to an exchange (same look as Repay): 1 get the app's address, 2 send, 3 cash
// out inside the app (picture cards), then a done screen.
type CashoutStep = 'address' | 'send' | 'cashout' | 'done';
// Where they are, kept a day so a reload (after switching to the exchange app) doesn't start over.
type CashoutMemory = { wiz: CashoutStep; address: string; sent: number; amount?: string };
/** The app they were cashing out with when this tab reloaded: back to its step, not to the list. */
const CASHOUT_OPEN_KEY = 'cashout:open';
const cashoutMemoryKey = (exchange: string) => `moodeng-cashout:${exchange}`;

// An exchange's deposit address rarely changes, so once a cash-out to it has WORKED (they tapped
// "I got my pesos", or the Binance send arrived) we keep it for next time: they skip finding,
// copying and pasting it again. Only after it worked, so a wrong-network address that never
// credited is never reused. Per account + exchange, on this phone; storage can be blocked.
const savedAddressKey = (userId: string, exchange: string) => `moodeng-cashout-address:${userId}:${exchange}`;
function readSavedAddress(userId: string, exchange: string): string {
   if (!userId) return '';
   try {
      const saved = window.localStorage.getItem(savedAddressKey(userId, exchange)) ?? '';
      return isValidAddress(saved) ? saved : '';
   } catch {
      return '';
   }
}
function saveAddress(userId: string, exchange: string, address: string) {
   if (!userId || !isValidAddress(address)) return;
   try {
      window.localStorage.setItem(savedAddressKey(userId, exchange), address);
   } catch {
      // Storage blocked: they'll paste it again next time.
   }
}

// Most people cash out everything, so the amount starts at the full balance (once it loads).
function usePrefillAmount(spendable: number | null, setAmount: (update: (current: string) => string) => void) {
   const filled = useRef(false);
   useEffect(() => {
      if (filled.current || spendable == null || spendable <= 0) return;
      filled.current = true;
      setAmount((current) => (current === '' ? String(spendable) : current));
   }, [spendable, setAmount]);
}

// One tap instead of long-press → Paste. Clipboard reads can be blocked (some in-app browsers):
// then the button goes away and focus moves to the box so they can paste the usual way.
function PasteButton({ exchange, onPaste, onBlocked }: { exchange: string; onPaste: (text: string) => void; onBlocked: () => void }) {
   const [blocked, setBlocked] = useState(false);
   if (blocked || typeof navigator === 'undefined' || !navigator.clipboard?.readText) return null;
   const paste = async () => {
      try {
         const text = (await navigator.clipboard.readText()).trim();
         track('withdraw_paste_button', { exchange, ok: Boolean(text) });
         if (text) {
            onPaste(text);
            return;
         }
      } catch {
         track('withdraw_paste_button', { exchange, ok: false });
      }
      setBlocked(true);
      onBlocked();
   };
   return (
      <button
         type="button"
         onClick={() => void paste()}
         className="shrink-0 rounded-[10px] bg-[#fff1c2] px-3 py-1.5 text-[14px] font-extrabold text-[#6b4a00] dark:bg-[#3a2e10] dark:text-[#ffe27a]"
      >
         Paste
      </button>
   );
}
/** The phone did not let the button paste: the usual way, in one line. */
const HoldToPaste = () => (
   <p className="text-[15px] font-bold leading-[20px] text-[#6b4a00] dark:text-[#ffe27a]" role="status">
      Press and hold the box, then tap Paste.
   </p>
);
const CASHOUT_STEPS: { key: Exclude<CashoutStep, 'done'>; label: string }[] = [
   { key: 'address', label: 'Address' },
   { key: 'send', label: 'Send' },
   { key: 'cashout', label: 'Cash out' }
];

function CashoutTrail({ step, onPick }: { step: Exclude<CashoutStep, 'done'>; onPick: (step: CashoutStep) => void }) {
   const index = CASHOUT_STEPS.findIndex((s) => s.key === step);
   return (
      <div>
         <ol className="flex items-center justify-between gap-1" aria-label={`Step ${index + 1} of ${CASHOUT_STEPS.length}`}>
            {CASHOUT_STEPS.map((s, i) => {
               const done = i < index;
               const isCurrent = i === index;
               return (
                  <li key={s.key} className="flex flex-1 items-center last:flex-none">
                     {/* Only a step that is done is a button (back to it). The others were filled circles too, and got tapped. */}
                     {done ? (
                        <button
                           type="button"
                           aria-label={s.label}
                           onClick={() => onPick(s.key)}
                           className="relative grid size-9 shrink-0 place-items-center rounded-full bg-[#2f9e44] text-white transition before:absolute before:-inset-1 active:scale-95"
                        >
                           <Check aria-hidden="true" className="size-4" strokeWidth={3.5} />
                        </button>
                     ) : (
                        <span
                           aria-current={isCurrent ? 'step' : undefined}
                           aria-label={s.label}
                           role="img"
                           className={`grid size-9 shrink-0 place-items-center text-[15px] font-extrabold ${
                              isCurrent
                                 ? 'rounded-full bg-[#ffd75a] text-[#4a2a00] ring-4 ring-[#ffe9a8] dark:ring-[#4a3a10]'
                                 : 'text-[#7a6a4f] dark:text-[#a99cba]'
                           }`}
                        >
                           {i + 1}
                        </span>
                     )}
                     {i < CASHOUT_STEPS.length - 1 ? (
                        <span className={`mx-1 h-1 flex-1 rounded-full ${done ? 'bg-[#2f9e44]' : 'bg-[#efe6cc] dark:bg-[#2a2335]'}`} />
                     ) : null}
                  </li>
               );
            })}
         </ol>
         <p className="mt-2 text-center text-[14px] font-bold text-[#7a6a4f] dark:text-[#bfb29a]">
            Step {index + 1} of {CASHOUT_STEPS.length} · {CASHOUT_STEPS[index].label}
         </p>
      </div>
   );
}

function AppFlow({ cfg, onConfirmed, onDone }: { cfg: AppFlowConfig; onConfirmed: (amount: number) => void; onDone: () => void }) {
   const { available: LOAN_USDC, spendable, walletConnected, isPreview, isInstantWallet, userId, send } = useWithdrawData();
   // The previews show what borrowers with a Moodeng wallet see.
   const slides = useMoneySlide(isInstantWallet || isPreview);
   const { showToast } = useToast();
   // Read once, on open.
   // eslint-disable-next-line react-hooks/exhaustive-deps
   const memory = useMemo(() => readStep<CashoutMemory>(cashoutMemoryKey(cfg.name)), []);
   // An address that worked last time: start on "How much?" with it filled in.
   // eslint-disable-next-line react-hooks/exhaustive-deps
   const savedAddress = useMemo(() => readSavedAddress(userId, cfg.name), []);
   const [notYet, setNotYet] = useState(0);
   const [address, setAddress] = useState(memory?.address || savedAddress);
   const addressInputRef = useRef<HTMLInputElement>(null);
   const [holdToPaste, setHoldToPaste] = useState(false);
   // Theirs from before a reload (never more than they have: amtValid below); else all of it, as always.
   const [amount, setAmount] = useState(() => (memory?.wiz === 'send' ? (memory.amount ?? '') : ''));
   usePrefillAmount(spendable, setAmount);
   const [sending, setSending] = useState(false);
   // True once the payment is approved and we're waiting on-chain confirmation — flips the
   // button copy so the user isn't told to "Confirm in your wallet…" after they already did.
   const [confirming, setConfirming] = useState(false);
   // Drives the staged send-progress overlay: 'progress' while the send is in flight, 'success'
   // once it resolves, null when idle or after a failure (so the form returns and they can retry).
   const [sendPhase, setSendPhase] = useState<SendPhase | null>(null);
   const [wiz, setWiz] = useState<CashoutStep>(memory && memory.wiz !== 'done' ? memory.wiz : savedAddress ? 'send' : 'address');
   // USDC already sent before a reload (the live send status is gone after one).
   const [sentBefore, setSentBefore] = useState(memory?.sent ?? 0);
   const { value: phpRate } = useUsdcRate('php');
   const { value: eurRate } = useUsdcRate('eur');
   const { status: sentStatus, txHash, chainTxHash, onSent, reset } = useSendStatus(isPreview);
   const arrived = sentStatus === 'arrived';
   const addrValid = isValidAddress(address);
   usePreloadSendFilms(wiz === 'send' && addrValid);
   // Base lessons hook: returning borrowers tick "I chose Base" before the paste box unlocks (null / unlocked when off).
   const baseTick = useCashOutBaseTick();
   const amtNum = parseFloat(amount);
   // "All" when it is all already, or while the balance is still read: the line that says so moves.
   const haveLine = useReplayClass<HTMLSpanElement>();
   const tickBox = useReplayClass<HTMLDivElement>();
   const allIn = spendable != null && spendable > 0 && amtNum === spendable;
   // The cap is the verified on-chain balance — never the loan estimate. Until it
   // loads (`spendable == null`) the amount can't be validated, so send stays off.
   // USDC has 6 decimals: more than that can't be sent exactly (and String(1e-7) would be '1e-7').
   const amtValid = spendable != null && !isNaN(amtNum) && amtNum > 0 && amtNum <= spendable && /^\d*(\.\d{0,6})?$/.test(amount.trim());
   const canSend = addrValid && amtValid && !sending;
   // Claimed before the first await: two taps in the same moment can't send twice.
   const sendInFlight = useRef(false);
   const sentAmountRef = useRef(0);

   // Remember the step + address (+ what was sent); forget it once they're done.
   useEffect(() => {
      if (wiz === 'done') {
         clearStep(cashoutMemoryKey(cfg.name));
         // They got their money, so this address works: remember it for next time.
         saveAddress(userId, cfg.name, address.trim());
      } else writeStep<CashoutMemory>(cashoutMemoryKey(cfg.name), { wiz, address, amount, sent: sentAmountRef.current || sentBefore });
   }, [wiz, address, amount, sentBefore, cfg.name, userId]);

   // One event per step, so PostHog shows where people stop.
   useEffect(() => {
      track('withdraw_step', { exchange: cfg.name, step: wiz });
   }, [wiz, cfg.name]);

   useEffect(() => {
      if (sentStatus === 'arrived') {
         track('withdraw_confirmed', { exchange: cfg.name, amount: sentAmountRef.current });
         onConfirmed(sentAmountRef.current);
      } else if (sentStatus === 'failed') track('withdraw_failed', { exchange: cfg.name, amount: sentAmountRef.current });
      else if (sentStatus === 'delayed') track('withdraw_delayed', { exchange: cfg.name, amount: sentAmountRef.current });
   }, [sentStatus, onConfirmed, cfg.name]);

   // A send that failed on-chain goes back to the Send step (nothing left the wallet).
   useEffect(() => {
      if (sentStatus === 'failed') setWiz((w) => (w === 'cashout' ? 'send' : w));
   }, [sentStatus]);

   async function handleSend() {
      if (!canSend || sendInFlight.current) return;
      sendInFlight.current = true;
      track('withdraw_send_initiated', { exchange: cfg.name, amount: amtNum });
      setSending(true);
      setSendPhase('progress');
      try {
         const result = await send(address.trim(), amount.trim(), cfg.name, () => setConfirming(true));
         if (result) {
            sentAmountRef.current = amtNum;
            track('withdraw_sent', { exchange: cfg.name, amount: amtNum });
            onSent(result.hash, result.confirmed);
            // The "Sent!" screen (with this app's logo) first; Next shows the cash-out step behind it.
            setSendPhase('success');
            setSentBefore(amtNum);
            setWiz('cashout');
         } else {
            track('withdraw_send_rejected', { exchange: cfg.name, amount: amtNum });
            // Rejected / recoverable-soft-fail (payUsdc already toasted, or a stale-chunk reload is
            // under way) — tear the overlay down so the form is usable again.
            setSendPhase(null);
         }
      } catch (err) {
         // `send` (useWallet) normally surfaces its own failure toast and returns null, but
         // if it throws we must still clear the pending state below (finally) so the button
         // can't hang on the spinner, and give the user an explicit failure signal.
         track('withdraw_send_failed', { exchange: cfg.name, amount: amtNum });
         setSendPhase(null);
         showToast(TOAST_TYPES.ERROR, "Withdrawal didn't go through", 'Look at your balance first, then try again.');
      } finally {
         sendInFlight.current = false;
         setSending(false);
         setConfirming(false);
      }
   }

   const sendWords = sending
      ? confirming
         ? 'Confirming…'
         : isInstantWallet
           ? 'Sending…'
           : 'Confirm in your wallet…'
      : `Send ${amtValid ? amtNum : ''} USDC to ${cfg.short}`.replace('  ', ' ');
   const money = cfg.receiveCurrency === 'PHP' ? 'pesos' : 'money';
   const shownUsdc = amtValid ? amtNum : (spendable ?? LOAN_USDC);
   const fiat = (usdc: number) =>
      cfg.receiveCurrency === 'EUR'
         ? `€${(usdc * eurRate).toLocaleString('en', { maximumFractionDigits: 0 })}`
         : `₱${Math.round(usdc * phpRate).toLocaleString('en-PH')}`;
   const backLink = (to: CashoutStep) => (
      <button
         type="button"
         onClick={() => setWiz(to)}
         className="mx-auto mt-1 text-[15px] font-bold text-[#8a7a5a] underline-offset-2 hover:underline dark:text-[#c9b98f]"
      >
         ← Back
      </button>
   );
   const openApp = cfg.appUrl ? () => window.open(cfg.appUrl, '_blank', 'noopener,noreferrer') : undefined;

   // Step 1 cards: the app's own "find your address" steps, then a paste box.
   const pasteBox = (
      <div className="flex flex-col gap-2">
         <div className="empty:hidden" ref={tickBox.ref}>
            {baseTick.node}
         </div>
         {/* Locked until the box above is ticked. Tapping the locked box points at that box: it did nothing (4 people). */}
         <div
            onClick={() => {
               if (!baseTick.locked) return;
               tickBox.ref.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
               tickBox.play('tap-point');
            }}
         >
            <div
               className={`flex min-h-[56px] items-center rounded-[14px] border-2 bg-white px-3 dark:bg-[#1a1524] ${
                  address && !addrValid ? 'border-[#e5484d]' : addrValid ? 'border-[#2f9e44]' : 'border-[#ecdfb8] dark:border-[#4a3d1c]'
               }`}
               {...(baseTick.locked ? { inert: true, 'aria-disabled': true, style: { opacity: 0.5 } } : {})}
            >
               <input
                  ref={addressInputRef}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder={`Paste your ${cfg.short} address`}
                  aria-label={`Paste your ${cfg.short} address`}
                  autoCapitalize="none"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck={false}
                  className="min-w-0 flex-1 bg-transparent text-[16px] font-semibold outline-none placeholder:font-medium placeholder:text-[#a8987a]"
               />
               {address ? (
                  <button type="button" onClick={() => setAddress('')} aria-label="Clear" className="-m-2.5 flex h-11 w-11 shrink-0 items-center justify-center text-[#8a7a5a]">
                     <X className="size-4" />
                  </button>
               ) : (
                  <PasteButton exchange={cfg.name} onPaste={setAddress} onBlocked={() => (setHoldToPaste(true), addressInputRef.current?.focus())} />
               )}
            </div>
         </div>
         {holdToPaste && !address ? <HoldToPaste /> : null}
         {address && !addrValid ? <p className="text-[14px] font-bold text-[#c0392b]">That doesn’t look like an address.</p> : null}
      </div>
   );
   const addressCards: GuideCard[] = [
      ...cfg.steps
         .filter((s) => !s.pasteStep)
         .map((s, i) => ({
            key: s.title,
            title: s.title,
            text: s.desc,
            img: s.img,
            open: i === 0,
            content: s.guide && !s.img && !cfg.spokenVideo ? <HowToButton guide={s.guide} /> : undefined
         })),
      {
         key: 'paste',
         title: `Paste your ${cfg.short} address`,
         content: pasteBox,
         danger: cfg.coinName ? `${cfg.coinName} only` : 'Base network only',
         canContinue: addrValid && !baseTick.locked,
         waitsFor: 'Paste your address first',
         doneLabel: 'Next'
      }
   ];
   const cashOutCards: GuideCard[] = cfg.cashOutSteps.map((s, i) => ({
      key: `cashout-${i}`,
      title: s.title,
      text: s.helper,
      img: s.img,
      danger: s.danger,
      doneLabel: i === cfg.cashOutSteps.length - 1 ? `I got my ${money}` : undefined,
      second:
         i === cfg.cashOutSteps.length - 1
            ? {
                 label: 'Not yet',
                 onTap: () => {
                    track('withdraw_not_yet', { exchange: cfg.name });
                    setNotYet((n) => n + 1);
                 }
              }
            : undefined
   }));

   return (
      <div className="flex flex-col gap-4 pb-6 text-[#2b2116] dark:text-[#f5efe3]">
         {sendPhase ? (
            <SendProgressOverlay
               phase={sendPhase}
               exchange={cfg.name}
               amount={sentAmountRef.current || amtNum}
               continueLabel="Next"
               onDone={() => setSendPhase(null)}
            />
         ) : null}

         {cfg.topWarning}

         {wiz === 'done' ? null : <CashoutTrail step={wiz} onPick={setWiz} />}

         {/* ── 1. Get the app's USDC (Base) address ───────────────── */}
         {wiz === 'address' ? (
            <>
               <StepHead image={CONNECT_HIPPOS.codeCopied} title={`Your ${cfg.short} address`} />
               {cfg.spokenVideo ? <HowToButton big guide={{ title: cfg.cashOutTitle, steps: [], spoken: { app: cfg.spokenVideo } }} /> : null}
               <GuideCards
                  appName={cfg.short}
                  cards={addressCards}
                  onOpenApp={openApp}
                  onFinish={() => setWiz('send')}
                  memoryKey={`moodeng-cashout-guide:${cfg.name}:address`}
                  onStep={(index, key) => track('withdraw_guide_step', { exchange: cfg.name, part: 'address', step: key, index })}
                  onAway={(index, key, seconds) =>
                     track('withdraw_guide_away', { exchange: cfg.name, part: 'address', step: key, index, seconds })
                  }
               />
            </>
         ) : null}

         {/* ── 2. How much, then send ───────────────────────────── */}
         {wiz === 'send' ? (
            <>
               <DoneRow>
                  <span className="flex items-center justify-between gap-2">
                     <span>
                        {`${cfg.short} address`}
                        {addrValid ? ` …${address.trim().slice(-4)}` : ''}
                     </span>
                     <button
                        type="button"
                        onClick={() => setWiz('address')}
                        className="shrink-0 text-[14px] font-bold underline underline-offset-2"
                     >
                        Change
                     </button>
                  </span>
               </DoneRow>
               <StepHead image="/hippos/hippo-wallet.webp" title="How much?" />
               {sentStatus === 'failed' ? (
                  <SentStatusCard
                     exchange={cfg.name}
                     amount={sentAmountRef.current || amtNum}
                     status="failed"
                     txHash={txHash}
                     isPreview={isPreview}
                     onRetry={reset}
                  />
               ) : null}
               <GoldCard className="items-center !gap-2 py-5 text-center">
                  <span className="text-[44px] font-extrabold leading-[48px] tracking-[-0.02em]">≈ {fiat(shownUsdc)}</span>
                  <span className="text-[16px] font-bold text-[#7a6a4f] dark:text-[#bfb29a]">{shownUsdc} USDC</span>
                  <div className="mt-2 flex w-full flex-wrap items-center justify-center gap-2">
                     {/* Room for the whole number, also with the phone's biggest text: then "All" goes under it. */}
                     <div className="flex min-h-[52px] min-w-[150px] flex-1 items-center rounded-[14px] border-2 border-[#ecdfb8] bg-white px-3 dark:border-[#4a3d1c] dark:bg-[#1a1524]">
                        <input
                           type="text"
                           inputMode="decimal"
                           value={amount}
                           onChange={(e) => setAmount(e.target.value)}
                           placeholder="0"
                           aria-label="Amount in USDC"
                           className="w-0 min-w-[3ch] flex-1 bg-transparent text-[22px] font-extrabold outline-none"
                        />
                        <span className="text-[15px] font-bold text-[#7a6a4f] dark:text-[#bfb29a]">USDC</span>
                     </div>
                     <button
                        type="button"
                        // It is all already (the amount starts there): the button says so, and a tap shows the line it comes from.
                        aria-pressed={allIn}
                        onClick={() => {
                           if (spendable != null) setAmount(String(spendable));
                           if (spendable == null || amtNum === spendable) haveLine.play('tap-point');
                        }}
                        className={`min-h-[52px] rounded-[14px] px-4 text-[15px] font-extrabold ${
                           allIn
                              ? 'text-[#1f7a3d] dark:text-[#8fe3a8]'
                              : 'bg-[#fff1c2] text-[#6b4a00] dark:bg-[#3a2e10] dark:text-[#ffe27a]'
                        }`}
                     >
                        {allIn ? <span>All ✓</span> : 'All'}
                     </button>
                  </div>
                  <span aria-live="polite" className="inline-block text-[14px] font-semibold text-[#7a6a4f] dark:text-[#bfb29a]" ref={haveLine.ref}>
                     {!walletConnected
                        ? 'Wallet not connected'
                        : spendable == null
                          ? 'Checking your balance…'
                          : `You have ${spendable} USDC`}
                  </span>
                  {amount !== '' && spendable != null && amtNum > spendable ? (
                     <span className="text-[14px] font-bold text-[#c0392b]">More than you have.</span>
                  ) : null}
               </GoldCard>
               {slides ? (
                  <SlideToSend
                     busy={sending}
                     disabled={!sending && !canSend}
                     into="envelope"
                     label={sendWords}
                     onGo={handleSend}
                     onTry={(end) => track('withdraw_slide', { exchange: cfg.name, end })}
                  />
               ) : (
                  <GoldButton busy={sending} disabled={!canSend} onClick={handleSend}>
                     {sendWords}
                  </GoldButton>
               )}
               {backLink('address')}
            </>
         ) : null}

         {/* ── 3. Watch it land, then cash out inside the app ──────── */}
         {wiz === 'cashout' ? (
            <>
               {arrived || (sentStatus === 'idle' && sentBefore > 0) ? (
                  <DoneRow>
                     {sentAmountRef.current || sentBefore} USDC sent to {cfg.short}
                  </DoneRow>
               ) : (
                  <WaitRow>{sentStatus === 'delayed' ? 'Taking a bit longer. It’s on its way.' : `Sending to ${cfg.short}…`}</WaitRow>
               )}
               <StepHead image={CONNECT_HIPPOS.cashout} title={`Get your ${money}`} />
               {/* Above the steps: many people would rather watch than read (owner, 2026-12-28). */}
               {cfg.spokenVideo ? (
                  <HowToButton big guide={{ title: cfg.cashOutTitle, steps: [], spoken: { app: cfg.spokenVideo, fromCashOut: true } }} />
               ) : cfg.cashOutVideo ? (
                  <HowToButton big guide={{ title: cfg.cashOutTitle, steps: [], video: cfg.cashOutVideo }} />
               ) : null}
               <GuideCards
                  appName={cfg.short}
                  cards={cashOutCards}
                  onOpenApp={openApp}
                  onFinish={() => setWiz('done')}
                  memoryKey={`moodeng-cashout-guide:${cfg.name}:cashout`}
                  onStep={(index, key) => track('withdraw_guide_step', { exchange: cfg.name, part: 'cashout', step: key, index })}
                  onAway={(index, key, seconds) =>
                     track('withdraw_guide_away', { exchange: cfg.name, part: 'cashout', step: key, index, seconds })
                  }
               />
               <NotArrivedHelp asked={notYet} exchange={cfg.name} address={address.trim()} txHash={chainTxHash} />
            </>
         ) : null}

         {/* A person on every step: this whole part had nobody to ask. */}
         {wiz === 'done' ? null : <RepayHelpRow about="I need help cashing out my loan." source={`withdraw_${wiz}`} />}

         {/* ── Done ─────────────────────────────────────────────── */}
         {wiz === 'done' ? (
            <div className="flex flex-col items-center gap-4 pt-4 text-center">
               {/* As high as the still was, so nothing under it moves. The streamers fly over the sides and catch no taps. */}
               <span className="pointer-events-none relative block h-[170px] w-[200px]">
                  <StepDoneFilm />
               </span>
               <h2 className="text-[30px] font-extrabold leading-[34px] tracking-[-0.02em]">
                  {cfg.receiveCurrency === 'PHP' ? 'You got your pesos! 🎉' : 'All done! 🎉'}
               </h2>
               {sentAmountRef.current || sentBefore ? (
                  // Worked out from today's rate, not read from their app.
                  <span className="flex flex-col items-center">
                     <span className="text-[17px] font-bold text-[#7a6a4f] dark:text-[#bfb29a]">Around</span>
                     <span className="text-[40px] font-extrabold leading-[44px]">{fiat(sentAmountRef.current || sentBefore)}</span>
                  </span>
               ) : null}
               <div className="w-full">
                  <GoldButton onClick={onDone}>Done</GoldButton>
               </div>
            </div>
         ) : null}
      </div>
   );
}

/* ─── Flow configs ──────────────────────────────────────────────── */

const GCASH_HELP = 'https://help.gcash.com/hc/en-us/articles/10203149752601-How-can-I-receive-crypto-using-GCrypto';
const GCASH_FLOW: AppFlowConfig = {
   name: 'GCrypto',
   short: 'GCrypto',
   // GCrypto shows the same coin as "USDC (Base)" on its send form and "USDCBASE" on its confirm screen.
   coinName: 'USDC (Base)',
   appUrl: 'https://www.gcash.com',
   receiveCurrency: 'PHP',
   payout: 'GCash balance',
   howItWorks:
      'Send USDC from your Moodeng wallet to your GCash GCrypto account. Once it arrives, sell it for pesos — it lands in your GCash wallet instantly.',
   steps: [
      {
         icon: <Download className="w-[19px] h-[19px] text-[var(--accent)]" strokeWidth={2.2} />,
         title: 'Open GCrypto in GCash',
         desc: 'USDC (Base) → Receive.',
         guide: {
            title: 'How to open GCrypto in GCash',
            video: 'm5-cD7v4SLg',
            link: { label: 'Official GCash guide', url: GCASH_HELP },
            steps: [
               'Open the GCash app and open "GCrypto" — find it under "View All" or search for it. You\'ll need a fully-verified GCash account.',
               'Tap USDC (Base), also shown as USDCBASE. Not plain USDC.',
               'Tap "Receive".'
            ]
         }
      },
      {
         icon: <Copy className="w-[19px] h-[19px] text-[var(--accent)]" strokeWidth={2.2} />,
         title: 'Copy your GCash address',
         desc: 'Tap Copy.',
         guide: {
            title: 'How to copy your GCrypto address',
            video: 'm5-cD7v4SLg',
            link: { label: 'Official GCash guide', url: GCASH_HELP },
            steps: ['GCrypto shows your address.', 'Tap to copy the address.', 'Come back to Moodeng and paste it below.']
         }
      },
      {
         icon: <ClipboardCheck className="w-[19px] h-[19px] text-[var(--accent)]" strokeWidth={2.2} />,
         title: 'Paste it below',
         pasteStep: true,
         desc: 'Paste the address in the field below, then confirm and send.'
      }
   ],
   cashOutTitle: 'Cash out to pesos in GCash',
   spokenVideo: 'gcrypto',
   cashOutIntro: 'Sell the USDC for pesos, then move them to GCash.',
   // Pictures: real GCrypto screenshots (same as the Repay GCrypto guide), re-boxed.
   cashOutSteps: [
      {
         title: 'Trade → Sell USDC (Base)',
         helper: 'Sell all of it for pesos.',
         img: '/repay-guides/gcrypto/step2-trade.webp'
      },
      {
         title: 'Peso Balance → Withdraw',
         helper: 'Pesos go to your GCash wallet.',
         img: '/cashout-guides/gcrypto/step2-withdraw.webp'
      }
   ]
};

const PDAX_DEPOSIT_HELP =
   'https://support.pdax.ph/support/solutions/articles/1060000097399-how-to-deposit-cryptocurrency-into-your-pdax-wallet-';
const PDAX_FLOW: AppFlowConfig = {
   name: 'PDAX',
   short: 'PDAX',
   coinName: 'USDCBASE',
   appUrl: 'https://www.pdax.ph',
   receiveCurrency: 'PHP',
   payout: 'Bank, GCash or Maya',
   howItWorks:
      'Send USDC from your Moodeng wallet to your PDAX account. PDAX often changes it into pesos for you — then cash out to your bank or e-wallet.',
   steps: [
      {
         icon: <Download className="w-[19px] h-[19px] text-[var(--accent)]" strokeWidth={2.2} />,
         title: 'Open PDAX → Deposit',
         desc: 'Portfolio → Deposit → USDCBASE.',
         img: '/cashout-guides/pdax/step0-deposit.webp',
         guide: {
            title: 'How to find your PDAX receiving address',
            video: 'q8F8H1UzBEU',
            link: { label: 'Official PDAX guide', url: PDAX_DEPOSIT_HELP },
            steps: [
               'Open the PDAX app and tap the Portfolio icon.',
               'Search "usdc" and tap USDCBASE. Not USDCPOL, USDCAVAX or USDCSOL: those are other networks.',
               'Confirm it says USDCBASE before continuing.'
            ]
         }
      },
      {
         icon: <Copy className="w-[19px] h-[19px] text-[var(--accent)]" strokeWidth={2.2} />,
         title: 'Copy your PDAX address',
         desc: 'Check it says USDCBASE. Tap Copy.',
         guide: {
            title: 'How to copy your PDAX address',
            video: 'q8F8H1UzBEU',
            link: { label: 'Official PDAX guide', url: PDAX_DEPOSIT_HELP },
            steps: ['PDAX shows your receiving address.', 'Tap to copy the address.', 'Come back to Moodeng and paste it below.']
         }
      },
      {
         icon: <ClipboardCheck className="w-[19px] h-[19px] text-[var(--accent)]" strokeWidth={2.2} />,
         title: 'Paste it below',
         pasteStep: true,
         desc: 'Paste the address in the field below, then confirm and send.'
      }
   ],
   cashOutTitle: 'Cash out to pesos with PDAX',
   cashOutIntro: 'PDAX often turns it into pesos for you. Check Portfolio first.',
   spokenVideo: 'pdax',
   // Pictures: frames from Moodeng's own PDAX Short (youtube.com/shorts/IyObBHW3Sbg), captions removed.
   cashOutSteps: [
      {
         title: 'Still shows USDCBASE? Sell it',
         helper: 'Markets → USDCBASE/PHP → Sell. Already pesos? Skip this.',
         img: '/cashout-guides/pdax/step1-sell.webp'
      },
      {
         title: <span className="font-bold" data-i18n-skip="">Portfolio → Cash out</span>,
         img: '/cashout-guides/pdax/step2-cashout.webp'
      },
      { title: 'Pick your bank or GCash', img: '/cashout-guides/pdax/step3-bank.webp' },
      { title: 'Type the pesos', img: '/cashout-guides/pdax/step4-amount.webp' },
      { title: 'Type your account number', img: '/cashout-guides/pdax/step5-account.webp' },
      {
         title: 'Tap Cash-Out, then the email code',
         img: '/cashout-guides/pdax/step6-confirm.webp',
         danger: 'Check the account number first.'
      }
   ]
};

const COINSPH_DEPOSIT_HELP =
   'https://support.coins.ph/hc/en-us/articles/41270627740953-Starting-your-Coins-Journey-How-to-Deposit-Cryptocurrency-and-Cash-in-PHP-on-Coins-ph';
const COINSPH_FLOW: AppFlowConfig = {
   name: 'Coins.ph',
   short: 'Coins.ph',
   appUrl: 'https://coins.ph',
   receiveCurrency: 'PHP',
   payout: 'Bank or GCash',
   howItWorks:
      'Send USDC from your Moodeng wallet to your Coins.ph account. Once it arrives, sell it for pesos and cash out to your bank or GCash.',
   steps: [
      {
         icon: <Download className="w-[19px] h-[19px] text-[var(--accent)]" strokeWidth={2.2} />,
         title: 'Open Coins.ph → Receive',
         desc: 'Portfolio → USDC → Receive → Base.',
         guide: {
            title: 'How to find your Coins.ph receiving address',
            video: '8jgQIuqp5E4?start=45',
            link: { label: 'Official Coins.ph guide', url: COINSPH_DEPOSIT_HELP },
            steps: [
               'Open the Coins.ph app and go to your Portfolio.',
               'Select USDC, then tap "Receive".',
               'Choose Base as the network.',
               'Tap to copy the address shown on screen.'
            ]
         }
      },
      {
         icon: <Copy className="w-[19px] h-[19px] text-[var(--accent)]" strokeWidth={2.2} />,
         title: 'Copy your Coins.ph address',
         desc: 'Tap Copy.'
      },
      {
         icon: <ClipboardCheck className="w-[19px] h-[19px] text-[var(--accent)]" strokeWidth={2.2} />,
         title: 'Paste it below',
         pasteStep: true,
         desc: 'Paste the address in the field below, then confirm and send.'
      }
   ],
   cashOutTitle: 'Cash out to pesos with Coins.ph',
   cashOutIntro: 'Once your USDC arrives (usually a few minutes), sell it for pesos and send directly to your bank or GCash.',
   cashOutVideo: 'SMasdjEpDkg',
   cashOutSteps: [
      {
         title: (
            <>
               Tap <span className="font-bold" data-i18n-skip="">Trade → Sell</span>, then select <span className="font-bold">USDC</span>
            </>
         ),
         helper: 'Enter the amount and tap Sell Now. Your PHP balance updates instantly.'
      },
      {
         title: (
            <>
               Go to <span className="font-bold" data-i18n-skip="">Portfolio → Withdraw / Cash Out</span>
            </>
         ),
         helper: 'Tap the Withdraw or Cash Out button from your portfolio screen.'
      },
      {
         title: 'Choose your destination: bank account or e-wallet',
         helper: 'You can send to your Union Bank, BDO, BPI, or any PH bank — or to GCash or Maya.'
      },
      {
         title: (
            <>
               Select transfer type: <span className="font-bold">InstaPay</span> or <span className="font-bold">PESONet</span>
            </>
         ),
         helper: 'InstaPay is faster (minutes, ₱50,000 limit per transaction). PESONet clears by end of day for larger amounts.'
      },
      {
         title: 'Enter your bank details, then confirm with the OTP',
         helper: 'Coins.ph sends a one-time code to your registered phone number to authorize the transfer.',
         danger: "Double-check your account number before confirming — wrong transfers can't be reversed."
      }
   ]
};

/* ─── European exchanges (shown to European IPs only, see useInEurope) ─── */
const KRAKEN_FLOW: AppFlowConfig = {
   name: 'Kraken',
   short: 'Kraken',
   receiveCurrency: 'EUR',
   payout: 'Bank (SEPA)',
   howItWorks:
      'Send USDC from your Moodeng wallet to your Kraken account. Once it arrives, sell it for euros and withdraw to your bank by SEPA transfer.',
   steps: [
      {
         icon: <Download className="w-[19px] h-[19px] text-[var(--accent)]" strokeWidth={2.2} />,
         title: 'Open Kraken → Deposit → USDC',
         desc: 'Tap Deposit, search for USDC, then pick the Base network (USDC on Base).',
         guide: {
            title: 'How to find your Kraken deposit address',
            steps: [
               'Open the Kraken app and tap Deposit (or the + button).',
               'Search for USDC and select it.',
               'Choose the Base network. Any other network will lose the funds.',
               'Tap to copy the deposit address shown on screen.'
            ]
         }
      },
      {
         icon: <Copy className="w-[19px] h-[19px] text-[var(--accent)]" strokeWidth={2.2} />,
         title: 'Copy your Kraken address',
         desc: 'Tap to copy the USDC (Base) deposit address.'
      },
      {
         icon: <ClipboardCheck className="w-[19px] h-[19px] text-[var(--accent)]" strokeWidth={2.2} />,
         title: 'Paste it below',
         pasteStep: true,
         desc: 'Paste the address in the field below, then confirm and send.'
      }
   ],
   cashOutTitle: 'Cash out to euros with Kraken',
   cashOutIntro: 'Once your USDC arrives in Kraken (usually a few minutes), sell it for euros and withdraw to your bank.',
   cashOutSteps: [
      {
         title: (
            <>
               Tap <span className="font-bold" data-i18n-skip="">Sell</span>, then choose <span className="font-bold">USDC → EUR</span>
            </>
         ),
         helper: 'Enter the amount and confirm. Your EUR balance updates right away.'
      },
      {
         title: (
            <>
               Go to <span className="font-bold">Withdraw → EUR</span>
            </>
         ),
         helper: 'Pick SEPA bank transfer and add your bank account (IBAN) if you have not already.'
      },
      {
         title: 'Enter the amount and confirm the withdrawal',
         helper: 'SEPA transfers usually arrive the same or next business day.',
         danger: "Double-check your IBAN before confirming — wrong transfers can't be reversed."
      }
   ]
};

const COINBASE_FLOW: AppFlowConfig = {
   name: 'Coinbase',
   short: 'Coinbase',
   receiveCurrency: 'EUR',
   payout: 'Bank (SEPA)',
   howItWorks:
      'Send USDC from your Moodeng wallet to your Coinbase account. Once it arrives, sell it for euros and cash out to your bank by SEPA transfer.',
   steps: [
      {
         icon: <Download className="w-[19px] h-[19px] text-[var(--accent)]" strokeWidth={2.2} />,
         title: 'Open Coinbase → Receive → USDC',
         desc: 'Tap Transfer, then Receive, choose USDC and pick the Base network.',
         guide: {
            title: 'How to find your Coinbase receiving address',
            steps: [
               'Open the Coinbase app and tap Transfer, then Receive.',
               'Search for USDC and select it.',
               'Choose the Base network. Any other network will lose the funds.',
               'Tap to copy the address shown on screen.'
            ]
         }
      },
      {
         icon: <Copy className="w-[19px] h-[19px] text-[var(--accent)]" strokeWidth={2.2} />,
         title: 'Copy your Coinbase address',
         desc: 'Tap to copy the USDC (Base) address.'
      },
      {
         icon: <ClipboardCheck className="w-[19px] h-[19px] text-[var(--accent)]" strokeWidth={2.2} />,
         title: 'Paste it below',
         pasteStep: true,
         desc: 'Paste the address in the field below, then confirm and send.'
      }
   ],
   cashOutTitle: 'Cash out to euros with Coinbase',
   cashOutIntro: 'Once your USDC arrives in Coinbase (usually under a minute on Base), sell it for euros and cash out to your bank.',
   cashOutSteps: [
      {
         title: (
            <>
               <OpenWord /> <span className="font-bold">USDC → Sell</span>, then choose <span className="font-bold">EUR</span>
            </>
         ),
         helper: 'Enter the amount and confirm. The euros land in your Coinbase EUR balance.'
      },
      {
         title: (
            <>
               Tap <span className="font-bold" data-i18n-skip="">Transfer → Cash out</span>
            </>
         ),
         helper: 'Pick SEPA bank transfer and link your bank account (IBAN) if you have not already.'
      },
      {
         title: 'Enter the amount and confirm the cash-out',
         helper: 'SEPA transfers usually arrive the same or next business day.',
         danger: "Double-check your IBAN before confirming — wrong transfers can't be reversed."
      }
   ]
};

/* ─── Binance flow (custom — has P2P cash-out guide with video) ──── */
function BinanceFlow({ onConfirmed, onDone }: { onConfirmed: (amount: number) => void; onDone: () => void }) {
   const { available: LOAN_USDC, spendable, walletConnected, isPreview, isInstantWallet, userId, send } = useWithdrawData();
   // The previews show what borrowers with a Moodeng wallet see.
   const slides = useMoneySlide(isInstantWallet || isPreview);
   const { showToast } = useToast();
   const region = useRegion();
   const isPH = region !== 'other';
   // The Binance address that worked last time (see saveAddress).
   const [address, setAddress] = useState(() => readSavedAddress(userId, 'Binance'));
   const addressInputRef = useRef<HTMLInputElement>(null);
   const [holdToPaste, setHoldToPaste] = useState(false);
   const [amount, setAmount] = useState('');
   usePrefillAmount(spendable, setAmount);
   const [sending, setSending] = useState(false);
   // True once approved and waiting on-chain confirmation — flips the button copy off
   // "Confirm in your wallet…" so we don't ask again after they already confirmed.
   const [confirming, setConfirming] = useState(false);
   // Staged send-progress overlay state (see AppFlow / SendProgressOverlay).
   const [sendPhase, setSendPhase] = useState<SendPhase | null>(null);
   const [showP2P, setShowP2P] = useState(false);
   const { status: sentStatus, txHash, chainTxHash, onSent, reset } = useSendStatus(isPreview);
   const arrived = sentStatus === 'arrived';
   const addrValid = isValidAddress(address);
   usePreloadSendFilms(addrValid);
   const amtNum = parseFloat(amount);
   // Cap on the verified on-chain balance only; send stays off until it loads.
   // USDC has 6 decimals: more than that can't be sent exactly (and String(1e-7) would be '1e-7').
   const amtValid = spendable != null && !isNaN(amtNum) && amtNum > 0 && amtNum <= spendable && /^\d*(\.\d{0,6})?$/.test(amount.trim());
   const canSend = addrValid && amtValid && !sending;
   // Claimed before the first await: two taps in the same moment can't send twice.
   const sendInFlight = useRef(false);
   const sentAmountRef = useRef(0);

   // It arrived on Binance's address, so keep it for next time.
   useEffect(() => {
      if (arrived) saveAddress(userId, 'Binance', address.trim());
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [arrived]);

   useEffect(() => {
      if (arrived) setShowP2P(true);
   }, [arrived]);

   useEffect(() => {
      if (sentStatus === 'arrived') {
         track('withdraw_confirmed', { exchange: 'Binance', amount: sentAmountRef.current });
         onConfirmed(sentAmountRef.current);
      } else if (sentStatus === 'failed') track('withdraw_failed', { exchange: 'Binance', amount: sentAmountRef.current });
      else if (sentStatus === 'delayed') track('withdraw_delayed', { exchange: 'Binance', amount: sentAmountRef.current });
   }, [sentStatus, onConfirmed]);

   async function handleSend() {
      if (!canSend || sendInFlight.current) return;
      sendInFlight.current = true;
      track('withdraw_send_initiated', { exchange: 'Binance', amount: amtNum });
      setSending(true);
      setSendPhase('progress');
      try {
         const result = await send(address.trim(), amount.trim(), 'Binance', () => setConfirming(true));
         if (result) {
            sentAmountRef.current = amtNum;
            track('withdraw_sent', { exchange: 'Binance', amount: amtNum });
            onSent(result.hash, result.confirmed);
            setSendPhase('success');
         } else {
            track('withdraw_send_rejected', { exchange: 'Binance', amount: amtNum });
            setSendPhase(null);
         }
      } catch (err) {
         // See AppFlow.handleSend: guard against a thrown send so the button can't hang and
         // the user always gets an explicit failure signal.
         track('withdraw_send_failed', { exchange: 'Binance', amount: amtNum });
         setSendPhase(null);
         showToast(TOAST_TYPES.ERROR, "Withdrawal didn't go through", 'Look at your balance first, then try again.');
      } finally {
         sendInFlight.current = false;
         setSending(false);
         setConfirming(false);
      }
   }

   return (
      <div className="space-y-[12px]">
         {sendPhase && (
            <SendProgressOverlay
               phase={sendPhase}
               exchange="Binance"
               amount={sentAmountRef.current || amtNum}
               onDone={onDone}
               help={<NotArrivedHelp exchange="Binance" address={address.trim()} txHash={chainTxHash} />}
            />
         )}

         {arrived ? (
            <SuccessBanner
               exchange="Binance"
               amount={sentAmountRef.current}
               help={<NotArrivedHelp exchange="Binance" address={address.trim()} txHash={chainTxHash} />}
            />
         ) : sentStatus === 'in-progress' || sentStatus === 'delayed' || sentStatus === 'failed' ? (
            <SentStatusCard
               exchange="Binance"
               amount={sentAmountRef.current || amtNum}
               status={sentStatus}
               txHash={txHash}
               isPreview={isPreview}
               onRetry={reset}
            />
         ) : (
            <>
               <AmountCard
                  receive={<ReceiveEstimate currency="PHP" usdcAmount={amtValid ? amtNum : LOAN_USDC} />}
                  payout={
                     <>
                        Payout to{' '}
                        <span className="font-semibold text-[var(--ink)]">
                           {isPH ? 'GCash, Maya or Bank' : 'your bank or local wallet'}
                        </span>
                     </>
                  }
               />

               <div>
                  <p className="text-[14px] font-semibold text-[var(--ink)] mb-[10px] px-[2px]">How to transfer to Binance</p>
                  <StepList
                     steps={[
                        {
                           title: 'Open Binance → Wallet → Receive',
                           desc: 'Tap Wallet, then Receive. Search for USDC and choose Base as the network.',
                           guide: {
                              title: 'How to find your Binance receiving address',
                              video: 'KAuoySzS0Mc',
                              steps: [
                                 'Open the Binance app and sign in.',
                                 'Tap "Wallet" in the bottom bar.',
                                 'Tap "Receive" (or Deposit → Deposit Crypto).',
                                 'Search and select USDC (not USDT).',
                                 'Choose "Base" as the network — not BEP20, ERC20, or TRC20.'
                              ]
                           }
                        },
                        {
                           title: 'Copy your Binance address',
                           desc: 'Tap Copy Address to copy it.',
                           guide: {
                              title: 'How to copy your Binance address',
                              video: 'I-IYLoBTdEQ',
                              steps: [
                                 "On the Binance receive screen, you'll see a long address.",
                                 'Tap "Copy Address".',
                                 'Come back to Moodeng and paste it below.'
                              ]
                           }
                        },
                        { title: 'Paste it below', desc: 'Paste the address in the field below, then send.' }
                     ]}
                  />
               </div>

               <BaseOnlyNotice />

               <Card className="p-[16px] space-y-[12px]">
                  <p className="text-[16px] text-[var(--ink)]" style={{ fontWeight: 590, letterSpacing: '-0.02em' }}>
                     Your Binance transfer address
                  </p>
                  <div className="space-y-[6px]">
                     <div
                        className="bg-[var(--surface)] rounded-[12px] relative overflow-hidden flex items-center"
                        style={{ boxShadow: '0px 2px 4px rgba(27,28,29,0.04)' }}
                     >
                        <div
                           aria-hidden
                           className={`absolute inset-0 rounded-[12px] border pointer-events-none ${address && !addrValid ? 'border-[var(--danger)]' : 'border-[var(--border-strong)]'}`}
                        />
                        <input
                           ref={addressInputRef}
                           value={address}
                           onChange={(e) => setAddress(e.target.value)}
                           placeholder="Paste your Binance address"
                           aria-label="Your Binance transfer address"
                           autoCapitalize="none"
                           autoCorrect="off"
                           autoComplete="off"
                           spellCheck={false}
                           className="flex-1 px-[16px] py-[12px] bg-transparent text-[16px] leading-[24px] tracking-[-0.32px] text-[var(--ink)] placeholder:text-[var(--text-muted)] focus:outline-none w-full"
                        />
                        {address ? (
                           <button
                              type="button"
                              onClick={() => setAddress('')}
                              aria-label="Clear"
                              className="relative -ml-3.5 -mr-0.5 flex h-11 w-11 shrink-0 items-center justify-center text-[var(--text-muted)] hover:text-[var(--ink)]"
                           >
                              <X className="w-4 h-4" />
                           </button>
                        ) : (
                           <span className="relative pr-[8px]">
                              <PasteButton exchange="Binance" onPaste={setAddress} onBlocked={() => (setHoldToPaste(true), addressInputRef.current?.focus())} />
                           </span>
                        )}
                     </div>
                     {holdToPaste && !address ? <HoldToPaste /> : null}
                     {address && !addrValid && (
                        <p className="text-[12px] text-[var(--danger)] leading-[18px] flex items-center gap-1">
                           <AlertTriangle className="w-3 h-3" />
                           Doesn't look like a valid wallet address.
                        </p>
                     )}
                  </div>
                  <div className="space-y-[6px]">
                     <p className="font-semibold text-[14px] text-[var(--ink)]">Amount</p>
                     <div
                        className="bg-[var(--surface)] rounded-[12px] relative overflow-hidden flex items-center"
                        style={{ boxShadow: '0px 2px 4px rgba(27,28,29,0.04)' }}
                     >
                        <div
                           aria-hidden
                           className="absolute inset-0 rounded-[12px] border border-[var(--border-strong)] pointer-events-none"
                        />
                        <input
                           type="text"
                           inputMode="decimal"
                           aria-label="Amount"
                           value={amount}
                           onChange={(e) => setAmount(e.target.value)}
                           placeholder="0"
                           className="flex-1 min-w-0 px-[16px] py-[12px] bg-transparent text-[16px] leading-[24px] tracking-[-0.32px] text-[var(--ink)] placeholder:text-[var(--text-muted)] focus:outline-none"
                        />
                        <button
                           onClick={() => {
                              if (spendable != null) setAmount(String(spendable));
                           }}
                           disabled={spendable == null}
                           className="text-[12px] text-[var(--accent)] font-semibold pr-[10px] shrink-0 hover:underline disabled:opacity-40 disabled:no-underline"
                        >
                           Max
                        </button>
                        <span className="pr-[16px] text-[14px] font-semibold text-[var(--text-muted)] shrink-0">USDC</span>
                     </div>
                     <p className="text-[12px] text-[var(--text-muted)] leading-[18px]">
                        {!walletConnected
                           ? 'Wallet not connected'
                           : spendable == null
                             ? 'Checking your balance…'
                             : `Available: ${spendable} USDC`}
                     </p>
                     {amount !== '' && spendable != null && amtNum > spendable && (
                        <p className="text-[12px] text-[var(--danger)] leading-[18px] flex items-center gap-1">
                           <AlertTriangle className="w-3 h-3" />
                           That's more than your available balance.
                        </p>
                     )}
                  </div>
               </Card>

               {slides ? (
                  <SlideToSend
                     busy={sending}
                     disabled={!sending && !canSend}
                     into="envelope"
                     label={sending ? (confirming ? 'Confirming on Base…' : 'Sending…') : `Send ${amount || '0'} USDC to Binance`}
                     onGo={handleSend}
                     onTry={(end) => track('withdraw_slide', { exchange: 'Binance', end })}
                  />
               ) : (
                  <PrimaryBtn disabled={!canSend} onClick={handleSend}>
                     {sending ? (
                        <>
                           <Loader2 className="w-4 h-4 animate-spin" />{' '}
                           {confirming ? 'Confirming on Base…' : isInstantWallet ? 'Sending…' : 'Confirm in your wallet…'}
                        </>
                     ) : (
                        <>
                           Send {amount || '0'} USDC to Binance <ArrowRight className="w-4 h-4" />
                        </>
                     )}
                  </PrimaryBtn>
               )}
            </>
         )}

         <Card className="overflow-hidden">
            <button onClick={() => setShowP2P((v) => !v)} className="w-full flex items-center gap-[12px] px-[16px] py-[14px] text-left">
               <BinanceAppIcon className="w-[36px] h-[36px] shrink-0" />
               <div className="flex-1 min-w-0">
                  <p className="text-[11px] font-semibold text-[var(--accent)] uppercase tracking-[0.4px]">After it arrives</p>
                  <p className="text-[15px] text-[var(--ink)] tracking-[-0.3px]" style={{ fontWeight: 590 }}>
                     {isPH ? 'Cash out to pesos with Binance P2P' : 'Cash out to local currency with Binance P2P'}
                  </p>
               </div>
               <ChevronRight
                  className={`w-[18px] h-[18px] text-[var(--border-strong)] shrink-0 transition-transform ${showP2P ? 'rotate-90' : ''}`}
               />
            </button>
            {showP2P && (
               <div className="px-[16px] pb-[16px] pt-[2px] border-t border-[var(--surface-grey)]">
                  <div className="rounded-[14px] overflow-hidden aspect-video bg-black mt-[14px]">
                     <iframe
                        className="w-full h-full"
                        src="https://www.youtube-nocookie.com/embed/cld4bNfixTc"
                        title="Binance P2P walkthrough"
                        loading="lazy"
                        allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                     />
                  </div>
                  <p className="text-[13px] leading-[19px] tracking-[-0.26px] text-[var(--text-muted)] pt-[12px] pb-[14px]">
                     Once your {amount || LOAN_USDC} USDC shows in Binance, sell it for {isPH ? 'pesos' : 'local currency'} to a verified
                     buyer — Binance holds the crypto in escrow until you're paid.
                  </p>
                  <TimelineStep
                     n={1}
                     title={
                        <>
                           <OpenWord /> <span className="font-bold">P2P Trading → Sell → USDC</span>
                        </>
                     }
                  />
                  <TimelineStep
                     n={2}
                     title={
                        isPH ? (
                           <>
                              Choose <span className="font-bold">PHP</span> and your payout method
                           </>
                        ) : (
                           <>
                              Choose your <span className="font-bold">local currency</span> and payout method
                           </>
                        )
                     }
                  >
                     <p className="text-[13px] text-[var(--text-muted)] leading-[19px] tracking-[-0.26px]">
                        {isPH ? 'GCash, Maya, or bank transfer (BDO, BPI, etc.).' : 'Bank transfer or local payment method.'}
                     </p>
                  </TimelineStep>
                  <TimelineStep n={3} title="Pick a trustworthy buyer">
                     <p className="text-[13px] text-[var(--text-muted)] leading-[19px] tracking-[-0.26px]">
                        Prefer a <span className="font-semibold text-[var(--ink)]">95%+ completion rate</span> and many completed trades.
                     </p>
                  </TimelineStep>
                  <TimelineStep n={4} title="Enter the amount and place the order" />
                  <TimelineStep
                     n={5}
                     last
                     title={isPH ? 'Release USDC only after pesos arrive' : 'Release USDC only after payment arrives'}
                  >
                     <div className="bg-[var(--danger-bg)] rounded-[8px] px-[10px] py-[6px] border border-[var(--danger-border)]">
                        <p className="text-[12px] leading-[18px] tracking-[-0.24px] text-[var(--danger-text)]">
                           <span className="font-bold">Never</span> tap "Release" until the{' '}
                           {isPH ? 'peso payment is actually in your GCash/bank' : 'payment is actually in your account'}. Check it yourself
                           first.
                        </p>
                     </div>
                  </TimelineStep>
               </div>
            )}
         </Card>

         {arrived && (
            <PrimaryBtn onClick={onDone}>
               Done <Check className="w-4 h-4" />
            </PrimaryBtn>
         )}
      </div>
   );
}

/* ─── Withdraw screen wrapper ────────────────────────────────────── */
// Exchanges that use the step-by-step AppFlow (cream page like Repay).
const STEP_BY_STEP_PROVIDERS: Provider[] = ['gcash', 'pdax', 'coinsph', 'kraken', 'coinbase'];

const PROVIDER_TITLES: Record<Provider, string> = {
   binance: 'Send to Binance',
   coinsph: 'Cash out with Coins.ph',
   gcash: 'Cash out with GCrypto',
   pdax: 'Cash out with PDAX',
   kraken: 'Cash out with Kraken',
   coinbase: 'Cash out with Coinbase',
   walt: 'Kirim ke Walt',
   maya: 'Send to Maya',
   bank: 'Straight to your bank'
};

/* ─── Ours: paid in local money to their own account (CashOutAbroadCard.tsx) ─── */
// /withdraw-preview?own=ph (the offer) and ?own=send (the last step) show it with made-up numbers; the real card always comes from the server.
const PREVIEW_OWN: CashCard = {
   state: 'offer',
   fiat: 'PHP',
   usd: 20,
   balance: 20,
   least: 8,
   apps: [
      { app: 'Gcash', local: 1281.8, extraUsd: 0.08 },
      { app: 'Bank of the Philippine Islands (BPI)', local: 1266.2, extraUsd: 0.32 },
      { app: 'Banco De Oro (BDO)', local: 1265.2, extraUsd: 0.34 },
      { app: 'GoTyme Bank', local: 1260, extraUsd: 0.42 }
   ]
};
const PREVIEW_OWN_SEND: CashCard = {
   state: 'send',
   id: 'preview',
   usd: 20,
   fiat: 'PHP',
   local: 1281.8,
   app: 'Gcash',
   floatWallet: '0x0000000000000000000000000000000000000000',
   minutes: 30
};
const PREVIEWS: Record<string, CashCard | undefined> = { ph: PREVIEW_OWN, send: PREVIEW_OWN_SEND };
const previewOwn = (isPreview: boolean): CashCard | undefined =>
   isPreview ? PREVIEWS[new URLSearchParams(window.location.search).get('own') ?? ''] : undefined;

function CashAbroad({ onShown }: { onShown: (shown: CashShown) => void }) {
   const { isPreview, spendable, send } = useWithdrawData();
   return <CashOutAbroadCard isPreview={isPreview} onShown={onShown} preview={previewOwn(isPreview)} send={send} spendable={spendable} />;
}

/* ─── Philippines: to Maya (USDC on Solana) through Relay ─────────── */
function MayaFlow({ onDone }: { onDone: () => void }) {
   const { isInstantWallet, isPreview, spendable, walletAddress, send } = useWithdrawData();
   const slides = useMoneySlide(isInstantWallet || isPreview);
   return <MayaCashoutFlow isPreview={isPreview} spendable={spendable} walletAddress={walletAddress} send={send} slides={slides} onDone={onDone} />;
}

/* ─── Philippines: pesos to their bank account through Stableyard ─── */
// Its own "on its way" and "sent" screens, so no "on its way to your exchange" toast.
function BankFlow({ onDone }: { onDone: () => void }) {
   const { isPreview, userId, spendable, send } = useWithdrawData();
   return <BankPayoutFlow isPreview={isPreview} userId={userId} spendable={spendable} send={send} onDone={onDone} />;
}

/* ─── Indonesia track: to Walt through Relay ─────────────────────── */
// Its own done screen, so no "on its way to your exchange" toast.
function WaltFlow({ onDone }: { onDone: () => void }) {
   const { isPreview, spendable, walletAddress, send } = useWithdrawData();
   return <WaltCashoutFlow isPreview={isPreview} spendable={spendable} walletAddress={walletAddress} send={send} onDone={onDone} />;
}

function WithdrawScreen({
   provider,
   onBack,
   onConfirmed,
   onDone
}: {
   provider: Provider;
   onBack: () => void;
   onConfirmed: (amount: number) => void;
   onDone: () => void;
}) {
   return (
      <div
         className={`absolute inset-0 flex flex-col pt-[env(safe-area-inset-top,0px)] w-full ${
            STEP_BY_STEP_PROVIDERS.includes(provider) ? 'bg-[#fffaf0] dark:bg-[#100d17]' : 'bg-[var(--app-bg)]'
         }`}
      >
         <div className="sticky top-0 z-20 bg-transparent backdrop-blur-md px-[24px] pt-[20px] pb-[16px] shrink-0 mt-[10px]">
            <div className="relative flex items-center justify-center">
               <button
                  onClick={onBack}
                  className="absolute left-0 w-[40px] h-[40px] flex items-center justify-center rounded-full bg-[var(--surface)] border border-[var(--border-card-2)] hover:bg-[var(--surface-grey)] transition-colors"
                  style={{ boxShadow: '0px 2px 8px rgba(27,28,29,0.04)' }}
               >
                  <ChevronLeft className="w-[20px] h-[20px] text-[var(--ink)]" strokeWidth={2.5} />
               </button>
               <p className="text-[18px] font-bold leading-[1.2] tracking-[-0.4px] text-[var(--ink)] px-[48px] text-center text-balance">
                  {PROVIDER_TITLES[provider]}
               </p>
            </div>
         </div>

         <div className="flex-1 overflow-y-auto pb-[40px]">
            <div className="px-[16px] pt-[12px]">
               {provider === 'walt' ? (
                  <WaltFlow onDone={onDone} />
               ) : provider === 'maya' ? (
                  <MayaFlow onDone={onDone} />
               ) : provider === 'bank' ? (
                  <BankFlow onDone={onDone} />
               ) : provider === 'binance' ? (
                  <BinanceFlow onConfirmed={onConfirmed} onDone={onDone} />
               ) : provider === 'gcash' || provider === 'pdax' ? (
                  // Base lessons hook: first cash-out = lesson + pinball first; returning = tick box in the address step.
                  <BaseLessonGate key={provider} where="cashout" app={cashoutVariant(provider)}>
                     <AppFlow cfg={provider === 'gcash' ? GCASH_FLOW : PDAX_FLOW} onConfirmed={onConfirmed} onDone={onDone} />
                  </BaseLessonGate>
               ) : provider === 'kraken' ? (
                  <AppFlow cfg={KRAKEN_FLOW} onConfirmed={onConfirmed} onDone={onDone} />
               ) : provider === 'coinbase' ? (
                  <AppFlow cfg={COINBASE_FLOW} onConfirmed={onConfirmed} onDone={onDone} />
               ) : (
                  <AppFlow cfg={COINSPH_FLOW} onConfirmed={onConfirmed} onDone={onDone} />
               )}
            </div>
         </div>
      </div>
   );
}

/* ─── Screen switcher (celebrate → withdraw) ─────────────────────── */

function WithdrawFlow() {
   const navigate = useNavigate();
   const location = useLocation();
   const { showToast } = useToast();
   useBaseLessons(); // Base lessons hook: fetch early (no effect on this screen)
   // /withdraw?to=walt (Indonesia track: bot links, the face-check return) opens the Walt cash-out; Back shows the list.
   const directWalt = new URLSearchParams(location.search).get('to') === 'walt';
   // /withdraw?to=maya opens Send to Maya (the face-check return lands here too).
   const directMaya = new URLSearchParams(location.search).get('to') === 'maya';
   // /withdraw?to=bank opens the cash-out to a bank account (the face-check return lands here too).
   const directBank = new URLSearchParams(location.search).get('to') === 'bank';
   // Old links to the removed bank-QR cash-out (?to=qr) just show the list.
   const openBefore = useMemo(() => readKept<Provider>(CASHOUT_OPEN_KEY), []);
   const directOpen = directWalt || directMaya || directBank || openBefore !== null;
   const [screen, setScreen] = useState<Screen>(directOpen ? 'withdraw' : 'celebrate');
   const [withdrawVisible, setWithdrawVisible] = useState(directOpen);
   const [provider, setProvider] = useState<Provider>(directWalt ? 'walt' : directMaya ? 'maya' : directBank ? 'bank' : (openBefore ?? 'pdax'));
   // Only a reload leaves this mark: going back to the list, or anywhere else, takes it away.
   useEffect(() => {
      if (screen !== 'withdraw') return undefined;
      writeKept(CASHOUT_OPEN_KEY, provider);
      return () => writeKept(CASHOUT_OPEN_KEY, null);
   }, [screen, provider]);

   function goWithdraw(p: Provider) {
      track('withdraw_exchange_selected', { exchange: p });
      setProvider(p);
      setScreen('withdraw');
      requestAnimationFrame(() => requestAnimationFrame(() => setWithdrawVisible(true)));
   }

   const handleConfirmed = useCallback(
      (amount: number) => {
         // The inline SuccessBanner keeps the cash-out instructions visible within the
         // flow; this toast adds a persistent, global confirmation that survives scrolling
         // away from the banner — important since this is real money leaving the account.
         showToast(
            TOAST_TYPES.SUCCESS,
            'Withdrawal sent',
            amount > 0 ? `${amount} USDC is on its way to your exchange.` : 'Your funds are on their way to your exchange.'
         );
      },
      [showToast]
   );

   const handleDone = useCallback(() => navigate('/dashboard'), [navigate]);

   return (
      <>
         {screen === 'withdraw' && (
            <div
               className="transition-opacity duration-300 flex-1 min-h-0 flex flex-col relative z-0"
               style={{ opacity: withdrawVisible ? 1 : 0 }}
            >
               <WithdrawScreen
                  provider={provider}
                  onConfirmed={handleConfirmed}
                  onDone={handleDone}
                  onBack={() => {
                     setWithdrawVisible(false);
                     setTimeout(() => setScreen('celebrate'), 50);
                  }}
               />
            </div>
         )}

         {screen === 'celebrate' && (
            <div className="absolute inset-0 bg-[var(--app-bg)] flex items-end justify-center z-10">
               <CelebrateScreen onWithdraw={goWithdraw} onLater={() => navigate('/dashboard')} />
            </div>
         )}
      </>
   );
}

/* ─── Root — provides real on-chain data to the flow ─────────────── */
const PREVIEW_ADDRESS = '0x1234aBCd5678Ef901234abcd5678ef901234ABcd';

// After a withdrawal transfer is broadcast, persist a standalone record (for the
// borrower's transaction history + support) and fire the "on its way" notification.
// Fire-and-forget: the money is already sent, so a logging failure must never block
// or fail the user's flow — we only log it. The unique tx_hash index dedupes retries.
export default function Withdraw() {
   const location = useLocation();
   const navigate = useNavigate();
   const account = useAccount();
   const { payUsdc } = useWallet();
   const activePaymentMethod = useActivePaymentMethod();
   const user = useSelector((state: RootState) => state.auth.user);
   const loans = useSelector((state: RootState) => state.loans.loans.gloans);

   const isPreview = useMemo(() => {
      if (typeof window === 'undefined') return false;
      const host = window.location.hostname;
      const previewHost = ['127.0.0.1', 'localhost'].includes(host) || host.endsWith('.vercel.app');
      return previewHost && location.pathname === '/withdraw-preview';
   }, [location.pathname]);

   useLoanData({ userId: user.id, enabled: Boolean(user.id) && !isPreview });
   // Touch geo so the edge function is warmed for the in-flow region copy.
   useGeoCheck(isPreview);
   // Funnel entry — drop-off between this and withdraw_send_initiated is the
   // address/amount step; between exchange_selected and send_initiated the paste step.
   useEffect(() => {
      track('withdraw_opened');
   }, []);

   // The borrower's funded loans = the disbursed USDC they can now cash out.
   const fundedLoans = useMemo(() => loans.filter((loan) => loan.borrowerUser === user.id && loan.loanStatus === 'Lent'), [loans, user.id]);
   const primaryLoan = useMemo(
      () => [...fundedLoans].sort((a, b) => parseDateSafely(a.dueDate).getTime() - parseDateSafely(b.dueDate).getTime())[0],
      [fundedLoans]
   );

   const walletAddress = getBaseWalletLockStatus(user).address ?? account.address ?? (isPreview ? PREVIEW_ADDRESS : '');

   const { data: usdcBalanceRaw, refetch: refetchUsdcBalance } = useReadContract({
      abi: erc20Abi,
      address: BASE_USDC_ADDRESS,
      functionName: 'balanceOf',
      args: walletAddress ? [walletAddress as `0x${string}`] : undefined,
      chainId: ALLOWED_CHAIN_ID,
      // Poll a bit more eagerly (10s) and re-read whenever the borrower returns to the tab, so
      // the "Available" figure and Max cap don't lag behind an incoming/outgoing balance change.
      query: { enabled: Boolean(walletAddress) && !isPreview, refetchInterval: 10000, refetchOnWindowFocus: true }
   });

   const fundedTotal = fundedLoans.reduce((sum, loan) => sum + Number(loan.loanAmount || 0), 0);
   const onChainBalance = typeof usdcBalanceRaw === 'bigint' ? Number(usdcBalanceRaw) / 1e6 : null;
   // True when we have a wallet to read a balance from (or we're in preview, where the balance
   // is synthetic). When false, the balance simply can't be known — the UI must say so rather
   // than fall back to a number.
   const walletConnected = isPreview ? true : Boolean(walletAddress);
   // Illustrative amount for estimate/instructional copy ONLY — never a balance claim. Falls
   // back to the funded-loan amount before/without an on-chain read; see the type comment.
   // Preview balance: 50, or /withdraw-preview?bal=20 to see the small-balance list.
   const previewBal = isPreview ? Number(new URLSearchParams(window.location.search).get('bal')) || 50 : 50;
   const available = isPreview ? previewBal : Math.round((onChainBalance ?? fundedTotal) * 100) / 100;
   // Hard send cap: verified on-chain balance only. `null` until it loads, which
   // disables the send button so we never authorise more than the wallet holds.
   // Floor (not round) to 2dp so "Max" can never land a hair above the real balance
   // and revert on-chain — sub-cent dust is left behind rather than over-sent.
   const spendable = isPreview ? previewBal : onChainBalance != null ? Math.floor(onChainBalance * 100) / 100 : null;
   // Nothing to cash out here (no funded loan, no balance), but the same person's other account has money
   // waiting: say so instead of an empty cash-out (switch duplicate_account_help; null when off).
   const ownEmpty =
      !isPreview &&
      !fundedLoans.some((loan) => loan.repaymentStatus !== 'Paid') &&
      (walletAddress ? onChainBalance != null && onChainBalance < 0.01 : true);
   const otherCashout = useOtherAccountCashout(ownEmpty);
   const { locale } = useLocalization();

   const data = useMemo<WithdrawData>(
      () => ({
         available,
         spendable,
         walletConnected,
         // Their side of the total (less an attached fee discount: src/lib/feeDiscount.ts).
         repayUsdc: isPreview ? 55 : primaryLoan ? cashOutRepayFigure(primaryLoan) : null,
         dueDate: isPreview
            ? 'July 18, 2026'
            : primaryLoan
              ? // A due date is a calendar date stored as midnight UTC: read it in UTC so it isn't a day early west of UTC.
                parseDateSafely(primaryLoan.dueDate).toLocaleDateString(undefined, {
                   month: 'short',
                   day: 'numeric',
                   year: 'numeric',
                   timeZone: 'UTC'
                })
              : null,
         walletAddress,
         userId: isPreview ? 'preview' : (user.id ?? ''),
         isPreview,
         isInstantWallet: activePaymentMethod === 'openfort',
         send: async (toAddress: string, amount: string, exchange: string, onSubmitted?: () => void) => {
            if (isPreview) {
               // /withdraw-preview?sendms=30000: a slow send, to look at the waiting films.
               const previewSendMs = Number(new URLSearchParams(window.location.search).get('sendms')) || 1500;
               await new Promise((r) => setTimeout(r, previewSendMs));
               // Not confirmed: let the ?sim logic drive the arrival timing in preview.
               return { hash: '0xpreview', confirmed: false };
            }
            // Connected → cash out from that wallet; otherwise Base Pay's one popup. Openfort-locked
            // borrowers cash out gaslessly from their embedded wallet. The recipient is always the
            // exchange address the user typed — the send rail never changes where the money goes.
            const method: PaymentMethod = activePaymentMethod;

            // First-cash-out face gate (PH, embedded wallet only — see cashoutFaceGate.ts). The
            // server decides whether this transfer actually needs a scan; most cash-outs return
            // required:false immediately with no Didit session spent. When one IS required, hand
            // off to its own screen rather than trying to resume the send afterward — the user
            // simply taps Send again on return, and the now-valid same-transfer approval lets it
            // straight through.
            if (method === 'openfort') {
               const destination = toAddress.trim();
               const gate = await startCashoutFaceCheck({
                  destinationAddress: destination,
                  amount: Number(amount),
                  loanId: primaryLoan?.id ?? null
               }).catch((err) => {
                  // Fail closed on an unexpected error here too — never let a broken gate check
                  // silently skip straight to an ungated send.
                  throw err instanceof CashoutGateError ? err : new Error('Could not verify this cash-out. Please try again.');
               });
               if (gate.required) {
                  navigate('/withdraw/face-check', {
                     state: {
                        url: gate.url,
                        returnTo:
                           exchange === 'Walt'
                              ? '/withdraw?to=walt'
                              : exchange === 'Maya'
                                ? '/withdraw?to=maya'
                                : exchange.endsWith(' via Stableyard')
                                  ? '/withdraw?to=bank'
                                  : '/withdraw'
                     }
                  });
                  return null;
               }
            }

            const outcome = await payUsdc({
               method,
               to: toAddress.trim(),
               usdAmount: amount,
               loanId: primaryLoan?.id ?? 'withdraw',
               coin: 'USDC',
               // On Base Pay approval: flip the button to "Confirming…" and arm reconciliation so an
               // approved-but-unconfirmed cash-out still gets recorded/notified later even if the
               // tab closes mid-confirm.
               onSubmitted: (id) => {
                  onSubmitted?.();
                  if (user.id) {
                     registerPendingBasePayment({
                        kind: 'withdraw',
                        id,
                        userId: user.id,
                        amount: Number(amount),
                        exchange,
                        address: toAddress.trim()
                     });
                  }
               }
            });
            if (!outcome) return null;
            // A real, successful send just moved USDC out of this wallet, so refresh the balance
            // read now — and once more after the tx has had time to mine — instead of waiting for
            // the 10s poll. (A stale-chunk reload path returns null above, so this only runs on a
            // genuine send outcome and never fights an in-progress reload.)
            void refetchUsdcBalance?.();
            setTimeout(() => {
               void refetchUsdcBalance?.();
            }, 4000);
            // Confirmed: the reconciler no longer needs to record this cash-out.
            clearPendingBasePayment(outcome.hash);
            if (user.id) {
               rememberCashout(user.id, exchange);
               // Don't await — recording/notifying must not delay the confirmation UI.
               void recordWithdrawal({
                  userId: user.id,
                  amount: Number(amount),
                  exchange,
                  address: toAddress.trim(),
                  txHash: outcome.hash,
                  consumeCashoutFaceCheck: method === 'openfort'
               });
            }
            // Base Pay ('base') already waited for on-chain confirmation; wagmi ('wallet') only
            // broadcast, so its receipt still has to be watched.
            return { hash: outcome.hash, confirmed: method === 'base' };
         }
      }),
      [
         available,
         spendable,
         walletConnected,
         isPreview,
         primaryLoan,
         walletAddress,
         payUsdc,
         activePaymentMethod,
         user.id,
         navigate,
         refetchUsdcBalance
      ]
   );

   return (
      <WithdrawDataContext.Provider value={data}>
         <div
            style={{ fontFamily: FONT, backgroundColor: 'var(--app-bg)' }}
            className="withdraw-flow fixed inset-0 z-50 overflow-hidden flex justify-center"
         >
            <div className="relative h-full w-full max-w-[440px] flex flex-col">
               {otherCashout ? (
                  <div className="flex h-full flex-col overflow-y-auto px-4 pb-6 pt-[30px]">
                     <button
                        type="button"
                        aria-label="Back"
                        onClick={() => navigate('/dashboard')}
                        className="flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-full border border-[var(--border-card-2)] bg-[var(--surface)]"
                     >
                        <ChevronLeft className="h-[20px] w-[20px] text-[var(--ink)]" strokeWidth={2.5} />
                     </button>
                     <div className="flex flex-1 items-center">
                        <OtherAccountCashout
                           info={otherCashout}
                           lang={locale === 'fil' ? 'fil' : 'en'}
                           where="withdraw"
                           className="w-full"
                        />
                     </div>
                  </div>
               ) : (
                  <WithdrawFlow />
               )}
            </div>
         </div>
      </WithdrawDataContext.Provider>
   );
}
