import { Link } from 'react-router-dom';

import type { ProfileUnavailableReason } from '@/lib/visitor';

const WORDS: Record<ProfileUnavailableReason, { title: string; text: string; button: string; to: string }> = {
   'signed-out': {
      title: 'Sign in to see this profile',
      text: 'Profiles are for people with a Moodeng account.',
      button: 'Sign in',
      to: '/sign-in'
   },
   guest: { title: 'Confirm your email first', text: 'Profiles open once your email is confirmed.', button: 'Go back', to: '/' },
   missing: { title: 'Profile not found', text: 'Check the link and try again.', button: 'Go back', to: '/' }
};

/**
 * In place of a profile that could not be loaded. Profiles are for people with an account: the server gives
 * a visitor (signed out, or a guest session) no names or usernames. Anyone else is told it was not found.
 */
export default function ProfileUnavailable({ reason }: { reason: ProfileUnavailableReason }) {
   const words = WORDS[reason];
   return (
      <div className="min-h-screen bg-md-neutral-200">
         <div className="mx-auto w-full max-w-[440px] px-md-4 py-md-4">
            <div className="py-16 text-center" data-testid={`profile-unavailable-${reason}`}>
               <h1 className="text-md-h5 font-semibold text-md-heading">{words.title}</h1>
               <p className="mt-md-2 text-md-b2 text-md-neutral-700">{words.text}</p>
               <Link
                  to={words.to}
                  className="mt-md-4 inline-flex items-center justify-center rounded-md-lg bg-md-primary-1200 px-8 py-md-3 text-md-b1 font-semibold text-md-neutral-100"
               >
                  {words.button}
               </Link>
            </div>
         </div>
      </div>
   );
}
