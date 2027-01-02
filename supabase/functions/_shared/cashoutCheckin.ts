// Cash-out check-in (George, 2026-11-30): about an hour after a borrower cashes out of their Moodeng
// wallet (the 💸 Cash-out card from record-withdrawal), ask them "Did your money arrive?" and invite a
// quick thanks. Two jobs:
//   1. Catch stuck cash-outs: GCrypto sends can sit in "processing" for 1–4 hours. "Not yet" / "trouble"
//      → the team hears about it right away.
//   2. Measure how responsive each borrower is (a trust signal): whether and how fast they reply, kept in
//      public.cashout_checkins and shown on /admin/user/:id.
// The words, the reply parser and the team lines live here (pure, tested in cashoutCheckin.test.ts); the
// sending, polling and DB work is in cashoutCheckinRun.ts.
import { cashoutWay } from './cashoutAlert.ts';

export type CheckinLang = 'en' | 'fil';
export type CheckinAnswer = 'yes' | 'not_yet' | 'trouble' | 'other';

export const checkinLang = (preferredLocale: string | null | undefined): CheckinLang =>
   /^(fil|tl)/i.test(preferredLocale ?? '') ? 'fil' : 'en';

export const checkinFirstName = (u: { display_name?: string | null; facebook_name?: string | null; username?: string | null }) =>
   (u.display_name?.trim() || u.facebook_name?.trim() || u.username?.trim() || 'there').split(/\s+/)[0];

const money = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
const usdc = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2)} USDC`;

/**
 * Our own cash-out, paid to the account they gave us ("To your bank account or GCash" in the app). It is recorded as
 * "Cash out"; on its first day it was "Cash out abroad". Neither is a place, so neither is ever said as one.
 */
export const isOwnCashOut = (exchange: string | null | undefined): boolean => /^cash[ -]?out( abroad)?$/i.test((exchange ?? '').trim());

/** Where the money went, in borrower words: "GCrypto", "PDAX", "your bank" (Stableyard payouts). */
export const checkinPlace = (exchange: string | null | undefined, lang: CheckinLang) => {
   const e = (exchange ?? '').trim();
   if (!e || isOwnCashOut(e)) return lang === 'fil' ? 'account mo' : 'your account';
   if (/stableyard/i.test(e)) return lang === 'fil' ? 'bank mo' : 'your bank';
   return e;
};

// Quick-reply buttons (≤ 20 chars each). A tap comes back as a message with the title as its text.
export const CHECKIN_QUICK_REPLIES: Record<CheckinLang, string[]> = {
   en: ['1 ✅ Yes, arrived', '2 ⏳ Not yet', '3 😟 Had trouble'],
   fil: ['1 ✅ Oo, dumating', '2 ⏳ Hindi pa', '3 😟 May problema']
};

/** Messenger free text (inside Meta's 24h window), with the quick replies above. */
export const checkinMessengerText = (name: string, amount: number, exchange: string | null, lang: CheckinLang) =>
   lang === 'fil'
      ? `Hi ${name}! 👋 Dumating na ba ang ${money(amount)} mo sa ${checkinPlace(exchange, lang)}?\n\n1 = Oo ✅\n2 = Hindi pa ⏳\n3 = May problema 😟\n\nReply lang po, at kung may gusto kang sabihin sa Moodeng, sabihin mo na rin 🙂`
      : `Hi ${name}! 👋 Did your ${money(amount)} arrive in ${checkinPlace(exchange, lang)}?\n\n1 = Yes ✅\n2 = Not yet ⏳\n3 = Had trouble 😟\n\nJust reply, and add a quick word about Moodeng if you like 🙂`;

/** {{2}} of the WhatsApp template moodeng_follow_up. One line, no "$" (Meta rejects it in params). */
export const checkinWhatsAppLine = (amount: number, exchange: string | null, lang: CheckinLang) =>
   lang === 'fil'
      ? `Dumating na ba ang ${usdc(amount)} mo sa ${checkinPlace(exchange, lang)}? Reply 1 = Oo, 2 = Hindi pa, 3 = May problema. Puwede ka ring mag-iwan ng maikling salita tungkol sa Moodeng`
      : `Did your ${usdc(amount)} arrive in ${checkinPlace(exchange, lang)}? Reply 1 = Yes, 2 = Not yet, 3 = Had trouble. A quick word about Moodeng is welcome too`;

// The reply. A leading number first (a bare "1", "1 ✅ Yes, arrived", "1 po"; digits elsewhere, like
// "after 3 days", mean nothing), then words. "not yet" / "wala pa"
// must win over "yes"/"oo" inside the same message ("oo pero wala pa"), and trouble over both.
const TROUBLE =
   /\b(trouble|problem|problema|issue|error|failed|fail|stuck|nawala|lost|scam|help|tulong|patulong)\b|may problema|hindi gumana|di gumana|😟|⚠️|🙋/iu;
const NOT_YET = /\b(not yet|wala pa|hindi pa|di pa|indi pa|pending|processing|waiting|hinihintay|naghihintay)\b|⏳/iu;
const YES =
   /\b(yes|yup|yep|yeah|oo|opo|arrived|received|got it|dumating|natanggap|nareceive|na-receive|nakuha|pumasok|ok(?:ay)?|okie|oki|thanks?|thank you|ty|salamat)\b|✅|👍|🙏/iu;

/** What their reply means. 'other' = they wrote something we can't read as an answer (still a response). */
export const parseCheckinReply = (text: string | null | undefined): CheckinAnswer => {
   const t = (text ?? '').trim();
   if (!t) return 'other';
   const lead = t.match(/^\s*([123])(?!\d)/)?.[1];
   if (lead === '1') return 'yes';
   if (lead === '2') return 'not_yet';
   if (lead === '3') return 'trouble';
   if (TROUBLE.test(t)) return 'trouble';
   if (NOT_YET.test(t)) return 'not_yet';
   if (YES.test(t)) return 'yes';
   return 'other';
};

/** Our answer back to them. null for 'other': that message goes on to the normal handlers / support. */
export const checkinThanksText = (answer: CheckinAnswer, lang: CheckinLang): string | null => {
   if (answer === 'yes')
      return lang === 'fil'
         ? '🎉 Ayos! Salamat sa pag-reply. Bayaran on time para tumaas ang limit mo 💪'
         : '🎉 Great! Thanks for letting us know. Pay on time and your limit grows 💪';
   if (answer === 'not_yet')
      return lang === 'fil'
         ? '⏳ Salamat! Minsan 1–4 oras bago dumating ang pera. Sinabihan na namin ang team, babalikan ka namin dito.'
         : '⏳ Thanks! Sometimes it takes 1–4 hours to land. We told the team and we’ll check back with you here.';
   if (answer === 'trouble')
      return lang === 'fil'
         ? '🙏 Sorry! Sinabihan na namin ang team, tutulungan ka namin dito. Pakisabi kung ano ang nangyari (screenshot ok).'
         : '🙏 Sorry about that! The team is on it and will help you here. Tell us what happened (a screenshot helps).';
   return null;
};

export const ANSWER_LABEL: Record<CheckinAnswer, string> = {
   yes: '✅ arrived',
   not_yet: '⏳ not yet',
   trouble: '😟 had trouble',
   other: '💬 wrote back'
};

export const minutesBetween = (fromIso: string, toIso: string) =>
   Math.max(0, Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 60_000));

export const formatMinutes = (m: number) =>
   m < 60 ? `${m} min` : m < 48 * 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.round(m / 1440)}d`;

/** Team Telegram line when they answer. */
export const checkinReplyTeamLine = (a: {
   who: string;
   answer: CheckinAnswer;
   minutes: number;
   channel: string;
   amount: number;
   exchange: string | null;
   text: string | null;
}) => {
   const head = a.answer === 'not_yet' || a.answer === 'trouble' ? '🚨 Cash-out check-in: needs help' : '💬 Cash-out check-in reply';
   const said = a.text?.trim() ? `\n“${a.text.trim().slice(0, 300)}”` : '';
   return `${head}\n${a.who}: ${ANSWER_LABEL[a.answer]} · replied in ${formatMinutes(a.minutes)} on ${a.channel}\nCash-out: ${money(a.amount)} via ${a.exchange ? cashoutWay(a.exchange) : '—'}${said}`;
};

/** Team Telegram line after 24h of silence. */
export const checkinNoReplyTeamLine = (a: { who: string; channel: string; amount: number; exchange: string | null }) =>
   `🔕 Cash-out check-in: no reply in 24h\n${a.who} · asked on ${a.channel} · ${money(a.amount)} via ${a.exchange ? cashoutWay(a.exchange) : '—'}`;

/** Quiet hours: only send between 08:00 and 21:59 Manila time. */
export const isCheckinSendHour = (now = new Date()) => {
   const h = Number(now.toLocaleString('en-US', { timeZone: 'Asia/Manila', hour: '2-digit', hour12: false })) % 24;
   return h >= 8 && h <= 21;
};

// ── Follow-ups (George, 2026-12-01): are they engaged, or do they take the loan and say bye? ─────────────────
// Switch telegram_bot_settings.cashout_followups: off | test (is_test only) | on.
//   2. "Pesos" question: when they answer "yes, it arrived" to a GCrypto cash-out, our thanks also asks whether
//      they turned it into pesos in GCash (same 1/2/3). "Not yet" / "need help" get the two GCrypto steps.
//   3. Next day (14h+ after their last answer, inside Meta's 24h window only): what else they can do in
//      Moodeng (fiesta games, the bakery). Whether and how fast they answer is the engagement signal.

/** Only GCrypto (GCash) cash-outs get the pesos question: a bank payout is already pesos. */
export const asksPesos = (exchange: string | null | undefined) => /gcrypto|gcash/i.test(exchange ?? '');

export const PESOS_QUICK_REPLIES: Record<CheckinLang, string[]> = {
   en: ['1 ✅ Yes, pesos', '2 ⏳ Not yet', '3 🙋 Need help'],
   fil: ['1 ✅ Oo, piso na', '2 ⏳ Hindi pa', '3 🙋 Patulong']
};

/** Our answer to "yes, it arrived" on a GCrypto cash-out: thanks + the pesos question. */
export const pesosQuestionText = (lang: CheckinLang) =>
   lang === 'fil'
      ? '🎉 Ayos, salamat! Isa pa: na-convert mo na ba ito sa piso sa GCash?\n\n1 = Oo ✅\n2 = Hindi pa ⏳\n3 = Patulong 🙋'
      : '🎉 Great, thanks! One more: were you able to turn it into pesos in GCash?\n\n1 = Yes ✅\n2 = Not yet ⏳\n3 = Need help 🙋';

// The same two steps as the GCrypto cash-out guide on the Withdraw page (cashOutSteps).
const GCRYPTO_STEPS: Record<CheckinLang, string> = {
   en: 'In GCash: GCrypto → Trade → Sell USDC (Base). Then Peso Balance → Withdraw, and the pesos land in your GCash.',
   fil: 'Sa GCash: GCrypto → Trade → Sell USDC (Base). Tapos Peso Balance → Withdraw, at papasok ang piso sa GCash mo.'
};

/** Our answer to the pesos question. null for 'other' (goes on to the normal handlers / support). */
export const pesosReplyText = (answer: CheckinAnswer, lang: CheckinLang): string | null => {
   if (answer === 'yes')
      return lang === 'fil' ? '💪 Ayos! Bayaran on time para tumaas ang limit mo.' : '💪 Nice! Pay on time and your limit grows.';
   if (answer === 'not_yet')
      return lang === 'fil'
         ? `Walang problema! ${GCRYPTO_STEPS.fil} Na-stuck? Mag-send ng screenshot 🙏`
         : `No rush! ${GCRYPTO_STEPS.en} Stuck? Send us a screenshot 🙏`;
   if (answer === 'trouble')
      return lang === 'fil'
         ? `🙏 Tutulungan ka namin dito. ${GCRYPTO_STEPS.fil} Kung hindi pa rin, mag-send ng screenshot.`
         : `🙏 We'll help you here. ${GCRYPTO_STEPS.en} If it still doesn't work, send us a screenshot.`;
   return null;
};

export const PESOS_LABEL: Record<CheckinAnswer, string> = {
   yes: '✅ in pesos',
   not_yet: '⏳ not in pesos yet',
   trouble: '🙋 needs help with pesos',
   other: '💬 wrote back'
};

/** Team line when they answer the pesos question. */
export const pesosReplyTeamLine = (a: { who: string; answer: CheckinAnswer; minutes: number; channel: string; text: string | null }) => {
   const head = a.answer === 'trouble' ? '🚨 Cash-out check-in: needs help with pesos' : '💬 Cash-out check-in: pesos';
   const said = a.text?.trim() ? `\n“${a.text.trim().slice(0, 300)}”` : '';
   return `${head}\n${a.who}: ${PESOS_LABEL[a.answer]} · replied in ${formatMinutes(a.minutes)} on ${a.channel}${said}`;
};

export type ExtrasAnswer = 'try' | 'nice' | 'not_now' | 'other';

export const PLAY_URL = 'https://moodeng.app/play?via=checkin';

export const EXTRAS_QUICK_REPLIES: Record<CheckinLang, string[]> = {
   en: ['🎮 I’ll try it!', '👍 Nice', '🙅 Not now'],
   fil: ['🎮 Susubukan ko!', '👍 Ayos', '🙅 Hindi muna']
};

/** The next-day message. Words checked against the Pandesal screens' rules (no "level", "treat", food emoji). */
export const extrasText = (name: string, lang: CheckinLang) =>
   lang === 'fil'
      ? `Hi ${name}! 🦛 May masaya pa sa Moodeng habang may loan ka:\n\n🎮 Fiesta games: maglaro at mag-ipon ng Pandesal\n🏪 Bakery: i-trade ang Pandesal, halimbawa para sa mas mababang fee\n💪 Magbayad on time = mas maraming Pandesal\n\n${PLAY_URL}\n\nSusubukan mo ba?`
      : `Hi ${name}! 🦛 There's more to Moodeng while your loan runs:\n\n🎮 Fiesta games: play and earn Pandesal\n🏪 Bakery: trade your Pandesal, like for a lower fee\n💪 Pay on time = more Pandesal\n\n${PLAY_URL}\n\nWill you give it a try?`;

/** Their answer to the next-day message. Only a clear tap / word is ours; anything else goes on. */
export const parseExtrasReply = (text: string | null | undefined): ExtrasAnswer => {
   const t = (text ?? '').trim();
   // Only a short answer (a tap, "sige", "not now") is ours: "sige po, bayad ako bukas" is about something else.
   if (!t || t.length > 30) return 'other';
   if (/🙅|\b(not now|later|no thanks|hindi muna|mamaya na|wag muna|ayoko)\b/iu.test(t)) return 'not_now';
   if (/🎮|\b(i'?ll try|i’ll try|will try|try it|sure|let'?s go|game|susubukan|sige|g)\b/iu.test(t)) return 'try';
   if (/^(?:(?:👍|nice|ayos|cool|wow|ok(?:ay)?|salamat|thanks?|ty|po)[\s!.🙂😊]*)+$/iu.test(t)) return 'nice';
   return 'other';
};

export const extrasReplyText = (answer: ExtrasAnswer, lang: CheckinLang): string | null => {
   if (answer === 'try') return lang === 'fil' ? `🎉 Enjoy! ${PLAY_URL}` : `🎉 Have fun! ${PLAY_URL}`;
   if (answer === 'nice') return lang === 'fil' ? '😊 Nandiyan lang yan anytime!' : '😊 It’s there anytime!';
   if (answer === 'not_now') return lang === 'fil' ? '👌 Sige, nandiyan lang yan anytime.' : '👌 No problem, it’s there anytime.';
   return null;
};

export const EXTRAS_LABEL: Record<ExtrasAnswer, string> = {
   try: '🎮 will try',
   nice: '👍 nice',
   not_now: '🙅 not now',
   other: '💬 wrote back'
};

/** Team line when they answer the next-day message. */
export const extrasReplyTeamLine = (a: { who: string; answer: ExtrasAnswer; minutes: number; text: string | null }) => {
   const said = a.answer === 'other' && a.text?.trim() ? `\n“${a.text.trim().slice(0, 300)}”` : '';
   return `🎮 Cash-out check-in, next day: ${a.who}: ${EXTRAS_LABEL[a.answer]} · replied in ${formatMinutes(a.minutes)}${said}`;
};
