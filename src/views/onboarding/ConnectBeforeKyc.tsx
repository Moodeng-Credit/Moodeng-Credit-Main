import { useCallback, useEffect, useState } from 'react';

import { useDispatch, useSelector } from 'react-redux';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';

import { useCallComesFirst } from '@/hooks/useCallComesFirst';
import { useCallLesson } from '@/hooks/useCallLesson';
import { JOURNEY_V2_PATH, needsJourneyV2, needsPrescreen, PRESCREEN_PATH, usePreKycGate } from '@/hooks/usePreKycGate';
import { useVideoQuestions } from '@/hooks/useVideoQuestions';
import { useWalletMadeAtSend } from '@/hooks/useWalletMadeAtSend';

import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { callLessonDue } from '@/lib/callLesson';
import { useFirstLoanDeal } from '@/lib/firstLoanDeal';
import { previewLoanDeal, signupLoanDeal, useLoanAnswerSoon } from '@/lib/firstLoanLine';
import { ID_PATHS } from '@/lib/idTrack';
import { areSmsCodesOn, isTikTokAccountEmail } from '@/lib/phoneAuth';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { hasWalletAddressOnAccount } from '@/lib/walletProvider';
import type { WalletSetupPhase } from '@/lib/web3/openfort';
import { fetchUser } from '@/store/slices/authSlice';
import type { AppDispatch, RootState } from '@/store/store';
import type { User } from '@/types/authTypes';
import { ApprovedNextSteps, CONNECT_HIPPOS, StepCelebration, StepTrail } from '@/views/dashboard/components/connectKit';
import ConnectStep, { type ConnectPage, LoanAccessPendingCard, LoanAccessRejectedCard } from '@/views/dashboard/components/ConnectStep';
import VideoAnswersStep from '@/views/dashboard/components/VideoAnswersStep';
import { useIdTrackStatus } from '@/views/indonesia/idFlow';
import CallLessonStep from '@/views/onboarding/CallLessonStep';
import ConnectLoading from '@/views/onboarding/ConnectLoading';
import GrowingWalletHippo from '@/views/onboarding/GrowingWalletHippo';
import OnboardingBio from '@/views/onboarding/OnboardingBio';
import { OnboardingHeader } from '@/views/onboarding/OnboardingHeader';
import TikTokPhoneStep, { wasTikTokPhoneSkipped } from '@/views/onboarding/TikTokPhoneStep';

import type { ClosedKind } from '../../../supabase/functions/_shared/closedWords';

// /onboarding/connect — the pre-KYC gate (src/hooks/usePreKycGate.ts). After the wallet, a new
// borrower connects Messenger, fills in their bio (work, payday, income — shown to the team on the
// Telegram card), says what the loan is for and books the 15-min intro call; an admin
// taps ✅ Showed up after it, which approves them (loan_access_status = 'approved') and unlocks ID
// verification. Same ConnectStep + loan-access machinery as the gated loan flows, just before KYC.
//
// Anyone not gated (approved, verified, gate switched off) goes straight on to the loan form, where
// verifying their ID is the last step of sending the request. One exception: verified, but the team said
// yes to a call only (useCallComesFirst) books that call here first.

// While they wait on the team, JourneyNudge (mounted app-wide) watches for the approval, so this
// screen moves them on to the loan form without a reload.

const PREVIEW_USER = {
   id: '00000000-0000-0000-0000-000000000000',
   userRole: 'borrower',
   displayName: 'Preview',
   username: 'preview',
   loanAccessStatus: 'none',
   hasReferral: false,
   missedLastCall: false
} as unknown as User;

export default function ConnectBeforeKyc() {
   const navigate = useNavigate();
   const location = useLocation();
   const dispatch = useDispatch<AppDispatch>();
   const authUser = useSelector((state: RootState) => state.auth.user);
   // Dev-only /onboarding/connect-preview(?view=pending|in-call|review|rejected|about|celebrate|approved|wallet-grow): the screens without an account.
   const isPreview = import.meta.env.DEV && location.pathname.includes('preview');
   // ?view=missed: the "We missed you!" screens after a no-show.
   const user = isPreview
      ? new URLSearchParams(location.search).get('view') === 'missed'
         ? ({ ...PREVIEW_USER, missedLastCall: true } as User)
         : PREVIEW_USER
      : authUser;
   const gate = usePreKycGate();
   // ID already checked, but the team said yes to a call only: the gate lets them through, the call still comes first.
   const call = useCallComesFirst(isPreview ? null : user);
   const { isGated, isLoading } = isPreview
      ? { isGated: true, isLoading: false }
      : { isGated: gate.isGated || call.callFirst, isLoading: gate.isLoading || call.isLoading };
   const previewPendingView = isPreview ? new URLSearchParams(location.search).get('view') : null;
   const isPending = isPreview
      ? previewPendingView === 'pending' || previewPendingView === 'in-call' || previewPendingView === 'review'
      : user?.loanAccessStatus === 'pending';
   // Dev preview: ?view=in-call (call started 5 min ago) and ?view=review (call over, waiting on the team).
   const previewStartsAt =
      previewPendingView === 'in-call'
         ? new Date(Date.now() - 5 * 60000).toISOString()
         : previewPendingView === 'review'
           ? new Date(Date.now() - 2 * 3600000).toISOString()
           : // ?view=pending&in=300: the call is in 300 minutes.
             previewPendingView === 'pending' && new URLSearchParams(location.search).get('in')
             ? new Date(Date.now() + Number(new URLSearchParams(location.search).get('in')) * 60000).toISOString()
             : undefined;
   // Dev preview: ?view=rejected (for good; &closed=repaid|owing|applied|unknown) and ?view=rejected-for-now (with a retry day).
   const previewView = isPreview ? new URLSearchParams(location.search).get('view') : null;
   const isRejected = isPreview ? previewView === 'rejected' || previewView === 'rejected-for-now' : user?.loanAccessStatus === 'rejected';

   // The sub-step lives in the URL, so the phone's back button moves between steps.
   const [searchParams] = useSearchParams();
   // What a first loan usually is, under "Connect Facebook". Asked now, while the rest still loads, so the answer is
   // there when the screen opens. Only someone who never had a loan gets one; slow or failed = no amount.
   // Dev preview: a sample rate (?amount=0 hides it, ?amount=wait keeps the empty room, ?amount=norate has no pesos).
   const firstLoanAsked = !isPreview && Boolean(authUser?.id) && !isPending && !isRejected && !authUser?.missedLastCall;
   const firstLoan = useFirstLoanDeal(firstLoanAsked);
   const firstLoanAnswer = isPreview ? previewLoanDeal(searchParams.get('amount')) : firstLoan.deal;
   // A moment for that answer before the screen is first drawn: a quick "no" then draws the usual full screen, with
   // no empty room left for an amount that is not coming.
   const firstLoanSoon = useLoanAnswerSoon(isPreview || firstLoanAsked, firstLoanAnswer);
   const stepParam = searchParams.get('step');
   const prescreenAhead = !isPreview && needsPrescreen(gate.prescreen);
   // Passed the pre-screening and Facebook is connected: everything before the call is on file
   // (Messenger, about you from the bio, the loan's purpose from the pre-screening), so the
   // booking link opens straight on the calendar (2026-11-23: a pre-screened borrower got stuck
   // in the steps before it and never booked).
   const goalOnFile = !isPreview && (Boolean(gate.prescreen?.done) || call.callFirst);
   const straightToCall = goalOnFile && Boolean(user?.hasVerifiedContact) && !!user?.incomeType;
   const page: ConnectPage =
      stepParam === 'about' || stepParam === 'intro' || stepParam === 'call' ? stepParam : straightToCall ? 'call' : 'contact';
   const setPage = useCallback(
      (next: ConnectPage) => {
         // Pre-screening path: right after Facebook comes the pre-screening, not "about you".
         if (next !== 'contact' && prescreenAhead) return navigate(PRESCREEN_PATH);
         navigate(next === 'contact' ? '?' : `?step=${next}`);
      },
      [navigate, prescreenAhead]
   );

   // TikTok sign-ups (no email or phone from TikTok) add a phone for texts before Messenger: TikTokPhoneStep.
   const isTikTok = isPreview ? new URLSearchParams(location.search).get('view') === 'tiktok-phone' : isTikTokAccountEmail(user?.email);
   const [phoneState, setPhoneState] = useState<'checking' | 'needed' | 'done'>('checking');
   useEffect(() => {
      if (!isTikTok || !user) return;
      if (isPreview) return setPhoneState('needed');
      // No text codes (phoneAuth.ts, SMS_CODES_ON): that step could only fail, so it is left out.
      if (!areSmsCodesOn() || wasTikTokPhoneSkipped(user.id)) return setPhoneState('done');
      let cancelled = false;
      void getSupabaseBrowserClient()
         .auth.getUser()
         .then(({ data }) => {
            if (!cancelled) setPhoneState(data.user?.phone ? 'done' : 'needed');
         });
      return () => {
         cancelled = true;
      };
   }, [isTikTok, isPreview, user]);

   // Indonesia track: its own, longer onboarding (/id/onboarding) replaces this one.
   const idTrack = useIdTrackStatus();
   const walletAtSend = useWalletMadeAtSend();

   // "3 things to know before your call" (switch call_lesson): once per person, right before the booking.
   // Off (or the switch RPC failing) = this screen exactly as before.
   const lesson = useCallLesson(isPreview ? null : user?.id);
   const [lessonClosed, setLessonClosed] = useState(false);
   // A slow answer never holds the calendar back: after 1.5s it opens as today, and the lesson waits for another visit.
   useEffect(() => {
      if (!lesson.isLoading) return;
      const timer = window.setTimeout(() => setLessonClosed(true), 1500);
      return () => window.clearTimeout(timer);
   }, [lesson.isLoading]);

   // Surprise video questions (switch video_questions): passed the pre-screening, so their papers are read; three short
   // answers on camera before they book. Off, done, or the check failing = this screen exactly as before.
   const locale = useOptionalLocalization()?.locale;
   const videoQuestions = useVideoQuestions(goalOnFile ? user?.id : null);
   const [videosClosed, setVideosClosed] = useState(false);
   useEffect(() => {
      if (!videoQuestions.isLoading) return;
      const timer = window.setTimeout(() => setVideosClosed(true), 5000);
      return () => window.clearTimeout(timer);
   }, [videoQuestions.isLoading]);

   if (!user) return <ConnectLoading />;
   if (!isPreview && idTrack.isLoading) return <ConnectLoading />;
   if (!isPreview && idTrack.isIndo) return <Navigate replace to={ID_PATHS.onboarding} />;
   if (!user.userRole) return <Navigate replace to="/onboarding/role" />;
   if (isLoading) return <ConnectLoading />;
   // Through onboarding (the team approved them, or the gate is off): straight to the loan form —
   // the ID check is the last step of sending their first request.
   if (!isGated) return <Navigate replace state={{ openLoanRequest: true }} to="/request-board" />;
   // Journey v2: proof of income + the 3 videos (and the AI check) come before onboarding.
   if (!isPreview && needsJourneyV2(gate.v2) && !isPending) return <Navigate replace to={JOURNEY_V2_PATH} />;
   // Pre-screening path (affiliate link): Facebook first (the contact page below), then the pre-screening,
   // then the team's ✅. After the ✅, the wallet comes before the rest (about you, goal, call), unless it is made for
   // them when they send their request (switch wallet_last).
   if (!isPreview && !isPending && !isRejected) {
      if (needsPrescreen(gate.prescreen) && user.hasVerifiedContact) return <Navigate replace to={PRESCREEN_PATH} />;
      if (gate.prescreen?.on_path && gate.prescreen.done && !hasWalletAddressOnAccount(user) && !walletAtSend.later) {
         if (walletAtSend.isLoading) return <ConnectLoading />;
         return <Navigate replace state={{ returnTo: 'connect' }} to="/onboarding/wallet" />;
      }
   }
   if (isTikTok && phoneState === 'checking') return <ConnectLoading />;
   if (page === 'contact' && !isPending && !isRejected && !call.callFirst && !firstLoanSoon) return <ConnectLoading />;

   const atBooking = page === 'call' && !isPending && !isRejected && !isPreview;
   if (atBooking && videoQuestions.isLoading && !videosClosed) return <ConnectLoading />;
   if (atBooking && videoQuestions.due && !videosClosed) {
      return (
         <div className="connect-ui mx-auto flex w-full max-w-[440px] flex-col bg-white dark:bg-[#100d17]">
            <VideoAnswersStep
               context="new"
               language={locale === 'fil' ? 'fil' : 'en'}
               onDone={(answered) => {
                  if (answered) videoQuestions.markDone();
                  setVideosClosed(true);
               }}
            />
         </div>
      );
   }
   if (atBooking && lesson.isLoading && !lessonClosed) return null;
   if (atBooking && !lessonClosed && callLessonDue(lesson.state, user.id)) {
      // Before the calendar (not after): booking is the screen's natural end, and the lesson ends on "your call
      // booking opens here". Skip is one tap and lands on the calendar (2026-11-23: steps before it cost a booking).
      return (
         <div className="connect-ui mx-auto flex w-full max-w-[440px] flex-col bg-white dark:bg-[#100d17]">
            <CallLessonStep
               grows={lesson.state?.on === true ? lesson.state.grows : true}
               onDone={() => setLessonClosed(true)}
               onSkip={() => setLessonClosed(true)}
               userId={user.id}
               where="registration"
            />
         </div>
      );
   }

   // Book call: one screen tall, so the time picker scrolls inside and its button stays pinned at the
   // bottom (VideoCallStep). A page that grew pushed "I'll be ready" below the fold (2026-11-23).
   const fitScreen = page === 'call' && !isPending && !isRejected;

   return (
      <div
         className={`connect-ui mx-auto flex w-full max-w-[440px] flex-col bg-white dark:bg-[#100d17] ${fitScreen ? 'h-[100dvh]' : 'min-h-screen'}`}
      >
         <OnboardingHeader
            hideBack
            soundToggle
            tooltip="Questions? Message Moodeng Credit on Facebook or email support@moodeng.app — we usually reply within a day."
         />
         {isTikTok && phoneState === 'needed' && !isPending && page === 'contact' ? (
            <TikTokPhoneStep onDone={() => setPhoneState('done')} preview={isPreview} userId={user.id} />
         ) : isPreview && new URLSearchParams(location.search).get('view') === 'wallet-grow' ? (
            <WalletGrowPreview />
         ) : isPreview && new URLSearchParams(location.search).get('view') === 'approved' ? (
            // The request board's full-screen "You're approved!" with the steps left (RequestBoard).
            <StepCelebration
               continueLabel="Apply now"
               image={CONNECT_HIPPOS.approved}
               onDone={() => undefined}
               subtitle="You can apply for your loan now."
               title="You’re approved! 🎉"
            >
               <ApprovedNextSteps />
            </StepCelebration>
         ) : isPreview && new URLSearchParams(location.search).get('view') === 'celebrate' ? (
            <StepCelebration
               image={CONNECT_HIPPOS.approved}
               onDone={() => undefined}
               stats={[
                  { label: 'Done', value: 'Facebook ✓', tone: 'green' },
                  { label: 'Next up', value: 'About you', tone: 'purple' },
                  { label: 'Steps left', value: 3, tone: 'amber' }
               ]}
               subtitle="Nice job — now we can message you about your loan."
               title="Facebook connected!"
               trail={<StepTrail current={1} steps={['Messenger', 'About you', 'Your goal', 'Book call']} />}
            />
         ) : isPreview && new URLSearchParams(location.search).get('view') === 'about' ? (
            <OnboardingBio onBack={() => undefined} onDone={() => undefined} user={user} />
         ) : isRejected ? (
            <LoanAccessRejectedCard
               onClose={() => navigate('/request-board')}
               previewKind={isPreview ? ((searchParams.get('closed') as ClosedKind | null) ?? 'applied') : undefined}
               retryAt={previewView === 'rejected-for-now' ? new Date(Date.now() + 30 * 86400000).toISOString() : user.loanAccessRetryAt}
            />
         ) : isPending ? (
            <LoanAccessPendingCard
               closeLabel="Look around meanwhile"
               context="kyc"
               mode="call"
               onClose={() => navigate('/request-board')}
               previewStartsAt={previewStartsAt}
               userId={user.id}
               withEmma={Boolean(user.hasReferral)}
            />
         ) : (
            <ConnectStep
               context="kyc"
               displayName={user.displayName ?? user.username ?? ''}
               missedCall={Boolean(user.missedLastCall)}
               mode="call"
               needsAbout={!user.incomeType}
               goalOnFile={goalOnFile}
               onPageChange={setPage}
               page={page}
               onBack={() => navigate('/request-board')}
               renderAbout={({ onBack, onDone }) => <OnboardingBio onBack={onBack} onDone={onDone} user={user} />}
               onSubmitted={async () => {
                  await dispatch(fetchUser());
               }}
               userId={user.id}
               withEmma={Boolean(user.hasReferral)}
               firstLoan={{
                  answer: signupLoanDeal(
                     { context: 'kyc', missedCall: Boolean(user.missedLastCall), callFirst: call.callFirst },
                     firstLoanAnswer
                  )
               }}
               quiet={isPreview}
            />
         )}
      </div>
   );
}

// Dev preview: the Instant Wallet hippo growing through the setup phases on a loop.
const PREVIEW_PHASES: (WalletSetupPhase | null)[] = [null, 'securing', 'creating', 'saving', 'done', 'done', 'done'];
function WalletGrowPreview() {
   const [index, setIndex] = useState(0);
   useEffect(() => {
      const timer = window.setInterval(() => setIndex((i) => (i + 1) % PREVIEW_PHASES.length), 1200);
      return () => window.clearInterval(timer);
   }, []);
   return (
      <div className="flex flex-1 flex-col items-center justify-center px-md-4 text-center">
         <GrowingWalletHippo phase={PREVIEW_PHASES[index]} />
         <p className="text-md-b2 text-md-neutral-700">phase: {PREVIEW_PHASES[index] ?? 'idle'}</p>
      </div>
   );
}
