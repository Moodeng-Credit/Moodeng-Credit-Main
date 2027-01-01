import { cloneElement, isValidElement, type MouseEvent, type ReactElement, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { BellRing, Facebook, Loader2, MessageSquareText } from 'lucide-react';
import posthog from 'posthog-js';

import { useGeoCheck } from '@/hooks/useGeoCheck';
import { clarityEvent } from '@/lib/analytics/clarity';
import { usePushNotifications } from '@/hooks/usePushNotifications';

import {
   buildMessengerIntentLink,
   buildMessengerHandoffLink,
   buildMessengerVerifyLink,
   buildWhatsAppVerifyLink,
   isAndroidBrowser,
   isDesktopBrowser,
   MESSENGER_APP_CHAT_LINK,
   MESSENGER_PAGE_CHAT_LINK,
   MESSENGER_PAGE_ID,
   MESSENGER_PLAY_STORE_LINK,
   NO_MESSENGER_PARAM,
   WHATSAPP_BUSINESS_NUMBER,
   WHATSAPP_VERIFY_ENABLED
} from '@/config/contactVerification';
import MenuGuide from '@/components/MenuGuide';
import MessengerSwitchGuide from '@/components/MessengerSwitchGuide';
import { buildChromeUrl, detectInAppBrowser, isFacebookInApp, metaIosHost, setInAppNoticeHidden, watchForFailedHandOff } from '@/lib/inAppBrowser';
import { buildArmedUrl, copyTextFromTap, stripFbCode } from '@/lib/inAppHandoff';
import { loadMessengerLinkStyle } from '@/lib/messengerLinkStyle';
import { getLastPushFailure, type PushFailure } from '@/lib/push/webPushClient';
import { reportSignupStuck } from '@/lib/signupStuck';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { playSuccess } from '@/lib/uiSounds';
import { useReplayClass } from '@/components/motion/TapDelight';
import { MoodengFilm } from '@/components/waiting/MoodengFilm';
import { WAIT_FILMS } from '@/components/waiting/waitFilms';
import { CONNECT_HIPPOS, ConnectHero, GhostButton, LockedStepCard, OptionCard, PrimaryButton, StepLabel } from '@/views/dashboard/components/connectKit';
import CopyCodeButton from '@/views/dashboard/components/CopyCodeButton';
import DesktopMessengerCard from '@/views/dashboard/components/DesktopMessengerCard';
import NotificationsUnblockGuide from '@/views/dashboard/components/NotificationsUnblockGuide';
import TelegramRemindersCard from '@/views/dashboard/components/TelegramRemindersCard';
import ViberRemindersCard, { ComingSoonChannel } from '@/views/dashboard/components/ViberRemindersCard';
import WhatsAppRemindersCard from '@/views/dashboard/components/WhatsAppRemindersCard';

// End-of-application "how we reach you" step: a *verified* WhatsApp line OR a *verified* Facebook
// Messenger line — either one is enough, since not everyone uses WhatsApp. Both are platform-only
// and private, never shown to lenders. Sits between the bio step and the referral-gated
// video-call step in LoanRequestModal.
//
// Neither channel asks the borrower to type a code. They tap a link that carries a one-time code and
// the chat opens in the app they're already logged into:
//   * WhatsApp — wa.me pre-fills the code; whatsapp-webhook matches it when they hit send.
//   * Messenger — the m.me link launches SendPulse's "Confirm Facebook" flow with the code attached;
//     the flow calls sendpulse-messenger-verify, which matches it. Just opening the link is enough
//     (first-time chatters tap Facebook's own "Get Started" once). Not on Android: Chrome there never
//     opens m.me in Messenger (see MESSENGER_APP_CHAT_LINK), so Android borrowers get the code on
//     screen, one tap copies it and opens our chat, and they paste and send it.
//     Not on computers either (the code gets lost on the way to facebook.com/messages): they scan a QR
//     with their phone (MessengerHandoff) or paste the code into our chat here (DesktopMessengerCard).
// Both stamp the verified-at column plus an id we can message them on. This component polls those
// columns rather than trusting anything the client says — the point is a line we can prove works.
type Channel = 'whatsapp' | 'messenger';

/**
 * Moodeng listens for their message: her place on the "Confirming" card, and in a line of text. On the card she is
 * smaller on a narrow phone, so its words break where they always did and the card does not get taller.
 */
const LISTEN = { width: 'clamp(44px, calc(100vw - 313px), 64px)' };
const LISTEN_SMALL = { width: 48 };

// Inside TikTok's browser the Messenger button may not switch apps at all, so the paste card also
// spells out doing it by hand. The code is already copied; the card turns green once it's sent.
function TikTokMessengerSteps() {
   return (
      <div className="rounded-xl bg-[#f3f7ff] px-3 py-3 text-[14px] leading-[20px] text-[#26143f]">
         <p className="font-bold">Messenger didn&apos;t open?</p>
         <ol className="mt-1 list-decimal pl-5">
            <li>Leave TikTok and open <b>Messenger</b></li>
            <li>
               Search for <b>Moodeng Credit</b>
            </li>
            <li>
               <b>Paste</b> the code and tap <b>Send</b>, then come back here
            </li>
         </ol>
      </div>
   );
}

/** Messenger did not open: the other way in, at once, as one clear button (it was a single amber line people read past). */
function DidntOpenCard({ code, onPageLink }: { code: string; onPageLink: () => void }) {
   return (
      <div className="flex flex-col gap-2 rounded-2xl border-2 border-[#f0b44c] bg-[#fff8ec] px-4 py-3" data-testid="messenger-didnt-open">
         <p className="text-[16px] font-extrabold leading-[21px] text-[#26143f]">Messenger didn&apos;t open?</p>
         <p className="text-[14px] font-semibold leading-[19px] text-[#594d65]">
            Open our Facebook page, tap Message, and send this code: <b className="whitespace-nowrap text-[#26143f]">{code}</b>
         </p>
         <a
            href={MOODENG_FACEBOOK_PAGE_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onPageLink}
            className="flex min-h-[48px] items-center justify-center rounded-full border-2 border-[#0866FF] bg-white px-4 text-[15px] font-bold text-[#0866FF]"
         >
            Open our Facebook page
         </a>
         <p className="text-[13px] leading-[17px] text-[#594d65]">This page turns green by itself when we get your code.</p>
      </div>
   );
}

/**
 * Android, before anything went wrong: the same other way in, as one quiet line under the blue button. About half
 * of the taps on it never open Messenger (30 days to 2026-12-25), and until now this showed only after a failed try.
 */
function PageLinkLine({ onPageLink }: { onPageLink: () => void }) {
   return (
      <p className="flex flex-wrap items-center justify-center gap-x-1.5 text-center text-[14px] leading-[19px] text-[#594d65]" data-testid="messenger-page-link">
         <span>Messenger didn&apos;t open?</span>
         <a
            href={MOODENG_FACEBOOK_PAGE_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onPageLink}
            className="inline-flex min-h-[44px] items-center font-bold text-[#0866FF] underline underline-offset-2"
         >
            Open our Facebook page
         </a>
      </p>
   );
}

// Where this card is shown — sent with every analytics event so we can compare the flows.
export type ContactsStepSource = 'verify_review' | 'verify_declined' | 'loan_request' | 'connect' | 'connect_link';

// Every step of the "connect your Facebook" flow is logged to PostHog (contact_verify_*), so a stuck
// borrower's story is one query instead of a reconstruction from page views and DB timestamps, and
// we can see how often the first Messenger tap fails. Best-effort: analytics never blocks the flow.
const track = (event: string, properties: Record<string, unknown>) => {
   try {
      posthog.capture(event, properties);
   } catch {
      // Analytics unavailable (blocked, not initialised) — the flow carries on.
   }
};
const secondsSince = (startedAt: number | null) => (startedAt === null ? null : Math.round((Date.now() - startedAt) / 1000));

const SHOW_TYPED_CODE_AFTER_MS = 60_000;
// Coming back from Messenger still unconfirmed: give the bot a few seconds to land, then offer the
// backups right away instead of making them sit out the full minute. Meta doesn't guarantee the m.me
// code arrives (a first-time "Get Started", some Android Messenger versions), and one borrower
// left without ever seeing the backups.
const RETURN_GRACE_MS = 4_000;
// Messenger didn't really open: the page was hidden for less than this (a tab or app flashing open
// and shut — every failed Android attempt looked like this, 0.2–0.5s), or never hidden at all within
// NOT_OPENED_AFTER_MS of the tap. Either way, go straight to the backups instead of "keep waiting".
const BOUNCE_MS = 1_500;
// Reminders that fail to turn on this many times (not blocked — broken) stop blocking Continue.
const PUSH_FAILURES_BEFORE_OPTIONAL = 2;
const NOT_OPENED_AFTER_MS = 3_000;
const MOODENG_FACEBOOK_PAGE_URL = `https://www.facebook.com/${MESSENGER_PAGE_ID}`;

// ?msgr_country=ID stands in for the IP country (kept for the tab), so the Indonesian card can be
// tried from anywhere.
const COUNTRY_OVERRIDE_KEY = 'moodeng.msgrCountry';
const readCountryOverride = () => {
   try {
      const fromUrl = new URLSearchParams(window.location.search).get('msgr_country');
      if (fromUrl) window.sessionStorage.setItem(COUNTRY_OVERRIDE_KEY, fromUrl.toUpperCase());
      return window.sessionStorage.getItem(COUNTRY_OVERRIDE_KEY);
   } catch {
      return null;
   }
};
// Where Chrome lands when the Messenger app isn't installed: this same page, marked.
const noMessengerReturnUrl = () => {
   const url = new URL(window.location.href);
   url.searchParams.set(NO_MESSENGER_PARAM, '1');
   return url.toString();
};

// On Android without the Messenger app, the chat link opens Facebook's messages page in this same tab,
// so the borrower leaves the app. Remember the attempt so coming back lands on the same code instead
// of a fresh card (and a new code they haven't sent). Codes live 30 minutes.
const PENDING_KEY = 'moodeng.messengerVerifyPending';
// They live 30 minutes on the server: five less here, so a code never dies between the copy and the send.
export const MESSENGER_CODE_TTL_MS = 25 * 60 * 1000;
/** `at` = when the code was made, never when it was last opened: a code does not get younger. */
type PendingMessenger = { userId: string; code: string; link: string; at: number };

const readPending = (userId: string): PendingMessenger | null => {
   try {
      const raw = window.sessionStorage.getItem(PENDING_KEY);
      const pending = raw ? (JSON.parse(raw) as PendingMessenger) : null;
      return pending && pending.userId === userId && Date.now() - pending.at < MESSENGER_CODE_TTL_MS ? pending : null;
   } catch {
      return null;
   }
};
const writePending = (pending: PendingMessenger | null) => {
   try {
      if (pending) window.sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
      else window.sessionStorage.removeItem(PENDING_KEY);
   } catch {
      // Storage blocked: they just get a fresh card if they leave and come back.
   }
};

const openVerifyLink = (link: string) => {
   window.open(link, '_blank', 'noopener,noreferrer');
};

// iPhone/iPad. Opening m.me from script (after the code request) puts it in a NEW Safari tab: Messenger
// opens, but coming back to Safari lands on that leftover tab, and borrowers had to go "one step back"
// to find Moodeng again (Emma, 2026-10-12). So on iOS the code is fetched as soon as the card shows and
// the button is a real m.me link they tap: iOS hands it straight to Messenger and leaves this page as it
// was. Without Messenger installed it opens m.me in this tab, and coming back resumes the same code.
const isIOSBrowser = () =>
   /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// Codes live 30 minutes; a prepared one older than this is fetched fresh on the tap instead.
const PREPARED_CODE_TTL_MS = 20 * 60 * 1000;
// Onboarding: how long the green "Verified" shows before moving on to the success screen.
const AUTO_CONTINUE_MS = 900;

// Messenger counts as connected only with its ID when both lines are required (requireAllLines).
export const isMessengerLinked = (
   row: { messenger_verified_at?: string | null; messenger_psid?: string | null } | null | undefined,
   requireId: boolean
) => Boolean(row?.messenger_verified_at && (!requireId || row?.messenger_psid));

export default function ContactsStep({
   userId,
   onBack,
   onContinue,
   intro,
   whatsappEnabled = WHATSAPP_VERIFY_ENABLED,
   isSubmitting = false,
   source,
   backLabel = 'Back',
   requireReminders = false,
   requireAllLines = false
}: {
   userId: string;
   onBack: () => void;
   onContinue: () => void;
   // Replaces the default "so we can reach you" line — ConnectStep uses it for its "let's meet" pitch.
   intro?: ReactNode;
   // Facebook first: WhatsApp is hidden until a real business number is connected.
   whatsappEnabled?: boolean;
   // For existing borrowers this is the last step, so Continue fires the real loan submission. When
   // it does, the parent passes isSubmitting so the button disables + reads "Submitting…" instead of
   // sitting there inert during the network call (inviting a double-tap).
   isSubmitting?: boolean;
   source: ContactsStepSource;
   // The secondary button's label. /verify shows this card before the manual-review screen, where
   // "Back" would read oddly, so it passes "Skip for now".
   backLabel?: string;
   // Loan request for someone only email reaches (no working push, Messenger or WhatsApp): reminders
   // are required even where push can't work — WhatsApp instead, or "I don't have WhatsApp".
   requireReminders?: boolean;
   // Loan request (George, 2026-11-15): both lines are required, every time one is missing — a real
   // Messenger link (sent the code, so we hold their Messenger ID; a "verified" stamp from a hand
   // /confirm doesn't count) AND a confirmed WhatsApp. No "I don't have WhatsApp" way out. Once both
   // are saved on the account, the parent doesn't show this step again.
   requireAllLines?: boolean;
}) {
   const [whatsappVerified, setWhatsappVerified] = useState(false);
   // The confirmed WhatsApp number and test flag, so the page knows whether the bot will walk them
   // through Facebook on WhatsApp (it only does for +62 numbers and test accounts, whatsappFirst.ts).
   const [whatsappLine, setWhatsappLine] = useState<{ number: string | null; isTest: boolean } | null>(null);
   // No-WhatsApp reminders: a Viber number they haven't turned off, or a linked Telegram (chat_id).
   const [viberVerified, setViberVerified] = useState(false);
   const [telegramVerified, setTelegramVerified] = useState(false);
   const [messengerVerified, setMessengerVerified] = useState(false);
   const [startingChannel, setStartingChannel] = useState<Channel | null>(null);
   // The Messenger link we opened. Once set, the card shows a short "waiting" state with a button to
   // reopen it — a direct tap, which also rescues phones that block the async window.open below.
   const [messengerLink, setMessengerLink] = useState<string | null>(null);
   const [verifyError, setVerifyError] = useState('');
   const pollRef = useRef<number | null>(null);
   // Backup when the m.me link never reaches our bot (Facebook Lite, Messenger Lite, no Messenger app:
   // one borrower kept tapping "Open Messenger" and our Page never heard from them). After a
   // minute, show the code itself: sending it to the Page from anywhere runs the SendPulse "Confirm
   // Facebook (typed code)" flow (keyword trigger MDNG), which confirms the same Facebook account. The
   // poll below picks it up exactly like the link path.
   const [messengerCode, setMessengerCode] = useState<string | null>(null);
   const [showTypedCode, setShowTypedCode] = useState(false);
   // When the code on the card was made.
   const codeMadeAt = useRef(0);
   /** Too old: takes it off the card, gets a new one, true. Filled in further down (it needs the start of a new attempt). */
   const renewRef = useRef<(from: 'back' | 'open' | 'tap') => boolean>(() => false);
   // The code that is on their phone now. It stays, so "Copied" stays too; a new code starts at "Copy" again.
   const [copiedCode, setCopiedCode] = useState<string | null>(null);
   const codeCopied = copiedCode !== null && copiedCode === messengerCode;
   // The copy was refused (nothing copied): say so, and show how to copy it by hand.
   const [copyFailed, setCopyFailed] = useState(false);
   // iPhone in Facebook's browser: the "⋯ → Open in external browser" steps are showing.
   const [externalHowTo, setExternalHowTo] = useState(false);
   // Android: Facebook ignored "Or open in Chrome", so its own menu is the way. The code stays on the address after the
   // steps close too: people read them, tap "Got it", and only then open the menu.
   const [menuArmed, setMenuArmed] = useState(false);
   // Android: the app link did nothing (no Messenger app, or Messenger stuck) — say what to do instead.
   const [messengerDidntOpen, setMessengerDidntOpen] = useState(false);
   // Android: code first, then a direct tap on "Copy code & open Messenger" (see the comment at the top).
   const androidMessenger = isAndroidBrowser();
   // iPhone inside Facebook's / Instagram's own browser: the m.me link never reaches our bot there
   // (tapped, Messenger never came up, left). So it gets the Android card instead:
   // the code first, then "Copy code & open Messenger", plus a way out to Safari, where m.me works.
   const inAppInfo = useMemo(() => detectInAppBrowser(), []);
   const iosInAppMessenger =
      !androidMessenger && isIOSBrowser() && inAppInfo.isInApp && inAppInfo.appName !== null && inAppInfo.appName !== 'Messenger';
   const codeFirstMessenger = androidMessenger || iosInAppMessenger;
   // iPhone, the Facebook app itself (not Messenger, which says the same FBAN/FBIOS; see metaIosHost).
   // There the Messenger app link does nothing: George, 2026-10-18, tapped "Open Messenger" 9 times and
   // the page never left (auto-open ignored, contact_verify_not_opened each time); m.me didn't either
   // for a borrower. Copying does work there. So it gets copy → switch apps yourself → paste.
   // Messenger's own browser keeps the card below unchanged: there the same link works.
   const fbAppIos = iosInAppMessenger && metaIosHost() === 'facebook';
   // Facebook app: the picture guide for getting to our chat by hand (opens on its own after Copy).
   const [switchGuide, setSwitchGuide] = useState(false);
   // Android inside Facebook's / Messenger's own browser: a borrower who has chatted with our Page before
   // sends us nothing when the chat opens, so "say hi and you're connected" left them waiting (George,
   // 2026-10-18). There, pasting the code is the main step. Chrome keeps the say-hi wording: it works.
   const androidInApp = androidMessenger && inAppInfo.isInApp;
   // Indonesia (IP country from check-geo, or ?msgr_country=ID): WhatsApp-first sign-up, and on Android
   // Chrome the button is an intent that falls back to this page when Messenger isn't installed (see
   // buildMessengerIntentLink). Everyone else keeps today's steps and the plain app link.
   // Asked only where it changes something: onboarding, and Android Chrome's Messenger button.
   const geo = useGeoCheck(source !== 'connect' && !(androidMessenger && !androidInApp));
   const countryOverride = useMemo(() => readCountryOverride(), []);
   const indoCountry = (countryOverride ?? geo.countryCode) === 'ID';
   const noMessengerFallback = androidMessenger && !androidInApp && indoCountry;
   // Android inside Facebook's / Messenger's browser: the same step in Chrome, where Messenger opens far more often
   // (45 days to 2026-12-25: 158 of 236 taps in Chrome ended connected, 41 of 120 in Facebook's browser). It opens the
   // code's own page (/fb/<code>, no sign-in needed), and this page turns green by itself. Indonesia keeps its own steps.
   const chromeWayOut = androidMessenger && !indoCountry && isFacebookInApp(inAppInfo);
   // Indonesia: the bot may already have sent a Facebook code on WhatsApp, and a new code would cancel
   // it, so reuse it (start_or_reuse_messenger_code). Everyone else: a fresh code, as before.
   const requestMessengerCode = () =>
      indoCountry
         ? getSupabaseBrowserClient().rpc('start_or_reuse_messenger_code')
         : getSupabaseBrowserClient().rpc('start_contact_verification', { p_channel: 'messenger' });
   const androidChatLink = noMessengerFallback ? buildMessengerIntentLink(noMessengerReturnUrl()) : MESSENGER_APP_CHAT_LINK;
   // Chrome came back with ?nomsgr=1: the Messenger app isn't on this phone.
   const [noMessengerApp, setNoMessengerApp] = useState(false);
   // Either phone inside Facebook's / Messenger's browser: the short card.
   const inAppCard = androidInApp || iosInAppMessenger;
   // iPhone too: the Messenger link does open Messenger from there (George's iPhone, 2026-10-18); what
   // people miss is that they must paste the code. Both get the "📋 Code copied: paste it" card.
   // Their tap on "Copy code & open Messenger" copies the code and shows how to paste it, then opens
   // Messenger by itself after a short countdown (or at once if they tap). Facebook's Android browser
   // sometimes ignores an app link the page opens without a tap, so if the page is still showing a
   // moment later, the button asks for a tap instead.
   const [pasteCard, setPasteCard] = useState(false);
   const [pasteCountdown, setPasteCountdown] = useState<number | null>(null);
   const [autoOpenStuck, setAutoOpenStuck] = useState(false);
   const iosMessenger = !androidMessenger && !iosInAppMessenger && isIOSBrowser();
   // iPhone in Safari / Chrome: the m.me link opens our chat, but since our own Meta app took over (2026-12-14) the
   // code in it rarely reaches the bot, and they got connected far less often than Android. So the one tap now also
   // copies the code and notes the time, like Android: the bot connects them when they say anything within the
   // minute, and whoever comes back unconnected finds the paste card already open.
   const pasteShown = (androidInApp && pasteCard) || iosMessenger;
   const iosInAppCardShown = iosInAppMessenger && Boolean(messengerLink) && !messengerVerified && Boolean(messengerCode);
   // The card explains the in-app browser and offers Safari itself, so the global banner would only
   // cover it (it hid the Safari button and the steps in the 2026-10-14 preview).
   useEffect(() => {
      if (!iosInAppCardShown) return;
      setInAppNoticeHidden(true);
      return () => setInAppNoticeHidden(false);
   }, [iosInAppCardShown]);
   // While the "⋯ → Open in external browser" steps show, the address carries the code (?fbcode=):
   // Facebook's menu opens whatever address the page shows, and Safari, which can't see this browser's
   // sign-in, then lands on the code's own page instead of the home page (src/main.tsx).
   useEffect(() => {
      if (!(externalHowTo || menuArmed) || !messengerCode || messengerVerified) return;
      window.history.replaceState(window.history.state, '', buildArmedUrl(window.location.href, messengerCode));
      return () => window.history.replaceState(window.history.state, '', stripFbCode(window.location.href));
   }, [externalHowTo, menuArmed, messengerCode, messengerVerified]);
   useEffect(() => {
      if (externalHowTo) track('contact_verify_external_howto_shown', { source, channel: 'messenger', app: inAppInfo.appName });
   }, [externalHowTo, source, inAppInfo.appName]);
   // Computers: a QR for the phone plus copy-and-paste here (see isDesktopBrowser, DesktopMessengerCard).
   const desktopMessenger = !androidMessenger && !iosMessenger && isDesktopBrowser();
   // iOS: a code + m.me link ready before the tap (see isIOSBrowser above).
   const [preparedMessenger, setPreparedMessenger] = useState<{ code: string; link: string; at: number } | null>(null);
   const [tapAgain, setTapAgain] = useState(false);
   // Set once the tab is hidden after we open Messenger — i.e. they actually went there. Tracked by a
   // listener that exists from mount: the tab can hide before React re-renders after the tap.
   const leftForMessengerRef = useRef(false);
   const awaitingMessengerRef = useRef(false);
   // Analytics bookkeeping (refs: listeners outlive renders).
   const attemptsRef = useRef(0);
   const firstStartedAtRef = useRef<number | null>(null);
   const lastStartedAtRef = useRef<number | null>(null);
   const leftAtRef = useRef<number | null>(null);
   const openedAtRef = useRef<number | null>(null);
   const lastHiddenAtRef = useRef<number | null>(null);
   const lastChannelRef = useRef<Channel | null>(null);
   const confirmedTrackedRef = useRef(false);
   // Confirmed while they're on this screen (not a line verified earlier): onboarding moves on by itself.
   const [confirmedNow, setConfirmedNow] = useState(false);
   const backupTrackedRef = useRef(false);

   // Due-date reminders by push are required too, wherever the browser can do push. Some can't (an
   // iPhone that hasn't added Moodeng to its Home Screen, the Facebook/Messenger in-app browser):
   // those borrowers just don't see the reminders card and aren't blocked — Messenger and email still reach them.
   const push = usePushNotifications(userId);
   const [pushError, setPushError] = useState('');
   const pushOn = push.isSupported && push.permission === 'granted' && push.isSubscribed;
   // Blocked in the browser (they tapped "Block" on Chrome's prompt, often the one that pops up on its
   // own after sign-in): the site can't ask again, so a tap only ever said "blocked" and Continue stayed
   // locked. A borrower in October tapped it again and again. Reminders become optional
   // here, the card says how to unblock, and Messenger and email still reach them.
   // Some Android phones (Oppo, 2026-11-30) answer "denied" when asked while the site setting still reads
   // "ask" (notifications off for Chrome itself), so pushBlocked never turned true: reminders stayed
   // Required and Continue stayed locked after "Continue without reminders". A refused ask counts as
   // blocked until the page reloads (a reload after fixing phone settings asks again as normal).
   const [pushRefused, setPushRefused] = useState(false);
   const pushBlocked = push.isSupported && push.permission !== 'granted' && (push.permission === 'denied' || pushRefused);
   // Allowed, but this phone can't actually subscribe (Chrome's push service unreachable — e.g. no
   // working Google Play services). Every tap returns 'failed' before reaching our server, so
   // Continue stayed locked: a borrower in October kept tapping, gave up before booking the
   // call, and told the Page that reminders would not turn on. Two failures → reminders are optional.
   const [pushFailures, setPushFailures] = useState(0);
   // Why the last tap failed (Chrome refused vs. our save failed), for PostHog and the team alert.
   const lastPushFailureRef = useRef<PushFailure | null>(null);
   const pushUnavailable = pushFailures >= PUSH_FAILURES_BEFORE_OPTIONAL;
   const pushRequired = push.isSupported && !pushBlocked && !pushUnavailable;

   // Facebook is the required contact line. A WhatsApp line only counts here when the old "WhatsApp
   // instead of Messenger" card is switched on; otherwise WhatsApp is just the reminders channel below.
   const contactVerified = messengerVerified || (whatsappEnabled && whatsappVerified);

   // Where notifications can't work (no push at all here, blocked, or broken on this phone), offer
   // WhatsApp reminders instead. Recommended, not required: someone without WhatsApp still gets
   // Messenger and email. Off until the borrower_whatsapp_card_enabled setting is on (sending has its
   // own switch, borrower_whatsapp_enabled).
   const [whatsappRemindersEnabled, setWhatsappRemindersEnabled] = useState(false);
   useEffect(() => {
      let cancelled = false;
      (async () => {
         try {
            const { data } = await getSupabaseBrowserClient().rpc('get_whatsapp_reminders_enabled');
            if (!cancelled) setWhatsappRemindersEnabled(data === true);
         } catch {
            // Can't tell: leave WhatsApp reminders off, the step works as before.
         }
      })();
      return () => {
         cancelled = true;
      };
   }, []);
   // Viber reminders, offered after "I don't have WhatsApp" (borrower_viber_card_enabled, off until the
   // relay on George's Mac is running).
   const [viberRemindersEnabled, setViberRemindersEnabled] = useState(false);
   useEffect(() => {
      let cancelled = false;
      (async () => {
         try {
            const { data } = await getSupabaseBrowserClient().rpc('get_viber_reminders_enabled');
            if (!cancelled) setViberRemindersEnabled(data === true);
         } catch {
            // Can't tell: no Viber card, the step works as before.
         }
      })();
      return () => {
         cancelled = true;
      };
   }, []);
   // No-code (guest) sign-ups are anonymous sessions: they can't sign back in outside Facebook's browser
   // until their email is confirmed after approval, and confirming WhatsApp / Telegram / Viber sends them
   // to another app (a guest confirmed WhatsApp and never found the way back). Messenger is
   // their reminder line, so they get no "remind me on another app" card here.
   const [isGuest, setIsGuest] = useState(false);
   useEffect(() => {
      let cancelled = false;
      (async () => {
         try {
            const { data } = await getSupabaseBrowserClient().auth.getSession();
            if (!cancelled) setIsGuest(Boolean(data.session?.user?.is_anonymous));
         } catch {
            // Can't tell: treat as a normal account, the step works as before.
         }
      })();
      return () => {
         cancelled = true;
      };
   }, []);
   const pushCantWork = !push.isSupported || pushBlocked || pushUnavailable;
   // Sign-up asks for Facebook only (George, 2026-12-13): Messenger is all we need to book the call,
   // and every WhatsApp confirm is one more SendPulse contact. WhatsApp is asked after the team's ✅,
   // at the loan request (requireAllLines) and on moodeng.app/connect. Indonesia keeps WhatsApp first.
   const signUpFacebookOnly = source === 'connect' && !indoCountry;
   const offerWhatsAppReminders = whatsappRemindersEnabled && pushCantWork && !isGuest && !signUpFacebookOnly;
   // Loan request with a line missing: WhatsApp is its own required line (not just a reminder fallback),
   // shown even where push works, with no "I don't have WhatsApp" way out. Push stays as it was.
   // Not no-code guests (they can't get back from WhatsApp to the Facebook tab, #1387).
   const requireWhatsAppLine = requireAllLines && whatsappRemindersEnabled && !isGuest;
   // requireReminders: where push can't work, WhatsApp becomes required, with "I don't have WhatsApp" as
   // the way out so nobody is locked in (people kept tapping a reminder that could never turn on).
   // Without the WhatsApp card on, there's nothing else to ask for, so it's the old rule.
   const [skippedNoWhatsApp, setSkippedNoWhatsApp] = useState(false);
   // Onboarding (George, 18 Oct): we need one way to remind every borrower. Where notifications can't
   // work (Facebook's / Messenger's browser), that's WhatsApp, required like at loan time, with the same
   // "I don't have WhatsApp" way out. Confirming it also gives us their phone number.
   const remindersMandatory = requireReminders || source === 'connect';
   // Viber or Telegram on stands in for WhatsApp where notifications can't work.
   const otherReminderOn = viberVerified || telegramVerified;
   const whatsappRequired = requireWhatsAppLine
      ? !whatsappVerified
      : remindersMandatory && offerWhatsAppReminders && !whatsappVerified && !otherReminderOn && !skippedNoWhatsApp;
   const canContinue = contactVerified && (pushOn || !pushRequired) && !whatsappRequired;
   // One way to remind them at a time (George, 18–19 Oct). Where notifications work: the bell card.
   // Where they can't: WhatsApp; after "I don't have WhatsApp": Telegram, Viber (when its relay is on)
   // and SMS greyed out as coming soon. A linked Viber or Telegram replaces the WhatsApp card.
   const afterNoWhatsApp = offerWhatsAppReminders && skippedNoWhatsApp && !whatsappVerified;
   const showPushCard = (pushRequired || pushBlocked || pushUnavailable) && contactVerified && !offerWhatsAppReminders;
   // Indonesia's sign-up (George, 25 Oct): WhatsApp is step 1 (most have it; many lack the Messenger
   // app), then the bot sends the Facebook steps on WhatsApp. Facebook stays required, and unlocks once
   // WhatsApp is connected or they say they don't have it.
   // The bot only sends those steps to an Indonesian (+62) number or a test account. Someone in
   // Indonesia with another country's number (a visitor from abroad) got "Keep going on
   // WhatsApp" and no messages, so once their WhatsApp is confirmed they get the normal Facebook card.
   // No number known yet = keep the bot path (unchanged behaviour); only a known non-+62 number leaves it.
   const botWalksFacebook = !whatsappLine?.number || whatsappLine.isTest || whatsappLine.number.replace(/\D/g, '').startsWith('62');
   const indoWhatsAppFirst = indoCountry && source === 'connect' && !(whatsappVerified && !botWalksFacebook);
   const facebookLocked = indoWhatsAppFirst && !whatsappVerified && !skippedNoWhatsApp && !contactVerified;
   // Once WhatsApp is connected, the bot walks them through Facebook there, one message at a time
   // (whatsappFirst.ts), so the app shows no Messenger card that can't open without the Messenger app
   // (an Indonesian borrower got stuck there, 2026-10-26). It turns green on its own when the bot confirms Facebook (realtime below).
   const facebookOnWhatsApp = indoWhatsAppFirst && whatsappVerified && !skippedNoWhatsApp && !contactVerified;
   const showWhatsAppCard =
      contactVerified && !indoWhatsAppFirst && (requireWhatsAppLine || (offerWhatsAppReminders && !otherReminderOn && !skippedNoWhatsApp));
   const showTelegramCard = offerWhatsAppReminders && contactVerified && (telegramVerified || (afterNoWhatsApp && !viberVerified));
   const showViberCard =
      offerWhatsAppReminders && contactVerified && (viberVerified || (afterNoWhatsApp && viberRemindersEnabled && !telegramVerified));
   const showSmsComingSoon = afterNoWhatsApp && contactVerified && !otherReminderOn;
   // Two numbered steps whenever there's a reminders step: 1 Connect Facebook, 2 Payment reminders.
   // Step 2 stays locked until Facebook is connected, so nobody starts with reminders thinking that's
   // the Facebook step (WhatsApp in particular looks like a way to "reach you").
   const hasReminderStep = pushRequired || pushBlocked || pushUnavailable || offerWhatsAppReminders || requireWhatsAppLine;

   // Reminders can't turn on here — blocked, failing on this phone, or Facebook's browser on Android
   // (no push at all, but Chrome has it). Once they've connected Facebook, the bot messages them how
   // to fix it in Chrome/Safari and the team gets a heads-up (messenger-stuck-alerts, `reminders: true`), at most once a day.
   const remindersStuckReason: 'failed' | 'blocked' | 'in_app' | null = !contactVerified || pushOn || whatsappVerified || otherReminderOn
      ? null
      : pushUnavailable
        ? 'failed'
        : pushBlocked
          ? 'blocked'
          : androidMessenger && inAppInfo.isInApp && !push.isSupported
            ? 'in_app'
            : null;
   const remindersStuckReportedRef = useRef(false);
   useEffect(() => {
      if (!remindersStuckReason || remindersStuckReportedRef.current) return;
      remindersStuckReportedRef.current = true;
      const os = androidMessenger ? 'android' : isIOSBrowser() ? 'ios' : 'other';
      track('contact_push_stuck_reported', { source, reason: remindersStuckReason, os });
      reportSignupStuck('reminders', remindersStuckReason, os);
      void getSupabaseBrowserClient()
         .functions.invoke('messenger-stuck-alerts', {
            body: {
               reminders: true,
               reason: remindersStuckReason,
               os,
               failures: pushFailures || undefined,
               failure: lastPushFailureRef.current ?? undefined
            }
         })
         .catch(() => undefined);
   }, [remindersStuckReason, androidMessenger, source, pushFailures]);

   // Blocked: the card opens a picture guide to unblocking instead of a tap that can only fail.
   const [showUnblockGuide, setShowUnblockGuide] = useState(false);
   const [guideStillBlocked, setGuideStillBlocked] = useState(false);
   useEffect(() => {
      if (pushOn) setShowUnblockGuide(false);
   }, [pushOn]);

   // Returns whether reminders are on afterwards, so Continue can move on in the same tap.
   const handleEnablePush = async (): Promise<boolean> => {
      setPushError('');
      const outcome = await push.enable();
      const failure = outcome === 'failed' ? getLastPushFailure() : null;
      if (failure) lastPushFailureRef.current = failure;
      track('contact_push_outcome', {
         source,
         outcome,
         ...(failure ? { failure_stage: failure.stage, error_name: failure.errorName, error_message: failure.errorMessage } : {})
      });
      if (outcome === 'permission-denied') {
         setPushRefused(true);
         // Blocked in the browser: show how to unblock (the card now opens the guide), Continue stays open.
         setGuideStillBlocked(showUnblockGuide);
         setShowUnblockGuide(true);
      } else if (outcome === 'permission-dismissed') {
         setPushError('Tap Allow when your phone asks, so we can remind you before your due date.');
      } else if (outcome === 'failed') {
         const failures = pushFailures + 1;
         setPushFailures(failures);
         if (failures >= PUSH_FAILURES_BEFORE_OPTIONAL) {
            track('contact_push_unavailable', { source, failures });
            setPushError('');
         } else {
            setPushError("Couldn't turn on reminders — try once more.");
         }
      } else if (outcome === 'subscribed' || outcome === 'already-subscribed') {
         setPushFailures(0);
         return true;
      }
      return false;
   };
   // The "WhatsApp instead of Messenger" card, only when that option is switched on (WhatsApp reminders
   // have their own card below).
   const showWhatsApp = whatsappEnabled;

   // Pick up an already-verified line from a previous application — this is an account-level fact,
   // not a per-loan one, so a returning borrower shouldn't have to re-verify every time.
   useEffect(() => {
      let cancelled = false;
      (async () => {
         const { data } = await getSupabaseBrowserClient()
            .from('users')
            .select('whatsapp_verified_at, whatsapp_number, is_test, messenger_verified_at, messenger_psid, viber_verified_at, notif_viber, chat_id')
            .eq('id', userId)
            .maybeSingle();
         if (cancelled || !data) return;
         if (data.viber_verified_at && data.notif_viber !== false) setViberVerified(true);
         if (data.chat_id) setTelegramVerified(true);
         // requireReminders means WhatsApp can't reach them now (no linked contact, or they sent STOP), so
         // an old confirmation doesn't count: they send a fresh code.
         if (data.whatsapp_verified_at && !requireReminders) setWhatsappVerified(true);
         setWhatsappLine({ number: data.whatsapp_number ?? null, isTest: data.is_test === true });
         if (isMessengerLinked(data, requireAllLines)) {
            setMessengerVerified(true);
            return;
         }
         if (!iosMessenger) return;
         const [{ data: code, error }, linkStyle] = await Promise.all([requestMessengerCode(), loadMessengerLinkStyle()]);
         if (cancelled || error || !code) return;
         setPreparedMessenger({ code: String(code), link: buildMessengerVerifyLink(String(code), linkStyle), at: Date.now() });
      })();
      return () => {
         cancelled = true;
      };
      // Runs once per account: requestMessengerCode only picks the RPC, from the country at that moment.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [userId, iosMessenger, requireReminders, requireAllLines]);

   useEffect(() => {
      const onHide = () => {
         if (document.visibilityState !== 'hidden' || !awaitingMessengerRef.current) return;
         lastHiddenAtRef.current = Date.now();
         leftForMessengerRef.current = true;
         if (leftAtRef.current === null) {
            leftAtRef.current = Date.now();
            track('contact_verify_left_app', {
               source,
               channel: 'messenger',
               attempt: attemptsRef.current,
               seconds_since_start: secondsSince(lastStartedAtRef.current)
            });
         }
      };
      document.addEventListener('visibilitychange', onHide);
      return () => document.removeEventListener('visibilitychange', onHide);
   }, [source]);

   // Confirmed during this visit (not a line verified on an earlier application).
   useEffect(() => {
      if (confirmedTrackedRef.current || attemptsRef.current === 0) return;
      const channel = messengerVerified ? 'messenger' : whatsappEnabled && whatsappVerified ? 'whatsapp' : null;
      if (!channel) return;
      confirmedTrackedRef.current = true;
      setConfirmedNow(true);
      // Done waiting: a later app switch (e.g. to Settings for notifications) isn't a Messenger trip.
      awaitingMessengerRef.current = false;
      // Confirmed while they were still away (desktop tabs keep polling): log the return here, since
      // the return listener is gone once the line is verified.
      if (leftAtRef.current !== null) {
         track('contact_verify_returned', {
            source,
            channel: 'messenger',
            attempt: attemptsRef.current,
            seconds_away: secondsSince(leftAtRef.current),
            confirmed: true,
            confirmed_while_away: true
         });
         leftAtRef.current = null;
      }
      clarityEvent(`${channel}_connected`);
      track('contact_verify_confirmed', {
         source,
         channel,
         attempts: attemptsRef.current,
         seconds_since_first_start: secondsSince(firstStartedAtRef.current),
         seconds_since_last_start: secondsSince(lastStartedAtRef.current),
         left_app: leftForMessengerRef.current
      });
   }, [messengerVerified, whatsappVerified, whatsappEnabled, source]);

   // Live push from the database the moment the bot confirms (users is in the realtime publication,
   // and RLS limits it to their own row). The 3s poll and the on-return re-check stay as backups.
   useEffect(() => {
      if (contactVerified) return undefined;
      const client = getSupabaseBrowserClient();
      const channel = client
         .channel(`contact-verify:${userId}`)
         .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'users', filter: `id=eq.${userId}` }, (payload) => {
            const row = payload.new as {
               messenger_verified_at?: string | null;
               messenger_psid?: string | null;
               whatsapp_verified_at?: string | null;
               whatsapp_number?: string | null;
               is_test?: boolean | null;
            };
            if (isMessengerLinked(row, requireAllLines)) setMessengerVerified(true);
            // Only when the payload carries the number: a missing field must not drop a +62 borrower off the bot path.
            if ('whatsapp_number' in row) setWhatsappLine({ number: row.whatsapp_number ?? null, isTest: row.is_test === true });
            // requireReminders: the WhatsApp card watches for its own fresh confirmation instead.
            if (row.whatsapp_verified_at && !requireReminders) setWhatsappVerified(true);
         })
         .subscribe();
      return () => {
         void client.removeChannel(channel);
      };
   }, [userId, contactVerified, requireReminders, requireAllLines]);

   // Onboarding: confirmed while they're here → a beat to see the green check, then straight on to the
   // "Facebook connected!" screen, no extra tap. If reminders are still required, the reminders card
   // asks for that one tap first and this fires as soon as they're on.
   const onContinueRef = useRef(onContinue);
   useEffect(() => {
      onContinueRef.current = onContinue;
   }, [onContinue]);
   const autoContinueTimerRef = useRef<number | null>(null);
   useEffect(() => {
      // Not while the WhatsApp reminders offer is up: moving on by itself would hide it before they see it.
      if (source !== 'connect' || !confirmedNow || !canContinue || autoContinueTimerRef.current !== null) return;
      if (offerWhatsAppReminders && !whatsappVerified && !otherReminderOn) return;
      autoContinueTimerRef.current = window.setTimeout(() => {
         track('contact_verify_auto_continue', { source, attempts: attemptsRef.current, push_on: pushOn });
         onContinueRef.current();
      }, AUTO_CONTINUE_MS);
   }, [source, confirmedNow, canContinue, pushOn, offerWhatsAppReminders, whatsappVerified, otherReminderOn]);
   useEffect(
      () => () => {
         if (autoContinueTimerRef.current !== null) window.clearTimeout(autoContinueTimerRef.current);
      },
      []
   );
   const nudgeReminders = source === 'connect' && confirmedNow && pushRequired && !pushOn;

   const showBackup = useCallback(
      (reason: 'timeout' | 'returned_unconfirmed' | 'bounced' | 'not_opened' | 'resumed') => {
         setShowTypedCode(true);
         if (backupTrackedRef.current) return;
         backupTrackedRef.current = true;
         track('contact_verify_backup_shown', { source, channel: 'messenger', reason, attempts: attemptsRef.current });
         // The team sees why, too (signup_stuck_reports): until now this reason lived only in PostHog.
         reportSignupStuck('contact', reason, source);
      },
      [source]
   );

   const stopPolling = () => {
      if (pollRef.current) {
         window.clearInterval(pollRef.current);
         pollRef.current = null;
      }
   };
   useEffect(() => stopPolling, []);

   // Poll rather than wait for a page-visibility event — the borrower may switch apps for a while
   // before coming back, and we want the checkmark to appear the moment they do.
   const startPolling = useCallback((channel: Channel) => {
      stopPolling();
      pollRef.current = window.setInterval(async () => {
         const { data } = await getSupabaseBrowserClient()
            .from('users')
            .select('whatsapp_verified_at, whatsapp_number, is_test, messenger_verified_at, messenger_psid')
            .eq('id', userId)
            .maybeSingle();
         if (data?.whatsapp_verified_at) setWhatsappVerified(true);
         if (data?.whatsapp_number) setWhatsappLine({ number: data.whatsapp_number, isTest: data.is_test === true });
         if (isMessengerLinked(data, requireAllLines)) setMessengerVerified(true);
         const done = channel === 'whatsapp' ? data?.whatsapp_verified_at : isMessengerLinked(data, requireAllLines);
         if (done) stopPolling();
      }, 3000);
   }, [userId, requireAllLines]);

   // Back from a page that replaced this tab (Android without the Messenger app lands on Facebook's
   // messages page): pick the attempt back up with the same code showing, rather than a fresh card.
   useEffect(() => {
      const pending = readPending(userId);
      if (!pending) return;
      setMessengerLink(pending.link);
      setMessengerCode(pending.code);
      codeMadeAt.current = pending.at;
      awaitingMessengerRef.current = true;
      track('contact_verify_resumed', { source, channel: 'messenger', seconds_since_open: secondsSince(pending.at) });
      showBackup('resumed');
      startPolling('messenger');
   }, [userId, source, showBackup, startPolling]);

   // Verified (now or on an earlier application): nothing left to resume.
   useEffect(() => {
      if (messengerVerified) writePending(null);
   }, [messengerVerified]);

   // Chrome sent them back here because the Messenger app isn't installed (Indonesia only, see
   // buildMessengerIntentLink). The attempt itself resumes above with the same code.
   useEffect(() => {
      const url = new URL(window.location.href);
      if (url.searchParams.get(NO_MESSENGER_PARAM) !== '1') return;
      url.searchParams.delete(NO_MESSENGER_PARAM);
      window.history.replaceState(window.history.state, '', url.toString());
      setNoMessengerApp(true);
      track('contact_verify_no_messenger_app', { source, channel: 'messenger' });
      reportSignupStuck('contact', 'no_messenger_app', source);
   }, [source]);

   // Tapped, but the page never went to the background: Messenger didn't open at all.
   const armNotOpenedCheck = useCallback(() => {
      const openedAt = Date.now();
      openedAtRef.current = openedAt;
      window.setTimeout(() => {
         if (openedAtRef.current !== openedAt || document.visibilityState !== 'visible') return;
         if (lastHiddenAtRef.current !== null && lastHiddenAtRef.current >= openedAt) return;
         track('contact_verify_not_opened', { source, channel: 'messenger', attempt: attemptsRef.current, android: isAndroidBrowser() });
         reportSignupStuck('contact', 'not_opened', source);
         setMessengerDidntOpen(true);
         showBackup('not_opened');
      }, NOT_OPENED_AFTER_MS);
   }, [source, showBackup]);

   useEffect(() => {
      if (!messengerLink || messengerVerified) return;
      const timer = window.setTimeout(() => showBackup('timeout'), SHOW_TYPED_CODE_AFTER_MS);
      return () => window.clearTimeout(timer);
   }, [messengerLink, messengerVerified, showBackup]);

   // Mobile browsers freeze the 3s poll above while the borrower is away in Messenger, so the
   // checkmark can lag — or never appear if they come back to a still-frozen tab and then close it.
   // Re-check the instant the app tab is shown or focused again: this is what actually makes the
   // card flip to "Verified the moment they return", which the poll alone only promises.
   // Back from Messenger and still not confirmed → show the backups after a short grace (the card
   // flips to Verified instead if the bot lands in the meantime).
   useEffect(() => {
      if (!messengerLink || messengerVerified) return;
      let graceTimer: number | null = null;
      const recheck = async () => {
         if (document.visibilityState !== 'visible') return;
         const { data } = await getSupabaseBrowserClient()
            .from('users')
            .select('whatsapp_verified_at, whatsapp_number, is_test, messenger_verified_at, messenger_psid')
            .eq('id', userId)
            .maybeSingle();
         if (data?.whatsapp_verified_at) setWhatsappVerified(true);
         if (data?.whatsapp_number) setWhatsappLine({ number: data.whatsapp_number, isTest: data.is_test === true });
         let bounced = false;
         if (leftAtRef.current !== null) {
            const awayMs = Date.now() - leftAtRef.current;
            bounced = awayMs < BOUNCE_MS;
            track('contact_verify_returned', {
               source,
               channel: 'messenger',
               attempt: attemptsRef.current,
               seconds_away: secondsSince(leftAtRef.current),
               away_ms: awayMs,
               bounced,
               android: isAndroidBrowser(),
               confirmed: isMessengerLinked(data, requireAllLines)
            });
            leftAtRef.current = null;
         }
         if (isMessengerLinked(data, requireAllLines)) {
            setMessengerVerified(true);
            playSuccess();
            return;
         }
         if (bounced) {
            showBackup('bounced');
            return;
         }
         if (leftForMessengerRef.current && graceTimer === null) {
            graceTimer = window.setTimeout(() => showBackup('returned_unconfirmed'), RETURN_GRACE_MS);
         }
      };
      document.addEventListener('visibilitychange', recheck);
      window.addEventListener('focus', recheck);
      return () => {
         document.removeEventListener('visibilitychange', recheck);
         window.removeEventListener('focus', recheck);
         if (graceTimer !== null) window.clearTimeout(graceTimer);
      };
   }, [messengerLink, messengerVerified, userId, source, showBackup, requireAllLines]);

   const reopenMessenger = (location: 'card' | 'backup') => {
      if (!messengerLink || renewRef.current('tap')) return;
      track('contact_verify_reopen_tapped', { source, channel: 'messenger', location, attempts: attemptsRef.current });
      leftAtRef.current = null;
      if (messengerCode) writePending({ userId, code: messengerCode, link: messengerLink, at: codeMadeAt.current });
      armNotOpenedCheck();
      // iOS: rendered as a real link, which opens Messenger by itself (see isIOSBrowser).
      if (!iosMessenger) openVerifyLink(messengerLink);
   };

   // The tap time lets the bot connect them by timing (sendpulse-events) when they open the chat without sending the
   // code. Best-effort: the code still works if this never lands.
   const stampChatOpened = () => {
      void getSupabaseBrowserClient()
         .rpc('mark_messenger_chat_opened')
         .then(({ error }) => {
            if (error) console.error('mark_messenger_chat_opened failed', error.message);
         });
   };

   // `code`: only for the iPhone tap, where the code is not in the state yet.
   const copyMessengerCode = async (via: 'copy_button' | 'open_chat' | 'page_link' | 'link_tap', code = messengerCode) => {
      if (!code || (code === messengerCode && renewRef.current('tap'))) return;
      // Straight from the tap: Facebook's iPhone browser refuses the modern copy call (Emma, 2026-10-17),
      // so copyTextFromTap tries the old one first, and tells us whether anything was copied.
      const result = await copyTextFromTap(code);
      track('contact_verify_code_copied', { source, channel: 'messenger', attempts: attemptsRef.current, via, ok: result.ok, method: result.method });
      setCopyFailed(!result.ok);
      if (result.ok) {
         setCopiedCode(code);
      }
   };

   // Android: the borrower's own tap on the chat link, so copying is allowed and Messenger opens. The
   // link navigates by itself; this only copies the code and keeps the attempt for when they're back.
   const openMessengerChat = (event?: MouseEvent<HTMLAnchorElement>, link: string = MESSENGER_APP_CHAT_LINK, auto = false) => {
      if (!messengerCode) return;
      if (renewRef.current('tap')) return event?.preventDefault();
      track('contact_verify_open_chat_tapped', {
         source,
         channel: 'messenger',
         attempts: attemptsRef.current,
         desktop: desktopMessenger,
         auto,
         no_messenger_fallback: link.startsWith('intent://')
      });
      setMessengerDidntOpen(false);
      // Copying needs a tap; the automatic open after the countdown relies on the earlier one. A tap
      // also ends the countdown (the automatic open keeps it at 0, so its "still here?" check runs).
      if (!auto) {
         setPasteCountdown(null);
         void copyMessengerCode('open_chat');
      }
      stampChatOpened();
      leftAtRef.current = null;
      awaitingMessengerRef.current = true;
      writePending({ userId, code: messengerCode, link, at: codeMadeAt.current });
      armNotOpenedCheck();
   };

   // The code goes with them: on our Facebook page all that is left is Message, paste, send.
   const pageLinkTapped = () => {
      track('contact_verify_page_link_tapped', { source, channel: 'messenger', attempts: attemptsRef.current, didnt_open: messengerDidntOpen });
      // iPhone inside Facebook's / Instagram's browser: only counted, as before.
      if (!messengerCode || !(androidMessenger || iosMessenger) || renewRef.current('tap')) return;
      // They chose the page: Messenger must not open on top of it when the countdown ends.
      setPasteCountdown(null);
      void copyMessengerCode('page_link');
      // Same as the blue button: the tap time lets the bot connect them when they only say hi, and the saved attempt
      // brings the code back if the phone dropped this page while they were away.
      stampChatOpened();
      awaitingMessengerRef.current = true;
      writePending({ userId, code: messengerCode, link: messengerLink ?? MESSENGER_APP_CHAT_LINK, at: codeMadeAt.current });
   };

   // Android in Facebook's browser → Chrome. Facebook sometimes drops the link without a word: then show its own menu
   // ("Open in external browser"), which opens this address with the code on it (see the ?fbcode effect above).
   const chromeWayOutTapped = () => {
      track('contact_verify_open_in_chrome_tapped', { source, channel: 'messenger', app: inAppInfo.appName });
      setPasteCountdown(null);
      awaitingMessengerRef.current = true;
      watchForFailedHandOff(() => {
         track('contact_verify_open_in_chrome_ignored', { source, channel: 'messenger', app: inAppInfo.appName });
         setMenuArmed(true);
         setExternalHowTo(true);
      });
   };

   // Android in Facebook's browser: the first tap copies the code and shows the paste card; Messenger
   // opens on its own when the countdown ends.
   const showPasteCard = () => {
      if (!messengerCode || renewRef.current('tap')) return;
      void copyMessengerCode('open_chat');
      track('contact_verify_paste_card_shown', { source, channel: 'messenger', attempts: attemptsRef.current });
      setAutoOpenStuck(false);
      setPasteCard(true);
      setPasteCountdown(3);
   };

   // iPhone in the Facebook app: copy and show the "go to Messenger yourself" steps. Nothing opens (the
   // app ignores it), so no countdown. The tap stamp still lets the bot connect them by timing
   // (sendpulse-events) if they open our chat without sending the code.
   const copyForFacebookApp = () => {
      if (!messengerCode || renewRef.current('tap')) return;
      void copyMessengerCode('copy_button');
      if (!pasteCard) {
         track('contact_verify_paste_card_shown', { source, channel: 'messenger', attempts: attemptsRef.current, ios_host: 'facebook' });
         stampChatOpened();
      }
      awaitingMessengerRef.current = true;
      // Where Messenger's browser opens our chat after the tap, this shows how to get there.
      if (!pasteCard) setSwitchGuide(true);
      setPasteCard(true);
   };
   useEffect(() => {
      if (pasteCountdown === null) return undefined;
      if (pasteCountdown > 0) {
         const timer = window.setTimeout(() => setPasteCountdown((n) => (n === null ? null : n - 1)), 1000);
         return () => window.clearTimeout(timer);
      }
      openMessengerChat(undefined, MESSENGER_APP_CHAT_LINK, true);
      window.location.href = MESSENGER_APP_CHAT_LINK;
      const stuck = window.setTimeout(() => {
         if (document.visibilityState === 'visible') {
            track('contact_verify_auto_open_ignored', { source, channel: 'messenger' });
            reportSignupStuck('contact', 'auto_open_ignored', source);
            setAutoOpenStuck(true);
         }
      }, 2000);
      return () => window.clearTimeout(stuck);
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [pasteCountdown]);

   // Messenger is opening (or about to): remember the attempt and start watching for the bot.
   const beginMessengerWait = (code: string, link: string, flow: 'link' | 'link_tap', madeAt: number) => {
      codeMadeAt.current = madeAt;
      attemptsRef.current += 1;
      lastStartedAtRef.current = Date.now();
      firstStartedAtRef.current ??= lastStartedAtRef.current;
      lastChannelRef.current = 'messenger';
      leftAtRef.current = null;
      track('contact_verify_started', {
         source,
         channel: 'messenger',
         attempt: attemptsRef.current,
         is_android: false,
         is_ios: iosMessenger,
         in_app_browser: /FBAN|FBAV|FB_IAB|Instagram|Messenger/i.test(navigator.userAgent),
         flow
      });
      setMessengerLink(link);
      setMessengerCode(code);
      leftForMessengerRef.current = false;
      awaitingMessengerRef.current = true;
      writePending({ userId, code, link, at: madeAt });
      armNotOpenedCheck();
      startPolling('messenger');
   };

   // iOS: the tap on the prepared m.me link. The browser follows the link itself (straight into
   // Messenger); a stale code falls back to the normal start.
   const tapPreparedMessenger = (event: MouseEvent<HTMLElement>) => {
      if (!preparedMessenger || Date.now() - preparedMessenger.at > PREPARED_CODE_TTL_MS) {
         event.preventDefault();
         void handleVerify('messenger');
         return;
      }
      track('contact_verify_tapped', { source, channel: 'messenger', attempt: attemptsRef.current + 1 });
      clarityEvent('tapped_connect_messenger');
      setVerifyError('');
      beginMessengerWait(preparedMessenger.code, preparedMessenger.link, 'link_tap', preparedMessenger.at);
      // Still inside the tap, before the browser follows the link: copying needs it.
      void copyMessengerCode('link_tap', preparedMessenger.code);
      stampChatOpened();
      track('contact_verify_paste_card_shown', { source, channel: 'messenger', attempts: attemptsRef.current, ios_browser: true });
      setPreparedMessenger(null);
      setTapAgain(false);
   };

   const handleVerify = async (channel: Channel, renewal = false) => {
      // The tap itself, before the code request: a slow or failed start would otherwise leave no trace.
      if (!renewal) {
         track('contact_verify_tapped', { source, channel, attempt: attemptsRef.current + 1 });
         clarityEvent(`tapped_connect_${channel}`);
      }
      setVerifyError('');
      setStartingChannel(channel);
      try {
         // WhatsApp keeps its original entry point (unchanged, already proven in prod); Messenger
         // uses the generic starter with its channel.
         const { data: code, error } =
            channel === 'whatsapp' ? await getSupabaseBrowserClient().rpc('start_whatsapp_verification') : await requestMessengerCode();
         if (error || !code) throw error ?? new Error('No code returned');
         if (channel === 'messenger') codeMadeAt.current = Date.now();

         const link = channel === 'whatsapp' ? buildWhatsAppVerifyLink(code) : buildMessengerVerifyLink(String(code), await loadMessengerLinkStyle());
         if (channel === 'messenger' && iosMessenger) {
            // iOS without a prepared code (it failed or went stale): opening now, from script, would land
            // in a new tab. Make the card the real link instead and ask for one more tap.
            setPreparedMessenger({ code: String(code), link, at: Date.now() });
            setTapAgain(true);
            return;
         }
         attemptsRef.current += 1;
         lastStartedAtRef.current = Date.now();
         firstStartedAtRef.current ??= lastStartedAtRef.current;
         lastChannelRef.current = channel;
         leftAtRef.current = null;
         track('contact_verify_started', {
            source,
            channel,
            attempt: attemptsRef.current,
            is_android: /android/i.test(navigator.userAgent),
            is_ios: /iphone|ipad|ipod/i.test(navigator.userAgent),
            in_app_browser: /FBAN|FBAV|FB_IAB|Instagram|Messenger/i.test(navigator.userAgent),
            is_desktop: desktopMessenger,
            ios_in_app: iosInAppMessenger ? inAppInfo.appName : null,
            ios_host: metaIosHost(),
            flow: channel === 'messenger' && codeFirstMessenger ? 'paste_code' : channel === 'messenger' && desktopMessenger ? 'qr' : 'link'
         });
         if (channel === 'messenger' && desktopMessenger) {
            // Nothing opens: the card shows the QR (for their phone) and the code to paste here.
            setMessengerLink(MESSENGER_PAGE_CHAT_LINK);
            setMessengerCode(String(code));
            leftForMessengerRef.current = false;
            awaitingMessengerRef.current = true;
            writePending({ userId, code: String(code), link: MESSENGER_PAGE_CHAT_LINK, at: Date.now() });
            track('contact_verify_qr_shown', { source, channel: 'messenger', attempt: attemptsRef.current });
            startPolling(channel);
            return;
         }
         if (channel === 'messenger' && codeFirstMessenger) {
            // Nothing opens yet: the card now shows the code and the button that opens our chat.
            setMessengerLink(MESSENGER_APP_CHAT_LINK);
            setMessengerCode(String(code));
            leftForMessengerRef.current = false;
            awaitingMessengerRef.current = true;
            writePending({ userId, code: String(code), link: MESSENGER_APP_CHAT_LINK, at: Date.now() });
            startPolling(channel);
            return;
         }
         if (channel === 'messenger') {
            setMessengerLink(link);
            setMessengerCode(String(code));
            leftForMessengerRef.current = false;
            awaitingMessengerRef.current = true;
            writePending({ userId, code: String(code), link, at: Date.now() });
            if (!renewal) armNotOpenedCheck();
         }
         // A renewed code never opens anything by itself: only their tap does.
         if (!renewal) openVerifyLink(link);
         startPolling(channel);
      } catch (err) {
         console.error(`start verification failed (${channel})`, err);
         track('contact_verify_start_failed', { source, channel });
         if (channel === 'messenger') reportSignupStuck('contact', 'start_failed', source);
         setVerifyError("Couldn't start verification — try again in a moment.");
      } finally {
         setStartingChannel(null);
      }
   };

   // A code dies after 30 minutes. The card kept showing it, and what they pasted then was refused without a word here. So an
   // old one leaves the screen at once, and a new one comes: when they are back on the page, while the page stays open, and
   // on a tap that would have copied or opened the old one.
   const renewing = useRef(false);
   const codeIsOld = () => Boolean(messengerCode) && !messengerVerified && Date.now() - codeMadeAt.current >= MESSENGER_CODE_TTL_MS;
   const renewOldCode = (from: 'back' | 'open' | 'tap'): boolean => {
      if (!codeIsOld()) return false;
      if (renewing.current) return true;
      renewing.current = true;
      track('contact_verify_code_renewed', { source, channel: 'messenger', from, minutes_old: Math.round((Date.now() - codeMadeAt.current) / 60_000) });
      writePending(null);
      setPasteCountdown(null);
      setPasteCard(false);
      setExternalHowTo(false);
      setMenuArmed(false);
      setMessengerDidntOpen(false);
      setShowTypedCode(false);
      setMessengerCode(null);
      setMessengerLink(null);
      void (async () => {
         // Connected in the meantime (they sent it in time): nothing to renew.
         const { data } = await getSupabaseBrowserClient()
            .from('users')
            .select('messenger_verified_at, messenger_psid')
            .eq('id', userId)
            .maybeSingle();
         if (isMessengerLinked(data, requireAllLines)) setMessengerVerified(true);
         else await handleVerify('messenger', true);
      })()
         .catch(() => undefined)
         .finally(() => {
            renewing.current = false;
         });
      return true;
   };
   renewRef.current = renewOldCode;
   useEffect(() => {
      if (!messengerCode || messengerVerified) return undefined;
      const back = () => {
         if (document.visibilityState === 'visible') renewRef.current('back');
      };
      document.addEventListener('visibilitychange', back);
      window.addEventListener('focus', back);
      window.addEventListener('pageshow', back);
      const timer = window.setInterval(() => renewRef.current('open'), 30_000);
      return () => {
         document.removeEventListener('visibilitychange', back);
         window.removeEventListener('focus', back);
         window.removeEventListener('pageshow', back);
         window.clearInterval(timer);
      };
   }, [messengerCode, messengerVerified]);

   // Facebook done, only reminders left (2026-10-31: two Android borrowers sat on a greyed-out Continue
   // under the green check and left): Continue itself turns reminders on, then moves on. Chrome needs a
   // tap to ask, so this is the tap. Blocked or broken phones fall back to the cards as before.
   const continueTurnsOnPush = contactVerified && pushRequired && !pushOn && !whatsappRequired;

   const handleContinue = async () => {
      if (continueTurnsOnPush) {
         track('contact_push_continue_tapped', { source });
         if (!(await handleEnablePush())) return;
         // Don't let the auto-continue fire a second onContinue once pushOn flips.
         autoContinueTimerRef.current = -1;
         track('contact_verify_continue', { source, channel: messengerVerified ? 'messenger' : 'whatsapp', push_on: true });
         onContinue();
         return;
      }
      if (!canContinue) return;
      track('contact_verify_continue', { source, channel: messengerVerified ? 'messenger' : 'whatsapp', push_on: pushOn });
      onContinue();
   };

   const handleBack = () => {
      track('contact_verify_back', { source, contact_verified: contactVerified, attempts: attemptsRef.current, label: backLabel });
      onBack();
   };

   // The hippo follows the step (George, 18 Oct): code copied → Facebook connected → turn on
   // notifications, or WhatsApp reminders where notifications can't work.
   const stateHippo = !contactVerified
      ? pasteCard
         ? CONNECT_HIPPOS.codeCopied
         : null
      : pushOn || whatsappVerified
        ? CONNECT_HIPPOS.connected
        : offerWhatsAppReminders
          ? CONNECT_HIPPOS.whatsapp
          : pushRequired
            ? CONNECT_HIPPOS.notifications
            : CONNECT_HIPPOS.connected;
   // A caller's own hero (onboarding) keeps its words; only the default waving hippo is swapped.
   const defaultHero = Boolean(intro && isValidElement<{ image?: string }>(intro) && intro.type === ConnectHero && intro.props.image === CONNECT_HIPPOS.hello);
   const hero =
      indoWhatsAppFirst && !skippedNoWhatsApp && !contactVerified && defaultHero && isValidElement(intro)
         ? cloneElement(intro as ReactElement<{ image?: string; title?: string; subtitle?: string }>, {
              image: CONNECT_HIPPOS.whatsapp,
              title: whatsappVerified ? 'Keep going on WhatsApp' : 'Connect WhatsApp to get started',
              subtitle: whatsappVerified
                 ? 'We’re sending you each step there. Stay in WhatsApp and follow along.'
                 : 'We’ll guide you through everything on WhatsApp, step by step.'
           })
         : defaultHero && stateHippo && isValidElement(intro)
           ? cloneElement(intro as ReactElement<{ image?: string }>, { image: stateHippo })
           : intro;
   // Onboarding page (2026-11-15: an Android borrower had both steps green but Continue sat below the
   // fold and the page wouldn't scroll). This box used to be its own scroller with overscroll-contain,
   // but the page grows to fit it, so it never scrolled — and the contain setting swallowed the swipe
   // instead of passing it to the page. Here the page scrolls, Continue is pinned to the bottom, and
   // a short line says she's connected.
   const onboardingPage = source === 'connect';
   const pinContinue = onboardingPage && (canContinue || continueTurnsOnPush);

   // A green "done" card does nothing by itself, and people tap it to find out what's next (PostHog,
   // Nov 2026: 13 people a week). So the tap shakes the next thing to do: Continue once it can be
   // tapped, otherwise the reminders card still waiting below.
   const continueNudge = useReplayClass<HTMLDivElement>();
   const remindersNudge = useReplayClass<HTMLDivElement>();
   const pointAtNextStep = (card: string) => {
      const toContinue = canContinue || continueTurnsOnPush || !remindersNudge.ref.current?.childElementCount;
      track('contact_done_card_tapped', { source, card, next: toContinue ? 'continue' : 'reminders' });
      const target = toContinue ? continueNudge : remindersNudge;
      target.ref.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      target.play('connect-shake');
   };

   return (
      <div
         className={`flex flex-1 flex-col gap-4 px-5 pt-5 text-md-b2 text-md-heading ${
            onboardingPage ? (pinContinue ? '' : 'pb-5') : 'min-h-0 overflow-y-auto overscroll-contain pb-5'
         }`}
      >
         {hero ?? (
            <ConnectHero image={stateHippo ?? CONNECT_HIPPOS.hello} subtitle="Only Moodeng sees this — never moo-lenders." title="How can we reach you?" />
         )}

         {indoWhatsAppFirst ? (
            <>
               <StepLabel done={whatsappVerified} n={1} text="Connect WhatsApp" />
               <WhatsAppRemindersCard
                  onVerified={() => setWhatsappVerified(true)}
                  required
                  source={source}
                  userId={userId}
                  variant="connect"
                  verified={whatsappVerified}
               />
               {facebookLocked ? (
                  <button
                     className="self-center text-md-b3 font-[590] text-[#877897] underline"
                     onClick={() => {
                        track('contact_whatsapp_first_skipped', { source });
                        setSkippedNoWhatsApp(true);
                     }}
                     type="button"
                  >
                     I don&apos;t have WhatsApp
                  </button>
               ) : null}
            </>
         ) : null}
         {hasReminderStep || indoWhatsAppFirst ? (
            <StepLabel
               done={contactVerified}
               n={indoWhatsAppFirst ? 2 : 1}
               text={indoWhatsAppFirst && !skippedNoWhatsApp ? 'Connect Facebook on WhatsApp' : 'Connect Facebook'}
            />
         ) : null}
         {facebookLocked ? (
            <LockedStepCard
               hint="Unlocks after step 1"
               onTap={() => track('contact_locked_card_tapped', { source, card: 'facebook' })}
               icon={<Facebook aria-hidden="true" className="size-9 text-[#0866FF]" strokeWidth={2} />}
               title="Connect Facebook"
            />
         ) : facebookOnWhatsApp ? (
            <div aria-live="polite" className="flex w-full flex-col gap-3 rounded-[18px] border-2 border-[#25D366] bg-[#eefbf2] px-4 py-4 text-left">
               <span className="flex items-center gap-2 text-[18px] font-bold leading-[22px] text-[#1f7a3d]">
                  <i aria-hidden="true" className="fab fa-whatsapp text-[26px] leading-none text-[#25D366]" />
                  Continue on WhatsApp
               </span>
               <p className="text-[15px] leading-[21px] text-[#2f4a37]">
                  We sent you a message on WhatsApp. Open it and follow the steps one by one. You don’t need to do anything here.
               </p>
               <a
                  className="flex h-12 items-center justify-center rounded-full bg-[#25D366] text-[16px] font-bold text-white"
                  href={`https://wa.me/${WHATSAPP_BUSINESS_NUMBER}`}
                  onClick={() => track('contact_whatsapp_first_open_chat', { source })}
                  rel="noreferrer"
                  target="_blank"
               >
                  Open WhatsApp
               </a>
               <p className="flex items-center gap-2 text-[13px] leading-[18px] text-[#5b6b60]">
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                  This page moves on by itself when you’re done.
               </p>
            </div>
         ) : (
            <>

               {showWhatsApp ? (
                  <OptionCard
                     badge="1 tap"
                     disabled={startingChannel !== null}
                     done={whatsappVerified}
                     doneLabel="Verified"
                     icon={<i aria-hidden="true" className="fab fa-whatsapp text-[38px] leading-none text-[#25D366]" />}
                     onClick={() => handleVerify('whatsapp')}
                     onDoneTap={() => pointAtNextStep('whatsapp')}
                     subtitle={startingChannel === 'whatsapp' ? 'Opening WhatsApp…' : 'Just hit send — nothing to type'}
                     title="WhatsApp"
                  />
               ) : null}

               {messengerLink && !messengerVerified && (codeFirstMessenger || iosMessenger) && messengerCode ? (
                  <div
                     aria-live="polite"
                     className="flex w-full flex-col gap-3 rounded-[18px] border-2 border-[#c9bdf5] bg-[#f6f2ff] px-4 py-4 text-left"
                  >
                     <span className="text-[18px] font-bold leading-[22px] text-[#4c239f]">Connect on Messenger</span>
                     {fbAppIos ? (
                        <>
                           {/* iPhone inside the Facebook app (not Messenger): nothing on the page can open Messenger
                               from there, so there's no "open" button that does nothing. They copy, switch to the
                               Messenger app themselves, paste, and come back: Facebook keeps this page meanwhile, and
                               it turns green on its own (realtime + poll + the re-check when it's shown again). */}
                           {pasteCard ? null : (
                              <>
                                 <p className="rounded-xl bg-white px-3 py-2 text-[14px] font-semibold leading-[19px] text-[#594d65]">
                                    Send this code to us on Messenger.
                                 </p>
                                 <code className="select-all rounded-lg bg-white px-3 py-3 text-center text-[24px] font-bold tracking-wide text-md-heading">
                                    {messengerCode}
                                 </code>
                              </>
                           )}
                           {pasteCard ? (
                              <div className="flex flex-col gap-3 rounded-2xl border-2 border-[#0866FF] bg-white px-4 py-4">
                                 <p className="text-[18px] font-extrabold leading-[23px] text-[#26143f]">
                                    {copyFailed ? 'Press and hold to copy: ' : '📋 Code copied: '}
                                    <span className="select-all whitespace-nowrap">{messengerCode}</span>
                                 </p>
                                 <p className="text-[16px] font-semibold leading-[22px] text-[#26143f]">
                                    <b>Paste</b> it in our chat, then <b>Send</b>.
                                 </p>
                                 <button
                                    type="button"
                                    onClick={() => {
                                       track('contact_verify_switch_guide_shown', { source, channel: 'messenger', ios_host: 'facebook' });
                                       setSwitchGuide(true);
                                    }}
                                    className="flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-[#0866FF] px-4 text-[16px] font-bold text-white"
                                 >
                                    <Facebook aria-hidden="true" className="size-5" strokeWidth={2.5} />
                                    How to open Messenger
                                 </button>
                              </div>
                           ) : (
                              <button
                                 type="button"
                                 onClick={copyForFacebookApp}
                                 className="flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-[#0866FF] px-4 text-[16px] font-bold text-white"
                              >
                                 <Facebook aria-hidden="true" className="size-5" strokeWidth={2.5} />
                                 Copy code
                              </button>
                           )}
                           {switchGuide ? <MessengerSwitchGuide code={messengerCode} onClose={() => setSwitchGuide(false)} /> : null}
                           {copyFailed ? (
                              <p className="rounded-xl bg-[#fff4e0] px-3 py-2 text-[14px] font-semibold leading-[19px] text-[#9a5b00]">
                                 Copy didn&apos;t work here. Press and hold the code above, then tap Copy.
                              </p>
                           ) : null}
                           {externalHowTo ? (
                              <MenuGuide onClose={() => setExternalHowTo(false)} os="ios" />
                           ) : (
                              <button
                                 type="button"
                                 onClick={() => {
                                    track('contact_verify_open_in_safari_tapped', { source, channel: 'messenger', app: inAppInfo.appName, ios_host: 'facebook' });
                                    setExternalHowTo(true);
                                 }}
                                 className="flex min-h-[44px] items-center justify-center rounded-full border-2 border-[#0866FF] bg-white px-4 text-[15px] font-bold text-[#0866FF]"
                              >
                                 Or open in Safari
                              </button>
                           )}
                        </>
                     ) : iosInAppMessenger ? (
                        <>
                           {/* iPhone inside Facebook's / Messenger's own browser: copy the code, open our chat, paste it
                               (the paste card says so in big letters). The bot confirms it, and this card turns green
                               on its own (realtime + poll) whenever they come back. Same words for both apps: on
                               iPhone both say FBAN/FBIOS, so we can't tell which one this is. */}
                           {pasteCard ? null : (
                              <>
                                 <p className="rounded-xl bg-white px-3 py-2 text-[14px] font-semibold leading-[19px] text-[#594d65]">
                                    Send this code to us on Messenger.
                                 </p>
                                 <code className="select-all rounded-lg bg-white px-3 py-3 text-center text-[24px] font-bold tracking-wide text-md-heading">
                                    {messengerCode}
                                 </code>
                              </>
                           )}
                           {pasteCard ? (
                              <div className="flex flex-col gap-3 rounded-2xl border-2 border-[#0866FF] bg-white px-4 py-4">
                                 <p className="text-[18px] font-extrabold leading-[23px] text-[#26143f]">
                                    {copyFailed ? 'Press and hold to copy: ' : '📋 Code copied: '}
                                    <span className="whitespace-nowrap">{messengerCode}</span>
                                 </p>
                                 <p className="text-[16px] font-semibold leading-[22px] text-[#26143f]">
                                    <b>Paste</b> it in our chat, then <b>Send</b>.
                                 </p>
                                 <a
                                    href={MESSENGER_APP_CHAT_LINK}
                                    onClick={(event) => openMessengerChat(event)}
                                    className="flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-[#0866FF] px-4 text-[16px] font-bold text-white"
                                 >
                                    <Facebook aria-hidden="true" className="size-5" strokeWidth={2.5} />
                                    {autoOpenStuck
                                       ? 'Tap to open Messenger'
                                       : pasteCountdown !== null && pasteCountdown > 0
                                         ? `Open Messenger (${pasteCountdown})`
                                         : 'Open Messenger'}
                                 </a>
                                 {inAppInfo.appName === 'TikTok' ? <TikTokMessengerSteps /> : null}
                              </div>
                           ) : (
                              <button
                                 type="button"
                                 onClick={showPasteCard}
                                 className="flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-[#0866FF] px-4 text-[16px] font-bold text-white"
                              >
                                 <Facebook aria-hidden="true" className="size-5" strokeWidth={2.5} />
                                 Copy code & open Messenger
                              </button>
                           )}
                           {copyFailed ? (
                              <p className="rounded-xl bg-[#fff4e0] px-3 py-2 text-[14px] font-semibold leading-[19px] text-[#9a5b00]">
                                 Copy didn&apos;t work here. Press and hold the code above, then tap Copy.
                              </p>
                           ) : null}
                           {messengerDidntOpen ? <DidntOpenCard code={messengerCode} onPageLink={pageLinkTapped} /> : null}
                           {externalHowTo ? (
                              <MenuGuide onClose={() => setExternalHowTo(false)} os="ios" />
                           ) : (
                              <button
                                 type="button"
                                 onClick={() => {
                                    track('contact_verify_open_in_safari_tapped', { source, channel: 'messenger', app: inAppInfo.appName });
                                    setExternalHowTo(true);
                                 }}
                                 className="flex min-h-[44px] items-center justify-center rounded-full border-2 border-[#0866FF] bg-white px-4 text-[15px] font-bold text-[#0866FF]"
                              >
                                 Or open in Safari
                              </button>
                           )}
                        </>
                     ) : (
                        <>
                           <div className={pasteShown ? 'hidden' : 'flex items-center gap-2'}>
                              <code className="flex-1 rounded-lg bg-white px-3 py-2 text-center text-[20px] font-bold tracking-wide text-md-heading">
                                 {messengerCode}
                              </code>
                              <CopyCodeButton
                                 className="border-[#c9bdf5] bg-white text-[#6b55f7]"
                                 copied={codeCopied}
                                 onCopy={() => void copyMessengerCode('copy_button')}
                              />
                           </div>
                           {/* A plain link the borrower taps, as in the Android test: opened from script after the
                               code request, or as m.me, Messenger never comes up. */}
                           {pasteShown ? (
                              <div className="flex flex-col gap-3 rounded-2xl border-2 border-[#0866FF] bg-white px-4 py-4">
                                 <p className="text-[18px] font-extrabold leading-[23px] text-[#26143f]">
                                    {copyFailed ? 'Press and hold to copy: ' : '📋 Code copied: '}
                                    <span className="whitespace-nowrap">{messengerCode}</span>
                                 </p>
                                 {/* iPhone: the link writes the code in the message box (buildMessengerVerifyLink). */}
                                 {iosMessenger ? (
                                    <div className="flex flex-col gap-1 text-[#26143f]">
                                       <p className="text-[18px] font-extrabold leading-[23px]">Tap Send in our chat.</p>
                                       <p className="text-[15px] font-semibold leading-[20px]">Is the box empty? Paste the code first.</p>
                                    </div>
                                 ) : (
                                    <p className="text-[16px] font-semibold leading-[22px] text-[#26143f]">
                                       <b>Paste</b> it in our chat, then <b>Send</b>.
                                    </p>
                                 )}
                                 <a
                                    href={iosMessenger ? messengerLink : MESSENGER_APP_CHAT_LINK}
                                    onClick={(event) => openMessengerChat(event, iosMessenger ? messengerLink : MESSENGER_APP_CHAT_LINK)}
                                    className="flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-[#0866FF] px-4 text-[16px] font-bold text-white"
                                 >
                                    <Facebook aria-hidden="true" className="size-5" strokeWidth={2.5} />
                                    {autoOpenStuck
                                       ? 'Tap to open Messenger'
                                       : pasteCountdown !== null && pasteCountdown > 0
                                         ? `Open Messenger (${pasteCountdown})`
                                         : 'Open Messenger'}
                                 </a>
                                 {inAppInfo.appName === 'TikTok' ? <TikTokMessengerSteps /> : null}
                              </div>
                           ) : androidInApp ? (
                              <button
                                 type="button"
                                 onClick={showPasteCard}
                                 className="flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-[#0866FF] px-4 text-[16px] font-bold text-white"
                              >
                                 <Facebook aria-hidden="true" className="size-5" strokeWidth={2.5} />
                                 Copy code & open Messenger
                              </button>
                           ) : (
                              <a
                                 href={androidChatLink}
                                 onClick={(event) => openMessengerChat(event, androidChatLink)}
                                 className="flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-[#0866FF] px-4 text-[16px] font-bold text-white"
                              >
                                 <Facebook aria-hidden="true" className="size-5" strokeWidth={2.5} />
                                 Copy code & open Messenger
                              </a>
                           )}
                           {chromeWayOut && messengerCode ? (
                              externalHowTo ? (
                                 <MenuGuide onClose={() => setExternalHowTo(false)} os="android" />
                              ) : (
                                 <a
                                    href={buildChromeUrl(`${buildMessengerHandoffLink(messengerCode)}?from=fb`, inAppInfo) ?? undefined}
                                    onClick={chromeWayOutTapped}
                                    className="flex min-h-[44px] items-center justify-center text-[15px] font-bold text-[#0866FF] underline underline-offset-2"
                                 >
                                    Or open in Chrome
                                 </a>
                              )
                           ) : null}
                           {noMessengerApp ? (
                              <div className="flex flex-col gap-2 rounded-2xl border-2 border-[#f0b44c] bg-[#fff8ec] px-4 py-3">
                                 <p className="text-[16px] font-extrabold leading-[21px] text-[#26143f]">
                                    This phone doesn&apos;t have the Messenger app.
                                 </p>
                                 <p className="text-[14px] font-semibold leading-[19px] text-[#594d65]">
                                    Get Messenger (free), come back here, and tap the blue button again.
                                 </p>
                                 <a
                                    href={MESSENGER_PLAY_STORE_LINK}
                                    onClick={() => track('contact_verify_get_messenger_tapped', { source, channel: 'messenger' })}
                                    className="flex min-h-[48px] items-center justify-center rounded-full border-2 border-[#0866FF] bg-white px-4 text-[15px] font-bold text-[#0866FF]"
                                 >
                                    Get Messenger
                                 </a>
                                 <p className="text-[13px] leading-[17px] text-[#594d65]">
                                    Or on Facebook: open{' '}
                                    <a
                                       href={MOODENG_FACEBOOK_PAGE_URL}
                                       onClick={() =>
                                          track('contact_verify_page_link_tapped', {
                                             source,
                                             channel: 'messenger',
                                             attempts: attemptsRef.current,
                                             no_messenger: true
                                          })
                                       }
                                       className="font-bold text-[#0866FF] underline underline-offset-2"
                                    >
                                       our Facebook page
                                    </a>
                                    , tap Message, and send <b className="whitespace-nowrap">{messengerCode}</b>.
                                 </p>
                              </div>
                           ) : messengerDidntOpen ? (
                              <DidntOpenCard code={messengerCode} onPageLink={pageLinkTapped} />
                           ) : chromeWayOut || indoCountry || (pasteCard && inAppInfo.appName === 'TikTok') ? null : (
                              // TikTok's paste card already asks "Messenger didn't open?" with its own steps.
                              <PageLinkLine onPageLink={pageLinkTapped} />
                           )}
                           {androidInApp || iosMessenger ? null : (
                              <ol className="flex flex-col gap-1.5 text-[14px] leading-[19px] text-[#594d65]">
                                 <li className="flex gap-2">
                                    <b>1.</b>
                                    <span>Tap the blue button. Our chat opens in Messenger.</span>
                                 </li>
                                 <li className="flex gap-2">
                                    <b>2.</b>
                                    <span>Tap Get Started, or send us a message. We connect you automatically.</span>
                                 </li>
                                 <li className="flex gap-2">
                                    <b>3.</b>
                                    <span>Not green after a minute? Paste the code (already copied) and send it.</span>
                                 </li>
                              </ol>
                           )}
                        </>
                     )}
                     <div className="flex items-center gap-2 text-[14px] leading-[18px] text-[#6b5b86]">
                        <MoodengFilm box={LISTEN_SMALL} scene={WAIT_FILMS.listen} />
                        <span>{inAppCard ? 'Waiting for your code…' : 'Waiting for your message. This turns green on its own.'}</span>
                     </div>
                     {/* Inside Facebook's browser: as little reading as possible (George, 18 Oct). */}
                     {inAppCard ? null : (
                        <>
                           {indoCountry ? (
                              <p className="text-[13px] leading-[17px] text-[#877897]">
                                 No Messenger app? Open Facebook, search Moodeng Credit, tap Message, and send the code there.
                              </p>
                           ) : null}
                           <p className="text-[13px] leading-[17px] text-[#877897]">
                              Still stuck? We&apos;ll email you, and our team will help you finish.
                           </p>
                        </>
                     )}
                  </div>
               ) : messengerLink && !messengerVerified && desktopMessenger && messengerCode ? (
                  <DesktopMessengerCard
                     code={messengerCode}
                     codeCopied={codeCopied}
                     onCopy={() => void copyMessengerCode('copy_button')}
                     onOpenChat={() => openMessengerChat(undefined, MESSENGER_PAGE_CHAT_LINK)}
                     onPageLink={() => track('contact_verify_page_link_tapped', { source, channel: 'messenger', attempts: attemptsRef.current, desktop: true })}
                  />
               ) : messengerLink && !messengerVerified ? (
                  <>
                     {/* A live "we're checking" state, like the wallet-creation step — a spinner + a "keep
                         this open, it'll turn green on its own" reassurance so the wait doesn't look frozen.
                         The poll (and the on-return re-check above) flip this whole card to the green
                         Verified state the moment the bot confirms. */}
                     <div
                        aria-live="polite"
                        className="flex min-h-[88px] w-full items-center gap-3 rounded-[18px] border-2 border-[#c9bdf5] bg-[#f6f2ff] px-4 py-3"
                     >
                        <MoodengFilm box={LISTEN} scene={WAIT_FILMS.listen} />
                        <div className="flex min-w-0 flex-col gap-0.5 text-left">
                           <span className="text-[18px] font-bold leading-[22px] text-[#4c239f]">Confirming on Messenger…</span>
                           <span className="text-[14px] leading-[18px] text-[#6b5b86]">
                              Keep this screen open — it turns green on its own. Tap <b data-i18n-skip>Get Started</b> in Messenger if it asks.
                           </span>
                           <ReopenMessengerLink
                              // The words are one line high; the place to tap is 44 px.
                              className="relative mt-1 w-fit text-[14px] font-semibold text-md-primary-1200 underline underline-offset-4 after:absolute after:-inset-x-2 after:-inset-y-3 after:content-['']"
                              href={iosMessenger ? messengerLink : undefined}
                              onClick={() => reopenMessenger('card')}
                           />
                        </div>
                     </div>
                     {showTypedCode && messengerCode ? (
                        <div className="rounded-[18px] border border-[#d9d2f7] bg-[#faf8ff] px-4 py-3 text-md-b3 text-[#594d65]">
                           <p className="font-semibold text-[#4c239f]">Not confirmed yet?</p>
                           <p className="mt-1">
                              <b>1.</b> Tap{' '}
                              <ReopenMessengerLink
                                 className="font-semibold text-md-primary-1200 underline underline-offset-4"
                                 href={iosMessenger ? messengerLink : undefined}
                                 onClick={() => reopenMessenger('backup')}
                              />
                              . Now that our chat is open, the second try usually works.
                           </p>
                           <p className="mt-2">
                              <b>2.</b> Or send this code to <b>Moodeng Credit</b> on Facebook Messenger, from any app or device. We confirm you
                              automatically.
                              {' '}No Messenger app? Open our Facebook page below in your browser, tap <b>Message</b> and paste the code.
                           </p>
                           <div className="mt-2 flex items-center gap-2">
                              <code className="flex-1 rounded-lg bg-white px-3 py-2 text-center text-[16px] font-bold tracking-wide text-md-heading">
                                 {messengerCode}
                              </code>
                              <CopyCodeButton
                                 className="border-[#6b55f7] bg-[#6b55f7] text-white"
                                 copied={codeCopied}
                                 onCopy={() => void copyMessengerCode('copy_button')}
                              />
                           </div>
                           <a
                              href={MOODENG_FACEBOOK_PAGE_URL}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() =>
                                 track('contact_verify_page_link_tapped', { source, channel: 'messenger', attempts: attemptsRef.current })
                              }
                              // Copied: the next move is our page, so it becomes the clear button.
                              className={
                                 codeCopied
                                    ? 'mt-3 flex min-h-[48px] items-center justify-center rounded-full bg-[#0866FF] px-4 text-[15px] font-bold text-white'
                                    : 'mt-2 inline-block font-semibold text-md-primary-1200 underline underline-offset-4'
                              }
                           >
                              Open our Facebook page
                           </a>
                           <p className="mt-2 text-[13px] text-[#877897]">
                              Still stuck? We&apos;ll email you, and our team will help you finish.
                           </p>
                        </div>
                     ) : null}
                  </>
               ) : (
                  <OptionCard
                     // Sign-up: the only thing to do here, so it is the filled button (28 of 61 people who left never tapped it).
                     main={onboardingPage && !whatsappEnabled}
                     badge={codeFirstMessenger || desktopMessenger ? '1 min' : '1 tap'}
                     disabled={startingChannel !== null}
                     done={messengerVerified}
                     doneLabel="Verified"
                     onDoneTap={() => pointAtNextStep('messenger')}
                     href={iosMessenger && preparedMessenger ? preparedMessenger.link : undefined}
                     icon={<Facebook aria-hidden="true" className="size-9 text-[#0866FF]" strokeWidth={2} />}
                     onClick={iosMessenger && preparedMessenger ? tapPreparedMessenger : () => void handleVerify('messenger')}
                     subtitle={
                        tapAgain && preparedMessenger
                           ? 'Ready — tap again to open Messenger.'
                           : startingChannel === 'messenger'
                           ? codeFirstMessenger || desktopMessenger
                              ? 'Getting your code…'
                              : 'Opening Messenger…'
                           : androidInApp || iosInAppMessenger
                             ? 'Copy your code and send it to us on Messenger.'
                             : iosMessenger
                             ? 'Opens our chat with your code in it. Just tap Send.'
                             : codeFirstMessenger
                             ? 'Opens our chat. Say hi and you’re connected.'
                             : desktopMessenger
                               ? 'Scan a code with your phone, or chat with us here.'
                             : source === 'connect'
                               ? 'Opens Messenger — tap Get Started there. Confirms you automatically.'
                               : 'Confirms you automatically — nothing to type'
                     }
                     title={source === 'connect' ? 'Connect Messenger' : 'Messenger'}
                  />
               )}

            </>
         )}

         {verifyError ? <p className="text-center text-md-b3 font-normal text-md-red-500">{verifyError}</p> : null}

         {hasReminderStep ? <StepLabel done={pushOn || whatsappVerified} n={indoWhatsAppFirst ? 3 : 2} text="Payment reminders" /> : null}
         {/* One thing at a time: reminders unlock once Facebook is connected. */}
         {hasReminderStep && !contactVerified ? (
            <LockedStepCard
               hint={indoWhatsAppFirst ? 'Unlocks after step 2' : 'Unlocks after step 1'}
               onTap={() => track('contact_locked_card_tapped', { source, card: 'reminders' })}
               icon={
                  offerWhatsAppReminders || requireWhatsAppLine ? (
                     <i aria-hidden="true" className="fab fa-whatsapp text-[38px] leading-none text-[#25D366]" />
                  ) : (
                     <BellRing aria-hidden="true" className="size-9 text-[#6b55f7]" strokeWidth={2} />
                  )
               }
               title={offerWhatsAppReminders || requireWhatsAppLine ? 'Get reminders on WhatsApp' : 'Turn on reminders'}
            />
         ) : null}
         {/* The reminders still to do: shaken when someone taps a green done card above (pointAtNextStep). */}
         <div className="flex flex-col gap-4 empty:hidden" ref={remindersNudge.ref}>
            {showPushCard ? (
               // Just confirmed Facebook in onboarding: this is the one tap left, so it shakes and says so.
               <div className={nudgeReminders ? 'connect-shake' : undefined}>
                  <OptionCard
                     badge={pushBlocked || pushUnavailable ? 'Optional' : 'Required'}
                     disabled={push.isBusy}
                     done={pushOn}
                     doneLabel="On"
                     icon={<BellRing aria-hidden="true" className="size-9 text-[#6b55f7]" strokeWidth={2} />}
                     onClick={() => {
                        if (pushBlocked) {
                           track('contact_push_guide_opened', { source });
                           setGuideStillBlocked(false);
                           setShowUnblockGuide(true);
                           return;
                        }
                        void handleEnablePush();
                     }}
                     subtitle={
                        push.isBusy
                           ? 'Turning on…'
                           : pushBlocked
                             ? 'Blocked in your browser. Tap to see how to turn it on.'
                             : pushUnavailable
                             ? requireReminders
                                ? 'Not working on this phone.'
                                : 'Not working on this phone. You can continue — we’ll remind you on Messenger and email.'
                             : nudgeReminders
                             ? 'One more tap: the button below, then Allow.'
                             : 'We remind you before your due date'
                     }
                     title="Turn on reminders"
                  />
               </div>
            ) : null}
            {showWhatsAppCard ? (
               <WhatsAppRemindersCard
                  onVerified={() => setWhatsappVerified(true)}
                  required={requireWhatsAppLine || (remindersMandatory && !skippedNoWhatsApp)}
                  source={source}
                  userId={userId}
                  verified={whatsappVerified}
               />
            ) : null}
         </div>
         {/* Viber first: far more used in the Philippines than Telegram. */}
         {showViberCard ? <ViberRemindersCard onVerified={() => setViberVerified(true)} source={source} verified={viberVerified} /> : null}
         {showTelegramCard ? (
            <TelegramRemindersCard onVerified={() => setTelegramVerified(true)} source={source} userId={userId} verified={telegramVerified} />
         ) : null}
         {showSmsComingSoon ? (
            <ComingSoonChannel icon={<MessageSquareText aria-hidden="true" className="size-8" strokeWidth={2} />} title="SMS reminders" />
         ) : null}
         {!requireWhatsAppLine && remindersMandatory && offerWhatsAppReminders && contactVerified && !whatsappVerified && !otherReminderOn && !skippedNoWhatsApp ? (
            <button
               className="self-center text-md-b3 font-[590] text-[#877897] underline"
               onClick={() => {
                  track('contact_whatsapp_reminders_skipped', { source, push_blocked: pushBlocked, push_failures: pushFailures });
                  clarityEvent('contact_step_skipped');
                  setSkippedNoWhatsApp(true);
               }}
               type="button"
            >
               I don&apos;t have WhatsApp
            </button>
         ) : null}

         {/* Where push can't run (iPhone not on the Home Screen, Facebook's in-app browser) we used
             to show "In Safari, tap Share → Add to Home Screen…" here. It read like a scam and
             confused people into stopping, and it never blocked Continue — Messenger and email
             still reach them — so we just leave it out. */}

         {pushError ? <p className="text-center text-md-b3 font-normal text-md-red-500">{pushError}</p> : null}

         <NotificationsUnblockGuide
            open={showUnblockGuide}
            isChecking={push.isBusy}
            stillBlocked={guideStillBlocked}
            onCheckAgain={() => void handleEnablePush()}
            onClose={() => setShowUnblockGuide(false)}
         />

         <div
            ref={continueNudge.ref}
            className={`mt-auto flex flex-col gap-1 pt-2 ${
               pinContinue
                  ? 'sticky bottom-0 z-10 -mx-5 bg-white px-5 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 shadow-[0_-10px_16px_-6px_rgba(89,77,101,0.12)] dark:bg-[#100d17]'
                  : ''
            }`}
         >
            {onboardingPage && canContinue ? (
               <p className="mb-1 text-center text-md-b2 font-[590] text-[#1f7a3d]">You&apos;re connected ✓</p>
            ) : null}
            {/* Sign-up, not connected yet: no grey Continue under the one button to tap. It comes once it can be tapped. */}
            {onboardingPage && !contactVerified ? null : (
            <PrimaryButton
               busy={isSubmitting || (continueTurnsOnPush && push.isBusy)}
               disabled={(!canContinue && !continueTurnsOnPush) || isSubmitting || (continueTurnsOnPush && push.isBusy)}
               onClick={() => void handleContinue()}
            >
               {isSubmitting ? 'Submitting…' : continueTurnsOnPush ? (push.isBusy ? 'Turning on…' : 'Turn on reminders and continue') : 'Continue'}
            </PrimaryButton>
            )}
            {!contactVerified && hasReminderStep ? (
               <p className="text-center text-md-b3 text-[#877897]">Connect Facebook to continue.</p>
            ) : null}
            {continueTurnsOnPush ? (
               <p className="text-center text-md-b3 text-[#877897]">Your phone will ask next. Tap Allow.</p>
            ) : null}
            {contactVerified && whatsappRequired ? (
               <p className="text-center text-md-b3 text-[#877897]">Turn on WhatsApp reminders to continue.</p>
            ) : null}
            <GhostButton onClick={handleBack}>{backLabel}</GhostButton>
         </div>
      </div>
   );
}

// "Open Messenger again": a real link on iPhone (opens Messenger in place), a button elsewhere.
function ReopenMessengerLink({ href, onClick, className }: { href?: string; onClick: () => void; className: string }) {
   if (href) {
      return (
         <a className={className} href={href} onClick={onClick}>
            Open Messenger again
         </a>
      );
   }
   return (
      <button className={className} onClick={onClick} type="button">
         Open Messenger again
      </button>
   );
}
