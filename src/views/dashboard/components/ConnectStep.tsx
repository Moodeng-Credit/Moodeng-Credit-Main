import { type ReactNode, useEffect, useMemo, useState } from 'react';

import { CalendarPlus, CalendarX, Check, Gift, Hourglass, IdCard, Lock, MessagesSquare, ShieldCheck, Sparkles, Unlock, Video, Wallet } from 'lucide-react';
import posthog from 'posthog-js';
import { useNavigate } from 'react-router-dom';

import { closedText, fetchClosedAccount } from '@/app/documents/closedAccount';
import FirstLoanLine from '@/app/screen/deal/FirstLoanLine';
import CallClockFilm from '@/components/waiting/CallClockFilm';
import { messengerSupportLinkProps } from '@/components/support/MessengerChatButton';
import { usePreloadFilms } from '@/components/waiting/filmLoad';
import HeroFilm from '@/components/waiting/HeroFilm';
import { WAIT_FILMS } from '@/components/waiting/waitFilms';
import ReservedSlot from '@/components/ReservedSlot';
import { clarityEvent } from '@/lib/analytics/clarity';
import { pointAtNext } from '@/lib/pointAtNext';
import { MoreCharactersLabel } from '@/i18n/SentenceLabels';
import { type LoanLineAnswer, signupLoanDeal, useLoanLineView, useSeenOnce } from '@/lib/firstLoanLine';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type { LoanAccessStatus } from '@/types/authTypes';
import { playDing, playSuccess } from '@/lib/uiSounds';
import {
   ConfettiRain,
   CONNECT_HIPPOS,
   ConnectHero,
   GhostButton,
   markCelebrated,
   PerkRow,
   PrimaryButton,
   stepAnimationClass,
   StepCelebration,
   StepTrail,
   useStepDirection,
   wasCelebrated
} from '@/views/dashboard/components/connectKit';
import CallTextReminder from '@/views/dashboard/components/CallTextReminder';
import ContactsStep from '@/views/dashboard/components/ContactsStep';
import { CALL_READY_ITEMS } from '@/views/dashboard/components/CallReadyCheck';
import VideoCallStep, { ConfirmLaterNotice } from '@/views/dashboard/components/VideoCallStep';
import { GoldButton } from '@/views/indonesia/ui';
import InvitePerkText from '@/views/referral/InvitePerkText';

import type { ClosedKind } from '../../../../supabase/functions/_shared/closedWords';

// PART 1 of Connect → Approve → Apply (docs/HANDOFF_BORROWER_VERIFICATION.md §13) — shown in the
// 'approval' and 'call' borrower flows (never in 'open').
//
// A borrower who hasn't been approved yet can't post a loan request. Instead they reach out to the
// team first — B2C treated like a B2B lead:
//   1. Messenger: one tap proves a real line we can message back on (same SendPulse flow as
//      ContactsStep; skipped straight through if they're already verified),
//   2. about you — the two-page bio (work, income, payday), rendered by LoanRequestModal and saved to
//      the profile right away, so admins see it before the call and the application skips it later,
//   3. their goal — what the loan is for (quick-pick chips + a sentence),
//   4. call mode only: book the video call (the request unlocks only after they actually show up),
//   5. booking (or "Send" in approval mode) → loan-access edge function flips them to pending and
//      pings admins, who decide from Telegram. The borrower then gets a push (+ Telegram/Messenger).
// The same steps also run BEFORE KYC (context='kyc', /onboarding/connect — the pre-KYC gate, see
// src/hooks/usePreKycGate.ts): the same steps as onboarding; after the call they apply for their loan,
// with the ID check as the last step of sending it.
// Visual language follows the Milestone_9.23 Figma (see connectKit): hippo hero, step trail, big
// option cards, gradient CTA — one short line per idea instead of paragraphs.

const MIN_REASON = 10;
const CHEER_FILMS = [WAIT_FILMS.stepDone] as const;
// The call is 15 min; after start + 30 the waiting screen stops saying "see you on the call".
const CALL_OVER_AFTER_MS = 30 * 60 * 1000;
// No answer about the call in this long: the card is drawn without its time.
const CALL_WAIT_MS = 5_000;
// Mirrors video-call-reminders: the "I'll be there" button opens 1h before the call (plus a cron
// tick); unconfirmed calls are cancelled 30 min before.
const CONFIRM_OPENS_MS = 65 * 60 * 1000;
const MAX_REASON = 500;

// Tap to start the sentence — most borrowers need one of these, and typing on a phone is friction.
const GOAL_CHIPS = ['Rent', 'Bills', 'School fees', 'Medical', 'Family', 'Business stock', 'Transport'];

const ERROR_COPY: Record<string, string> = {
   contact_not_verified: 'Please confirm Messenger first, then send.',
   reason_required: 'Tell us a little about what you need.',
   not_borrower: 'Only borrower accounts can apply for loans.',
   call_not_booked: 'Please book your call first.',
   verify_first: 'Please send your proof of income and watch the 3 videos first.',
   prescreen_first: 'Please finish the few questions first — the team looks at them before your call.',
   account_inactive: "Your account can't apply right now. Message us on Messenger for help."
};

// Counting only: it must never break the page.
const count = (event: string, props: Record<string, unknown>) => {
   try {
      posthog.capture(event, props);
   } catch {
      // not counted
   }
};

export type ConnectPage = 'contact' | 'about' | 'intro' | 'call';

const PAGE_ORDER: Record<ConnectPage, number> = { contact: 0, about: 1, intro: 2, call: 3 };

// "Just booked" hand-off from the booking step to the waiting card ("Yeahh!" + sprinkles), per tab.
const justBookedKey = (userId: string) => `md_just_booked:${userId}`;
const markJustBooked = (userId: string) => {
   try {
      window.sessionStorage.setItem(justBookedKey(userId), '1');
   } catch {
      // Storage blocked — they just don't get the confetti.
   }
};
const readJustBooked = (userId: string) => {
   try {
      return window.sessionStorage.getItem(justBookedKey(userId)) === '1';
   } catch {
      return false;
   }
};
const clearJustBooked = (userId: string) => {
   try {
      window.sessionStorage.removeItem(justBookedKey(userId));
   } catch {
      // ignore
   }
};

export default function ConnectStep({
   userId,
   displayName,
   referralCode,
   missedCall = false,
   mode = 'approval',
   withEmma = false,
   needsAbout = false,
   goalOnFile = false,
   renderAbout,
   context = 'loan',
   page: controlledPage,
   onPageChange,
   onBack,
   onSubmitted,
   firstLoan,
   quiet = false
}: {
   userId: string;
   displayName: string;
   referralCode?: string;
   // An admin marked their last call a no-show: same path, but a friendly "let's pick a new time".
   missedCall?: boolean;
   mode?: 'approval' | 'call';
   // Referred borrowers: the call is Emma's setup call (local exchange — deposit, cash out, repay).
   withEmma?: boolean;
   // Bio not saved yet → show the "about you" page (rendered by the modal, which owns the bio state).
   needsAbout?: boolean;
   // Passed the pre-screening: their "what is this loan for?" answer is on file, so the goal page is
   // optional and booking never bounces them back to it (the server fills it in).
   goalOnFile?: boolean;
   renderAbout?: (nav: { onBack: () => void; onDone: () => void }) => ReactNode;
   // 'kyc': onboarding (pre-KYC gate) — approval after the call leads to the loan form, ID check last.
   context?: 'loan' | 'kyc';
   // Optional controlled page — onboarding keeps it in the URL (?step=) so the phone's back button
   // steps back through Messenger / About you / Goal / Book call instead of leaving onboarding.
   page?: ConnectPage;
   onPageChange?: (page: ConnectPage) => void;
   onBack: () => void;
   onSubmitted: (status: LoanAccessStatus) => void | Promise<void>;
   // Sign-up: what a first loan usually is, under the hello (src/lib/firstLoanLine.ts). Left out = no line.
   // answer: undefined = still on its way, null = nothing to show.
   firstLoan?: { answer: LoanLineAnswer };
   // Dev preview: nothing is counted.
   quiet?: boolean;
}) {
   const [localPage, setLocalPage] = useState<ConnectPage>('contact');
   const page = controlledPage ?? localPage;
   const loanDeal = firstLoan ? signupLoanDeal({ context, missedCall, callFirst: false }, firstLoan.answer) : null;
   const loanView = useLoanLineView(loanDeal);
   const amountShown = loanView === 'show';
   // Counted once: the sign-up Connect Messenger screen was seen, with or without the amount. It waits for the answer
   // to be settled (or for them to leave or go on, if that comes first), so amount_shown is final.
   const countSeen = useSeenOnce(!quiet && context === 'kyc' && page === 'contact', loanDeal !== undefined, () =>
      count('connect_step_seen', { amount_shown: amountShown, missed_call: missedCall })
   );
   const setPage = (next: ConnectPage) => (onPageChange ? onPageChange(next) : setLocalPage(next));
   const showAbout = needsAbout && Boolean(renderAbout);
   // Kept in sessionStorage so a reload on ?step=call doesn't lose what they wrote on the goal page.
   const reasonStorageKey = `md_connect_reason:${userId}`;
   const [reason, setReason] = useState(() => {
      try {
         return window.sessionStorage.getItem(reasonStorageKey) ?? '';
      } catch {
         return '';
      }
   });
   useEffect(() => {
      try {
         if (reason) window.sessionStorage.setItem(reasonStorageKey, reason);
         else window.sessionStorage.removeItem(reasonStorageKey);
      } catch {
         // Storage blocked — the reason just won't survive a reload.
      }
   }, [reason, reasonStorageKey]);
   const [isSending, setIsSending] = useState(false);
   const [error, setError] = useState('');

   const trimmedReason = reason.trim();
   const canSend = trimmedReason.length >= MIN_REASON && !isSending;

   // The step trail shown on every page — this borrower's actual path, nothing more.
   const steps = ['Messenger', ...(showAbout ? ['About you'] : []), 'Your goal', ...(mode === 'call' ? ['Book call'] : [])];
   const stepIndex = (key: 'contact' | 'about' | 'intro' | 'call') =>
      Math.max(0, steps.indexOf({ contact: 'Messenger', about: 'About you', intro: 'Your goal', call: 'Book call' }[key]));
   const trail = (key: 'contact' | 'about' | 'intro' | 'call') => <StepTrail current={stepIndex(key)} steps={steps} />;

   const handleSend = async () => {
      if (isSending) return;
      if (trimmedReason.length < MIN_REASON && !goalOnFile) {
         // e.g. a reload on the call page: never fail silently — send them back to write it.
         setError(ERROR_COPY.reason_required);
         setPage('intro');
         return;
      }
      setError('');
      setIsSending(true);
      try {
         const { data, error: invokeError } = await getSupabaseBrowserClient().functions.invoke('loan-access', {
            body: { action: 'submit', reason: trimmedReason.length >= MIN_REASON ? trimmedReason : '', displayName, referralCode: referralCode || undefined }
         });
         // functions.invoke surfaces non-2xx as an error whose context holds the JSON body.
         let payload = data as { ok?: boolean; status?: LoanAccessStatus; error?: string } | null;
         if (invokeError) {
            const ctx = (invokeError as { context?: Response }).context;
            payload = ctx && typeof ctx.json === 'function' ? await ctx.json().catch(() => null) : null;
         }
         if (!payload?.ok || !payload.status) {
            setError(ERROR_COPY[payload?.error ?? ''] ?? "Couldn't send right now — please try again in a moment.");
            if (payload?.error === 'contact_not_verified') setPage('contact');
            if (payload?.error === 'call_not_booked') setPage('call');
            // Nothing on file says what the loan is for (the page that asks was skipped): without this the words stood under
            // "Send to the team" and there was nowhere to write it.
            if (payload?.error === 'reason_required') setPage('intro');
            return;
         }
         try {
            window.sessionStorage.removeItem(reasonStorageKey);
         } catch {
            // ignore
         }
         clarityEvent('connect_request_sent');
         await onSubmitted(payload.status);
      } catch (err) {
         console.error('loan-access submit failed', err);
         setError("Couldn't send right now — please try again in a moment.");
      } finally {
         setIsSending(false);
      }
   };

   const addGoal = (chip: string) => {
      playDing();
      setReason((current) => {
         if (!current.trim()) return `${chip} — `;
         if (current.toLowerCase().includes(chip.toLowerCase())) return current;
         return `${current
            .trim()
            .replace(/[—-]\s*$/, '')
            .trim()}, ${chip.toLowerCase()} — `;
      });
   };

   // A short "nice job" card after a real accomplishment (Facebook confirmed, bio saved), once per
   // step per borrower, so each step gives feedback instead of silently swapping screens.
   type Celebration = { key: 'contact' | 'about'; title: string; subtitle: string; done: string };
   const [celebration, setCelebration] = useState<(Celebration & { next: ConnectPage }) | null>(null);
   const advance = (next: ConnectPage, celebrate?: Celebration) => {
      if (celebrate && !wasCelebrated(userId, celebrate.key)) {
         markCelebrated(userId, celebrate.key);
         setCelebration({ ...celebrate, next });
         return;
      }
      setPage(next);
   };
   const finishCelebration = () => {
      if (!celebration) return;
      setCelebration(null);
      setPage(celebration.next);
   };

   // The cheer that follows this step, fetched while they are still on it.
   const cheerNext = page === 'contact' || page === 'about';
   usePreloadFilms(CHEER_FILMS, cheerNext && !celebration && !wasCelebrated(userId, page));

   const direction = useStepDirection(celebration ? -1 : PAGE_ORDER[page]);

   if (celebration) {
      const nextIndex = stepIndex(celebration.next);
      return (
         <StepCelebration
            image={CONNECT_HIPPOS.approved}
            onDone={finishCelebration}
            stats={[
               { label: 'Done', value: celebration.done, tone: 'green' },
               { label: 'Next up', value: steps[nextIndex], tone: 'purple' },
               { label: 'Steps left', value: steps.length - nextIndex, tone: 'amber' }
            ]}
            subtitle={celebration.subtitle}
            title={celebration.title}
            trail={trail(celebration.next)}
         />
      );
   }

   return (
      <div className={`connect-ui flex min-h-0 flex-1 flex-col ${stepAnimationClass(direction)}`} key={page}>
         {renderPage()}
      </div>
   );

   function renderPage(): ReactNode {
      if (page === 'contact') {
         return (
            <ContactsStep
               userId={userId}
               source="connect"
               // Onboarding (pre-KYC): there's no earlier card to go back to (the wallet's done), so this
               // is an explicit, low-key way out — "Get verified" on every screen brings them back here.
               backLabel={context === 'kyc' ? 'Look around first' : undefined}
               onBack={() => {
                  countSeen();
                  if (!quiet && context === 'kyc') count('connect_step_left', { amount_shown: amountShown });
                  onBack();
               }}
               onContinue={() => {
                  countSeen();
                  setError('');
                  advance(showAbout ? 'about' : 'intro', {
                     key: 'contact',
                     title: 'Facebook connected!',
                     subtitle: 'Nice job — now we can message you about your loan.',
                     done: 'Facebook ✓'
                  });
               }}
               intro={
                  <ConnectHero
                     film={missedCall ? undefined : <HeroFilm film="plug" small={loanView !== 'none'} />}
                     image={missedCall ? CONNECT_HIPPOS.missed : CONNECT_HIPPOS.hello}
                     subtitle={
                        missedCall
                             ? `Pick a new time for your 15-min call${withEmma ? ' with Emma' : ''}.`
                             : withEmma
                               ? 'Quick 15-min call with Emma before your first loan.'
                               : context === 'kyc'
                                 ? 'Only to message you about your loan.'
                                 : mode === 'call'
                                   ? 'Quick 15-min video call before your first loan.'
                                   : 'We meet every borrower — approval within a day.'
                     }
                     title={
                        missedCall
                             ? 'We missed you!'
                             : context === 'kyc'
                               ? 'Connect Facebook'
                               : "Glad you're here!"
                     }
                     trail={trail('contact')}
                     // Room for the loan line comes from a smaller hippo, so the buttons stay on the screen.
                     small={loanView !== 'none'}
                     below={loanView === 'none' ? undefined : <FirstLoanLine rate={loanDeal?.rate ?? null} view={loanView} />}
                  />
               }
            />
         );
      }

      if (page === 'about' && renderAbout) {
         return (
            <div className="flex min-h-0 flex-1 flex-col">
               <div className="px-5 pt-5">
                  <ConnectHero
                     image={CONNECT_HIPPOS.hello}
                     subtitle="A few quick questions about your work and payday — about a minute."
                     title="Tell us about you"
                     trail={trail('about')}
                  />
               </div>
               {renderAbout({
                  onBack: () => setPage('contact'),
                  onDone: () =>
                     advance('intro', {
                        key: 'about',
                        title: 'Saved to your profile!',
                        subtitle: 'Great work — moo-lenders will see it beside your request.',
                        done: 'Profile ✓'
                     })
               })}
            </div>
         );
      }

      if (page === 'call') {
         return (
            <div className="flex min-h-0 flex-1 flex-col">
               <VideoCallStep
                  continueLabel={isSending ? 'Sending…' : 'Send to the team'}
                  host={withEmma ? 'emma' : undefined}
                  intro={
                     <>
                        <ConnectHero
                           film={missedCall ? undefined : <HeroFilm film="pickDay" />}
                           image={missedCall ? CONNECT_HIPPOS.missed : CONNECT_HIPPOS.call}
                           subtitle="15 minutes · on Zoom · you pick the time"
                           title={missedCall ? 'We missed you!' : withEmma ? 'Book your call with Emma' : 'Book your 15-min call'}
                           trail={trail('call')}
                        />
                        {missedCall ? <MissedCallCard /> : null}
                        <ul className="flex flex-col gap-2.5" onClick={(event) => pointAtNext(event.currentTarget)}>
                           {withEmma ? (
                              <>
                                 <PerkRow icon={<Wallet aria-hidden="true" className="size-[18px]" strokeWidth={2} />}>
                                    Set up cash-out to your local currency
                                 </PerkRow>
                                 <PerkRow icon={<ShieldCheck aria-hidden="true" className="size-[18px]" strokeWidth={2} />}>
                                    Quick ID check — have it ready
                                 </PerkRow>
                                 <PerkRow icon={<Gift aria-hidden="true" className="size-[18px]" strokeWidth={2} />}>
                                    <InvitePerkText />
                                 </PerkRow>
                              </>
                           ) : (
                              <>
                                 <PerkRow icon={<MessagesSquare aria-hidden="true" className="size-[18px]" strokeWidth={2} />}>
                                    Meet the team, ask anything
                                 </PerkRow>
                                 <PerkRow icon={<ShieldCheck aria-hidden="true" className="size-[18px]" strokeWidth={2} />}>
                                    Quick ID check — have it ready
                                 </PerkRow>
                                 <PerkRow icon={<Unlock aria-hidden="true" className="size-[18px]" strokeWidth={2} />}>
                                    Apply right after the call
                                 </PerkRow>
                              </>
                           )}
                        </ul>
                     </>
                  }
                  onBack={() => setPage('intro')}
                  onBooked={() => {
                  markJustBooked(userId);
                  void handleSend();
               }}
                  onContinue={() => void handleSend()}
                  requireUpcoming
                  userId={userId}
               />
               {error ? <p className="px-5 pb-4 text-center text-md-b3 font-normal text-md-red-500" role="alert">{error}</p> : null}
            </div>
         );
      }

      return (
         <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-5 py-5 text-md-b2 text-md-heading">
            <ConnectHero
               image={CONNECT_HIPPOS.cashout}
               subtitle="A quick note so the team knows how to help."
               title="What's the loan for?"
               trail={trail('intro')}
            />

            <div className="flex flex-wrap justify-center gap-2" role="group" aria-label="Quick picks">
               {GOAL_CHIPS.map((chip) => {
                  const picked = reason.toLowerCase().includes(chip.toLowerCase());
                  return (
                     <button
                        className={`min-h-[44px] rounded-[14px] border-2 border-b-4 px-4 text-[15px] font-bold transition active:translate-y-[2px] active:border-b-2 ${
                           picked
                              ? 'border-[#6b55f7] border-b-[#4a35c9] bg-[#efeaff] text-[#4b36d6]'
                              : 'border-[#e5ddf0] bg-white text-[#594d65] hover:bg-[#faf8fd]'
                        }`}
                        key={chip}
                        onClick={() => addGoal(chip)}
                        type="button"
                     >
                        {chip}
                     </button>
                  );
               })}
            </div>

            <label className="flex flex-col gap-1.5" htmlFor="connect-reason">
               <span className="sr-only">What do you need a loan for?</span>
               <textarea
                  className="min-h-[104px] w-full resize-none rounded-[18px] border-2 border-[#e2dcee] bg-white px-4 py-3 text-[16px] font-normal leading-[21px] text-[#594d65] placeholder:text-[#b3a9bf] focus:border-[#7661f9] focus:outline-none focus:ring-4 focus:ring-[#6b55f7]/15"
                  id="connect-reason"
                  maxLength={MAX_REASON}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="e.g. Rent is due before payday on the 15th"
                  value={reason}
               />
               <span
                  className={`self-end text-[12px] font-medium ${trimmedReason.length < MIN_REASON ? 'text-[#70617F] dark:!text-[#6f6280]' : 'text-[#4aa256]'}`}
               >
                  {trimmedReason.length < MIN_REASON ? <MoreCharactersLabel count={MIN_REASON - trimmedReason.length} /> : '✓ Looks good'}
               </span>
            </label>

            {referralCode ? (
               <p className="mx-auto flex w-fit items-center gap-1.5 rounded-full bg-[#fff6d6] px-3 py-1 text-[13px] font-semibold text-[#704518]">
                  <Sparkles aria-hidden="true" className="size-4" strokeWidth={2} />
                  Referral {referralCode} applied
               </p>
            ) : null}

            {/* A label of the box: tapping "Tell us a little about what you need." puts them in it. */}
            {error ? (
               <label className="block text-center text-md-b3 font-normal text-md-red-500" htmlFor="connect-reason" role="alert">
                  {error}
               </label>
            ) : null}

            <div className="mt-auto flex flex-col gap-1 pt-1">
               <PrimaryButton
                  busy={isSending}
                  disabled={!canSend}
                  onClick={() => (mode === 'call' ? setPage('call') : void handleSend())}
               >
                  {mode === 'call' ? 'Next: book your call' : isSending ? 'Sending…' : 'Send to the team'}
               </PrimaryButton>
               <GhostButton onClick={() => setPage(showAbout ? 'about' : 'contact')}>Back</GhostButton>
            </div>
         </div>
      );
   }
}

// Shown instead of the application while an admin decides (or, in call mode, until the call has
// happened): the waiting hippo, the booked time with a Join button, and what to have ready.
// Rejected: the end of the road — no call to book, nothing to send (the server refuses both). When
// the team rejected them "for now", the day they can ask again; otherwise just a kind goodbye.
// Same words as the proof of income page and the automatic message (closedWords.ts), picked from their own loans.
export function LoanAccessRejectedCard({
   onClose,
   retryAt,
   closeLabel = 'Got it',
   previewKind
}: {
   onClose: () => void;
   retryAt?: string | null;
   closeLabel?: string;
   previewKind?: ClosedKind;
}) {
   const navigate = useNavigate();
   const [kind, setKind] = useState<ClosedKind | null>(previewKind ?? null);
   useEffect(() => {
      if (previewKind) return;
      let settled = false;
      // Couldn't be read, or no answer in 5s: the careful words, true for everyone. A later answer never swaps them.
      const settle = (next: ClosedKind) => {
         if (settled) return;
         settled = true;
         setKind(next);
      };
      const timer = window.setTimeout(() => settle('unknown'), 5000);
      void fetchClosedAccount().then((closed) => settle(closed?.kind ?? 'unknown'));
      return () => {
         settled = true;
         window.clearTimeout(timer);
      };
   }, [previewKind]);

   if (!kind) {
      return (
         <div className="connect-ui px-5 py-5">
            <div aria-busy="true" className="h-[220px] animate-pulse rounded-[18px] bg-[#ece9f1] dark:bg-[#1c1528]" />
         </div>
      );
   }
   const { title, answer, next, owing } = closedText({ kind, retryAt: retryAt ?? null });
   return (
      <div className="connect-ui flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-5 py-5 text-center text-md-b2 text-md-heading">
         <ConnectHero image={CONNECT_HIPPOS.missed} subtitle={answer} title={title} />
         <p className="rounded-[16px] bg-[#f8f1ff] px-4 py-3 text-[16px] leading-[22px] text-[#594d65] dark:bg-[#221a31] dark:text-[#d9cfe8]">
            {next}
         </p>
         <div className="mt-auto flex flex-col gap-1 pt-1">
            {owing ? (
               <>
                  <GoldButton onClick={() => navigate('/repay')}>Repay my loan</GoldButton>
                  <GhostButton onClick={onClose}>{closeLabel}</GhostButton>
               </>
            ) : (
               <PrimaryButton onClick={onClose}>{closeLabel}</PrimaryButton>
            )}
         </div>
      </div>
   );
}

export function LoanAccessPendingCard({
   onClose,
   mode = 'approval',
   withEmma = false,
   userId,
   context = 'loan',
   closeLabel = 'Got it',
   previewStartsAt
}: {
   onClose: () => void;
   // Dev preview only (/onboarding/connect-preview): a fake call time instead of reading the account.
   previewStartsAt?: string;
   // 'kyc': waiting in onboarding (pre-KYC gate) — they apply right after the call.
   context?: 'loan' | 'kyc';
   closeLabel?: string;
   mode?: 'approval' | 'call';
   withEmma?: boolean;
   // When given (call mode), the card shows the booked time and this meeting's own join link.
   userId?: string;
}) {
   // First time they land here after booking: "Yeahh!", sprinkles raining down and a little fanfare.
   // Only right after they booked in this tab (set by the booking step), never for an older booking.
   // Read once per card (useMemo) so clearing the flag below doesn't flip it back mid-visit.
   const justBooked = useMemo(() => mode === 'call' && Boolean(userId) && readJustBooked(userId ?? ''), [mode, userId]);
   useEffect(() => {
      if (!justBooked || !userId) return;
      clearJustBooked(userId);
      playSuccess();
   }, [justBooked, userId]);
   const [meeting, setMeeting] = useState<{
      startsAt: string | null;
      joinUrl: string | null;
      confirmToken: string | null;
      confirmed: boolean;
   } | null>(null);
   // The time, the words and the buttons all hang on the call: the card is drawn once, when it is known, so nothing on it
   // jumps down under a finger (it grew by 200 px) and it never says "Thank you for confirming" before we know.
   const [callKnown, setCallKnown] = useState(mode !== 'call' || !userId || Boolean(previewStartsAt));
   useEffect(() => {
      if (callKnown) return undefined;
      const timer = window.setTimeout(() => setCallKnown(true), CALL_WAIT_MS);
      return () => window.clearTimeout(timer);
   }, [callKnown]);
   useEffect(() => {
      if (previewStartsAt) {
         setMeeting({ startsAt: previewStartsAt, joinUrl: 'https://zoom.us', confirmToken: null, confirmed: true });
         return;
      }
      if (mode !== 'call' || !userId) return;
      let cancelled = false;
      (async () => {
         const { data } = await getSupabaseBrowserClient()
            .from('users')
            .select('video_call_starts_at, video_call_join_url, video_call_confirm_token, video_call_confirmed_at')
            .eq('id', userId)
            .maybeSingle();
         if (cancelled) return;
         setCallKnown(true);
         if (!data) return;
         const row = data as {
            video_call_starts_at?: string | null;
            video_call_join_url?: string | null;
            video_call_confirm_token?: string | null;
            video_call_confirmed_at?: string | null;
         };
         setMeeting({
            startsAt: row.video_call_starts_at ?? null,
            joinUrl: row.video_call_join_url ?? null,
            confirmToken: row.video_call_confirm_token ?? null,
            confirmed: Boolean(row.video_call_confirmed_at)
         });
      })();
      return () => {
         cancelled = true;
      };
   }, [mode, userId, previewStartsAt]);
   // Shown in the device's own time zone ("your local time"), like Calendly.
   const meetingDay = meeting?.startsAt
      ? new Date(meeting.startsAt).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
      : null;
   const meetingTime = meeting?.startsAt
      ? new Date(meeting.startsAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
      : null;

   // Re-evaluated every minute so an open screen flips to "thanks for joining" once the call is over
   // (15-min call + grace) instead of still saying "see you" with a Join button.
   const [now, setNow] = useState(() => Date.now());
   useEffect(() => {
      const timer = window.setInterval(() => setNow(Date.now()), 30_000);
      return () => window.clearInterval(timer);
   }, []);
   const startsMs = meeting?.startsAt ? Date.parse(meeting.startsAt) : NaN;
   // From the call's start time the card stops being a booking card and becomes "Pending approval":
   // during the call (start → +30 min) with the Join button still there, then waiting on the team.
   const callStarted = mode === 'call' && !Number.isNaN(startsMs) && now >= startsMs;
   const callOver = mode === 'call' && !Number.isNaN(startsMs) && now > startsMs + CALL_OVER_AFTER_MS;
   const needsConfirm = Boolean(meeting?.confirmToken) && !meeting?.confirmed && !callOver;
   const confirmOpen = needsConfirm && !Number.isNaN(startsMs) && now >= startsMs - CONFIRM_OPENS_MS;

   if (!callKnown) {
      return (
         <div aria-busy="true" className="connect-ui flex flex-1 flex-col gap-4 px-5 py-5" data-testid="call-card-wait">
            <div className="h-[126px] animate-pulse rounded-[18px] bg-[#f3ecff] dark:bg-[#1c1528]" />
            <div className="h-[312px] animate-pulse rounded-[18px] bg-[#f3ecff] dark:bg-[#1c1528]" />
         </div>
      );
   }

   return (
      <div className="connect-ui flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-5 py-5 text-center text-md-b2 text-md-heading">
         {justBooked ? <ConfettiRain /> : null}
         <ConnectHero
            film={mode === 'call' && !callStarted && !justBooked ? <CallClockFilm now={now} startsMs={startsMs} /> : undefined}
            image={justBooked ? CONNECT_HIPPOS.approved : CONNECT_HIPPOS.waiting}
            subtitle={
               callOver
                  ? 'Thanks for joining! We’ll message you on Messenger.'
                  : callStarted
                    ? 'Your call is on now. Join below if you’re not in yet.'
                  : mode === 'call'
                    ? confirmOpen
                       ? 'Your call is in under an hour — tap “I’ll be there” now to keep it.'
                       : needsConfirm
                         ? 'You’re booked! You can apply right after the call.'
                         : 'Thank you for confirming! You can apply right after the call.'
                    : 'Thanks for reaching out! We usually reply within a day on Messenger.'
            }
            title={
               callStarted
                  ? 'Pending approval'
                  : justBooked
                    ? 'Yeahh! You’re booked 🎉'
                    : mode === 'call'
                    ? withEmma
                       ? 'See you on the call with Emma'
                       : 'See you on the call'
                    : 'We’re reviewing your request'
            }
         />

         {callStarted ? (
            <ReviewStatusPanel
               context={context}
               joinUrl={callOver ? null : meeting?.joinUrl ?? null}
               meetingLabel={meetingDay && meetingTime ? `${meetingDay} · ${meetingTime}` : null}
               state={callOver ? 'pending' : 'in_call'}
               withEmma={withEmma}
            />
         ) : mode === 'call' ? (
            <>
               <div className="flex flex-col items-center gap-3 rounded-[18px] border-2 border-[#7661f9] bg-[#f8f1ff] px-4 py-4">
                  <span className="flex items-center gap-2 text-[14px] font-semibold text-[#6b55f7]">
                     <Video aria-hidden="true" className="size-4" strokeWidth={2.2} />
                     {withEmma ? 'With Emma Moodeng · Zoom' : 'Moodeng team · Zoom'}
                  </span>
                  {meetingDay ? (
                     <span className="flex flex-col">
                        <span className="text-[26px] font-bold leading-[30px] text-[#594d65]">{meetingTime}</span>
                        <span className="text-[14px] text-[#7b6b8c]">{meetingDay} · your local time</span>
                     </span>
                  ) : (
                     <span className="text-[15px] text-[#7b6b8c]">We’ll message you the time</span>
                  )}
                  {/* Same "I'll be there" as the Messenger button (video-call-confirm) — so confirming,
                      and keeping the call from being cancelled, never depends on Messenger alone.
                      It only appears in the hour before; until then, the reminder to come back. */}
                  {confirmOpen && meeting?.confirmToken ? (
                     <a
                        className="flex min-h-[48px] w-full items-center justify-center rounded-full bg-[#2f9e44] text-[17px] font-bold text-white shadow-[0_6px_16px_rgba(47,158,68,0.35)] active:scale-[0.98]"
                        href={`${(import.meta.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/$/, '')}/functions/v1/video-call-confirm?t=${encodeURIComponent(meeting.confirmToken)}`}
                     >
                        ✅ I&apos;ll be there
                     </a>
                  ) : needsConfirm ? (
                     <ConfirmLaterNotice />
                  ) : meeting?.confirmed && !callOver ? (
                     <span className="text-[14px] font-semibold text-[#2f7a3a]">✅ You confirmed — see you there!</span>
                  ) : null}
                  {/* The phone's own calendar reminds them 1h before, with the ✅ link — it still works
                      after Messenger's 24h window has closed (video-call-confirm ?ics=). */}
                  {meeting?.confirmToken && !meeting.confirmed && !callOver ? (
                     <a
                        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border-2 border-[#7661f9] bg-white text-[16px] font-semibold text-[#6b55f7] active:scale-[0.98]"
                        href={`${(import.meta.env.VITE_SUPABASE_URL ?? '').trim().replace(/\/$/, '')}/functions/v1/video-call-confirm?ics=${encodeURIComponent(meeting.confirmToken)}`}
                        onClick={() => clarityEvent('call_add_to_calendar')}
                     >
                        <CalendarPlus aria-hidden="true" className="size-4" strokeWidth={2.2} />
                        Add to my calendar
                     </a>
                  ) : null}
                  {meeting?.joinUrl && !callOver ? (
                     <a
                        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full text-[16px] font-semibold text-white shadow-[0_6px_16px_rgba(107,85,247,0.35)] active:scale-[0.98]"
                        href={meeting.joinUrl}
                        rel="noreferrer"
                        style={{ backgroundImage: 'linear-gradient(85deg, #9584ff 0%, #6b55f7 98%)' }}
                        target="_blank"
                     >
                        <Video aria-hidden="true" className="size-4" strokeWidth={2.2} />
                        Join the meeting
                     </a>
                  ) : null}
               </div>

               {/* Moving the call is done by a person: before, nothing on this screen said how. */}
               {callOver ? null : (
                  <a
                     {...messengerSupportLinkProps('call_other_time')}
                     className="-my-1 flex min-h-[44px] items-center justify-center text-[15px] font-semibold text-[#6b55f7] underline underline-offset-4 dark:text-[#b4a6ff]"
                     data-testid="call-other-time"
                  >
                     Can’t make it? Message us for a new time
                  </a>
               )}

               {/* Shark Chomp: a little game while they wait (src/app/chomp), with the call countdown + Join. */}
               {callOver ? null : (
                  <a
                     className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#ffb703] text-[16px] font-bold text-[#3b2a00] shadow-[0_6px_16px_rgba(255,183,3,0.35)] active:scale-[0.98]"
                     href={`/chomp?${new URLSearchParams({ ...(meeting?.startsAt ? { at: meeting.startsAt } : {}), ...(meeting?.joinUrl ? { join: meeting.joinUrl } : {}) }).toString()}`}
                     onClick={() => clarityEvent('call_wait_game_open')}
                  >
                     🦈 Play Shark Chomp while you wait
                  </a>
               )}

               {/* The call texted to their phone (PH numbers): asks for a number when we have none. */}
               {callOver ? null : (
                  <ReservedSlot slot="call-text" userId={userId}>
                     <CallTextReminder />
                  </ReservedSlot>
               )}

               {callOver ? null : (
                  <div className="text-left">
                     <p className="mb-2 text-[13px] font-bold uppercase tracking-[0.06em] text-[#877897]">Have ready</p>
                     <ul className="flex flex-col gap-2.5">
                        <PerkRow icon={<IdCard aria-hidden="true" className="size-[18px]" strokeWidth={2} />}>
                           Your original ID or passport
                        </PerkRow>
                        {CALL_READY_ITEMS.map(({ icon: Icon, title, hint }) => (
                           <PerkRow icon={<Icon aria-hidden="true" className="size-[18px]" strokeWidth={2} />} key={title}>
                              <b>{title}</b> · {hint}
                           </PerkRow>
                        ))}
                     </ul>
                  </div>
               )}

               <a
                  className="relative before:absolute before:-inset-x-2 before:-inset-y-3 before:content-[''] text-[15px] font-semibold text-[#4492f1]"
                  href="https://www.facebook.com/emmamoodengcredit"
                  rel="noreferrer"
                  target="_blank"
               >
                  Say hi to Emma on Facebook ›
               </a>
            </>
         ) : null}

         <div className="mt-auto pt-1">
            <PrimaryButton onClick={onClose}>{closeLabel}</PrimaryButton>
         </div>
      </div>
   );
}

// The card after the call has started: a status pill on top and the four steps from booking to
// applying, with the team's decision as the live one. A turned-down borrower gets LoanAccessRejectedCard
// instead (approval moves them on to "You're approved 🎉").
type ReviewState = 'in_call' | 'pending';

const REVIEW_PILL: Record<ReviewState, { label: string; className: string; icon: ReactNode }> = {
   in_call: {
      label: 'Call in progress',
      className: 'bg-[#efeaff] text-[#4b36d6] dark:bg-[#2a1f45] dark:text-[#c9bcff]',
      icon: <span aria-hidden="true" className="size-2 animate-pulse rounded-full bg-[#6b55f7]" />
   },
   pending: {
      label: 'Pending approval',
      className: 'bg-[#fff1cc] text-[#8a5a00] dark:bg-[#3a2a0c] dark:text-[#ffd27a]',
      icon: <Hourglass aria-hidden="true" className="size-3.5" strokeWidth={2.4} />
   }
};

const REVIEW_BORDER: Record<ReviewState, string> = {
   in_call: 'border-[#7661f9] bg-[#f8f1ff] dark:bg-[#1c1528]',
   pending: 'border-[#f5b83d] bg-[#fffaf0] dark:bg-[#1f1910]'
};

type RowTone = 'done' | 'live' | 'waiting' | 'locked';

function ReviewRow({ tone, title, hint, children }: { tone: RowTone; title: string; hint?: ReactNode; children?: ReactNode }) {
   const dot = {
      done: 'bg-[#4aa256] text-white',
      live: 'bg-[#6b55f7] text-white ring-4 ring-[#6b55f7]/20',
      waiting: 'bg-[#f5b83d] text-white ring-4 ring-[#f5b83d]/25',
      locked: 'bg-[#ece6f3] text-[#a497b3] dark:bg-[#2a2236]'
   }[tone];
   const icon = {
      done: <Check className="size-4" strokeWidth={3} />,
      live: <Video className="size-4" strokeWidth={2.4} />,
      waiting: <Hourglass className="size-4 animate-pulse" strokeWidth={2.4} />,
      locked: <Lock className="size-3.5" strokeWidth={2.4} />
   }[tone];
   return (
      <li className="flex items-start gap-3">
         <span aria-hidden="true" className={`grid size-8 shrink-0 place-items-center rounded-full ${dot}`}>
            {icon}
         </span>
         <span className="flex min-w-0 flex-1 flex-col pt-0.5 text-left">
            <span
               className={`text-[16px] font-bold leading-[20px] ${tone === 'locked' ? 'text-[#a497b3]' : 'text-[#3b2f4a] dark:text-[#f5f0ff]'}`}
            >
               {title}
            </span>
            {hint ? <span className="text-[13px] leading-[18px] text-[#7b6b8c] dark:text-[#b9abcc]">{hint}</span> : null}
            {children}
         </span>
      </li>
   );
}

function ReviewStatusPanel({
   state,
   context = 'loan',
   withEmma = false,
   meetingLabel = null,
   joinUrl = null
}: {
   state: ReviewState;
   context?: 'loan' | 'kyc';
   withEmma?: boolean;
   meetingLabel?: string | null;
   joinUrl?: string | null;
}) {
   const pill = REVIEW_PILL[state];
   const applyTitle = context === 'kyc' ? 'Apply for your loan' : 'Send your loan request';
   return (
      <div className={`connect-stat-in flex flex-col gap-4 rounded-[18px] border-2 px-4 py-4 ${REVIEW_BORDER[state]}`}>
         <span className={`flex w-fit items-center gap-1.5 self-center rounded-full px-3 py-1 text-[13px] font-bold ${pill.className}`}>
            {pill.icon}
            {pill.label}
         </span>
         <ul className="flex flex-col gap-3">
            <ReviewRow hint={meetingLabel ?? undefined} title="Call booked" tone="done" />
            {state === 'in_call' ? (
               <ReviewRow hint={withEmma ? 'With Emma · Zoom' : 'Moodeng team · Zoom'} title="Video call" tone="live">
                  {joinUrl ? (
                     <a
                        className="mt-2 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full text-[16px] font-semibold text-white shadow-[0_6px_16px_rgba(107,85,247,0.35)] active:scale-[0.98]"
                        href={joinUrl}
                        rel="noreferrer"
                        style={{ backgroundImage: 'linear-gradient(85deg, #9584ff 0%, #6b55f7 98%)' }}
                        target="_blank"
                     >
                        <Video aria-hidden="true" className="size-4" strokeWidth={2.2} />
                        Join the meeting
                     </a>
                  ) : null}
               </ReviewRow>
            ) : (
               <ReviewRow hint="Done" title="Video call" tone="done" />
            )}
            <ReviewRow
               hint={state === 'in_call' ? 'Right after the call' : 'Usually within a day'}
               title="Team approval"
               tone={state === 'in_call' ? 'locked' : 'waiting'}
            />
            <ReviewRow hint="Opens when you’re approved" title={applyTitle} tone="locked" />
         </ul>
      </div>
   );
}

// Back on Book call after a no-show (users.video_call_outcome = 'no_show'): say what happened and
// that one more miss ends it (2 missed calls = auto-reject, callStrikes.ts).
function MissedCallCard() {
   return (
      <div className="flex w-full items-start gap-2.5 rounded-[14px] border-2 border-[#f5b83d] bg-[#fff8e6] px-3 py-3 text-left">
         <CalendarX aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-[#c27c00]" strokeWidth={2.2} />
         <span className="flex flex-col gap-0.5">
            <b className="text-[14px] leading-[19px] text-[#7a4b00]">You missed your last call</b>
            <span className="text-[13px] leading-[18px] text-[#7a4b00]">That&apos;s okay. Pick a new time below. Miss 2 calls and you can&apos;t book again.</span>
         </span>
      </div>
   );
}
