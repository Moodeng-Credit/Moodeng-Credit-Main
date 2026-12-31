import posthog from 'posthog-js';

import { openSupportContacts } from '@/components/support/supportContacts';

import { messengerHref, type MessengerRoute, pickMessengerRoute } from '@/lib/support/messengerRoute';
import { isTeamScreen } from '@/lib/teamScreen';

// "Take me to a person": what every "I have a problem" button in the app does.
//
// It opens the Moodeng Credit Page's chat in Messenger, because the Page inbox is where the team answers. Where
// Messenger can't be opened, people get the "Support contacts" card (SupportContactsModal) instead.
//
// Until 2027-01-01 this file loaded our own chat box (the "Moodeng Support" widget). It was removed because the
// team works in Messenger and not in that box, so it was a dead end. It was also the last thing the site still
// loaded from Vercel.

const ANDROID_FALLBACK_MS = 1500;

/**
 * Everything a tap towards Messenger does besides opening the address: count it, and show the "Support contacts"
 * card where Messenger can't be opened. The link version (messengerSupportLinkProps) and openSupportChat share it.
 */
export function onMessengerTap(route: MessengerRoute, source: string): void {
   posthog.capture('support_messenger_tapped', { route, source });
   if (route === 'no_messenger') {
      openSupportContacts();
      return;
   }
   if (route === 'android_app') {
      // Messenger isn't installed (or didn't take the link) if we're still here: show other ways, not a dead tap.
      window.setTimeout(() => {
         if (document.visibilityState !== 'visible') return;
         posthog.capture('support_messenger_fallback', { route, source });
         openSupportContacts();
      }, ANDROID_FALLBACK_MS);
   }
}

/**
 * Take the person to our team. Call it from a tap only: it can leave the page.
 *
 * `topic` is what they need help with. Where the link can carry it (m.me), it is already written in their message
 * box, so word it as something they would send themselves.
 */
export function openSupportChat(topic?: string, source = 'app_button'): void {
   // On a team screen a shared "chat" button opens the help page: the team has no reason to message our own Page.
   if (isTeamScreen()) {
      window.open('/support', '_blank', 'noopener');
      return;
   }
   const route = pickMessengerRoute();
   onMessengerTap(route, source);
   if (route === 'no_messenger') return;
   const href = messengerHref(route, topic);
   if (route === 'desktop') window.open(href, '_blank', 'noopener,noreferrer');
   else window.location.href = href;
}
