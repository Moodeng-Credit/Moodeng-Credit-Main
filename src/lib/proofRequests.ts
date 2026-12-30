// Proof requests: the team asks an applicant for papers or answers (proof they work at their company, their
// work visa abroad, a couple of written answers), after a call or without one, with one link,
// moodeng.app/proof/<token>. See the proof_requests migration. Shared by the page and the admin.
import { paperText } from '@/lib/papersStep';

import { isAgentLink, type PickedPayment } from '../../supabase/functions/_shared/agentProof';
import { isCallFollowup } from '../../supabase/functions/_shared/callLink';

/** 'promise' (made by the betting rule, migration 20261223150000): read it and sign with their full name, on its own card. */
export type ProofItemKind = 'proof' | 'question' | 'promise';
/** list = the payments of their own history that this ask is about (proof that they are an agent, agentProof.ts). */
export type ProofItem = {
   id: string;
   kind: ProofItemKind;
   label: string;
   hint?: string | null;
   list?: PickedPayment[];
   /** Only on the GCash PDF row (webPayAsk.ts): the days it has to show. */
   run?: { from?: string; to?: string };
};
export type ProofAnswer = { text?: string; missing?: boolean };
export type ProofAnswers = Record<string, ProofAnswer>;

/** The papers rule's own id: every reader counts it as the history, from any account. */
export const PAY_ACCOUNT_ITEM = 'papers_history';
/** Asked as well as that one. Old links used this id for "GCash or Maya history". */
export const ALSO_WALLET_ITEM = 'wallet';
/** The database knows the row by these words too (app_private.ask_key): change both or neither. */
export const ALSO_WALLET_LABEL = 'Your GCash or Maya, last 30 days';
const manilaDay = (d: Date) => d.toLocaleDateString('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' });
/** The page has these sentences in Filipino word for word (papersStep.ts, the translation files). Pure. */
export const payAccountHint = (today: Date = new Date()) =>
   `GCash, Maya or your bank. Every day from ${manilaDay(new Date(today.getTime() - 30 * 86_400_000))} to today, with the dates showing.`;
export const alsoWalletHint = (withBank: boolean) =>
   withBank
      ? 'We need this as well as your bank history. No GCash or Maya? Tap “I don’t have this” and tell us.'
      : 'No GCash or Maya? Tap “I don’t have this” and tell us.';

/** Ready-made things to ask for, by what people usually tell us. */
export const PROOF_PRESETS: Array<ProofItem & { emoji: string }> = [
   {
      id: 'work',
      kind: 'proof',
      emoji: '🏢',
      label: 'Proof you work at your company',
      hint: 'Company ID, latest payslip, or certificate of employment'
   },
   {
      id: 'visa',
      kind: 'proof',
      emoji: '✈️',
      label: 'Your work visa or permit abroad',
      hint: 'Photo of your visa page, work permit, OEC, or job contract'
   },
   {
      id: 'business',
      kind: 'proof',
      emoji: '🏪',
      label: 'Proof of your business',
      hint: 'Business permit or DTI, a photo of your store, or recent sales records'
   },
   {
      id: 'remittance',
      kind: 'proof',
      emoji: '💸',
      label: 'Money you get from abroad',
      hint: 'Remittance receipts or GCash history from the last 2–3 months'
   },
   // The hints of these two are worked out when they are picked (admin/proof/stillNeeded.ts presetHint).
   { id: PAY_ACCOUNT_ITEM, kind: 'proof', emoji: '📱', label: 'The account your pay goes into', hint: null },
   { id: ALSO_WALLET_ITEM, kind: 'proof', emoji: '📱', label: ALSO_WALLET_LABEL, hint: null },
   { id: 'school', kind: 'proof', emoji: '🎓', label: 'School ID or enrollment', hint: 'Your school ID or this term’s registration form' },
   { id: 'address', kind: 'proof', emoji: '🏠', label: 'Proof of address', hint: 'A recent electric, water or internet bill' }
];

export const QUESTION_PRESETS: ProofItem[] = [
   { id: 'q_company', kind: 'question', label: 'What is the name of your company?' },
   { id: 'q_job', kind: 'question', label: 'What is your job, and how long have you worked there?' },
   { id: 'q_abroad', kind: 'question', label: 'Which country do you work in, and when does your contract end?' },
   { id: 'q_payday', kind: 'question', label: 'When do you get paid each month?' },
   { id: 'q_contact', kind: 'question', label: 'Who can we contact to confirm? (name and number)' }
];

export const MAX_ITEMS = 10;

/** A short random id for a custom item. */
export const customItemId = (kind: ProofItemKind) => `${kind === 'proof' ? 'p' : 'q'}_${Math.random().toString(36).slice(2, 8)}`;

/** What went wrong with a signature, in words for them; null = something else (try again). Pure. */
export const signProblem = (message: string): string | null =>
   /full name needed/.test(message)
      ? 'Please type your first and last name.'
      : /not the name on the ID/.test(message)
        ? 'Please type your name the same as on your ID.'
        : /link closed|link not found/.test(message)
          ? 'This link is closed. Message us on Facebook and we’ll help.'
          : null;

/** A bill or proof of address: we ask whose name is on it. Pure. */
export const asksWhoseName = (item: ProofItem) =>
   item.kind === 'proof' &&
   (['address', 'cf_bills', 'papers_bill'].includes(item.id) || /\bbill(s|ing)?\b|proof of address/i.test(item.label));
/** Saved as the note under the bill; the team's check reads these words (edge proofChecks.ts billNotes). */
export const BILL_MINE = 'My name is on it';
export const BILL_OTHER = 'Name on it: ';
/** What they told us about the name on a bill: theirs, someone else's (and who), or nothing yet. Pure. */
export const nameOnBill = (text: string | undefined): { whose: 'mine' | 'other' | null; who: string } => {
   const t = text ?? '';
   if (t.startsWith(BILL_MINE)) return { whose: 'mine', who: '' };
   if (t.startsWith(BILL_OTHER.trim())) return { whose: 'other', who: t.slice(BILL_OTHER.trim().length).trimStart() };
   return { whose: null, who: '' };
};

/** What's still missing before they can press Send — one line per item, empty = ready. Pure. */
export const missingItems = (items: ProofItem[], answers: ProofAnswers, fileCounts: Record<string, number>) =>
   items.filter((item) => {
      if (item.kind === 'promise') return false;
      const a = answers[item.id] ?? {};
      if (item.kind === 'question') return !a.text?.trim();
      if (a.missing) return !a.text?.trim();
      if (!(fileCounts[item.id] > 0)) return true;
      if (!asksWhoseName(item)) return false;
      const { whose, who } = nameOnBill(a.text);
      return whose === null || (whose === 'other' && !who.trim());
   });

/**
 * After "Ask again": the things they changed since their last send, a new file or a new answer. Empty = the same send
 * once more, with only the files we already have. Pure.
 */
export const changedItems = (
   items: ProofItem[],
   sent: ProofAnswers | null | undefined,
   answers: ProofAnswers,
   newFiles: Record<string, number>
): string[] => {
   const said = (a: ProofAnswer | undefined) => `${a?.missing ? 'missing' : ''}|${a?.text?.trim() ?? ''}`;
   return items.filter((i) => newFiles[i.id] > 0 || said(answers[i.id]) !== said(sent?.[i.id])).map((i) => i.id);
};

/** The same thing is asked: a row that now asks for another paper (a bill, then a prescription) is not the same. */
const sameAsk = (a: ProofItem, b: ProofItem) => a.id === b.id && a.kind === b.kind && a.label === b.label;
/** `said`: the same words as `en` in pieces, for the languages the page translates (it swaps each piece, never a sentence with paper names in it). */
export type LinkChange = { kept: string[]; en: string; fil: string; said: Array<{ lead: string; labels: string[] }> };
/**
 * The link's list changed while the page was open (a paper came in another way, or the request changed): the rows whose
 * files still fit, and what changed in few words. Null = the same list, so a send that failed was something else. Pure.
 */
export const linkChange = (was: ProofItem[], now: ProofItem[], onFile: string[] = []): LinkChange | null => {
   const gone = was.filter((i) => !now.some((j) => sameAsk(i, j))).map((i) => i.label);
   const added = now.filter((i) => !was.some((j) => sameAsk(i, j))).map((i) => i.label);
   if (!gone.length && !added.length) return null;
   const have = gone.filter((l) => onFile.includes(l));
   const dropped = gone.filter((l) => !onFile.includes(l));
   const say = (lead: string, labels: string[], fil = false) =>
      labels.length ? [`${lead}: ${labels.map((l) => (fil ? paperText(l, 'fil') : l)).join(', ')}.`] : [];
   return {
      kept: was.filter((i) => now.some((j) => sameAsk(i, j))).map((i) => i.id),
      en: ['This list changed.', ...say('We have', have), ...say('Not needed now', dropped), ...say('Please add', added)].join(' '),
      said: [
         { lead: 'We have:', labels: have },
         { lead: 'Not needed now:', labels: dropped },
         { lead: 'Please add:', labels: added }
      ].filter((part) => part.labels.length > 0),
      // FIL: native check
      fil: [
         'Nagbago ang listahan.',
         ...say('Meron na kami', have, true),
         ...say('Hindi na kailangan', dropped, true),
         ...say('Paki-add', added, true)
      ].join(' ')
   };
};

export const proofLink = (token: string) => `https://moodeng.app/proof/${token}`;

/** The message the team pastes into Messenger when they send the link by hand. "The call" only on a link of the call sheet. Pure. */
export const proofLinkMessage = (firstName: string | null, token: string, items?: ProofItem[]) =>
   isAgentLink(items)
      ? `Hi${firstName ? ` ${firstName}` : ''}! You told us about the work you do for other people with an app or site. Please show us that the payments in your history were for them. We picked the payments, you will see them here (about 5 minutes, no sign-in needed):\n${proofLink(token)}`
      : isCallFollowup(items)
        ? `Hi${firstName ? ` ${firstName}` : ''}! Thanks for the call 😊 To finish your application, please send the proof we talked about here (about 2 minutes, no sign-in needed):\n${proofLink(token)}`
        : `Hi${firstName ? ` ${firstName}` : ''}! To finish your application, please send what we ask for here (about 2 minutes, no sign-in needed):\n${proofLink(token)}`;

/** The bits of an open link the admin sees again when they reopen "Ask for proof". */
export type OpenProofLink = {
   id: string;
   token: string;
   created_at: string;
   sent_at: string | null;
   sent_via: string[] | null;
   opened_at: string | null;
   expires_at: string;
   items?: ProofItem[];
};

const bkk = (iso: string) =>
   new Date(iso).toLocaleString('en-US', { timeZone: 'Asia/Bangkok', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** One line about an open link: when it was made, whether we sent it, whether they opened it. Bangkok time. Pure. */
export const openProofLinkStatus = (r: OpenProofLink) =>
   [
      `Made ${bkk(r.created_at)}`,
      r.sent_at ? `sent${r.sent_via?.length ? ` on ${r.sent_via.join(', ')}` : ''}` : 'not sent by us yet',
      r.opened_at ? `opened ${bkk(r.opened_at)}` : 'not opened yet',
      `works until ${bkk(r.expires_at)}`
   ].join(' · ');

/**
 * The note "Ask again" starts with: every open question our checks wrote (the exact account and dates, whose bill it
 * is…), as many as fit. The team reads it, can change it, and sends it. Empty = nothing to ask. Pure.
 */
export const askAgainNote = (checks: Array<{ ask?: string }> | null | undefined, max = 500): string => {
   const asks = [...new Set((checks ?? []).map((c) => c.ask?.trim()).filter((a): a is string => Boolean(a)))];
   const note = (some: string[]) => (some.length > 1 ? some.map((ask, i) => `${i + 1}. ${ask}`).join('\n') : (some[0] ?? ''));
   // Numbered after choosing: one that doesn't fit never leaves a hole in the numbers.
   return note(asks.reduce<string[]>((kept, ask) => (note([...kept, ask]).length <= max ? [...kept, ask] : kept), []));
};
