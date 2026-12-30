import { type AskWarning, type NeededPaper, paperOfItem, type StillNeeded } from '@/app/admin/proof/stillNeeded';
import { ALSO_WALLET_ITEM, ALSO_WALLET_LABEL, type OpenProofLink, type ProofItem } from '@/lib/proofRequests';

// A link made by hand: what is on an open link of theirs already, and what we hold. The database has the same rule
// (app_private.ask_key and create_proof_request, 20261230070000_team_link_no_repeat.sql). Pure.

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

const WE_HOLD = 'We already have: ';
/**
 * The database reads the one list itself, so it can know of a paper we hold when the form does not: the form could not read
 * the list, or it changed since. The rows it named when it refused the link; none it names = every paper on the link.
 * Null = refused for something else. Pure.
 */
export const refusedAsHeld = (message: string, sent: ProofItem[]): ProofItem[] | null => {
   if (!message.startsWith(WE_HOLD)) return null;
   const names = `, ${message.slice(WE_HOLD.length).replace(/\. Say why it is needed again.*$/s, '')}, `;
   const papers = sent.filter((i) => i.kind === 'proof');
   const named = papers.filter((i) => names.includes(`, ${i.label.trim()}, `));
   return named.length ? named : papers;
};

/** The reason to ask again for a paper we hold: this many letters at least, as the database wants. */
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
