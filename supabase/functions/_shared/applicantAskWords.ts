// "Ask them" on New applicants → Approve or reject (George, 2026-12-24): someone who is neither a yes nor a no gets ONE
// question about what is missing, on their own page moodeng.app/proof/<token>. The words and the rules that need no
// database, shared by the server (applicantAsk.ts, proofRequests.ts), the list (newApplicants.ts) and the browser. Pure.

/** The one item on the link. */
export const ASK_ITEM = 'applicant_ask';
/** question = they type the answer; proof = they send a photo or file (or say why they can't). */
export type AskKind = 'question' | 'proof';
export type AskQuestion = { en: string; local: string | null; kind: AskKind };
export const ASK_MIN = 8;
export const ASK_MAX = 400;

/** What the board gets for one person: a question to look over, the one they still have not answered, or why not now. */
export type AskDraft =
   /** answered = what they said to our last question, when nobody had seen it as the list loaded. */
   | { ok: true; options: AskQuestion[]; again: null; answered?: string }
   | { ok: true; options: []; again: { asked: string; items: string[] } }
   | { ok: false; why: string };
export type AskSent = { ok: true; ways: string[]; text: string } | { ok: false; why: string };

const list = (items: unknown) => (Array.isArray(items) ? (items as Array<{ id?: unknown; kind?: unknown; label?: unknown } | null>) : []);
/** A link that only holds our question to an applicant. */
export const isApplicantAsk = (items: unknown): boolean => list(items).length > 0 && list(items).every((i) => i?.id === ASK_ITEM);

/** One line, no long dashes. The words stay the words: what the admin typed goes out as they typed it. */
export const tidyAsk = (text: string): string =>
   text
      .replace(/\s*—\s*/g, ', ')
      .replace(/\s+/g, ' ')
      .replace(/ ([,.?!])/g, '$1')
      // a name that ends in an initial: "… SAMPLE M.."
      .replace(/([^.])\.\.(?!\.)/g, '$1.')
      .trim()
      .slice(0, ASK_MAX);

/** The AI's words: also never "send it here on Messenger", because they answer on their page. */
export const cleanAsk = (text: string): string =>
   tidyAsk(
      text
         .replace(/\s*\b(?:(?:right )?here |by replying )?(?:on|in|via|through) (?:Messenger|this chat|the chat|chat)\b(?: here)?/gi, '')
         .replace(/\s*\b(?:dito )?sa (?:Messenger|chat)\b(?: na ito)?/gi, '')
         .replace(/\s*(?:di sini )?(?:lewat|melalui|di) (?:Messenger|chat)\b(?: ini)?/gi, '')
   );

const PAPERS =
   'screenshots?|screens|photos?|pictures?|images?|selfie|payslips?|pay slips?|statements?|history|receipts?|certificates?|contract|permit|IDs?(?! (?:number|no))|COE|PDF|files?|documents?|letter|videos?|recording|bills?|proof';
const SEND = 'send|resend|upload|attach|submit|show us|take(?![- ]home)|retake|record an?';
/** Said about words as often as about papers ("please share your job title"): the paper stands in the same sentence. */
const SHARE = 'share|provide|give us|add an?';
const NOT_WORDS = '(?! (?:us |with us )?(?:more|a bit|a little|about|how|who|why|what|when|where|which|if|whether)\\b)';
const asksToSend = new RegExp(`\\b(?:${SEND})\\b${NOT_WORDS}`, 'i');
const asksToShare = new RegExp(`\\b(?:${SHARE})\\b${NOT_WORDS}`, 'i');
/** "We need your latest payslip", "Can we see your GCash history?": the paper comes right after. */
const weNeed = new RegExp(
   `\\b(?:we (?:\\w+ )?need(?: to see)?|(?:can|could|may) we (?:please )?see) (?:your|a|an|the|one|both) (?:[\\w-]+ ){0,2}(?:${PAPERS})\\b`,
   'i'
);
const theyGive = new RegExp(`\\b(?:you (?:\\w+ )?(?:${SEND}|${SHARE}|take)|your share)\\b`, 'gi');
const namesPaper = new RegExp(`\\b(?:${PAPERS})\\b`, 'i');
/**
 * Asks for something to look at, not for words: names a paper, and one sentence says to give it ("Your proof ends on
 * Nov 2. Please send the latest month."). "You send ₱500 to Ben in your history, who is he?" is a question.
 * Wrong here = no photo button on their page, or one they have no use for.
 */
export const kindOf = (en: string): AskKind =>
   weNeed.test(en) ||
   (namesPaper.test(en) &&
      (en.match(/[^.?!]+[.?!]*/g) ?? []).some((sentence) => {
         const said = sentence
            .trim()
            .replace(/\b(?:(?:can|could|would|will) you|you (?:can|could))\b/gi, 'please')
            .replace(theyGive, 'you');
         if (!/\bplease\b/i.test(said) && /^(?:who|what|why|how|when|where|which|did|do|does|is|are|was|were|has|have)\b/i.test(said))
            return false;
         return asksToSend.test(said) || (asksToShare.test(said) && namesPaper.test(said));
      }))
      ? 'proof'
      : 'question';

export const askItem = (q: AskQuestion) => ({ id: ASK_ITEM, kind: q.kind, label: q.en, ...(q.local ? { hint: q.local } : {}) });

/** What the browser sent, or null when it is not a question we can send. */
export const readAsk = (raw: unknown): AskQuestion | null => {
   const q = (raw ?? {}) as { en?: unknown; local?: unknown; kind?: unknown };
   const en = typeof q.en === 'string' ? tidyAsk(q.en) : '';
   if (en.length < ASK_MIN) return null;
   const local = typeof q.local === 'string' ? tidyAsk(q.local) : '';
   return { en, local: local || null, kind: q.kind === 'proof' ? 'proof' : 'question' };
};

const WAITING = 'Your application is waiting, not rejected.';
/** What they are told, on every channel. */
export const askMessage = (item: { kind?: string; label: string }) => ({
   title: item.kind === 'proof' ? 'One thing we need from you 📎' : 'One question about your application 💬',
   body: `${WAITING} ${/[.?!]$/.test(item.label) ? item.label : `${item.label}.`} It takes 1 minute, no sign-in needed.`
});
export const askButton = (kind: string | undefined) => (kind === 'proof' ? 'Send it' : 'Answer');

/** Asked before and never answered: the same link once more. */
export const againMessage = (items: Array<{ id?: string; kind?: string; label: string }>) => {
   const labels = items.slice(0, 3).map((i) => i.label.replace(/[.]$/, ''));
   const more = items.length - labels.length;
   const what = `${labels.join('; ')}${more > 0 ? `; and ${more} more` : ''}`;
   return {
      title: 'We are still waiting for your answer 💬',
      body: `${WAITING} ${isApplicantAsk(items) ? 'We asked' : 'We still need'}: ${what}${/[?!]$/.test(what) ? '' : '.'} It takes about ${items.length > 1 ? '2 minutes' : '1 minute'}, no sign-in needed.`
   };
};

const ZONE = 'Asia/Bangkok';
const day = (at: Date) => at.toLocaleDateString('en-CA', { timeZone: ZONE });
/** "today at 18:35", "yesterday at 09:10", "on Thu 17 Dec" (Bangkok). */
export const askedWhen = (iso: string, now: number): string => {
   const at = new Date(iso);
   const clock = at.toLocaleTimeString('en-GB', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' });
   if (day(at) === day(new Date(now))) return `today at ${clock}`;
   if (day(at) === day(new Date(now - 86_400_000))) return `yesterday at ${clock}`;
   return `on ${at.toLocaleDateString('en-GB', { timeZone: ZONE, weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')}`;
};

const WAY: Record<string, string> = {
   push: 'app notification',
   Messenger: 'Messenger',
   Telegram: 'Telegram',
   email: 'email',
   text: 'text message',
   'text?': 'text message (not confirmed)'
};
/** What the team reads after Confirm: only the ways that really went out. */
export const askedLine = (ways: string[], again = false): string =>
   ways.length
      ? `${again ? 'Asked again' : 'Asked'} by ${ways.map((w) => WAY[w] ?? w).join(', ')}`
      : 'Saved, but we have no way to reach them now. They see it when they open the app';

/** The newest link of one person, as the board and the list read it. */
export type AskLink = {
   user_id: string;
   items: unknown;
   answers: unknown;
   files: unknown;
   status: string;
   created_at: string;
   sent_at: string | null;
   submitted_at: string | null;
   expires_at: string;
   review?: string | null;
   review_note?: string | null;
};
export const ASK_LINK_FIELDS = 'user_id, items, answers, files, status, created_at, sent_at, submitted_at, expires_at, review, review_note';
/** "Ask again" on the proof page: the same link, open once more, with what is still missing in the team's own words. */
export const linkNote = (l: Pick<AskLink, 'status' | 'review' | 'review_note'>): string | null =>
   l.status === 'open' && l.review === 'ask_again' ? l.review_note?.trim() || null : null;
export const linkIsOpen = (l: Pick<AskLink, 'status' | 'expires_at'>, now: number) => l.status === 'open' && Date.parse(l.expires_at) > now;
export const linkAskedAt = (l: Pick<AskLink, 'sent_at' | 'created_at'>) => l.sent_at ?? l.created_at;
export const linkLabels = (items: unknown): string[] =>
   list(items).flatMap((i) => (typeof i?.label === 'string' && i.label.trim() ? [i.label.trim()] : []));

/** What they answered on the link, in one line. */
export const linkAnswer = (l: Pick<AskLink, 'items' | 'answers' | 'files'>): string => {
   const answers = (l.answers ?? {}) as Record<string, { text?: string; missing?: boolean } | undefined>;
   const files = Array.isArray(l.files) ? l.files.length : 0;
   const said = list(l.items).flatMap((i) => {
      const a = answers[String(i?.id)];
      const text = a?.text?.trim();
      return text ? [a?.missing ? `can’t send it: “${text}”` : `“${text}”`] : [];
   });
   return [files ? `${files} ${files === 1 ? 'file' : 'files'} sent` : '', ...said].filter(Boolean).join(', ');
};
