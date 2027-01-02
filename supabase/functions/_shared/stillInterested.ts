// "Are you still interested?" on Messenger: the words, the two buttons, and when it goes out (George, 2026-12-27).
//
// Messenger lets us write to somebody for 24 hours after they last wrote. Their tap is a message from them, so a yes also
// keeps the chat open. The message says where they stand first, in the words of their own Home card (personUpdate.ts).
// Nothing happens to an application because of an answer, or because there is none. Pure.
// FIL: native check
export type Lang = 'en' | 'fil';
export type Answer = 'yes' | 'no';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const MANILA = 8 * HOUR;
/** 09:00 to 21:00 there, as in bookCallNudge.ts. Not imported: this file stays free of everything that sends. */
const isDaytime = (now: number): boolean => {
   const hour = new Date(now + MANILA).getUTCHours();
   return hour >= 9 && hour < 21;
};
/** Our own cut-off for Messenger's 24 hours: an hour is kept free, as in sendpulse.ts and prescreenStartNudge.ts. */
export const CHAT_OPEN_MS = 23 * HOUR;
/** Asked in this last part of the open chat. */
export const BEFORE_CLOSE_MS = 2 * HOUR;
/** A tap counts this long after the question. */
export const ANSWER_MS = 7 * DAY;
/** The same person is asked once in this time (the database allows three in 14 days). */
export const ONCE_MIN = 12 * 60;

/** Facebook allows 20 characters. */
export const BUTTONS: Record<Lang, Record<Answer, string>> = {
   en: { yes: '✅ Yes, interested', no: '❌ Not anymore' },
   fil: { yes: '✅ Oo, interesado pa', no: '❌ Hindi na' }
};
export const buttonsFor = (lang: Lang): string[] => [BUTTONS[lang].yes, BUTTONS[lang].no];

// Steps where the application is still being decided. After our yes, with a call booked, or after a no: nothing to ask.
const STEPS = new Set([
   'start_interview',
   'finish_interview',
   'reading',
   'answers_in',
   'answer',
   'answer_chat',
   'cannot_get',
   'book_call',
   'rebook_call',
   'call_again',
   'call_done',
   'call_over'
]);
export const asksAt = (step: string | null | undefined): boolean => STEPS.has(step ?? '');

/**
 * The last daytime moment we can still write to them. When the chat closes at night, or before 10:45 in Manila
 * (fewer than two runs of the hourly sign-up reminder that morning), that is 21:00 the evening before.
 */
export const lastChatMoment = (lastWroteAt: number): number => {
   const closes = lastWroteAt + CHAT_OPEN_MS;
   const manila = closes + MANILA;
   const midnight = Math.floor(manila / DAY) * DAY;
   const hour = (manila - midnight) / HOUR;
   if (hour >= 10.75 && hour < 21) return closes;
   return midnight - MANILA + (hour >= 21 ? 21 : -3) * HOUR;
};

/** Is this the time: daytime there, the chat still open, and in its last two hours. */
export const timeToAsk = (lastWroteAt: number, now: number): boolean => {
   const last = lastChatMoment(lastWroteAt);
   return isDaytime(now) && now >= last - BEFORE_CLOSE_MS && now < last;
};

/** Beside a link to our app: Messenger may open a browser they are not signed in on. */
export const SIGN_IN_HINT: Record<Lang, string> = {
   // No text codes since 2027-01-02: with a number, the link comes to this chat (messengerSignin.ts).
   en: 'Asked to sign in? Use the Facebook, email or number you signed up with. With a number, your link comes to this chat.',
   fil: 'Pinapa-sign in ka? Gamitin ang Facebook, email o number na ginamit mo. Kung number, dito sa chat darating ang link mo.'
};

const QUESTION: Record<Lang, string> = {
   en: 'Are you still interested? Tap one below 👇 Your tap also lets us keep writing to you here.',
   fil: 'Interesado ka pa ba? Pumili sa ibaba 👇 Kapag pumili ka, puwede ka pa rin naming i-message dito.'
};
/** They know where they stand (told less than half a day ago, or asked before about the same step): the question only. */
const SHORT: Record<Lang, (hi: string) => string> = {
   en: (hi) =>
      `${hi} About your Moodeng application: are you still interested? Tap one below 👇 Your tap also lets us keep writing to you here.`,
   fil: (hi) =>
      `${hi} Tungkol sa Moodeng application mo: interesado ka pa ba? Pumili sa ibaba 👇 Kapag pumili ka, puwede ka pa rin naming i-message dito.`
};

type Next = { title: string; url: string; hint: boolean } | null;
const linkOf = (lang: Lang, next: Next): string =>
   next ? [`${next.title}: ${next.url}`, next.hint ? SIGN_IN_HINT[lang] : ''].filter(Boolean).join('\n') : '';

/**
 * `status` = the update text of personUpdate.ts. Its last line ("just reply here") makes room for the question. The link is
 * in the words: a card with a button after them would take our two buttons away.
 */
export const askText = (o: { lang: Lang; first: string | null; status: string; next: Next; short: boolean }): string => {
   const link = linkOf(o.lang, o.next);
   if (o.short) return [SHORT[o.lang](o.first ? `Hi ${o.first}!` : 'Hi!'), link].filter(Boolean).join('\n\n');
   const parts = o.status.split('\n\n');
   return [...(parts.length > 2 ? parts.slice(0, -1) : parts), link, QUESTION[o.lang]].filter(Boolean).join('\n\n');
};

/** After yes: thanks, and the one next thing. `next` = null when their card has nothing to say. */
export const yesText = (lang: Lang, next: string | null): string => {
   const thanks = lang === 'fil' ? 'Salamat! Noted, interesado ka pa. 💛' : 'Thank you! Noted, you are still interested. 💛';
   return next ? `${thanks}\n\n👉 ${next}` : thanks;
};
export const noText = (lang: Lang): string =>
   lang === 'fil'
      ? 'Salamat sa pagsabi sa amin. Sasabihin namin ito sa team namin. Kung magbago ang isip mo, mag-message ka lang dito.'
      : 'Thank you for telling us. We will let our team know. If you change your mind, just write to us here.';

/** The title of one of our buttons, in either language. */
export const tapAnswer = (text: string | null | undefined): Answer | null => {
   const t = (text ?? '').trim();
   for (const lang of ['en', 'fil'] as const) for (const a of ['yes', 'no'] as const) if (t === BUTTONS[lang][a]) return a;
   return null;
};

const plain = (text: string): string =>
   text
      .toLowerCase()
      .replace(/[^\p{L}\s]/gu, ' ')
      .replace(/\b(po|pa|na|ako|ma ?am|sir|opo)\b/g, (w) => (w === 'opo' ? 'oo' : ''))
      .replace(/\s+/g, ' ')
      .trim();
const NO =
   /^(no|hindi|not (any ?more|interested)( any ?more)?|(no )?(i m |im |i am )?(not|no longer) interested( any ?more)?|(hindi )?(hindi|di) interesado)$/;
const YES = /^(yes|yeah|yep|oo|sige|(yes |oo )?(i m |im |i am )?(still )?(interested|interesado)( still)?|yes still|still yes)$/;
/** The whole message typed by hand: "yes po", "still interested". Anything longer is for a person to read. */
export const typedAnswer = (text: string | null | undefined): Answer | null => {
   const t = plain(text ?? '');
   if (!t || t.length > 40) return null;
   return NO.test(t) ? 'no' : YES.test(t) ? 'yes' : null;
};

/** For the team, only after a no. */
export const teamText = (name: string, step: string): string =>
   [
      `🙋 ${name} says they are not interested anymore`,
      `They tapped it on Messenger. They stand at: ${step.replaceAll('_', ' ')}.`,
      'Nothing was changed on their application. You decide.'
   ].join('\n');
