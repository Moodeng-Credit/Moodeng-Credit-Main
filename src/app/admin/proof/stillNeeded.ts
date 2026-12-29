import { PROOF_PRESETS, type ProofItem } from '@/lib/proofRequests';

// "Before you ask" in the box that makes a link by hand (ProofRequestComposer): what they already sent, which days are
// missing, and what we asked today, so nobody asks for the same paper again and again. The facts come from the database
// function admin_still_needed; here they are only read and put in words. Pure.

export type DayRange = { from: string; to: string };
export type NeededPaper = {
   id: string;
   label: string;
   done: boolean;
   have: DayRange[];
   missing: DayRange[];
   asked: number;
};
export type PastAsk = { at: string; by: 'team' | 'app' | 'ai'; words: string };
export type StillNeeded = { papers: NeededPaper[]; asks: PastAsk[]; asked24h: number; openLinks: number };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const isDate = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const ranges = (v: unknown): DayRange[] =>
   (Array.isArray(v) ? v : []).flatMap((r) => (isObject(r) && isDate(r.from) && isDate(r.to) ? [{ from: r.from, to: r.to }] : []));

/** The answer of admin_still_needed; a broken row is left out. Null = not the shape we know, so show nothing. Pure. */
export function parseStillNeeded(raw: unknown): StillNeeded | null {
   if (!isObject(raw) || !Array.isArray(raw.papers)) return null;
   return {
      papers: raw.papers.flatMap((p) =>
         isObject(p) && typeof p.id === 'string' && typeof p.label === 'string' && p.label.trim() && typeof p.done === 'boolean'
            ? [{ id: p.id, label: p.label.trim(), done: p.done, have: ranges(p.have), missing: ranges(p.missing), asked: count(p.asked) }]
            : []
      ),
      asks: (Array.isArray(raw.asks) ? raw.asks : []).flatMap((a) =>
         isObject(a) && isDate(a.at) && (a.by === 'team' || a.by === 'app' || a.by === 'ai')
            ? [{ at: a.at, by: a.by, words: typeof a.words === 'string' ? a.words : '' }]
            : []
      ),
      asked24h: count(raw.asked_24h),
      openLinks: count(raw.open_links)
   };
}

/** Only what is clearly the same paper. "Money you get from abroad" can be receipts, so it is not on the list. */
const PAPER_OF_ITEM: Record<string, string> = { wallet: 'papers_history', work: 'papers_payslips', address: 'papers_electric' };
export const paperOfItem = (itemId: string): string | null => PAPER_OF_ITEM[itemId] ?? null;

const day = (d: string) => new Date(d).toLocaleDateString('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' });
const rangeText = ({ from, to }: DayRange) => (day(from) === day(to) ? day(from) : `${day(from)} to ${day(to)}`);
const listText = (parts: string[]) => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : (parts[0] ?? ''));

/** "Nov 28 to Dec 16 and Dec 26 to Dec 29"; more than three is said in one go. Pure. */
export function rangesText(list: DayRange[]): string {
   if (list.length <= 3) return listText(list.map(rangeText));
   const first = list.reduce((a, r) => (Date.parse(r.from) < Date.parse(a) ? r.from : a), list[0].from);
   const last = list.reduce((a, r) => (Date.parse(r.to) > Date.parse(a) ? r.to : a), list[0].to);
   return `${list.length} separate stretches between ${day(first)} and ${day(last)}`;
}

/** "9:32 pm" in Manila. Pure. */
export const askTime = (iso: string) =>
   new Date(iso)
      .toLocaleTimeString('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' })
      .replace(/\s/g, ' ')
      .toLowerCase();

const WHO: Record<PastAsk['by'], string> = { team: 'Team', app: 'App', ai: 'AI' };
/** One line of "Asked in the last 24 hours". Pure. */
export function askLine(ask: PastAsk): string {
   const words = ask.words.replace(/\s+/g, ' ').trim();
   const short = words.length > 80 ? `${words.slice(0, 79).trimEnd()}…` : words;
   return [askTime(ask.at), WHO[ask.by], short].filter(Boolean).join(' · ');
}

export type AskWarning = { level: 'have' | 'asked' | 'stop'; text: string };
/** What to say next to each chosen item, by item id. Nothing for a paper we do not know, or that nobody asked for. Pure. */
export function warningFor(chosenItemIds: string[], needed: StillNeeded | null | undefined): Record<string, AskWarning> {
   const warnings: Record<string, AskWarning> = {};
   for (const id of chosenItemIds) {
      const paper = needed?.papers.find((p) => p.id === paperOfItem(id));
      if (!paper) continue;
      const { asked } = paper;
      if (paper.done) warnings[id] = { level: 'have', text: 'We already have this.' };
      else if (asked >= 3) warnings[id] = { level: 'stop', text: `Asked ${asked} times today. Decide with what we have, or call them.` };
      else if (asked > 0)
         warnings[id] = {
            level: 'asked',
            text: `Asked ${asked} ${asked === 1 ? 'time' : 'times'} today already. Ask only for what is still missing.`
         };
   }
   return warnings;
}

// The form's own limit for a hint. They read this one, so every missing day is named as long as it fits.
const HINT_MAX = 200;
function missingHint(paper: NeededPaper): string {
   if (!paper.missing.length) return paper.label;
   const rest = paper.have.length ? '. We already have the other days.' : '';
   const all = `${listText(paper.missing.map(rangeText))}${rest}`;
   return all.length <= HINT_MAX ? all : `${rangesText(paper.missing)}${rest}`;
}

/** "Ask only for what is missing": the form's own item for each paper that is not done, with the exact days as its hint. Pure. */
export const onlyMissing = (needed: StillNeeded): ProofItem[] =>
   needed.papers
      .filter((p) => !p.done)
      .flatMap((paper) =>
         PROOF_PRESETS.filter((item) => paperOfItem(item.id) === paper.id).map(({ id, kind, label }) => ({
            id,
            kind,
            label,
            hint: missingHint(paper)
         }))
      );
