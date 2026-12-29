import { type JSX, useEffect, useRef } from 'react';

import { useSelector } from 'react-redux';
import { useLocation } from 'react-router-dom';

import { useToast } from '@/components/ToastSystem/hooks/useToast';
import { TOAST_TYPES } from '@/components/ToastSystem/types';

import MessengerChatButton from '@/components/support/MessengerChatButton';
import {
   hideSupportLauncher,
   identifySupport,
   isSupportChatEnabled,
   loadSupportChat,
   onSupportMessageReceived,
   resetSupportSession
} from '@/lib/support/liveChat';
import { isTeamScreen } from '@/lib/teamScreen';
import type { RootState } from '@/store/store';

// Always-mounted host for the live chat widget — the replacement for
// <MechaLauncher />. It owns three jobs and nothing else:
//
//   1. load the widget once the app is idle (never on the critical path),
//   2. keep the chat session tagged with who the borrower is, so an agent
//      opening the conversation already sees their wallet, verification state
//      and credit level instead of asking for them,
//   3. surface an agent's reply as an in-app toast, not just a widget badge.
//
// The launcher bubble itself is the vendor's own — its colours, avatar, greeting
// and availability text are configured in the support dashboard rather than
// here, so support copy can change without a deploy. The whole component is
// inert when live chat is unconfigured (see isSupportChatEnabled).

// The persistent help button belongs on the help destinations — /support
// (the "Help & Support Center" that the lender dashboard, request board, history
// and most in-app "help" links point at) and /help (the answers hub). Everywhere
// else it stays hidden and support is *summoned* — via openSupportChat() from the
// "Ask us" error buttons, the support-contacts modal, and an operator-reply toast
// — rather than following the borrower around every screen. A chat bubble you
// can't dismiss on a page you didn't ask for help on reads as spam, not support.
// That button is our own "Chat on Messenger" (MessengerChatButton), not the
// widget's green bubble: in the Philippines a bare chat bubble reads as SMS,
// Messenger reads as "talk to the business". The widget's launcher stays hidden
// everywhere; the widget itself still opens on demand.
const SHOW_LAUNCHER_PREFIXES = ['/support', '/help'];

export default function LiveChatHost(): JSX.Element | null {
   const location = useLocation();
   // The chat never loads on /admin and /follow-up (see liveChat.ts), so each effect below runs again after leaving them.
   const onTeamScreen = isTeamScreen(location.pathname);
   const { showToast } = useToast();
   const user = useSelector((state: RootState) => state.auth.user);
   const isAuthChecked = useSelector((state: RootState) => state.auth.isAuthChecked);

   // Load once the browser is idle so the widget never competes with first paint
   // on the low-end Android handsets most of our borrowers are on.
   useEffect(() => {
      if (!isSupportChatEnabled || onTeamScreen) return;
      const idle = window.requestIdleCallback?.(() => loadSupportChat(), { timeout: 4000 });
      const timer = idle === undefined ? window.setTimeout(loadSupportChat, 2500) : undefined;
      return () => {
         if (idle !== undefined) window.cancelIdleCallback?.(idle);
         if (timer !== undefined) window.clearTimeout(timer);
      };
   }, [onTeamScreen]);

   // An agent replied. The widget already badges its own launcher, but a badge on
   // a collapsed bubble is easy to miss — this is the "there's a message waiting"
   // signal the borrower actually notices, and tapping it opens the thread.
   const showToastRef = useRef(showToast);
   showToastRef.current = showToast;
   // Once per tab: registering again would show the same reply twice.
   const listening = useRef(false);
   useEffect(() => {
      if (!isSupportChatEnabled || onTeamScreen || listening.current) return;
      listening.current = true;
      onSupportMessageReceived(() => {
         // buttonAction is a string action key dispatched by handleToastAction —
         // NOT a callback. 'open_support_chat' maps there to openSupportChat().
         showToastRef.current(
            TOAST_TYPES.INFO,
            'Message from Moodeng Support',
            'The team replied to your chat. Tap to read it.',
            'Open chat',
            'open_support_chat'
         );
      });
   }, [onTeamScreen]);

   // The widget's own launcher never shows — the help hub gets the Messenger
   // button below instead. openSupportChat() still summons the widget on demand
   // from any screen (error cards, the support modal, the reply toast).
   useEffect(() => {
      if (!isSupportChatEnabled) return;
      hideSupportLauncher();
   }, [location.pathname]);

   // Identity sync. Runs on login and on any profile change that an agent would
   // care about; `isAuthChecked` gates it so we don't tag the session with the
   // empty default user during boot.
   useEffect(() => {
      if (!isSupportChatEnabled || !isAuthChecked || !user?.id) return;
      identifySupport({
         email: user.email,
         nickname: user.displayName || user.username,
         data: {
            user_id: user.id,
            username: user.username,
            role: user.userRole ?? 'unset',
            credit_level: user.cs,
            active_loans: user.nal,
            max_active_loans: user.mal,
            account_status: user.accountStatus ?? 'active',
            world_id: user.isWorldId,
            didit_kyc: user.isDidit ?? 'none',
            wallet: user.walletAddress ?? 'not connected',
            wallet_provider: user.walletProvider ?? 'none',
            telegram: user.telegramUsername ?? 'not linked',
            joined: user.createdAt
         },
         segments: [user.userRole ?? 'unset-role', user.walletAddress ? 'wallet-connected' : 'no-wallet']
      });
   }, [
      onTeamScreen,
      isAuthChecked,
      user?.id,
      user?.email,
      user?.username,
      user?.displayName,
      user?.userRole,
      user?.cs,
      user?.nal,
      user?.mal,
      user?.accountStatus,
      user?.isWorldId,
      user?.isDidit,
      user?.walletAddress,
      user?.walletProvider,
      user?.telegramUsername,
      user?.createdAt
   ]);

   // Logout: drop the thread so the next person on a shared phone — a normal case
   // for our borrowers — doesn't inherit the previous user's support history.
   const previousUserId = useRef<string>('');
   useEffect(() => {
      if (!isAuthChecked) return;
      const currentUserId = user?.id ?? '';
      if (previousUserId.current && !currentUserId) {
         // Signed out on a team screen: keep the old id, so the reset runs on the next normal screen.
         if (onTeamScreen) return;
         resetSupportSession();
      }
      previousUserId.current = currentUserId;
   }, [isAuthChecked, user?.id, onTeamScreen]);

   return SHOW_LAUNCHER_PREFIXES.some((prefix) => location.pathname.startsWith(prefix)) ? <MessengerChatButton /> : null;
}
