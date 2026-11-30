import { type CSSProperties, type JSX, useEffect, useMemo, useState } from 'react';

import { useSelector } from 'react-redux';
import { Link } from 'react-router-dom';

import { useLimitCeilingState } from '@/hooks/useLimitCeiling';
import { useLoanData } from '@/hooks/useLoanData';

import { useLadderLive } from '@/lib/ladderGate';
import type { RootState } from '@/store/store';
import '@/views/academy/AcademyGuide.css';
import '@/views/creditLevelingGuide/CreditLevelingGuide.css';
import NeedMoreHelp from '@/views/support/components/NeedMoreHelp';
import { getTimingRule, TIMING_COPY, type TimingCopy, timingNeedsLoans } from '@/views/support/creditLevelsTiming';
import '@/views/support/HowCreditLevelsWork.css';
import HowCreditLevelsWorkStaging from '@/views/support/HowCreditLevelsWorkStaging';

/** Where this guide is rendered from. `public` is the crawlable marketing route. */
export type CreditLevelsVariant = 'support' | 'public';

const PAGE_TITLE = 'How Credit Levels Work on Moodeng Credit';
const PAGE_DESCRIPTION =
   'Credit Levels set how much you can borrow on Moodeng Credit. Your first limit is small. Pay on time, at least 7 days after you get the loan, and it can grow little by little. Learn what a Credit-Building Loan is.';
// The public marketing route is the canonical home for this content so search
// engines index one URL even though it also renders inside the in-app support area.
const CANONICAL_PATH = '/learn/how-credit-levels-work';

// The first steps, with no dollar amounts (spec 2026-11-29): the first limit and the size of each step
// depend on the borrower's own rule, and this page is public, so it never shows one fixed ladder.
// A signed-in borrower's own next limit is on their Dashboard.
const levels = [0, 1, 2, 3].map((i) => ({
   level: i === 0 ? 'First limit' : i === 1 ? 'Next limit' : i === 2 ? 'After that' : 'Later',
   limit: i === 0 ? 'Small' : 'A bit more',
   state: i === 0 ? 'Start' : i === 1 ? 'Next' : 'Locked',
   unlock: i === 0 ? 'Verify, then make your first request' : 'Repay your full limit on time'
}));

const pillars = [
   {
      icon: 'wallet',
      eyebrow: 'What it is',
      title: 'A level is a limit',
      lead: 'Your level sets the most you can borrow at once.',
      detail: 'Your first limit is small on purpose, since you have no history yet.',
      shot: 'limit' as const
   },
   {
      icon: 'trending',
      eyebrow: 'How you grow',
      title: 'Repay your full limit',
      lead: 'A full-limit loan repaid on time can raise your limit.',
      detail: 'Pay at least 7 days after you get the loan. Nothing else moves you up.',
      shot: 'apply' as const
   },
   {
      icon: 'stairs',
      eyebrow: 'The pace',
      title: 'One level at a time',
      lead: 'Your first limit is small. Pay on time and it can grow, little by little. Your Dashboard shows your next one.',
      detail: 'No skipping or buying ahead — each level is earned from the one before.',
      shot: 'levelup' as const
   }
];

const loanTypes = [
   {
      tone: 'trust',
      tag: 'Below your current limit',
      title: 'Trust-Building Loan',
      altName: null,
      definition: 'A loan for less than your current limit.',
      effectLimit: 'Stays the same',
      effectTrust: 'Goes up',
      useWhen: 'you need a smaller amount, or want to build trust first.'
   },
   {
      tone: 'credit',
      tag: 'Your full current limit',
      title: 'Credit-Building Loan',
      altName: 'also called a Credit Growth Loan',
      definition: 'A loan for your full current limit. The level-up loan.',
      effectLimit: 'Can grow',
      effectTrust: 'Goes up',
      useWhen: 'you’re ready to grow your limit and sure you can repay on time.'
   }
];

// WHEN to pay follows the reader's own rule (creditLevelsTiming): the guide never describes another one.
const tipsFor = (timing: TimingCopy) => [
   { kind: 'do', text: 'Request your full current limit only when you are confident you can repay it.' },
   { kind: 'do', text: timing.tip },
   { kind: 'dont', text: 'Do not take a full-limit loan you are unsure about — one missed repayment pauses your progress.' },
   { kind: 'dont', text: 'Do not expect extra or early payments to skip a level. Growth is always one step at a time.' }
];

const relatedGuides = [
   {
      slug: 'understanding-your-trust-score',
      title: 'Understanding your Pandesal points',
      blurb: 'How reliable repayment becomes a portable reputation moo-lenders trust.'
   },
   {
      slug: 'trust-building-vs-credit-building-loans',
      title: 'Trust-Building vs Credit-Building loans',
      blurb: 'The difference between the two loan types and when to use each.'
   },
   {
      slug: 'how-repayments-affect-your-trust-score',
      title: 'How repayments affect your Pandesal points',
      blurb: 'Exactly how on-time, partial, and late repayments are scored.'
   }
];

const faqsFor = (timing: TimingCopy) => [
   {
      q: 'What is a Credit Level on Moodeng?',
      a: 'A Credit Level is your borrowing limit. Your first limit is small. Pay on time and it can grow, little by little.'
   },
   {
      q: 'How do I move to the next level?',
      a: timing.faqAnswer
   },
   {
      q: 'Does borrowing a small amount level me up?',
      a: 'No. Borrowing below your limit is a Trust-Building Loan. It improves your reputation with moo-lenders but does not raise your Credit Level. Only a full-limit Credit-Building Loan advances you.'
   },
   {
      q: 'Can I skip levels by repaying early or paying extra?',
      a: 'No. Moodeng advances one level at a time. Paying extra or repaying early does not skip a step — each new limit is earned by repaying the level before it.'
   },
   {
      q: 'Why does the limit start small?',
      a: 'Small starting limits keep risk low for the moo-lenders funding someone with no track record yet. As you prove reliable repayment, your limit and moo-lender confidence grow together.'
   },
   {
      q: 'How long does it take to reach a higher limit?',
      a: 'There is no fixed timeline. Each level needs one full-limit loan repaid on time, so the pace depends on how quickly you borrow and repay. Borrowers who repay cleanly can climb in just a few loan cycles.'
   },
   {
      q: 'What happens if I miss a repayment?',
      a: 'A late or missed repayment reduces your Pandesal points and can pause your progress. Moo-lenders weigh the missed repayment heavily, so keeping payments on time matters more than borrowing size.'
   },
   {
      q: 'Does my Credit Level ever reset?',
      a: 'Your progress is tied to your wallet and repayment history, so it travels with you. Missed repayments do not erase your level, but they reduce your Pandesal points and can slow further growth.'
   }
];

interface QuizQuestion {
   q: string;
   options: string[];
   answer: number;
   correctLine: string;
   wrongLine: string;
}

const quizFor = (timing: TimingCopy): QuizQuestion[] => [
   {
      q: 'How big is your first limit?',
      options: ['As big as you like', 'Small, on purpose', 'Whatever a friend has', 'It never changes'],
      answer: 1,
      correctLine: 'Yep — your first limit is small. Small, but the climb begins here.',
      wrongLine: 'Close, but no. Your first limit is small, and it grows as you pay on time.'
   },
   {
      q: 'Which loan actually levels you up?',
      options: ['Any small loan', 'A full-limit Credit-Building Loan', 'Paying a fee', 'Logging in daily'],
      answer: 1,
      correctLine: 'Exactly — only a full-limit Credit-Building Loan, repaid on time, bumps your cap.',
      wrongLine: 'Nice try! Only a full-limit Credit-Building Loan raises your level.'
   },
   {
      q: 'Example: your limit is $25. You borrow $10 and repay on time. What happens?',
      options: ['Your limit jumps up', 'Limit stays $25, trust grows', 'Your limit drops', 'Nothing, ever'],
      answer: 1,
      correctLine: 'Right! Small loans build trust — they just don’t raise your limit.',
      wrongLine: 'Not quite — a sub-limit loan builds trust but keeps your limit at $25.'
   },
   {
      q: 'Can you skip straight to a much higher limit?',
      options: ['Yes, pay 4× up front', 'No — one level at a time', 'Only on weekends', 'Yes, with a coupon'],
      answer: 1,
      correctLine: 'Correct — Moodeng climbs one level at a time. No shortcuts.',
      wrongLine: 'Nope — there are no shortcuts. It’s one level at a time.'
   },
   timing.quiz
];

const quizResultTiers = [
   { min: 5, title: 'Credit Level Legend', blurb: 'Flawless run. You could teach the hippos.', hippo: '/hippos/party.png' },
   { min: 3, title: 'Rising Star', blurb: 'Solid! You’ve basically got this down.', hippo: '/hippos/thumb-up-right.png' },
   {
      min: 0,
      title: 'Just getting started',
      blurb: 'No worries — scroll back up and you’ll ace the rematch.',
      hippo: '/hippos/thinking.png'
   }
];

function CreditLevelsQuiz({ quizQuestions }: { quizQuestions: QuizQuestion[] }): JSX.Element {
   const [current, setCurrent] = useState(0);
   const [selected, setSelected] = useState<number | null>(null);
   const [score, setScore] = useState(0);
   const [finished, setFinished] = useState(false);

   const question = quizQuestions[current];
   const isAnswered = selected !== null;
   const isLast = current === quizQuestions.length - 1;

   const handleSelect = (index: number) => {
      if (isAnswered) return;
      setSelected(index);
      if (index === question.answer) {
         setScore((value) => value + 1);
      }
   };

   const handleNext = () => {
      if (isLast) {
         setFinished(true);
         return;
      }
      setCurrent((value) => value + 1);
      setSelected(null);
   };

   const handleReset = () => {
      setCurrent(0);
      setSelected(null);
      setScore(0);
      setFinished(false);
   };

   if (finished) {
      const tier = quizResultTiers.find((item) => score >= item.min) ?? quizResultTiers[quizResultTiers.length - 1];
      return (
         <div className="hclw-quiz hclw-quiz--result">
            <img src={tier.hippo} alt="" className="hclw-quiz__result-hippo" />
            <span className="hclw-quiz__score">
               {score}
               <b>/{quizQuestions.length}</b>
            </span>
            <h3>{tier.title}</h3>
            <p>{tier.blurb}</p>
            <button type="button" className="hclw-quiz__again" onClick={handleReset}>
               Play again
            </button>
         </div>
      );
   }

   return (
      <div className="hclw-quiz">
         <div className="hclw-quiz__meta">
            <span>
               Question {current + 1} of {quizQuestions.length}
            </span>
            <div className="hclw-quiz__dots" aria-hidden="true">
               {quizQuestions.map((item, index) => (
                  <span key={item.q} className={index <= current ? 'is-on' : undefined} />
               ))}
            </div>
         </div>

         <p className="hclw-quiz__q">{question.q}</p>

         <div className="hclw-quiz__options" role="group" aria-label="Answer choices">
            {question.options.map((option, index) => {
               let stateClass = '';
               if (isAnswered) {
                  if (index === question.answer) stateClass = 'is-correct';
                  else if (index === selected) stateClass = 'is-wrong';
                  else stateClass = 'is-dim';
               }
               return (
                  <button
                     type="button"
                     key={option}
                     className={`hclw-quiz__option ${stateClass}`}
                     onClick={() => handleSelect(index)}
                     disabled={isAnswered}
                  >
                     <span className="hclw-quiz__letter">{String.fromCharCode(65 + index)}</span>
                     {option}
                  </button>
               );
            })}
         </div>

         {isAnswered ? (
            <div className={`hclw-quiz__feedback ${selected === question.answer ? 'is-correct' : 'is-wrong'}`}>
               <p>{selected === question.answer ? question.correctLine : question.wrongLine}</p>
               <button type="button" className="hclw-quiz__next" onClick={handleNext}>
                  {isLast ? 'See my score' : 'Next question'}
               </button>
            </div>
         ) : null}
      </div>
   );
}

interface BreadcrumbCrumb {
   name: string;
   path: string;
}

function getBreadcrumbs(variant: CreditLevelsVariant): BreadcrumbCrumb[] {
   if (variant === 'public') {
      return [{ name: 'Academy', path: '/academy' }];
   }
   return [
      { name: 'Support', path: '/support' },
      { name: 'Guides', path: '/support/guides' }
   ];
}

/** Inject SEO meta tags + JSON-LD while the page is mounted, then restore. */
function useGuideSeo(variant: CreditLevelsVariant): void {
   useEffect(() => {
      const previousTitle = document.title;
      document.title = `${PAGE_TITLE} | Moodeng Credit`;

      const created: HTMLElement[] = [];
      const touched: Array<{ el: HTMLMetaElement; previous: string | null }> = [];

      const setMeta = (selector: string, attr: 'name' | 'property', key: string, content: string) => {
         let el = document.head.querySelector<HTMLMetaElement>(selector);
         if (el) {
            touched.push({ el, previous: el.getAttribute('content') });
         } else {
            el = document.createElement('meta');
            el.setAttribute(attr, key);
            document.head.appendChild(el);
            created.push(el);
         }
         el.setAttribute('content', content);
      };

      setMeta('meta[name="description"]', 'name', 'description', PAGE_DESCRIPTION);
      setMeta('meta[property="og:title"]', 'property', 'og:title', PAGE_TITLE);
      setMeta('meta[property="og:description"]', 'property', 'og:description', PAGE_DESCRIPTION);
      setMeta('meta[property="og:type"]', 'property', 'og:type', 'article');

      const origin = window.location.origin;
      const canonicalUrl = `${origin}${CANONICAL_PATH}`;
      setMeta('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);

      let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
      const previousCanonical = canonical?.getAttribute('href') ?? null;
      const canonicalCreated = !canonical;
      if (!canonical) {
         canonical = document.createElement('link');
         canonical.setAttribute('rel', 'canonical');
         document.head.appendChild(canonical);
      }
      canonical.setAttribute('href', canonicalUrl);

      const breadcrumbTrail = getBreadcrumbs(variant);
      const jsonLd = document.createElement('script');
      jsonLd.type = 'application/ld+json';
      jsonLd.textContent = JSON.stringify([
         {
            '@context': 'https://schema.org',
            '@type': 'Article',
            headline: PAGE_TITLE,
            description: PAGE_DESCRIPTION,
            author: { '@type': 'Organization', name: 'Moodeng Credit' },
            publisher: { '@type': 'Organization', name: 'Moodeng Credit' },
            mainEntityOfPage: canonicalUrl
         },
         {
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            // Search engines get the neutral answers: no one rule is everyone's.
            mainEntity: faqsFor(TIMING_COPY.neutral).map((item) => ({
               '@type': 'Question',
               name: item.q,
               acceptedAnswer: { '@type': 'Answer', text: item.a }
            }))
         },
         {
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: [
               ...breadcrumbTrail.map((crumb, index) => ({
                  '@type': 'ListItem',
                  position: index + 1,
                  name: crumb.name,
                  item: `${origin}${crumb.path}`
               })),
               {
                  '@type': 'ListItem',
                  position: breadcrumbTrail.length + 1,
                  name: 'How Credit Levels work',
                  item: canonicalUrl
               }
            ]
         }
      ]);
      document.head.appendChild(jsonLd);
      created.push(jsonLd);

      return () => {
         document.title = previousTitle;
         for (const { el, previous } of touched) {
            if (previous === null) el.removeAttribute('content');
            else el.setAttribute('content', previous);
         }
         for (const el of created) el.remove();
         if (canonical) {
            if (canonicalCreated) canonical.remove();
            else if (previousCanonical !== null) canonical.setAttribute('href', previousCanonical);
         }
      };
   }, [variant]);
}

function PillarIcon({ name }: { name: string }): JSX.Element {
   const props = {
      width: 26,
      height: 26,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2,
      strokeLinecap: 'round' as const,
      strokeLinejoin: 'round' as const
   };
   if (name === 'wallet') {
      return (
         <svg {...props} aria-hidden="true">
            <path d="M3 8a2 2 0 0 1 2-2h12v12H5a2 2 0 0 1-2-2V8Z" />
            <path d="M17 6V4.6a1.6 1.6 0 0 0-2.1-1.5L4.4 6.2" />
            <circle cx="15.5" cy="12" r="1.3" />
         </svg>
      );
   }
   if (name === 'trending') {
      return (
         <svg {...props} aria-hidden="true">
            <polyline points="3 16 9 10 13 14 21 6" />
            <polyline points="15 6 21 6 21 12" />
         </svg>
      );
   }
   return (
      <svg {...props} aria-hidden="true">
         <path d="M3 20h4v-4h4v-4h4v-4h6" />
      </svg>
   );
}

const PILLAR_SHOT_CTA = '/request-board';

function PillarShot({ kind }: { kind: 'limit' | 'apply' | 'levelup' }): JSX.Element {
   if (kind === 'limit') {
      return (
         <Link to={PILLAR_SHOT_CTA} className="hclw-shot hclw-shot--link" aria-label="See your credit limit on the request board">
            <div className="hclw-shot__bar">
               <span>Example</span>
               <b>Level 1</b>
            </div>
            <div className="hclw-shot__limit">
               <span>Available credit limit</span>
               <strong>$15</strong>
            </div>
            <div className="hclw-shot__track">
               <i style={{ width: '25%' }} />
            </div>
            <div className="hclw-shot__hint">Your next limit is on your Dashboard</div>
         </Link>
      );
   }
   if (kind === 'apply') {
      return (
         <Link to={PILLAR_SHOT_CTA} className="hclw-shot hclw-shot--link" aria-label="Apply for a loan on the request board">
            <div className="hclw-shot__bar">
               <span>Example: request a loan</span>
            </div>
            <div className="hclw-shot__field">
               <span>Borrow amount</span>
               <strong>$15</strong>
            </div>
            <div className="hclw-shot__chips">
               <i>$10</i>
               <i className="on">$15</i>
               <i>$25</i>
            </div>
            <div className="hclw-shot__cta">Apply for loan</div>
         </Link>
      );
   }
   return (
      <Link to={PILLAR_SHOT_CTA} className="hclw-shot hclw-shot--link" aria-label="See live requests on the request board">
         <div className="hclw-shot__bar">
            <span>Example: repayment complete</span>
            <b className="ok">Paid</b>
         </div>
         <div className="hclw-shot__levelup">
            <span className="from">$15</span>
            <span className="arrow">→</span>
            <span className="to">↑</span>
         </div>
         <div className="hclw-shot__unlocked">Your limit grew</div>
      </Link>
   );
}

interface HowCreditLevelsWorkProps {
   variant?: CreditLevelsVariant;
}

/**
 * The ladder gate (src/lib/ladderGate.ts): while it is CLOSED (and for signed-out readers) today's page, word for
 * word (HowCreditLevelsWorkStaging: "$15 start", the 2nd half); once open, the rewritten page below.
 */
export default function HowCreditLevelsWork(props: HowCreditLevelsWorkProps): JSX.Element {
   const ladderLive = useLadderLive();
   return ladderLive ? <HowCreditLevelsWorkLadder {...props} /> : <HowCreditLevelsWorkStaging {...props} />;
}

function HowCreditLevelsWorkLadder({ variant = 'support' }: HowCreditLevelsWorkProps): JSX.Element {
   const [readingProgress, setReadingProgress] = useState(0);

   useGuideSeo(variant);

   useEffect(() => {
      const updateReadingProgress = () => {
         const documentHeight = document.documentElement.scrollHeight - window.innerHeight;
         if (documentHeight <= 0) {
            setReadingProgress(0);
            return;
         }
         const progress = (window.scrollY / documentHeight) * 100;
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

   const progressStyle = useMemo(() => ({ '--academy-reading-progress': `${readingProgress}%` }) as CSSProperties, [readingProgress]);

   const breadcrumbTrail = getBreadcrumbs(variant);

   // The reader's own pay rule, once we know it (signed in + ceiling loaded); neutral wording otherwise.
   const user = useSelector((state: RootState) => state.auth.user);
   const { ceiling: limitCeiling, known: ceilingKnown } = useLimitCeilingState(Boolean(user?.id));
   // A pay-anytime reader may still have a loan out that keeps the 2nd-half rule: read their loans (only for
   // them) before saying "pay any time". A failed read counts as not known (neutral).
   const needsLoans = Boolean(user?.id) && ceilingKnown && timingNeedsLoans(limitCeiling);
   const { hasFetched: loansFetched, error: loansError } = useLoanData({ userId: user?.id, enabled: needsLoans });
   const allLoans = useSelector((state: RootState) => state.loans.loans.gloans);
   const myLoans = useMemo(
      () => (needsLoans && loansFetched && !loansError ? (allLoans || []).filter((loan) => loan.borrowerUser === user?.id) : null),
      [needsLoans, loansFetched, loansError, allLoans, user?.id]
   );
   const timing =
      TIMING_COPY[
         getTimingRule({
            signedIn: Boolean(user?.id),
            ceilingKnown,
            ladder: limitCeiling,
            loans: myLoans
         })
      ];
   const tips = useMemo(() => tipsFor(timing), [timing]);
   const faqs = useMemo(() => faqsFor(timing), [timing]);
   const quizQuestions = useMemo(() => quizFor(timing), [timing]);

   return (
      <main className="credit-leveling-guide hclw-page">
         <div className="academy-reading-progress" style={progressStyle} aria-label={`Credit Levels guide progress ${readingProgress}%`}>
            <span>{readingProgress}%</span>
         </div>

         <nav className="hclw-breadcrumb" aria-label="Breadcrumb">
            {breadcrumbTrail.map((crumb) => (
               <span key={crumb.path} className="hclw-breadcrumb__item">
                  <Link to={crumb.path}>{crumb.name}</Link>
                  <span aria-hidden="true">/</span>
               </span>
            ))}
            <span aria-current="page">How Credit Levels work</span>
         </nav>

         <section className="credit-leveling-hero">
            <div className="credit-leveling-hero__copy">
               <div className="hclw-eyebrow-row">
                  <span className="credit-leveling-kicker">Moodeng Academy</span>
                  <span className="hclw-meta-pill">Updated Jun 2026 · 5 min read</span>
               </div>
               <h1>How Credit Levels work</h1>
               <p>Your Credit Level is your borrowing limit. Your first limit is small. Pay on time and it can grow, little by little.</p>
               <div className="credit-leveling-hero__actions">
                  <Link to="/request-board">Request a loan</Link>
                  <Link to="/credit-leveling-guide">Deep dive</Link>
               </div>
            </div>

            <figure className="hclw-hero-visual" aria-label="Credit limit growing step by step">
               <svg viewBox="0 0 420 300" role="img" xmlns="http://www.w3.org/2000/svg">
                  <title>Credit limit climbing across four levels</title>
                  {/* No dollar amounts: the steps depend on the borrower's own rule (spec 2026-11-29). */}
                  <defs>
                     <linearGradient id="hclwBar" x1="0" y1="1" x2="0" y2="0">
                        <stop offset="0%" stopColor="#7c3aed" />
                        <stop offset="100%" stopColor="#33d6a8" />
                     </linearGradient>
                  </defs>
                  {/* baseline */}
                  <line x1="24" y1="262" x2="396" y2="262" stroke="rgba(255,255,255,0.18)" strokeWidth="2" />
                  {[
                     { x: 40, h: 70, limit: '', lvl: 'L1' },
                     { x: 138, h: 110, limit: '', lvl: 'L2' },
                     { x: 236, h: 165, limit: '', lvl: 'L3' },
                     { x: 334, h: 215, limit: '', lvl: 'L4' }
                  ].map((bar) => (
                     <g className="hclw-climb-step" key={bar.lvl}>
                        <rect x={bar.x} y={262 - bar.h} width="56" height={bar.h} rx="14" fill="url(#hclwBar)" />
                        <text x={bar.x + 28} y={262 - bar.h - 12} textAnchor="middle" fill="#f7f7fb" fontSize="20" fontWeight="900">
                           {bar.limit}
                        </text>
                        <text x={bar.x + 28} y="284" textAnchor="middle" fill="rgba(237,233,254,0.7)" fontSize="14" fontWeight="800">
                           {bar.lvl}
                        </text>
                     </g>
                  ))}
               </svg>
               <figcaption>Each Credit-Building Loan repaid on time steps your limit up to the next level.</figcaption>
            </figure>
         </section>

         <section className="credit-leveling-section credit-leveling-how-section">
            <div className="hclw-section-head">
               <div className="credit-leveling-section__header">
                  <div className="credit-leveling-kicker">The basics</div>
                  <h2>Three things to know</h2>
                  <p>Credit Levels reward one clear pattern: borrow your full limit and repay it on time. Then your limit can grow.</p>
               </div>
               <img src="/hippos/thinking.png" alt="" className="hclw-section-mascot" loading="lazy" />
            </div>
            <div className="hclw-pillars">
               {pillars.map((item, index) => (
                  <article className="hclw-pillar" key={item.title}>
                     <div className="hclw-pillar__top">
                        <span className="hclw-pillar__icon">
                           <PillarIcon name={item.icon} />
                        </span>
                        <span className="hclw-pillar__index">0{index + 1}</span>
                     </div>
                     <span className="hclw-pillar__eyebrow">{item.eyebrow}</span>
                     <h3>{item.title}</h3>
                     <p className="hclw-pillar__lead">{item.lead}</p>
                     <p className="hclw-pillar__detail">{item.detail}</p>
                     <PillarShot kind={item.shot} />
                  </article>
               ))}
            </div>
         </section>

         <section className="credit-leveling-section">
            <div className="hclw-section-head">
               <div className="credit-leveling-section__header">
                  <div className="credit-leveling-kicker">The ladder</div>
                  <h2>Your limit grows one level at a time</h2>
                  <p>Everyone starts small. Repay a Credit-Building Loan on time and your limit can grow.</p>
               </div>
               <img src="/hippos/sitting-down-pointing-hippo.png" alt="" className="hclw-section-mascot" loading="lazy" />
            </div>
            <div className="credit-leveling-ladder" aria-label="Credit level progression">
               {levels.map((item, index) => (
                  <article className={index === 0 ? 'is-current' : undefined} key={index}>
                     <div className="credit-leveling-ladder__top">
                        <span>{item.level}</span>
                        <b>{item.state}</b>
                     </div>
                     <div className="credit-leveling-ladder__limit">{item.limit}</div>
                     <div className="credit-leveling-ladder__body">
                        <p>{item.unlock}</p>
                     </div>
                  </article>
               ))}
            </div>
            <p className="credit-leveling-ladder__more">…and a bit more for each level after that. Your Dashboard shows your next limit.</p>

            <figure className="hclw-scene">
               <p className="hclw-scene__lead">Repay on time, and your limit can grow.</p>
               <img
                  src="/hippos/credit-building-scene.png"
                  alt="A borrower hippo at a Moodeng kiosk following the credit-building flow: request, repay on time, then level up"
                  loading="lazy"
               />
               <figcaption>
                  Request a loan, repay it by the due date, and your limit steps up automatically — your borrowing power compounds with
                  every clean repayment.
               </figcaption>
            </figure>
         </section>

         <section className="credit-leveling-section">
            <div className="hclw-section-head">
               <div className="credit-leveling-section__header">
                  <div className="credit-leveling-kicker">Two kinds of loan</div>
                  <h2>Trust-Building vs Credit-Building</h2>
                  <p>
                     Moodeng has two loan types. Both earn you Pandesal points — but only a full-limit Credit-Building Loan raises your
                     borrowing limit.
                  </p>
               </div>
               <img src="/hippos/thumb-up-right.png" alt="" className="hclw-section-mascot" loading="lazy" />
            </div>
            <div className="hclw-loan-grid">
               {loanTypes.map((loan) => (
                  <article className={`hclw-loan-card hclw-loan-card--${loan.tone}`} key={loan.title}>
                     <span className="hclw-loan-tag">{loan.tag}</span>
                     <h3>{loan.title}</h3>
                     {loan.altName ? <span className="hclw-loan-alt">{loan.altName}</span> : null}
                     <p className="hclw-loan-def">{loan.definition}</p>
                     <div className="hclw-loan-effects">
                        <div>
                           <span>Your limit</span>
                           <strong>{loan.effectLimit}</strong>
                        </div>
                        <div>
                           <span>Pandesal points</span>
                           <strong>{loan.effectTrust}</strong>
                        </div>
                     </div>
                     <p className="hclw-loan-when">
                        <b>Use it when:</b> {loan.useWhen}
                     </p>
                  </article>
               ))}
            </div>
            <p className="hclw-loan-footnote">
               Most borrowers use both — Trust-Building Loans to stay active, Credit-Building Loans to climb.
            </p>

            <figure className="hclw-scene">
               <p className="hclw-scene__lead">Trust is the currency before the credit.</p>
               <img
                  src="/hippos/trust-building-scene.png"
                  alt="A borrower hippo and a squirrel building trust with a moo-lender at the Moodeng lending desk"
                  loading="lazy"
               />
               <figcaption>
                  Every loan you repay cleanly — even a small Trust-Building Loan — deposits reputation that moo-lenders can see. That trust
                  is what gets your next request funded faster.
               </figcaption>
            </figure>
         </section>

         <section className="credit-leveling-section hclw-tips-section">
            <div className="hclw-section-head">
               <div className="credit-leveling-section__header">
                  <div className="credit-leveling-kicker">Level up faster</div>
                  <h2>Do this, not that</h2>
                  <p>A few habits keep your climb steady and protect the Pandesal points you are earning.</p>
               </div>
               <img src="/hippos/hippo-friendly-lock.png" alt="" className="hclw-section-mascot" loading="lazy" />
            </div>
            <div className="hclw-tips">
               {tips.map((tip) => (
                  <div className={`hclw-tip hclw-tip--${tip.kind}`} key={tip.text}>
                     <span className="hclw-tip__icon" aria-hidden="true">
                        {tip.kind === 'do' ? '✓' : '✕'}
                     </span>
                     <p>{tip.text}</p>
                  </div>
               ))}
            </div>
         </section>

         <section className="credit-leveling-section hclw-faq-section">
            <div className="hclw-section-head">
               <div className="credit-leveling-section__header">
                  <div className="credit-leveling-kicker">FAQ</div>
                  <h2>Credit Levels, answered</h2>
                  <p>Quick answers to the questions borrowers ask most about levelling up.</p>
               </div>
               <img src="/hippos/journal-hippo.png" alt="" className="hclw-section-mascot" loading="lazy" />
            </div>
            <div className="hclw-faq">
               {faqs.map((item, index) => (
                  <details key={item.q} open={index === 0}>
                     <summary>{item.q}</summary>
                     <p>{item.a}</p>
                  </details>
               ))}
            </div>
         </section>

         <section className="credit-leveling-section hclw-related-section">
            <div className="hclw-section-head">
               <div className="credit-leveling-section__header">
                  <div className="credit-leveling-kicker">Keep learning</div>
                  <h2>Related guides</h2>
                  <p>Credit Levels work hand in hand with your Pandesal points and repayment history.</p>
               </div>
               <img src="/hippos/community.png" alt="" className="hclw-section-mascot hclw-section-mascot--wide" loading="lazy" />
            </div>
            <div className="hclw-related-grid">
               {relatedGuides.map((item) => (
                  <Link key={item.slug} to={`/support/guides/${item.slug}`} className="hclw-related-card">
                     <strong>{item.title}</strong>
                     <span>{item.blurb}</span>
                     <em aria-hidden="true">Read guide →</em>
                  </Link>
               ))}
            </div>
         </section>

         <section className="credit-leveling-section hclw-quiz-section">
            <div className="hclw-section-head">
               <div className="credit-leveling-section__header">
                  <div className="credit-leveling-kicker">Pop quiz</div>
                  <h2>Are you a Credit Level pro?</h2>
                  <p>Five quick questions. No pressure — your hippo believes in you.</p>
               </div>
               <img src="/hippos/role-selection.png" alt="" className="hclw-section-mascot" loading="lazy" />
            </div>
            {/* Keyed by the rule: the last question changes with it, so the quiz starts over. */}
            <CreditLevelsQuiz key={timing.quiz.q + timing.quiz.options[1]} quizQuestions={quizQuestions} />
         </section>

         <section className="credit-leveling-bottom hclw-bottom">
            <div className="hclw-bottom__copy">
               <h2>Ready to grow your limit?</h2>
               <p>Only request your full limit when you are confident you can repay on time. Smaller loans still build trust.</p>
               <Link to="/request-board">Review live requests</Link>
            </div>
            <img src="/hippos/party.png" alt="" className="hclw-bottom__mascot" loading="lazy" />
         </section>

         <div className="hclw-footer-area">
            <NeedMoreHelp />
         </div>
      </main>
   );
}
