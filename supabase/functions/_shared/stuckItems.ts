// What one person is missing, thing by thing (George, 2026-12-28: "red circles with highlights, like what is missing and
// turns into a button and it opens up", and "how many items missing"). One rule for the red buttons on Admin → Stuck people
// and for the queue post on Telegram (queuePost.ts), so both always count the same. Nothing is decided here: the papers come
// from the database ("gaps" of admin_stuck_people, the loan form's own check), the steps from the line of dots. Pure, no
// imports but the dots: the browser uses this file too.
import type { PathDot, PathKey, PersonPath } from './personPath.ts';

/** them = missing, they have to do it · us = one of us has to look · reading = our AI has it · later = nobody asked yet */
export type ItemWho = 'them' | 'us' | 'reading' | 'later';
export type OpenItem = {
   /** The paper's id (papers_history), or the dot. Two things never share one. */
   key: string;
   /** The dot it belongs to. */
   dot: PathKey;
   who: ItemWho;
   /** "One month of GCash or bank history". */
   name: string;
   /** "only 9 days came"; '' = nothing to add. */
   why: string;
};
/** app_private.person_gaps, as the list carries it. */
export type Gaps = {
   them?: string[] | null;
   us?: string[] | null;
   later?: string[] | null;
   reading?: string[] | null;
   items?: Array<{ id?: string | null; who?: string | null; words?: string | null }> | null;
};

const PAPER_DOT: Record<string, PathKey> = { papers_history: 'history', papers_payslips: 'payslip', papers_pay_lands: 'payslip' };
// What the database asks for besides papers, in its own words (stuck_gaps, person_gaps).
const OTHER: Record<string, [key: string, dot: PathKey]> = {
   'a time for the video call': ['call', 'call'],
   'an answer to our question': ['yes', 'yes'],
   'proof of address': ['address', 'bills']
};
const PAPERS: readonly PathKey[] = ['payslip', 'history', 'bills'];
const isWho = (who: unknown): who is ItemWho => who === 'them' || who === 'us' || who === 'reading' || who === 'later';
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "one month of GCash or bank history (only 9 days came)" → its name and why it does not count. */
const split = (words: string): Pick<OpenItem, 'name' | 'why'> => {
   const hit = /^(.*\S)\s+\(([^()]*)\)$/.exec(words.trim());
   return hit ? { name: cap(hit[1]), why: hit[2] } : { name: cap(words.trim()), why: '' };
};

/** What a dot asks of them, and of us. A dot that is not here says nothing by itself. */
const THEIRS: Partial<Record<PathKey, string>> = {
   signup: 'The first questions',
   messenger: 'Messenger',
   interview: 'The interview',
   payslip: 'Payslip',
   history: 'GCash or bank history',
   bills: 'The bill',
   yes: 'An answer to our question',
   call: 'A time for the video call',
   request: 'The loan request'
};
const OURS: Partial<Record<PathKey, string>> = {
   interview: 'Their interview',
   payslip: 'Payslip',
   history: 'GCash or bank history',
   bills: 'Other papers',
   yes: 'Your yes or no',
   call: 'The video call',
   request: 'Your check of the request',
   funded: 'Money for the loan'
};

const stepItem = (d: PathDot, who: 'them' | 'us'): OpenItem | null => {
   const name = (who === 'them' ? THEIRS : OURS)[d.key];
   return name ? { key: d.key, dot: d.key, who, name, why: d.words } : null;
};

/**
 * Everything open for one person: what they have to do first (the thing they stand on on top), then what waits for us, then
 * what is being read and what nobody asked for yet. Works with only one of the two sources. Pure.
 */
export function openItems(gaps: Gaps | null | undefined, path: PersonPath | null | undefined): OpenItem[] {
   const out: OpenItem[] = [];
   const add = (item: OpenItem | null) => {
      if (item && !out.some((i) => i.key === item.key)) out.push(item);
   };
   const rows = Array.isArray(gaps?.items) ? gaps.items : [];
   for (const r of rows) {
      if (typeof r?.id !== 'string' || typeof r.words !== 'string' || !r.words.trim() || !isWho(r.who)) continue;
      add({ key: r.id, dot: PAPER_DOT[r.id] ?? 'bills', who: r.who, ...split(r.words) });
   }
   const said = new Set(rows.map((r) => r?.words));
   for (const words of Array.isArray(gaps?.them) ? gaps.them : []) {
      if (typeof words !== 'string' || !words.trim() || said.has(words)) continue;
      const [key, dot] = OTHER[words] ?? [`other:${words}`, 'bills'];
      add({ key, dot, who: 'them', ...split(words) });
   }
   for (const d of path?.dots ?? []) {
      const paper = PAPERS.includes(d.key);
      const has = (who: ItemWho) => out.some((i) => i.dot === d.key && i.who === who);
      if (d.state === 'missing' && !has('them')) {
         // The papers are said above, better: a paper nobody asked for is not missing. The ID check and the request are part of
         // the loan form, so they only count once they stand on them.
         if (!d.here && ((paper && gaps) || d.key === 'id' || d.key === 'request')) continue;
         // "We asked, no answer yet": what we asked for is already in the list.
         if (d.key === 'yes' && out.some((i) => i.who === 'them')) continue;
         add(stepItem(d, 'them'));
      } else if (d.state === 'person' && !(paper && gaps)) add(stepItem(d, 'us'));
      else if (d.key === 'funded' && d.state === 'checking') add(stepItem(d, 'us'));
   }
   const here = path?.here;
   const rank = (i: OpenItem) => ({ them: 0, us: 1, reading: 2, later: 3 })[i.who] * 2 + (i.dot === here ? 0 : 1);
   return out
      .map((item, at) => ({ item, at }))
      .sort((a, b) => rank(a.item) - rank(b.item) || a.at - b.at)
      .map(({ item }) => item);
}

/** "2 missing" counts these: what the person still has to send or do. Pure. */
export const missingOf = (items: readonly OpenItem[]): OpenItem[] => items.filter((i) => i.who === 'them');

/**
 * The same line of dots, so that a dot is "missing" only when something is missing there: the papers' own check knows more
 * than the dots (a locked file is theirs, not ours), and what nobody asked for yet comes later. Counts stay as they are. Pure.
 */
export function pathWithItems(path: PersonPath, items: readonly OpenItem[]): PersonPath {
   const dots = path.dots.map((d): PathDot => {
      const theirs = items.filter((i) => i.dot === d.key && i.who === 'them');
      if (theirs.length && d.state !== 'missing') {
         return { ...d, state: 'missing', words: theirs.map((i) => [i.name, i.why || 'not here yet'].join(': ')).join('; ') };
      }
      return d.state === 'missing' && !theirs.length && !d.here ? { ...d, state: 'later' } : d;
   });
   return { ...path, dots };
}
