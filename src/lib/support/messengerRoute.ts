import {
   isAndroidBrowser,
   isDesktopBrowser,
   MESSENGER_APP_CHAT_LINK,
   MESSENGER_DESKTOP_CHAT_LINK,
   MESSENGER_PAGE_ID
} from '@/config/contactVerification';
import { metaIosHost } from '@/lib/inAppBrowser';

// How to get into the Moodeng Credit Page's Messenger chat from where this page is open. The one place that
// decides it, so the floating button, the help links and the "Chat with us" buttons cannot drift apart.
//
// What works differs by phone (same findings as the Facebook step, ContactsStep / docs/IOS_INAPP_MESSENGER_PLAN.md):
//   iPhone, Facebook app's browser  → no_messenger: nothing can open Messenger from there (links to other apps
//                                      are dropped), so people get the "Support contacts" card instead.
//   iPhone, anywhere else           → m_me: Messenger's own browser opens the chat in place.
//   Android                         → android_app: fb-messenger:// (m.me never opens Messenger from Chrome).
//   Computer                        → desktop: facebook.com/messages (messenger.com asks to sign in again).
//
// PostHog gets this value as `route`. Until 2027-01-01 'no_messenger' was called 'web_chat': it opened our own chat box.
export type MessengerRoute = 'no_messenger' | 'android_app' | 'desktop' | 'm_me';

export const pickMessengerRoute = (): MessengerRoute => {
   if (metaIosHost() === 'facebook') return 'no_messenger';
   if (isAndroidBrowser()) return 'android_app';
   if (isDesktopBrowser()) return 'desktop';
   return 'm_me';
};

const M_ME_LINK = `https://m.me/${MESSENGER_PAGE_ID}`;
const TOPIC_MAX_LENGTH = 200;

/**
 * The address to open. `topic` is written in the person's message box, so their first message already says what
 * it is about. Only m.me can carry it (Meta's docs: "m.me Links", the text parameter); the others ignore it.
 */
export const messengerHref = (route: MessengerRoute, topic?: string): string => {
   if (route === 'android_app') return MESSENGER_APP_CHAT_LINK;
   if (route === 'desktop') return MESSENGER_DESKTOP_CHAT_LINK;
   const text = topic?.trim();
   if (route !== 'm_me' || !text) return M_ME_LINK;
   // Cut by whole characters: half an emoji makes encodeURIComponent throw.
   return `${M_ME_LINK}?text=${encodeURIComponent(Array.from(text).slice(0, TOPIC_MAX_LENGTH).join(''))}`;
};
