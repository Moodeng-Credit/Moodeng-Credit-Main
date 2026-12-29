// The update a person of the team sends to someone who is stuck, with one button on Admin → Stuck people (George,
// 2026-12-27: "a button like allowing something to update what's going on to the user if they're stuck"). It says what is
// done, what we are checking and the one next thing, in the words of their own Home card (src/lib/nextStepCopy.ts), read
// as them from public.my_next_step: so it can never say more than that card. Never why something waits, a warning, a
// score, or that a loan will come. The team sees the text first and may change it. Pure, no imports.
// FIL: native check (the Filipino is the card's own, src/i18n/coverage/filGaps.ts)

export type UpdateCard = {
   on?: boolean;
   step?: string | null;
   whose?: string | null;
   link?: string | null;
   call_at?: string | null;
   items?: Array<{ label?: string | null; kind?: string | null }> | null;
   have?: Array<{ label?: string | null; state?: string | null }> | null;
   progress?: { done?: number; total?: number } | null;
};
export type UpdateText = {
   lang: 'en' | 'fil';
   step: string;
   /** The subject of an email, the title of a notification. */
   title: string;
   /** The whole message, with no link in it: the button carries that. The team may change this text. */
   text: string;
   /** A notification has room for the one thing only. */
   short: string;
   /** null = nothing to tap: it waits for us, or the question is in the chat itself. */
   button: { title: string; path: string } | null;
};
type Lang = UpdateText['lang'];
type Words = { title: string; line?: string; button?: string };

/** Signed in or not, on any phone: this page takes them to where they stopped. */
export const CONTINUE_PATH = '/continue?via=update';

const WAIT = { en: 'Nothing to do now. We will message you.', fil: 'Wala kang kailangang gawin ngayon. Magme-message kami sa iyo.' };
// The steps of public.my_next_step. One that is not here gets no update: better none than a wrong one.
const STEPS: Record<string, { turn: 'you' | 'us' | 'lenders'; en: Words; fil: Words; start?: boolean }> = {
   finish_signup: {
      turn: 'you',
      start: true,
      en: { title: 'Finish signing up', line: 'A few short questions about you.', button: 'Continue' },
      fil: { title: 'Tapusin ang pag-sign up mo', line: 'Ilang maikling tanong tungkol sa iyo.', button: 'Ituloy' }
   },
   connect: {
      turn: 'you',
      start: true,
      en: { title: 'Connect Messenger so we can reach you', line: 'Our team sends you your next steps there.', button: 'Connect Messenger' },
      fil: { title: 'I-connect ang Messenger para ma-message ka namin', line: 'Doon ipapadala ng team namin ang mga susunod mong gagawin.', button: 'I-connect' }
   },
   start_interview: {
      turn: 'you',
      start: true,
      en: { title: 'Do your short interview', line: 'A few videos and questions about your work.', button: 'Start' },
      fil: { title: 'Gawin ang maikling interview mo', line: 'Ilang video at tanong tungkol sa trabaho mo.', button: 'Magsimula' }
   },
   finish_interview: {
      turn: 'you',
      start: true,
      en: { title: 'Finish your interview', line: 'Continue where you stopped.', button: 'Continue' },
      fil: { title: 'Tapusin ang interview mo', line: 'Ituloy kung saan ka huminto.', button: 'Ituloy' }
   },
   reading: {
      turn: 'us',
      en: { title: 'We got your answers. Our team is looking at them.', line: WAIT.en },
      fil: { title: 'Natanggap namin ang mga sagot mo. Tinitingnan na ito ng team namin.', line: WAIT.fil }
   },
   answers_in: {
      turn: 'us',
      en: { title: 'We got your answers.', line: 'Nothing to do now.' },
      fil: { title: 'Natanggap namin ang mga sagot mo.', line: 'Wala kang kailangang gawin ngayon.' }
   },
   // What we asked for, or a paper that is still missing (the card's link is /papers then).
   answer: {
      turn: 'you',
      en: { title: 'Send us what we still need', line: 'Your application is waiting, not rejected.', button: 'Open it' },
      fil: { title: 'I-send ang kailangan pa namin', line: 'Naghihintay ang application mo, hindi ito rejected.', button: 'Buksan' }
   },
   // Asked again after a no: never "waiting, not rejected".
   answer_again: {
      turn: 'you',
      en: { title: 'Send us what we asked for', button: 'Open it' },
      fil: { title: 'I-send ang hiningi namin', button: 'Buksan' }
   },
   answer_chat: {
      turn: 'you',
      en: { title: 'Answer our question on Messenger', line: 'Then our team can decide.' },
      fil: { title: 'Sagutin ang tanong namin sa Messenger', line: 'Para makapag-decide ang team namin.' }
   },
   book_call: {
      turn: 'you',
      en: { title: 'Pick a time for your call', line: 'A short video call with our team.', button: 'Pick a time' },
      fil: { title: 'Pumili ng oras para sa call mo', line: 'Maikling video call kasama ang team namin.', button: 'Pumili ng oras' }
   },
   rebook_call: {
      turn: 'you',
      en: { title: 'We missed you on the call', line: 'Pick a new time to keep going.', button: 'Pick a new time' },
      fil: { title: 'Hindi ka namin naabutan sa call', line: 'Pumili ng bagong oras para matuloy.', button: 'Pumili ng oras' }
   },
   call_again: {
      turn: 'you',
      en: { title: 'The time of your call has passed', line: 'Pick a new time to keep going.', button: 'Pick a new time' },
      fil: { title: 'Lampas na ang oras ng call mo', line: 'Pumili ng bagong oras para matuloy.', button: 'Pumili ng oras' }
   },
   call_booked: {
      turn: 'you',
      en: { title: 'Join your video call', line: 'Join from the app when it is time.', button: 'See my call' },
      fil: { title: 'Sumali sa video call mo', line: 'Sa app ka sasali pagdating ng oras.', button: 'Tingnan ang call' }
   },
   call_done: {
      turn: 'us',
      en: { title: 'Thanks for joining the call. Our team is deciding.', line: WAIT.en },
      fil: { title: 'Salamat sa pagsali sa call. Nagde-decide na ang team namin.', line: WAIT.fil }
   },
   call_over: {
      turn: 'us',
      en: { title: 'The time of your call has passed', line: WAIT.en },
      fil: { title: 'Lampas na ang oras ng call mo', line: WAIT.fil }
   },
   request: {
      turn: 'you',
      en: { title: 'You can request now', button: 'Open the form' },
      fil: { title: 'Puwede ka nang mag-request', button: 'Buksan ang form' }
   },
   request_ended: {
      turn: 'you',
      en: { title: 'Your last request has ended', line: 'A request stays open for 7 days. You can send a new one.', button: 'Open the form' },
      fil: { title: 'Tapos na ang huling request mo', line: 'Bukas ang request nang 7 araw. Puwede kang mag-send ng bago.', button: 'Buksan ang form' }
   },
   finish_request: {
      turn: 'you',
      en: { title: 'You started a request but did not send it', line: 'Open the form and send it.', button: 'Open the form' },
      fil: { title: 'May sinimulan kang request pero hindi mo pa nase-send', line: 'Buksan ang form at i-send ito.', button: 'Buksan ang form' }
   },
   send_papers: {
      turn: 'you',
      en: { title: 'Send your papers', line: 'Moo-lenders can’t see your request until we have them.', button: 'Send papers' },
      fil: { title: 'I-send ang papers mo', line: 'Hindi makikita ng moo-lenders ang request mo hangga’t wala sa amin ang mga ito.', button: 'I-send ang papers' }
   },
   papers_check: {
      turn: 'us',
      en: { title: 'We are checking your papers', line: WAIT.en },
      fil: { title: 'Chine-check namin ang papers mo', line: WAIT.fil }
   },
   cannot_get: {
      turn: 'us',
      en: { title: 'You told us you can’t get a paper', line: 'Our team will tell you what to do.' },
      fil: { title: 'Sinabi mo sa amin na hindi mo makuha ang isang papel', line: 'Sasabihin sa iyo ng team namin ang gagawin.' }
   },
   team_check: {
      turn: 'us',
      en: { title: 'Our team is checking your request', line: WAIT.en },
      fil: { title: 'Chine-check ng team namin ang request mo', line: WAIT.fil }
   },
   on_board: {
      turn: 'lenders',
      en: { title: 'Moo-lenders can see your request', line: 'We’ll tell you if a moo-lender funds it.' },
      fil: { title: 'Nakikita na ng moo-lenders ang request mo', line: 'Sasabihan ka namin kapag may nag-fund.' }
   }
};
// "Nothing to do now" is wrong for someone who still owes a paper. Their card then names it by itself (step 'answer', link
// /papers: 20261227110000_card_owed_papers), so this holds back only what is left: a paper is missing and something they
// sent waits for our team. The team looks at that, or asks. (cannot_get: they told us they can't get it, so it may go.)
export const waitsWithoutPapers = (step: string | null | undefined): boolean => STEPS[step ?? '']?.turn === 'us' && step !== 'cannot_get';
export const canUpdate = (step: string | null | undefined): boolean => Boolean(step && STEPS[step]);

// The papers' names in Filipino, the same as src/lib/papersStep.ts. Any other one goes out in English, as the page has it.
const FIL_PAPERS: Record<string, string> = {
   'One month of GCash or bank history': 'Isang buwan ng GCash o bank history',
   'Two months of GCash or bank history': 'Dalawang buwan ng GCash o bank history',
   'Payslips for the whole month': 'Payslips ng buong buwan',
   'Proof of what you earn': 'Patunay ng kinikita mo',
   'The bill': 'Ang bill',
   'Your electric bill': 'Ang electric bill mo',
   'Your latest payslip': 'Ang pinakabagong payslip mo',
   'Your GScore': 'Ang GScore mo',
   'Where your pay arrives': 'Kung saan pumapasok ang sahod mo'
};
const MORE = { en: 'One more thing for our team', fil: 'Isa pang bagay para sa team namin' };
const BILL = { en: 'The bill for this loan', fil: 'Ang bill para sa loan na ito' };
const PASSWORD = { en: 'Help us open your PDF', fil: 'Tulungan kaming buksan ang PDF mo' };

/**
 * One thing by name. A message shows on a locked phone and to whoever holds it, so betting and health are not named
 * there: their page says it.
 */
const nameOf = (item: { label?: string | null; kind?: string | null }, lang: Lang): string => {
   const label = (item.label ?? '').trim();
   if (!label) return '';
   if (item.kind === 'pdf_password') return PASSWORD[lang];
   if (/(prescription|hospital|medic|clinic|doctor|surgery|health)/i.test(label)) return BILL[lang];
   if (item.kind === 'question' || /(\bbet|gambl|casino|promise|agreement|who made)/i.test(label)) return MORE[lang];
   return lang === 'fil' ? (FIL_PAPERS[label] ?? label) : label;
};
const names = (list: Array<{ label?: string | null; kind?: string | null }>, lang: Lang) => [...new Set(list.map((i) => nameOf(i, lang)).filter(Boolean))];

const DONE: Record<string, Record<Lang, string>> = {
   signup: { en: 'sign-up', fil: 'sign-up' },
   messenger: { en: 'Messenger', fil: 'Messenger' },
   interview: { en: 'interview', fil: 'interview' },
   call: { en: 'video call', fil: 'video call' },
   id: { en: 'ID check', fil: 'ID check' },
   request: { en: 'loan request sent', fil: 'na-send ang loan request' }
};

const callTime = (iso: string, lang: Lang) =>
   `${new Intl.DateTimeFormat(lang === 'fil' ? 'fil-PH' : 'en-US', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso))} (${lang === 'fil' ? 'oras sa Pilipinas' : 'Philippine time'})`;

const LINES = 5;

/**
 * The message for the step their Home card shows. `done` = the dots they have finished (personPath.ts); `first` = their
 * first name when it reads like one. Null = nothing we can tell them now. Pure.
 */
export function updateText(card: UpdateCard | null | undefined, done: readonly string[], first: string | null, locale: string | null | undefined): UpdateText | null {
   const step = card?.on ? (card.step ?? '') : '';
   const s = STEPS[step];
   if (!card || !s) return null;
   const lang: Lang = locale === 'fil' ? 'fil' : 'en';
   const fil = lang === 'fil';
   const w = s[lang];
   const have = Array.isArray(card.have) ? card.have : [];
   const items = ['answer', 'answer_again', 'send_papers', 'finish_request'].includes(step) ? names(card.items ?? [], lang) : [];
   const finished = [...done.flatMap((key) => (DONE[key] ? [DONE[key][lang]] : [])), ...names(have.filter((h) => h.state === 'done'), lang)];
   const checking = names(have.filter((h) => h.state === 'checking'), lang);

   const count = step === 'finish_interview' && card.progress?.done && card.progress.total ? (fil ? `${card.progress.done} sa ${card.progress.total} ang tapos.` : `${card.progress.done} of ${card.progress.total} done.`) : '';
   const when = step === 'call_booked' && card.call_at ? callTime(card.call_at, lang) : '';
   const stop = (t: string) => (/[.!?]$/.test(t) ? t : `${t}.`);
   const next = [stop(when ? `${w.title}: ${when}` : w.title), count, w.line ?? ''].filter(Boolean).join(' ');
   const turn = fil
      ? { you: '👉 Susunod, ikaw naman:', us: '⏳ Ngayon, kami naman:', lenders: '⏳ Ngayon:' }[s.turn]
      : { you: '👉 Next, your turn:', us: '⏳ Now, our turn:', lenders: '⏳ Now:' }[s.turn];

   const text = [
      fil
         ? `${first ? `Hi ${first}!` : 'Hi!'} Update tungkol sa Moodeng application mo.`
         : `${first ? `Hi ${first}!` : 'Hi!'} An update on your Moodeng application.`,
      [
         finished.length ? `✅ ${fil ? 'Tapos na' : 'Done'}: ${finished.join(', ')}` : '',
         checking.length ? `🔎 ${fil ? 'Chine-check namin' : 'We are checking'}: ${checking.join(', ')}` : '',
         `${turn} ${next}`,
         ...items.slice(0, LINES).map((i) => `• ${i}`),
         items.length > LINES ? (fil ? `• at ${items.length - LINES} pa` : `• and ${items.length - LINES} more`) : ''
      ]
         .filter(Boolean)
         .join('\n'),
      fil ? 'May hindi malinaw? Mag-reply lang dito at tutulungan ka namin.' : 'Stuck on something? Just reply here and we will help.'
   ].join('\n\n');

   const path = s.start ? CONTINUE_PATH : card.link && card.link.startsWith('/') && !card.link.startsWith('//') ? card.link : CONTINUE_PATH;
   return {
      lang,
      step,
      title: fil ? 'Update sa Moodeng application mo' : 'An update on your Moodeng application',
      text,
      short: next,
      button: w.button ? { title: w.button, path } : null
   };
}

/**
 * The same message when the AI writes again ("Let the AI do it", closeWork.ts): only its first line is another one, so nobody
 * gets the same words twice. `count` = which message it is: 2, 3. Pure.
 */
export function reminderText(words: Pick<UpdateText, 'lang' | 'text'>, count: number): string {
   if (count < 2) return words.text;
   const [first, ...rest] = words.text.split('\n\n');
   const hi = /^Hi[^!]*!/.exec(first)?.[0] ?? 'Hi!';
   const again =
      words.lang === 'fil'
         ? count === 2
            ? 'Bukas pa ang Moodeng application mo.'
            : 'Huling paalala namin ito. Bukas pa ang Moodeng application mo.'
         : count === 2
           ? 'Your Moodeng application is still open.'
           : 'This is our last reminder. Your Moodeng application is still open.';
   return [`${hi} ${again}`, ...rest].join('\n\n');
}

// ── how it goes out ──

const HOUR = 3600_000;
/** A person of the team may answer on Messenger for 7 days after they last wrote (Facebook's rule). An hour is kept free. */
export const MESSENGER_HOURS = 7 * 24 - 1;

export type UpdateWays = { messenger: boolean; push: boolean; email: boolean };
/** Messenger and a notification together. No Messenger: an email with the whole text beside the notification. `hours` = since they last wrote to us, null = never. Pure. */
export function updateWays(reach: Record<string, unknown> | null | undefined, wroteAt: string | null | undefined, now: number): UpdateWays & { hours: number | null } {
   const wrote = wroteAt ? Date.parse(wroteAt) : NaN;
   const hours = Number.isFinite(wrote) ? Math.max(0, Math.floor((now - wrote) / HOUR)) : null;
   const messenger = reach?.messenger === true && hours !== null && hours < MESSENGER_HOURS;
   const push = reach?.push === true;
   return { messenger, push, email: !messenger && reach?.email === true, hours };
}
