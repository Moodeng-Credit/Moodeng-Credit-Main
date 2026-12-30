import { type AskWarning, type NeededPaper, paperOfItem, type StillNeeded, type WhyAgain, whyAgain, whyAgainText } from '@/app/admin/proof/stillNeeded';
import { ALSO_WALLET_ITEM, ALSO_WALLET_LABEL, type OpenProofLink, type ProofItem } from '@/lib/proofRequests';

// A link made by hand: what is on an open link of theirs already, and what we hold. The database has the same rule
// (app_private.ask_key, 20261230070000_team_link_no_repeat.sql; create_proof_request, 20261230090000_team_link_knows_waiting.sql). Pure.

const MEDICAL_BILL = 'The prescription or hospital bill';
type Asked = Pick<ProofItem, 'id' | 'kind' | 'label'> & { paper_kind?: string | null };

/**
 * What a row asks for: the paper, else its kind and words. Null = never compared (betting rows: a person picks those
 * payments each time). Same as app_private.ask_key. Pure.
 */
export const askKey = (item: Asked): string | null => {
   if (/^(bet|agent)_/.test(item.id)) return null;
   if (item.kind === 'proof' && item.id === ALSO_WALLET_ITEM && item.label === ALSO_WALLET_LABEL) return 'wallet_also';
   if (item.id === 'papers_bill' && (item.paper_kind === 'medical' || item.label === MEDICAL_BILL)) return 'papers_bill_medical';
   return paperOfItem(item.id) ?? `${item.kind}:${item.label.replace(/\s+/g, ' ').trim().toLowerCase()}`;
};

/** The open links that ask for a row of the new list: these are the ones to send again. Pure. */
export const blockingLinks = (onLink: Record<string, OpenProofLink>, links: OpenProofLink[]): OpenProofLink[] => {
   const ids = new Set(Object.values(onLink).map((l) => l.id));
   return links.filter((l) => ids.has(l.id));
};

/** For each row of the new list (by item id): the open link of theirs that already asks for it. Links come newest first. Pure. */
export const alreadyAsked = (items: ProofItem[], links: OpenProofLink[]): Record<string, OpenProofLink> => {
   const found: Record<string, OpenProofLink> = {};
   for (const item of items) {
      const key = askKey(item);
      const link = key === null ? undefined : links.find((l) => (l.items ?? []).some((o) => askKey(o) === key));
      if (link) found[item.id] = link;
   }
   return found;
};

/** Under a row that is on an open link of theirs already: it stays off the new link. */
export const ON_LINK: AskWarning = {
   level: 'asked',
   text: 'They have not answered the link that asks for this. Send that link again, above.'
};

const paperKey = (p: NeededPaper) => (p.id === 'papers_bill' && p.label === MEDICAL_BILL ? 'papers_bill_medical' : p.id);

/** The rows that ask for a paper the one list says is complete. Pure. */
export const heldRows = (items: ProofItem[], needed: StillNeeded | null | undefined): ProofItem[] => {
   const done = new Set((needed?.papers ?? []).filter((p) => p.done).map(paperKey));
   return items.filter((i) => i.kind === 'proof' && done.has(askKey(i) ?? ''));
};

/** Why a row needs a reason, and the paper it asks for. No paper = only the database knew. */
export type Reason = { why: WhyAgain; paper?: NeededPaper };
/** The rows (by item id) that need a reason. Pure. */
export const reasonRows = (items: ProofItem[], needed: StillNeeded | null | undefined): Record<string, Reason> => {
   const found: Record<string, Reason> = {};
   for (const item of items) {
      const paper = item.kind === 'proof' ? needed?.papers.find((p) => paperKey(p) === askKey(item)) : undefined;
      const why = paper && whyAgain(paper);
      if (why) found[item.id] = { why, paper };
   }
   return found;
};

/** How the database names them, in the order it looks (create_proof_request). */
const REFUSED: Array<[WhyAgain, string]> = [
   ['have', 'We already have: '],
   ['came', 'Already with us and not looked at yet, or a file that may be it is not read yet: '],
   ['often', 'Asked for 3 times in the last 24 hours: ']
];
/** Over the box for the reason: each kind with its own rows. What came in is said row by row, in the words under the row. Pure. */
export const reasonLine = (items: ProofItem[], reasonOf: (item: ProofItem) => Reason | undefined, now: Date = new Date()): string =>
   REFUSED.flatMap(([why, words]) => {
      const rows = items.flatMap((item) => {
         const reason = reasonOf(item);
         return reason?.why === why ? [{ label: item.label, paper: reason.paper }] : [];
      });
      const said = why === 'came' ? rows.filter((r) => r.paper) : [];
      const rest = rows.filter((r) => !said.includes(r)).map((r) => r.label);
      return [...said.map((r) => `${r.label}: ${whyAgainText(why, r.paper, now)}`), ...(rest.length ? [`${words}${rest.join(', ')}.`] : [])];
   }).join(' ');
/**
 * The database reads the one list itself, so it can know of a paper that needs a reason when the form does not: the form
 * could not read the list, or it changed since. The rows it named when it refused the link, and why; none it names = every
 * paper on the link. Null = refused for something else. Pure.
 */
export const refusedForReason = (message: string, sent: ProofItem[]): { why: WhyAgain; rows: ProofItem[] } | null => {
   const [why, words] = REFUSED.find(([, start]) => message.startsWith(start)) ?? [];
   if (!why || !words) return null;
   const names = `, ${message.slice(words.length).replace(/\. Say why it is (?:needed|asked for) again.*$/s, '')}, `;
   const papers = sent.filter((i) => i.kind === 'proof');
   const named = papers.filter((i) => names.includes(`, ${i.label.trim()}, `));
   return { why, rows: named.length ? named : papers };
};

/** The reason to ask again: this many letters at least, as the database wants. */
export const WHY_MIN = 10;
export const whyEnough = (why: string) => why.trim().length >= WHY_MIN;

const NAMES_MAX = 4;
const NAME_LETTERS = 60;
/** "Asks for: A, B, C, D and 2 more". Empty = nothing to name. A promise they sign is not something they send. Pure. */
export const linkAsksLine = (link: OpenProofLink): string => {
   const labels = (link.items ?? [])
      .filter((i) => i.kind !== 'promise')
      .map(({ label }) => (label.length > NAME_LETTERS ? `${label.slice(0, NAME_LETTERS - 1).trimEnd()}…` : label));
   const more = labels.length - NAMES_MAX;
   return labels.length ? `Asks for: ${labels.slice(0, NAMES_MAX).join(', ')}${more > 0 ? ` and ${more} more` : ''}` : '';
};

/**
 * A paper on this open link was asked for 3 times in 24 hours, is not complete and does not wait for us: one more tap
 * before the link goes again. Pure.
 */
export const linkAskedOften = (link: OpenProofLink, needed: StillNeeded | null | undefined): boolean => {
   const keys = new Set((link.items ?? []).map(askKey));
   return (needed?.papers ?? []).some((p) => !p.done && !p.waits && p.asked >= 3 && keys.has(paperKey(p)));
};

/** More than one question in one row. Pure. */
export const manyQuestions = (text: string) => (text.match(/[?？]/g) ?? []).length > 1;
