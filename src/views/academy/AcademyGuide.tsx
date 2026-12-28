import { type CSSProperties, type JSX, type MouseEvent, useEffect, useMemo, useState } from 'react';

import { Link } from 'react-router-dom';

import { usePageSeo } from '@/hooks/usePageSeo';

import type { LocaleCode } from '@/i18n';
import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { currentSentences } from '@/i18n/sentences';
import { ACADEMY_QUIZ_POINTS_PER_CORRECT_ANSWER, computeAcademyQuizPoints } from '@/shared/points';
import '@/views/academy/AcademyGuide.css';

type AcademyStep = {
   eyebrow: string;
   title: string;
   body: string;
   action: string;
   screen: 'signup' | 'call' | 'verify' | 'wallet' | 'request' | 'board' | 'repay' | 'grow';
   id: string;
};

type QuizRole = 'borrower' | 'lender';
type QuizStatus = 'start' | 'playing' | 'score';

type QuizQuestion = {
   id: string;
   question: string;
   options: string[];
   answer: string;
};

type MechaMessage = {
   title: string;
   body: string;
};

const quizSecondsPerQuestion = 12;
const quizPassingScore = 4;
const baseWalletOnboardingPath = '/onboarding/wallet?returnTo=academy';
const verifyGuidePath = '/academy/money/verify';
const firstLoanGuidePath = '/learn/how-to-request-your-first-loan';

const steps: AcademyStep[] = [
   {
      id: 'signup',
      eyebrow: 'Step 1',
      title: 'Create your account',
      body: 'Sign up with Facebook or your mobile number. It takes about 1 minute, and there is no password to remember.',
      action: 'Create account',
      screen: 'signup'
   },
   {
      id: 'call',
      eyebrow: 'Step 2',
      title: 'Send your papers and join a call',
      body: 'Watch 3 short videos and tell us about your work. Moodeng also asks for proof of income. Then join a 15-minute video call with a real person. Not everyone is approved.',
      action: 'See what you need',
      screen: 'call'
   },
   {
      id: 'verify',
      eyebrow: 'Step 3',
      title: 'Verify your ID',
      body: 'Take a photo of your ID and a quick selfie in the app. You do it one time, before your first request goes out. It shows moo-lenders that a real person is asking.',
      action: 'How it works',
      screen: 'verify'
   },
   {
      id: 'wallet',
      eyebrow: 'Step 4',
      title: 'Add your wallet',
      body: 'Set up your Instant Wallet from your Moodeng login (or connect a Base Account if you prefer), so moo-lenders can fund loans directly there and Moodeng can track repayment history.',
      action: 'Set up wallet',
      screen: 'wallet'
   },
   {
      id: 'request',
      eyebrow: 'Step 5',
      title: 'Submit a loan request',
      body: 'Choose how much to borrow, the date you will pay back (any day, 7 to 31 days away) and your reason. You see what you pay back before you send anything.',
      action: 'Request',
      screen: 'request'
   },
   {
      id: 'board',
      eyebrow: 'Step 6',
      title: 'Get matched on the request board',
      body: 'Your request appears on the board where moo-lenders can review the terms and decide whether to fund it.',
      action: 'Browse',
      screen: 'board'
   },
   {
      id: 'repay',
      eyebrow: 'Step 7',
      title: 'Repay clearly',
      body: 'Buy USDC with your pesos, send it to your own Moodeng wallet, then pay on the Repay screen. You are finished only when your loan shows as paid.',
      action: 'Repay',
      screen: 'repay'
   },
   {
      id: 'grow',
      eyebrow: 'Step 8',
      title: 'Build your credit record',
      body: 'Every loan you pay back builds your credit record. Repay on time and your limit will probably go up.',
      action: 'Grow',
      screen: 'grow'
   }
];

const pathLinks = [
   { label: 'Sign up', stepId: 'signup' },
   { label: 'Your call', stepId: 'call' },
   { label: 'Verify', stepId: 'verify' },
   { label: 'Wallet', stepId: 'wallet' },
   { label: 'Request', stepId: 'request' },
   { label: 'Repay', stepId: 'repay' },
   { label: 'Your record', stepId: 'grow' },
   { label: 'Quiz', stepId: 'quiz' },
   { label: 'More lessons', stepId: 'lessons' }
];

const quizQuestions: QuizQuestion[] = [
   {
      id: 'verify',
      question: 'Why do borrowers verify their ID?',
      options: ['To show that a real person is asking', 'To skip repayment', 'To hide from moo-lenders'],
      answer: 'To show that a real person is asking'
   },
   {
      id: 'wallet',
      question: 'Why do borrowers set up a wallet (Instant Wallet or Base Account)?',
      options: ['To receive their loan in USDC', 'To hide repayment history', 'To skip the ID check'],
      answer: 'To receive their loan in USDC'
   },
   {
      id: 'pay-back',
      question: 'You borrow $15. How much do you pay back on your date?',
      options: ['$15.50', '$16.50', '$30'],
      answer: '$16.50'
   },
   {
      id: 'sent-is-not-paid',
      question: 'You sent USDC to your Moodeng wallet. Is your loan paid?',
      options: ['Yes, always', 'Not yet. I finish on the Repay screen', 'Yes, after one day'],
      answer: 'Not yet. I finish on the Repay screen'
   },
   {
      id: 'repay',
      question: 'What helps a borrower build a stronger record?',
      options: ['Repaying clearly and on time', 'Changing names often', 'Ignoring the request board'],
      answer: 'Repaying clearly and on time'
   }
];

const repayMessage: MechaMessage = {
   title: 'Strong repayment move.',
   body: 'Paying on time builds your credit record. Paying late is serious. It stays on your record and can cost you your next loan. If you see a problem coming, message Moodeng before your date.'
};

const recordMessage: MechaMessage = {
   title: 'This is how you grow.',
   body: 'Your record shows how many loans you repaid, how many on time and how many late. It is Moodeng’s own record, not a credit score. After your first repayment and your ID check, you can share it with a link.'
};

type Lesson = { slug: string; title: string; line: string };

/**
 * Articles from src/content/guides, by hand: importing src/content/registry would load the text of every article with
 * this page. A slug here must be a file there. The rest are one tap away on /learn.
 */
const lessonGroups: { heading: string; lessons: Lesson[] }[] = [
   {
      heading: 'Money basics',
      lessons: [
         {
            slug: 'budget-sweldo-15th-30th',
            title: 'Budget your sweldo on the 15th and 30th',
            line: 'Two paydays, two lists of bills, and one daily amount for food and fare.'
         },
         {
            slug: 'emergency-fund-small-income',
            title: 'Start an emergency fund with ₱50',
            line: 'How much to save on a small income, and where to keep it.'
         },
         {
            slug: 'which-debt-to-pay-first',
            title: 'Maraming utang? Which debt to pay first',
            line: 'Put your debts in one list, pick an order, and stop tapal.'
         }
      ]
   },
   {
      heading: 'Your credit record',
      lessons: [
         {
            slug: 'credit-score-philippines-explained',
            title: 'Credit scores in the Philippines, explained',
            line: 'Who makes each score, and what yours means.'
         },
         {
            slug: 'how-to-get-cic-credit-report',
            title: 'How to get your CIC credit report',
            line: 'The official ways to get it, what each one costs, and the steps.'
         },
         {
            slug: 'proof-of-income-without-payslip',
            title: 'Proof of income without a payslip',
            line: 'What freelancers and VAs can show.'
         }
      ]
   },
   {
      heading: 'Staying safe',
      lessons: [
         {
            slug: 'ola-harassment-what-to-do-where-to-report',
            title: 'OLA harassment: what to do now',
            line: 'What proof to keep, and which office to report to.'
         },
         {
            slug: 'loan-processing-fee-scam',
            title: 'Asked to pay a fee before your loan?',
            line: 'How the trick works, and what to do if you already paid.'
         },
         {
            slug: 'how-to-check-it-is-really-moodeng-credit',
            title: 'Is it really Moodeng Credit?',
            line: 'How to check a message that uses our name.'
         }
      ]
   }
];

const ProgressDots = ({ active }: { active: number }): JSX.Element => {
   return (
      <div className="academy-screen__dots" aria-hidden="true">
         {[0, 1, 2].map((dot) => (
            <span key={dot} className={dot === active ? 'is-active' : undefined} />
         ))}
      </div>
   );
};

const SignupScreen = (): JSX.Element => (
   <div className="academy-screen academy-screen--signup">
      <ProgressDots active={0} />
      <div className="academy-auth-card">
         <div className="academy-screen__brand">
            <img src="/brand/moodeng-logo.webp" width={216} height={190} alt="" />
            <span>Moodeng Credit</span>
         </div>
         <h3>Create your Moodeng Account</h3>
         <p>Use Facebook, your mobile number or your email.</p>
         <div className="academy-field">Continue with Facebook</div>
         <div className="academy-field">Mobile number</div>
         <Link className="academy-primary academy-primary--dark" to="/sign-up">
            Create An Account
         </Link>
      </div>
   </div>
);

const WalletScreen = (): JSX.Element => (
   <div className="academy-screen academy-screen--wallet">
      <ProgressDots active={2} />
      <div className="academy-wallet-card">
         <div className="academy-wallet-card__icon">
            <img src="/icons/base-account.svg" alt="" />
         </div>
         <h3>Set Up Your Instant Wallet</h3>
         <p>
            Your Instant Wallet is created from your Moodeng login — no app and no seed phrase. Prefer a Base Account? You can connect one
            instead. Moodeng keeps the flow inside the app.
         </p>
         <div className="academy-wallet-network">
            <span>Network</span>
            <strong>Base</strong>
         </div>
         <div className="academy-wallet-actions">
            <Link className="academy-primary academy-primary--dark" to={baseWalletOnboardingPath}>
               Set Up Your Wallet
            </Link>
         </div>
         <small>Moodeng covers the network cost when you send from your Instant Wallet.</small>
      </div>
   </div>
);

const VerifyScreen = (): JSX.Element => (
   <div className="academy-screen academy-screen--verify">
      <ProgressDots active={1} />
      <div className="academy-modal-card">
         <div className="academy-id-lockup">
            <img src="/icons/clay/id-checked.webp" width={160} height={160} alt="" />
         </div>
         <h3>Verify with your ID</h3>
         <p>A photo of your ID and a quick selfie.</p>
         <Link className="academy-primary academy-primary--dark" to={verifyGuidePath}>
            Continue with my ID
         </Link>
      </div>
   </div>
);

const PapersAndCallScreen = (): JSX.Element => (
   <div className="academy-screen academy-screen--choose">
      <div className="academy-choice-header">
         <span>Video call</span>
         <strong>15 minutes</strong>
      </div>
      <div className="academy-choice-grid">
         <div className="academy-choice-card academy-choice-card--trust">
            <div className="academy-choice-card__amount">Your papers</div>
            <h3>Proof of income</h3>
            <p>Have two things ready: a paper that says what you earn, and the account your pay goes into.</p>
            <ul>
               <li>Your payslip or earnings screen</li>
               <li>30 days of your GCash, Maya or bank history</li>
            </ul>
         </div>
         <div className="academy-choice-card academy-choice-card--credit">
            <div className="academy-choice-card__amount">Your call</div>
            <h3>Talk to a real person</h3>
            <p>You pick the time. You need a phone with a camera.</p>
            <ul>
               <li>Have your ID ready</li>
               <li>It takes about 15 minutes</li>
            </ul>
         </div>
      </div>
   </div>
);

// The page translation only changes page text, so the days shown inside the practice form are worded here.
const DAYS: Record<LocaleCode, (days: number) => string> = {
   en: (days) => `${days} days`,
   fil: (days) => `${days} araw`,
   id: (days) => `${days} hari`,
   th: (days) => `${days} วัน`,
   vi: (days) => `${days} ngày`
};
// A loan runs 7 to 31 days.
const PRACTICE_DAYS = [7, 14, 21, 31];
// In English in every language: the real form only takes a reason written in English, 40 letters or more.
const EXAMPLE_REASON = 'Groceries for my family until payday on the 30th.';

const RequestScreen = ({ onMechaAction }: { onMechaAction: (message: MechaMessage) => void }): JSX.Element => {
   const inDays = DAYS[useOptionalLocalization()?.locale ?? 'en'];
   const [days, setDays] = useState(14);
   const [reason, setReason] = useState(EXAMPLE_REASON);

   return (
      <div className="academy-screen academy-screen--request">
         <div className="academy-request-modal">
            <div className="academy-request-header">Ask for a loan</div>
            <div className="academy-request-body">
               <div className="academy-limit">Your available credit limit: $15</div>
               <label className="academy-input-label">
                  <span>Borrow amount</span>
                  <input readOnly value="$15" aria-label="Borrow amount" />
               </label>
               <label className="academy-input-label">
                  <span>Repayment timeline</span>
                  <input readOnly value={inDays(days)} aria-label="Repayment timeline" />
               </label>
               <div className="academy-chips">
                  {PRACTICE_DAYS.map((value) => (
                     <button className={days === value ? 'is-active' : undefined} key={value} type="button" onClick={() => setDays(value)}>
                        {inDays(value)}
                     </button>
                  ))}
               </div>
               <label className="academy-input-label">
                  <span>Payback amount (filled in for you)</span>
                  <input readOnly value="$16.50" aria-label="Payback amount" />
               </label>
               <label className="academy-input-label">
                  <span>Reason (write it in English)</span>
                  <textarea value={reason} onChange={(event) => setReason(event.target.value)} aria-label="Reason" rows={2} />
               </label>
               <button
                  className="academy-primary"
                  type="button"
                  onClick={() =>
                     onMechaAction({
                        title: 'Nice practice request.',
                        body: 'This was only practice, so nothing was sent. In the app, your papers and your call come first. You also verify your ID one time before your real request goes out.'
                     })
                  }
               >
                  Submit Request
               </button>
            </div>
         </div>
      </div>
   );
};

const BoardScreen = (): JSX.Element => (
   <div className="academy-screen academy-screen--board">
      <div className="academy-board-top">
         <span>Verified</span>
         <strong>Microloan Request Board</strong>
      </div>
      <div className="academy-request-row">
         <img src="/hippos/welcome.webp" width={330} height={288} alt="" />
         <div>
            <strong>Moodeng Cute</strong>
            <span>Needs $15 • 14 days</span>
         </div>
         <b>$16.50</b>
      </div>
      <div className="academy-request-row">
         <img src="/hippos/thinking.png" alt="" />
         <div>
            <strong>Moodeng's Sister</strong>
            <span>Needs $15 • 21 days</span>
         </div>
         <b>$16.50</b>
      </div>
      <div className="academy-filter-row">
         <span>Verified</span>
         <span>Short term</span>
         <span>USDC</span>
      </div>
   </div>
);

const RepayScreen = ({ onMechaAction }: { onMechaAction: (message: MechaMessage) => void }): JSX.Element => (
   <div className="academy-screen academy-screen--repay">
      <h3>Loan Repayment</h3>
      <div className="academy-repay-total">$16.50</div>
      <p>$10 repaid / $16.50 total</p>
      <div className="academy-progress">
         <span style={{ width: '61%' }} />
      </div>
      <div className="academy-field">Repayment amount</div>
      <button className="academy-primary" type="button" onClick={() => onMechaAction(repayMessage)}>
         Repay Now
      </button>
   </div>
);

const GrowScreen = ({ onMechaAction }: { onMechaAction: (message: MechaMessage) => void }): JSX.Element => (
   <div className="academy-screen academy-screen--grow">
      <h3>Your credit record</h3>
      <div className="academy-insight-row">
         <span>Loans repaid</span>
         <strong>2</strong>
      </div>
      <div className="academy-insight-row">
         <span>Late</span>
         <strong>0</strong>
      </div>
      <div className="academy-level">
         <span>On time</span>
         <b>2</b>
      </div>
      <button className="academy-primary academy-grow-action" type="button" onClick={() => onMechaAction(recordMessage)}>
         See how your record works
      </button>
   </div>
);

const StepScreen = ({
   screen,
   onMechaAction
}: {
   screen: AcademyStep['screen'];
   onMechaAction: (message: MechaMessage) => void;
}): JSX.Element => {
   switch (screen) {
      case 'signup':
         return <SignupScreen />;
      case 'wallet':
         return <WalletScreen />;
      case 'verify':
         return <VerifyScreen />;
      case 'call':
         return <PapersAndCallScreen />;
      case 'request':
         return <RequestScreen onMechaAction={onMechaAction} />;
      case 'board':
         return <BoardScreen />;
      case 'repay':
         return <RepayScreen onMechaAction={onMechaAction} />;
      case 'grow':
         return <GrowScreen onMechaAction={onMechaAction} />;
      default:
         return <SignupScreen />;
   }
};

export default function AcademyGuide(): JSX.Element {
   const [readingProgress, setReadingProgress] = useState(0);
   const [quizRole, setQuizRole] = useState<QuizRole>('borrower');
   const [quizAnswers, setQuizAnswers] = useState<Record<string, string>>({});
   const [quizIndex, setQuizIndex] = useState(0);
   const [quizStatus, setQuizStatus] = useState<QuizStatus>('start');
   const [quizSubmitted, setQuizSubmitted] = useState(false);
   const [quizTimer, setQuizTimer] = useState(quizSecondsPerQuestion);
   const [lockedMessage, setLockedMessage] = useState('');
   const [mechaMessage, setMechaMessage] = useState<MechaMessage | null>(null);

   usePageSeo({
      title: 'Moodeng Academy | Moodeng Credit',
      description:
         'How to use Moodeng Credit, step by step: sign up, send your papers, verify your ID, ask for a loan, pay back, and build your credit record.',
      canonicalPath: '/academy'
   });

   const quizScore = useMemo(() => {
      return quizQuestions.reduce((score, question) => {
         return quizAnswers[question.id] === question.answer ? score + 1 : score;
      }, 0);
   }, [quizAnswers]);

   const quizPoints = computeAcademyQuizPoints(quizScore);
   const activeQuestion = quizQuestions[quizIndex];
   const activeAnswer = activeQuestion ? quizAnswers[activeQuestion.id] : '';
   const quizPassed = quizStatus === 'score' && quizScore >= quizPassingScore;
   const quizReward = 'your Academy score';

   const resetQuiz = () => {
      setQuizAnswers({});
      setQuizIndex(0);
      setQuizSubmitted(false);
      setQuizTimer(quizSecondsPerQuestion);
      setQuizStatus('playing');
   };

   const hasQuizProgress = quizStatus !== 'start' || Object.keys(quizAnswers).length > 0 || quizIndex > 0 || quizSubmitted;

   const handleQuizRoleChange = (nextRole: QuizRole) => {
      if (nextRole === quizRole) {
         return;
      }

      if (!hasQuizProgress) {
         setQuizRole(nextRole);
         return;
      }

      const shouldRestart = window.confirm(currentSentences().quizRestartConfirm);

      if (!shouldRestart) {
         return;
      }

      setQuizRole(nextRole);
      resetQuiz();
   };

   const handleQuizPrimary = () => {
      if (!activeQuestion) {
         return;
      }

      if (!quizSubmitted) {
         if (!activeAnswer) {
            return;
         }

         setQuizSubmitted(true);
         return;
      }

      if (quizIndex === quizQuestions.length - 1) {
         setQuizStatus('score');
         return;
      }

      setQuizIndex((currentIndex) => Math.min(currentIndex + 1, quizQuestions.length - 1));
      setQuizSubmitted(false);
      setQuizTimer(quizSecondsPerQuestion);
   };

   useEffect(() => {
      const updateReadingProgress = () => {
         const guide = document.getElementById('academy-steps');

         if (!guide) {
            setReadingProgress(0);
            return;
         }

         const start = guide.offsetTop - window.innerHeight * 0.35;
         const end = guide.offsetTop + guide.offsetHeight - window.innerHeight * 0.7;
         const distance = Math.max(end - start, 1);
         const progress = ((window.scrollY - start) / distance) * 100;

         setReadingProgress(Math.min(100, Math.max(0, Math.round(progress))));
      };

      updateReadingProgress();
      window.addEventListener('scroll', updateReadingProgress, { passive: true });
      window.addEventListener('resize', updateReadingProgress);

      return () => {
         window.removeEventListener('scroll', updateReadingProgress);
         window.removeEventListener('resize', updateReadingProgress);
      };
   }, []);

   useEffect(() => {
      if (quizStatus !== 'playing' || quizSubmitted) {
         return undefined;
      }

      if (quizTimer <= 0) {
         setQuizSubmitted(true);
         return undefined;
      }

      const timer = window.setTimeout(() => {
         setQuizTimer((currentTimer) => Math.max(0, currentTimer - 1));
      }, 1000);

      return () => window.clearTimeout(timer);
   }, [quizStatus, quizSubmitted, quizTimer]);

   const progressStyle = useMemo(() => ({ '--academy-reading-progress': `${readingProgress}%` }) as CSSProperties, [readingProgress]);

   const handlePathClick = (event: MouseEvent<HTMLAnchorElement>, stepId: string) => {
      const step = document.getElementById(`academy-step-${stepId}`);

      if (!step) {
         return;
      }

      event.preventDefault();
      const targetTop = step.getBoundingClientRect().top + window.scrollY - 116;
      window.history.pushState(null, '', `#academy-step-${stepId}`);
      window.scrollTo({ top: targetTop, behavior: 'smooth' });
   };

   const showLockedMessage = (message: string) => {
      setLockedMessage(message);
   };

   const showMechaMessage = (message: MechaMessage) => {
      setMechaMessage(message);
   };

   const scrollToAcademyStep = (stepId: string) => {
      const step = document.getElementById(`academy-step-${stepId}`);

      if (!step) {
         return;
      }

      const targetTop = step.getBoundingClientRect().top + window.scrollY - 116;
      window.history.pushState(null, '', `#academy-step-${stepId}`);
      window.scrollTo({ top: targetTop, behavior: 'smooth' });
   };

   const renderStepAction = (step: AcademyStep) => {
      if (step.id === 'signup') {
         return (
            <Link className="academy-step__action" to="/sign-up">
               {step.action}
            </Link>
         );
      }

      if (step.id === 'call' || step.id === 'verify') {
         return (
            <Link className="academy-step__action" to={step.id === 'call' ? firstLoanGuidePath : verifyGuidePath}>
               {step.action}
            </Link>
         );
      }

      if (step.id === 'wallet') {
         return (
            <Link className="academy-step__action" to={baseWalletOnboardingPath}>
               {step.action}
            </Link>
         );
      }

      if (step.id === 'request') {
         return (
            <button className="academy-step__action" type="button" onClick={() => scrollToAcademyStep('request')}>
               {step.action}
            </button>
         );
      }

      if (step.id === 'board') {
         return (
            <button className="academy-step__action" type="button" onClick={() => scrollToAcademyStep('board')}>
               {step.action}
            </button>
         );
      }

      if (step.id === 'repay') {
         return (
            <button className="academy-step__action" type="button" onClick={() => showMechaMessage(repayMessage)}>
               {step.action}
            </button>
         );
      }

      if (step.id === 'grow') {
         return (
            <button className="academy-step__action" type="button" onClick={() => showMechaMessage(recordMessage)}>
               {step.action}
            </button>
         );
      }

      return <span>{step.action}</span>;
   };

   return (
      <main className="academy-guide">
         {lockedMessage ? (
            <div className="academy-toast" role="status" aria-live="polite">
               <span>{lockedMessage}</span>
               <button type="button" onClick={() => setLockedMessage('')} aria-label="Close message">
                  ×
               </button>
            </div>
         ) : null}
         {mechaMessage ? (
            <div className="academy-mecha-overlay" role="dialog" aria-modal="true" aria-labelledby="academy-mecha-title">
               <div className="academy-mecha-modal">
                  <img src="https://c.animaapp.com/wawSHnKX/img/screenshot-2024-09-19-at-15-51-16-removebg-preview-3.png" alt="" />
                  <div>
                     <p className="academy-mecha-modal__eyebrow">Mecha says</p>
                     <h3 id="academy-mecha-title">{mechaMessage.title}</h3>
                     <p>{mechaMessage.body}</p>
                  </div>
                  <button type="button" onClick={() => setMechaMessage(null)}>
                     Got it
                  </button>
               </div>
            </div>
         ) : null}
         <div className="academy-reading-progress" style={progressStyle} aria-label={`Guide progress ${readingProgress}%`}>
            <span>{readingProgress}%</span>
         </div>
         <section className="academy-hero">
            <div className="academy-hero__copy">
               <div className="academy-kicker">Moodeng Academy</div>
               <h1>How to use Moodeng Credit</h1>
               <p>
                  A simple walkthrough of the borrower flow. Start here if you want to know what to click, what moo-lenders see, and how
                  repaying builds your credit record.
               </p>
               <div className="academy-path" aria-label="Academy path">
                  {pathLinks.map((link) => (
                     <a href={`#academy-step-${link.stepId}`} key={link.stepId} onClick={(event) => handlePathClick(event, link.stepId)}>
                        {link.label}
                     </a>
                  ))}
               </div>
               <div className="academy-hero__actions">
                  <Link to="/request-board">See Request Board</Link>
                  {/* The Money guide had no inbound link from anywhere on the site, so
                      neither readers nor crawlers could reach it from the Academy. */}
                  <Link to="/academy/money">Money &amp; getting started</Link>
               </div>
            </div>
            <div className="academy-hero__visual" aria-hidden="true">
               <div className="academy-mecha-card">
                  <div className="academy-mecha-card__bubble">I am Mecha. I will walk you through Moodeng step by step.</div>
                  <img src="https://c.animaapp.com/wawSHnKX/img/screenshot-2024-09-19-at-15-51-16-removebg-preview-3.png" alt="" />
               </div>
            </div>
         </section>

         <section id="academy-steps" className="academy-steps" aria-label="Moodeng Credit steps">
            {steps.map((step) => (
               <article className="academy-step" id={`academy-step-${step.id}`} key={step.title}>
                  <div className="academy-step__copy">
                     <div className="academy-step__eyebrow">{step.eyebrow}</div>
                     <h2>{step.title}</h2>
                     <p>{step.body}</p>
                     {renderStepAction(step)}
                  </div>
                  <div className="academy-step__screen">
                     <StepScreen screen={step.screen} onMechaAction={showMechaMessage} />
                  </div>
               </article>
            ))}
            <article className="academy-quiz" id="academy-step-quiz">
               <div className="academy-quiz__intro">
                  <div className="academy-step__eyebrow">Final quiz</div>
                  <h2>Earn your Academy reward</h2>
                  <p>
                     Finish the quick check. Score {quizPassingScore} of {quizQuestions.length} or better to pass. This is a learning score
                     today, not a live IOU or Pandesal points balance.
                  </p>
                  <div className="academy-role-toggle" aria-label="Choose reward type">
                     <button
                        className={quizRole === 'borrower' ? 'is-active' : undefined}
                        type="button"
                        onClick={() => handleQuizRoleChange('borrower')}
                     >
                        Borrower
                     </button>
                     <button
                        className={quizRole === 'lender' ? 'is-active' : undefined}
                        type="button"
                        onClick={() => handleQuizRoleChange('lender')}
                     >
                        Moo-lender
                     </button>
                  </div>
                  <div className="academy-quiz__reward">
                     <span>{quizPoints} pts</span>
                     <strong>
                        {quizPassed
                           ? `Nice. You earned ${quizReward}.`
                           : quizStatus === 'score'
                             ? `Almost. Retake for ${quizReward}.`
                             : `Score ${quizPassingScore}+ to earn ${quizReward}. Each correct answer is ${ACADEMY_QUIZ_POINTS_PER_CORRECT_ANSWER} points.`}
                     </strong>
                  </div>
               </div>
               <div className="academy-quiz__questions">
                  {quizStatus === 'start' ? (
                     <div className="academy-quiz-start">
                        <span>Moodeng Academy Quiz</span>
                        <h3>Ready for the check?</h3>
                        <p>
                           {`Answer ${quizQuestions.length} quick questions. Each correct answer earns ${ACADEMY_QUIZ_POINTS_PER_CORRECT_ANSWER} points toward your Academy score.`}
                        </p>
                        <button type="button" onClick={resetQuiz}>
                           Start quiz
                        </button>
                     </div>
                  ) : quizStatus === 'playing' && activeQuestion ? (
                     <div className="academy-quiz-card">
                        <div className="academy-quiz-card__top">
                           <span>
                              Question {quizIndex + 1} of {quizQuestions.length}
                           </span>
                           <strong>{quizTimer}s</strong>
                        </div>
                        <div className="academy-quiz-meter" aria-hidden="true">
                           <span style={{ width: `${(quizTimer / quizSecondsPerQuestion) * 100}%` }} />
                        </div>
                        <h3>{activeQuestion.question}</h3>
                        <div className="academy-quiz-options">
                           {activeQuestion.options.map((option) => (
                              <button
                                 className={[
                                    activeAnswer === option ? 'is-selected' : '',
                                    quizSubmitted && option === activeQuestion.answer ? 'is-correct' : '',
                                    quizSubmitted && activeAnswer === option && option !== activeQuestion.answer ? 'is-wrong' : ''
                                 ]
                                    .filter(Boolean)
                                    .join(' ')}
                                 key={option}
                                 type="button"
                                 disabled={quizSubmitted}
                                 onClick={() =>
                                    setQuizAnswers((currentAnswers) => ({
                                       ...currentAnswers,
                                       [activeQuestion.id]: option
                                    }))
                                 }
                              >
                                 {option}
                              </button>
                           ))}
                        </div>
                        <button
                           className="academy-quiz-next"
                           disabled={!activeAnswer && !quizSubmitted}
                           type="button"
                           onClick={handleQuizPrimary}
                        >
                           {quizSubmitted ? (quizIndex === quizQuestions.length - 1 ? 'See score' : 'Next question') : 'Submit answer'}
                        </button>
                     </div>
                  ) : (
                     <div className="academy-quiz-result">
                        <span>{quizPoints} pts</span>
                        <h3>{quizPassed ? 'Academy passed' : 'Try again'}</h3>
                        <p>
                           {quizPassed
                              ? `You scored ${quizScore} of ${quizQuestions.length}. Log in and finish the ${quizRole} flow to keep going.`
                              : `You scored ${quizScore} of ${quizQuestions.length}. Score ${quizPassingScore} of ${quizQuestions.length} to unlock ${quizReward}.`}
                        </p>
                        {quizPassed && (
                           <Link className="academy-quiz-claim" to="/sign-up">
                              Create account
                           </Link>
                        )}
                        <button type="button" onClick={resetQuiz}>
                           Retake quiz
                        </button>
                     </div>
                  )}
               </div>
            </article>
         </section>

         <section className="academy-lessons" id="academy-step-lessons" aria-labelledby="academy-lessons-title">
            <h2 id="academy-lessons-title">More lessons</h2>
            <p>Short lessons in plain English. Free to read, and you do not need an account.</p>
            <div className="academy-lessons__groups">
               {lessonGroups.map((group) => (
                  <div className="academy-lessons__group" key={group.heading}>
                     <h3>{group.heading}</h3>
                     <ul>
                        {group.lessons.map((lesson) => (
                           <li key={lesson.slug}>
                              <Link to={`/learn/${lesson.slug}`}>
                                 <strong>{lesson.title}</strong>
                                 <span>{lesson.line}</span>
                              </Link>
                           </li>
                        ))}
                     </ul>
                  </div>
               ))}
            </div>
            <Link className="academy-lessons__all" to="/learn">
               See all guides and lessons
            </Link>
         </section>
      </main>
   );
}
