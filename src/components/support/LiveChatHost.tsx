import { type JSX } from 'react';

import { useLocation } from 'react-router-dom';

import MessengerChatButton from '@/components/support/MessengerChatButton';

// Always mounted: shows the floating "Chat on Messenger" button on the help pages, and nothing anywhere else.
//
// The help pages are /support (where most in-app "help" links point) and /help (the answers hub). On every other
// screen people reach us through openSupportChat(): the "Ask us" and "Chat with us" buttons and the error toasts.
// A button that follows you around on a page where you didn't ask for help reads as spam, not support.
// The team's screens (/admin, /follow-up) are not help pages, so it never shows there.
//
// This used to load our own chat box too. That was removed on 2027-01-01 (see src/lib/support/liveChat.ts).
const HELP_PAGE_PREFIXES = ['/support', '/help'];

export default function LiveChatHost(): JSX.Element | null {
   const { pathname } = useLocation();
   return HELP_PAGE_PREFIXES.some((prefix) => pathname.startsWith(prefix)) ? <MessengerChatButton /> : null;
}
