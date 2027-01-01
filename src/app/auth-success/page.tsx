import { type JSX, type ReactNode, useState } from 'react';

import { CheckCircle2, HelpCircle } from 'lucide-react';
import { useDispatch } from 'react-redux';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';

import { ThemeToggle } from '@/components/ThemeToggle';

import { partnerPath, readParkedAffiliateInvite } from '@/lib/affiliateInvite';
import { codePage } from '@/lib/authPaths';
import { isLikelyPhilippines } from '@/lib/isLikelyPhilippines';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { logoutUser } from '@/store/slices/authSlice';
import type { AppDispatch } from '@/store/store';
import { OnboardingHeader } from '@/views/onboarding/OnboardingHeader';

type AuthSuccessCardProps = {
   imageSrc: string;
   imageAlt: string;
   eyebrow: string;
   title: string;
   body: ReactNode;
   children: JSX.Element;
};

function AuthSuccessShell({ imageSrc, imageAlt, eyebrow, title, body, children }: AuthSuccessCardProps): JSX.Element {
   return (
      <div className="min-h-screen bg-[#FBFAFD] dark:bg-[#100d17] px-4 py-6 sm:px-6 sm:py-10">
         <div className="mx-auto flex min-h-[calc(100vh-3rem)] w-full max-w-[480px] flex-col">
            <div className="mb-5 flex justify-end gap-3">
               <ThemeToggle />
               <Link
                  to="/support/faq"
                  className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FDFCFD] dark:bg-[#1E1530] text-[#6010D2] dark:text-[#C084FC] shadow-[0_8px_24px_rgba(36,14,62,0.08)] dark:shadow-[0_8px_24px_rgba(0,0,0,0.3)] transition hover:bg-[#F2EAFE] dark:hover:bg-[#2A1D40]"
                  aria-label="Help"
               >
                  <HelpCircle className="h-6 w-6" />
               </Link>
            </div>

            <main className="flex flex-1 flex-col justify-center">
               <section className="rounded-[28px] border border-[#E7D8FF] dark:border-white/10 bg-[#FDFCFD] dark:bg-[#1a1425] px-5 py-7 shadow-[0_18px_50px_rgba(36,14,62,0.08)] dark:shadow-[0_18px_50px_rgba(0,0,0,0.4)] sm:px-7">
                  <div className="mb-7 flex flex-col items-center text-center">
                     <div className="mb-5 flex h-[196px] w-[196px] items-center justify-center overflow-hidden rounded-[28px] border border-[#DCC7FF] dark:border-white/10 bg-white dark:bg-[#100d17] shadow-[0_12px_28px_rgba(36,14,62,0.06)]">
                        <img
                           src={imageSrc}
                           alt={imageAlt}
                           className="h-full w-full object-contain drop-shadow-[0_12px_22px_rgba(36,14,62,0.10)]"
                        />
                     </div>
                     <p className="mb-2 text-sm font-extrabold uppercase tracking-[0.18em] text-[#8336F0]">{eyebrow}</p>
                     <h1 className="text-[34px] font-semibold leading-[1.08] tracking-[-0.04em] text-[#040033] dark:text-white">{title}</h1>
                     <div className="mt-3 max-w-[350px] text-base font-medium leading-6 tracking-[-0.02em] text-[#70617F] dark:text-[#c8b8e8]">
                        {body}
                     </div>
                  </div>

                  {children}
               </section>
            </main>
         </div>
      </div>
   );
}

/**
 * Asked once, right after a code made a NEW account in a browser that looks Filipino (or Facebook login
 * made one, anywhere: ?via=facebook, see auth/confirm): people who
 * borrowed before with another phone/email/Google often make a second, empty account by mistake.
 * "I've used Moodeng before" signs this new one out and sends them to the sign-in page, which takes
 * the phone, email or Google they used before (one button, not one per way: George, 2026-10-20).
 */
function ReturningUserQuestion({ onNew, viaFacebook = false }: { onNew: () => void; viaFacebook?: boolean }): JSX.Element {
   const navigate = useNavigate();
   const dispatch = useDispatch<AppDispatch>();
   const [returning, setReturning] = useState(false);

   const logIn = async () => {
      // Give this Facebook back from the empty account it just made, so it can be connected to their real
      // account from the dashboard (release_new_facebook_signup only acts on a brand-new, Facebook-only, unused account).
      if (viaFacebook) {
         await Promise.resolve(getSupabaseBrowserClient().rpc('release_new_facebook_signup')).catch(() => undefined);
      }
      await dispatch(logoutUser()).catch(() => undefined);
      navigate('/sign-in', { replace: true });
   };

   const choice =
      'flex h-14 w-full items-center justify-center rounded-2xl text-base font-semibold tracking-[-0.02em] transition hover:opacity-95';

   return (
      <div className="flex min-h-screen flex-col bg-gradient-to-b from-[#FBFAFD] to-white dark:from-[#100d17] dark:to-[#100d17] max-w-[440px] mx-auto w-full">
         <OnboardingHeader hideBack />
         <main className="flex flex-1 flex-col justify-center px-5 pb-14">
            <section className="mx-auto flex w-full max-w-[400px] flex-col items-center gap-4 text-center">
               <img src="/hippos/thinking.png" alt="" className="h-[120px] w-auto object-contain" />
               {returning ? (
                  <>
                     <h1 className="text-[30px] font-semibold leading-[1.2] tracking-[-0.04em] text-[#040033] dark:text-white">
                        Log in the way you did before
                     </h1>
                     <p className="text-base font-medium leading-6 text-[#6D6D6D] dark:text-[#c8b8e8]">
                        {viaFacebook
                           ? 'This Facebook isn\u2019t connected to your Moodeng account yet, so it made a new, empty one. Log in with the phone, email or Google you used before (not Facebook). Your loans and points are there, and you can connect Facebook to it.'
                           : 'Log in with the phone, email or Google you used before. Your loans and points are there.'}
                     </p>
                     <button type="button" onClick={() => void logIn()} className={`${choice} bg-[#6010D2] text-white`}>
                        Log in to my account
                     </button>
                     <button
                        type="button"
                        onClick={onNew}
                        className="text-sm font-semibold text-[#6010D2] underline underline-offset-4 dark:text-[#C084FC]"
                     >
                        I&apos;m new after all
                     </button>
                  </>
               ) : (
                  <>
                     <h1 className="text-[30px] font-semibold leading-[1.2] tracking-[-0.04em] text-[#040033] dark:text-white">
                        Have you used Moodeng before?
                     </h1>
                     <button type="button" onClick={onNew} className={`${choice} bg-[#6010D2] text-white`}>
                        New to Moodeng
                     </button>
                     <button
                        type="button"
                        onClick={() => setReturning(true)}
                        className={`${choice} border border-[#B5ACBE] text-[#250650] dark:text-white`}
                     >
                        I&apos;ve used Moodeng before
                     </button>
                  </>
               )}
            </section>
         </main>
      </div>
   );
}

const ROLE_PATH = '/onboarding/role';

/** /auth-success?type=created: no screen of its own. It asks once if they were here before, where that is asked, and goes on. */
function AccountCreated(): JSX.Element {
   const navigate = useNavigate();
   const [searchParams] = useSearchParams();
   // Facebook login that made a NEW account: asked everywhere (most are borrowers whose Facebook isn't
   // connected to their old account yet). Codes: Filipino-looking browsers only, as before.
   const viaFacebook = searchParams.get('via') === 'facebook';
   const asks = searchParams.get('new') === '1' && (viaFacebook || isLikelyPhilippines());

   // Signed up from an affiliate /partner link: straight back there to finish (they aren't a borrower).
   const parkedInvite = readParkedAffiliateInvite();
   if (parkedInvite) return <Navigate to={partnerPath(parkedInvite)} replace />;
   if (!asks) return <Navigate to={ROLE_PATH} replace />;
   return <ReturningUserQuestion viaFacebook={viaFacebook} onNew={() => navigate(ROLE_PATH, { replace: true })} />;
}

export default function AuthSuccessPage(): JSX.Element {
   const [searchParams] = useSearchParams();
   const type = searchParams.get('type');
   const email = searchParams.get('email')?.trim();
   const isLinkFlow = type === 'link';
   const isCreatedFlow = type === 'created';
   const isConfirmedFlow = type === 'confirmed';
   const isVerifyFlow = !isLinkFlow && !isConfirmedFlow;
   const confirmationInstructions = (
      <div className="space-y-3">
         <p>Open the latest Moodeng email.</p>
         {email ? (
            <p className="mx-auto max-w-[300px] text-sm font-semibold leading-5 tracking-[-0.01em] text-[#4D4359] dark:text-[#c8b8e8] break-words">
               Sent to {email}
            </p>
         ) : null}
         <p>
            Tap{' '}
            <span className="font-semibold text-[#4D4359] dark:text-[#c8b8e8]" data-i18n-skip="">
               Confirm Email
            </span>{' '}
            inside that email to finish setup.
         </p>
      </div>
   );

   if (isCreatedFlow) {
      return <AccountCreated />;
   }

   return (
      <AuthSuccessShell
         imageSrc={isLinkFlow ? '/hippos/hippo-friendly-lock.webp' : '/hippos/hippo-purple-envelope-email.webp'}
         imageAlt={isLinkFlow ? 'Moodeng holding a lock' : 'Moodeng holding an envelope'}
         eyebrow={isLinkFlow ? 'Account access' : 'Welcome to Moodeng'}
         title={isLinkFlow ? 'Check your email' : isConfirmedFlow ? 'Email confirmed' : 'Confirm your email'}
         body={
            isLinkFlow
               ? 'Enter the 8-digit code from the latest Moodeng email to set a password for this account.'
               : isConfirmedFlow
                 ? 'Your email link was accepted. Sign in to continue if Moodeng did not open your account automatically.'
                 : confirmationInstructions
         }
      >
         <div className="space-y-3">
            {isLinkFlow ? (
               <Link
                  to="/forgot-password"
                  className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#6010D2] text-sm font-semibold text-[#FDFCFD] transition hover:opacity-95"
               >
                  Enter reset code
               </Link>
            ) : null}
            {isVerifyFlow ? (
               <Link
                  {...codePage({ email })}
                  className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#6010D2] text-sm font-semibold text-[#FDFCFD] transition hover:opacity-95"
               >
                  Enter the code from your email
               </Link>
            ) : null}
            <Link
               to="/sign-in#login"
               className="flex h-12 w-full items-center justify-center rounded-2xl border border-[#E0D7E8] dark:border-white/15 text-sm font-semibold text-[#4D4359] dark:text-[#c8b8e8] transition hover:bg-[#F8F4FC] dark:hover:bg-white/5"
            >
               {isConfirmedFlow ? 'Sign in' : 'Back to sign in'}
            </Link>
            <p className="flex items-start gap-3 rounded-2xl border border-[#E7D8FF] dark:border-white/10 bg-[#F8F4FC] dark:bg-white/5 px-4 py-3 text-sm font-semibold leading-5 text-[#4D4359] dark:text-[#c8b8e8]">
               <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#8336F0]" />
               If the email is hard to find, check spam or promotions and open the latest Moodeng email.
            </p>
         </div>
      </AuthSuccessShell>
   );
}
