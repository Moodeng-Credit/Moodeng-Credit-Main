import type { Checklist } from '@/app/admin/stuck/stuckModel';

import type { PathDot, PathKey, PersonPath } from '../../../../supabase/functions/_shared/personPath';
import type { OpenItem } from '../../../../supabase/functions/_shared/stuckItems';

// The line of dots as the admin reads it (George, 2026-12-28: "confusing in what was sent, what is good vs not good, where
// the gambling is, how far they are in", "it looks like we approved them, the interview has a checkmark"). A tick only
// means that we checked it and it is good, or that one of us said yes. What they only did or sent is a plain dot. Every dot
// says its state in a word or two, and what holds them up has a pin with a number: the same number is on its button.
// The steps come from personPath.ts, betting and the warnings from the person's checklist. Nothing is decided here. Pure.

/**
 * sent = they did it, nobody judged it · good = checked and fine, or our yes · part = good so far, not all of it ·
 * missing = they have to do it · bad = it speaks against them · look = one of us has to look · wait = under way
 */
export type Mark = 'sent' | 'good' | 'part' | 'missing' | 'bad' | 'look' | 'wait' | 'later' | 'none';
export type StopKey = PathKey | 'betting';
export type Stop = {
   key: StopKey;
   label: string;
   mark: Mark;
   /** Under the name: "Sent", "Good", "Not here". '' = it has not come to that yet. */
   word: string;
   /** All of it, for the mouse and a screen reader. */
   full: string;
   here: boolean;
   /** 1, 2, 3: it holds them up. null = it does not. */
   pin: number | null;
};
export type StopGroup = { key: string; label: string; stops: Stop[] };
/** An open thing, with the dot it belongs to. Betting is no dot of personPath.ts. */
export type PinItem = Omit<OpenItem, 'dot'> & { dot: StopKey; pin: number | null };

const GROUPS: ReadonlyArray<[key: string, label: string, stops: readonly StopKey[]]> = [
   ['start', 'They applied', ['signup', 'messenger', 'interview']],
   ['papers', 'What they sent', ['payslip', 'history', 'betting', 'bills']],
   ['decision', 'Our decision', ['yes', 'call']],
   ['loan', 'The loan', ['id', 'request', 'funded']]
];
/** The same four parts without anybody's facts: how many dots each has on the list. For the line that is still loading. */
export const STOP_GROUPS: ReadonlyArray<{ key: string; label: string; dots: number }> = GROUPS.map(([key, label, stops]) => ({
   key,
   label,
   dots: stops.filter((s) => s !== 'betting').length
}));
export const MARK_WORDS: Record<Mark, string> = {
   sent: 'They did it',
   good: 'Good',
   part: 'Good so far',
   missing: 'Missing',
   bad: 'Not good',
   look: 'One of us has to look',
   wait: 'Under way',
   later: 'Comes later',
   none: 'Not needed'
};

const PAPERS: readonly StopKey[] = ['payslip', 'history', 'bills'];
/** Done by them. Only an ID check, a paper and our own yes were judged by somebody. */
const DID: Partial<Record<PathKey, string>> = {
   signup: 'Done',
   messenger: 'Connected',
   interview: 'Sent',
   call: 'Happened',
   request: 'Sent'
};
const GOOD: Partial<Record<PathKey, string>> = { yes: 'Yes', id: 'Checked', funded: 'Funded' };
const LOOK: Partial<Record<PathKey, string>> = { yes: 'Yes or no?', call: 'How was it?', request: 'On hold' };
const MISSING: Partial<Record<PathKey, string>> = {
   signup: 'Not finished',
   messenger: 'Not connected',
   interview: 'Not sent',
   yes: 'No answer',
   id: 'Not done',
   request: 'Not sent'
};
const WAIT: Partial<Record<PathKey, string>> = {
   interview: 'Being read',
   call: 'Booked',
   request: 'Being checked',
   funded: 'On the board'
};

/** The checklist's lines that belong to a dot. The others are for whoever says yes or no. */
const LINE_STOP: Record<string, StopKey> = { pay: 'payslip', history: 'history', betting: 'betting', bills: 'bills' };
const SAID_YES = / \(a person has said yes since\)$/;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;
/** The largest find, never a sum: the same bets are often on two papers. */
export function betAmount(c: Checklist | null | undefined): { php: number; more: boolean } | null {
   const top = [...(c?.betting ?? [])].filter((b) => (b.php ?? 0) > 0).sort((a, b) => (b.php ?? 0) - (a.php ?? 0))[0];
   return top ? { php: top.php ?? 0, more: Boolean(c?.betting?.some((b) => b.open)) } : null;
}
const PLACE: Record<string, string> = {
   statement: 'their GCash or bank history',
   paper: 'a proof of income',
   'sign-up': 'what they sent at sign-up',
   'proof link': 'a paper sent on our link'
};
/** "₱680, in what they sent at sign-up (Dec 28)": how much and where. '' = no find with a place. */
export function betWhere(c: Checklist | null | undefined): string {
   const finds = c?.betting ?? [];
   return finds
      .map((b) => {
         const names = b.names.slice(0, 3).join(', ');
         const day = b.at ? new Date(b.at).toLocaleDateString('en-US', { timeZone: 'Asia/Bangkok', month: 'short', day: 'numeric' }) : '';
         const much = b.php ? `${peso(b.php)}${b.open ? ' or more' : ''}` : 'amount not read';
         return `${much}, in ${PLACE[b.src] ?? 'what they sent'}${day ? `, found ${day}` : ''}${names ? ` (${names})` : ''}`;
      })
      .join('; ');
}

type Said = Pick<Stop, 'mark' | 'word' | 'full'>;
function betStop(c: Checklist): Said | null {
   const l = c.lines.find((x) => x.key === 'betting');
   if (!l) return null;
   const much = betAmount(c);
   const amount = much ? `${peso(much.php)}${much.more ? '+' : ''}` : (/₱[\d,]+/.exec(l.text)?.[0] ?? '');
   const full = [l.text, betWhere(c)].filter(Boolean).join('. ');
   const unread = /could not read/.test(l.text);
   switch (l.state) {
      case 'done':
         return { mark: 'good', word: 'None seen', full };
      case 'seen':
         return { mark: 'part', word: amount || (unread ? 'Not all read' : 'Seen, passed'), full };
      case 'person':
         // "Could not read" is not betting.
         return unread && !amount ? { mark: 'look', word: 'Not all read', full } : { mark: 'bad', word: amount || 'Seen', full };
      case 'checking':
         return { mark: 'wait', word: 'Being read', full };
      default:
         return { mark: 'later', word: 'Not checked', full };
   }
}

function dotStop(d: PathDot, here: PathKey | null, items: readonly OpenItem[], c: Checklist | null | undefined): Said {
   const mine = items.filter((i) => i.dot === d.key);
   const open = mine.find((i) => i.who === 'them');
   const why = open?.why || d.words;
   const paper = PAPERS.includes(d.key);
   const say = (mark: Mark, word: string, more = ''): Said => ({ mark, word, full: [d.words, more].filter(Boolean).join('. ') });
   // What the checklist found on a paper that is here: "said far more income than the proof shows".
   const line = paper ? c?.lines.find((l) => LINE_STOP[l.key] === d.key) : undefined;
   switch (d.state) {
      case 'done':
         if (line?.state === 'person') return say('look', 'Look at it', line.text);
         if (paper) return say('good', 'Good');
         if (d.key === 'yes' && c?.decided) return say('good', c.decided.what === 'loan' ? 'For a loan' : 'For a call');
         // Told to book, or booked: that yes was for the call only.
         if (d.key === 'yes' && here === 'call') return say('good', 'For a call');
         return DID[d.key] ? say('sent', DID[d.key] ?? '') : say('good', GOOD[d.key] ?? 'Done');
      case 'person':
         if (d.key === 'call' && /your yes or no/.test(d.words)) return say('look', 'Yes or no?');
         return say('look', LOOK[d.key] ?? (paper ? 'Look at it' : 'Look'), line?.state === 'person' ? line.text : '');
      case 'missing': {
         if (d.key === 'call') return say('missing', /missed/.test(why) ? 'Missed' : 'Not booked');
         if (!paper) return say('missing', MISSING[d.key] ?? 'Missing');
         const days = /only (\d+ days?)/.exec(why)?.[1];
         return say('missing', days ? `Only ${days}` : !why || /not here yet$/.test(why) ? 'Not here' : 'Not enough');
      }
      case 'checking':
         return say('wait', WAIT[d.key] ?? (paper ? 'Being read' : 'Under way'));
      case 'later':
         // The payslips are here; where the pay arrives was never asked for. A pale dot said that nothing came.
         if (d.key === 'payslip' && mine.length && mine.every((i) => i.key !== 'papers_payslips')) {
            const rest = mine.map((i) => `${i.name}: not asked yet`).join('; ');
            return line?.state === 'person'
               ? say('look', 'Look at it', line.text)
               : { mark: 'part', word: 'Good so far', full: `Payslips: here. ${rest}` };
         }
         return say('later', '');
      default:
         return say('none', 'Not needed');
   }
}

/** Warnings of the checklist that nobody has said yes to, as things one of us has to look at. */
function warnItems(c: Checklist | null | undefined, path: PersonPath | null, items: readonly OpenItem[]): Array<Omit<PinItem, 'pin'>> {
   const yesOpen = path?.dots.some((d) => d.key === 'yes' && d.state !== 'done');
   return (c?.lines ?? []).flatMap((l): Array<Omit<PinItem, 'pin'>> => {
      if (l.state !== 'person') return [];
      const dot = LINE_STOP[l.key] ?? (yesOpen ? 'yes' : (path?.here ?? 'yes'));
      // A paper of theirs that nobody has looked at has its button already.
      if (l.key !== 'betting' && !l.warn?.length && items.some((i) => i.dot === dot && i.who === 'us')) return [];
      const why = l.key === 'betting' ? betWhere(c) || l.text : (l.warn?.join('; ') ?? l.text);
      return [{ key: `check:${l.key}`, dot, who: 'us', name: l.label, why: why.replace(SAID_YES, '') }];
   });
}

/** The groups of dots and what is open, with the same numbers on both. Without a checklist there is no dot for betting. Pure. */
export function pathStops(
   path: PersonPath | null,
   items: readonly OpenItem[],
   checklist?: Checklist | null
): { groups: StopGroup[]; items: PinItem[]; done: number; total: number } {
   const all = [...items, ...warnItems(checklist, path, items)];
   const bet = path && checklist ? betStop(checklist) : null;
   const order = GROUPS.flatMap(([, , keys]) => keys);
   // The place they stand on is number 1, then the way goes on from left to right. What nobody asked for holds nobody up.
   const held = order.filter((key) => (key !== 'betting' || bet) && all.some((i) => i.dot === key && i.who !== 'later'));
   const here = path?.here;
   const pins = here && held.includes(here) ? [here, ...held.filter((k) => k !== here)] : held;
   const pinOf = (key: StopKey) => (pins.includes(key) ? pins.indexOf(key) + 1 : null);
   const groups = path
      ? GROUPS.map(
           ([key, label, keys]): StopGroup => ({
              key,
              label,
              stops: keys.flatMap((k): Stop[] => {
                 if (k === 'betting') return bet ? [{ key: k, label: 'Betting', here: false, pin: pinOf(k), ...bet }] : [];
                 const d = path.dots.find((x) => x.key === k);
                 return d ? [{ key: k, label: d.label, here: d.here, pin: pinOf(k), ...dotStop(d, path.here, items, checklist) }] : [];
              })
           })
        )
      : [];
   const stops = groups.flatMap((g) => g.stops).filter((s) => s.mark !== 'none');
   return {
      groups,
      items: all
         .map((i, at) => ({ ...i, at, pin: i.who === 'later' ? null : pinOf(i.dot) }))
         .sort((a, b) => (a.pin ?? 99) - (b.pin ?? 99) || a.at - b.at)
         .map(({ at: _at, ...i }) => i),
      done: stops.filter((s) => s.mark === 'sent' || s.mark === 'good').length,
      total: stops.length
   };
}

/** "Payslip: Not here. payslips for the whole month: not here yet". */
export const stopWords = (s: Stop): string => {
   const word = s.word || MARK_WORDS[s.mark];
   return `${s.label}: ${word}${s.full && s.full.toLowerCase() !== word.toLowerCase() ? `${word.endsWith('?') ? '' : '.'} ${cap(s.full)}` : ''}`;
};

/** Who said yes, to what and when; or that nobody has. A finished interview is not a yes. '' = not known. Pure. */
export function decisionWords(c: Checklist | null | undefined): string {
   if (!c || c.decided === undefined) return '';
   if (!c.decided) return 'Nobody has said yes or no yet.';
   const { what, by, at } = c.decided;
   const when = at
      ? new Date(at).toLocaleString('en-US', {
           timeZone: 'Asia/Bangkok',
           month: 'short',
           day: 'numeric',
           hour: 'numeric',
           minute: '2-digit'
        })
      : '';
   const who = /^(ai|auto)\b/i.test(by ?? '') ? 'Our app' : by || 'Somebody on the team';
   if (what === 'no') return `${who} said no${when ? `, ${when}` : ''}.`;
   if (what === 'loan') return `${by ? `${who} said yes` : 'Approved'} for a loan${when ? `, ${when}` : ''}.`;
   return `${who} said yes for a video call${when ? `, ${when}` : ''}. Not for a loan yet.`;
}
