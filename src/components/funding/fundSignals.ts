import type { BorrowerAiReview } from '@/lib/borrowerTier/api';
import type { FundingLink, RiskCheck, RiskVerdict } from '@/lib/loanNotes/api';

import { saysNotLanded } from '../../../supabase/functions/_shared/payLanded';
import { claimedIncome, isPlacedBand } from '../../../supabase/functions/_shared/saidPay';

// One line per issue for the Fund window (George, 2026-12-23: "it's quite long … not repeating itself"). The 12 checks,
// the AI's worries about them and the other AI read of the same borrower often say one thing three times. Here every
// line gets a topic and each topic is shown once; the other wordings stay one tap away. Rules that never bend:
//  - a line from a red check is always shown in full, never shortened or folded away;
//  - every check that is red or yellow leaves at least one line.
// Pure: no I/O, no clock.

export type SignalTopic =
   | 'same_person'
   | 'fake'
   | 'loans'
   | 'account'
   | 'identity'
   | 'linked'
   | 'scan'
   | 'pay'
   | 'betting'
   | 'lenders'
   | 'math'
   | 'through'
   | 'tight'
   | 'name'
   | 'story'
   | 'ai_photo'
   | 'unread'
   | 'papers'
   | 'history'
   | 'network'
   | 'home'
   | 'device'
   | 'call'
   | 'prescreen'
   | 'other';

export interface FundSignal {
   key: string;
   topic: SignalTopic;
   tone: 'bad' | 'warn';
   title: string;
   /** What to read first. A red one can have several; a yellow one has one. */
   lines: string[];
   /** The same issue in other words, or smaller facts about it. */
   more: string[];
}

export interface FundRead {
   signals: FundSignal[];
   /** The payslip's pay was found in a history: said as good news, with what is known of the sender. */
   payLanded: string | null;
}

interface Raw {
   topic: SignalTopic;
   text: string;
   red: boolean;
   /** Said by a rule in the same words for everybody: a sentence about this borrower goes first. */
   general?: true;
   /** Only there so the check is not silent: goes when anything else is said about their papers. */
   filler?: true;
}

// Most serious first: the order they are shown in.
const ORDER: SignalTopic[] = [
   'same_person',
   'fake',
   'loans',
   'account',
   'identity',
   'linked',
   'scan',
   'pay',
   'betting',
   'lenders',
   'call',
   'math',
   'name',
   'ai_photo',
   'unread',
   'through',
   'tight',
   'story',
   'papers',
   'network',
   'home',
   'device',
   'prescreen',
   'history',
   'other'
];

const TITLE: Record<SignalTopic, string> = {
   same_person: 'Same person as another account?',
   fake: 'Signs of a fake paper',
   loans: 'Loans with us',
   account: 'Account',
   identity: 'ID check',
   linked: 'Linked to a bad account',
   scan: 'Fraud scan',
   pay: 'Pay not proven',
   betting: 'Betting',
   lenders: 'Other lenders',
   math: 'Numbers don’t add up',
   through: 'Money goes straight out',
   tight: 'Money is tight',
   name: 'Another name on a paper',
   story: 'Story doesn’t fit',
   ai_photo: 'AI stamp on a photo',
   unread: 'Papers nobody has read',
   papers: 'Papers',
   history: 'History not complete',
   network: 'Who referred them',
   home: 'Same home as a new borrower',
   device: 'Phone and internet',
   call: 'From the call',
   prescreen: 'Pre-screening',
   other: 'Also'
};

/** An AI stamp is never proof by itself (George, 2026-12-22), whatever an AI wrote about it. */
const AI_PHOTO_LINE = 'Not proof of a fake: a photo enhancer like Remini leaves it too. Ask for the original.';

// An AI's free sentence → its topic. The first that fits wins, so the narrow ones come first.
const AI_TOPICS: Array<[SignalTopic, RegExp]> = [
   ['ai_photo', /\bAI[- ](?:label|stamp|generat|made|flag)/i],
   ['call', /\bcall notes?\b/i],
   ['scan', /\bmule\b|cash-?out (?:destination|address)/i],
   [
      'same_person',
      /duplicate|second account|same (?:id|document|person|whats\s?app|facebook|wallet|cash-?out)|(?:whats\s?app|facebook|wallet|document).* shared|shar(?:es|ed|ing) .*(?:whats\s?app|facebook|wallet|cash-?out|document)/i
   ],
   ['betting', /gambl|\bbett?(?:s|ing)?\b|casino|bingo/i],
   ['network', /referral|referrer|referred by/i],
   ['math', /\bmath\b|add up|adds up|balance errors?|calculation|\bapart\b|\bgross\b|sum can/i],
   ['identity', /multiple faces|\bdidit\b|face match|\bID (?:check|verification)/i],
   [
      'name',
      /another name|other name|different name|under the name|name (?:mismatch|discrepancy)|\blacks? .{0,20}\bname\b|not (?:show|display) .{0,30}\bname\b/i
   ],
   [
      'lenders',
      /other lenders?|other loans|loan apps?|another loan|lending apps?|\bGLoan\b|debt deduct|deducted for debt|outside debt|government loans?|balance on \w+/i
   ],
   ['loans', /(?:active|open|unpaid|current).{0,20}\bloan\b|\bloan\b.{0,12}\bopen\b|past due|cycling|(?:rapid|fast) repayment/i],
   ['through', /straight out|pass(?:es|ing)? through|out the same day|drained/i],
   ['tight', /cushion|living expenses|repayment capacity|low balance/i],
   ['story', /mismatch|discrepan|does(?:n['’]t| not) fit/i],
   ['history', /short history|covers only/i],
   ['pay', /salary|payslip|\bpay\b|\bCOE\b|income|payroll|employer|landing|\bwages?\b/i],
   ['device', /\bVPN\b|data-?cent|subnet|location changes|internet line|same (?:phone|browser|internet)/i]
];
const topicOf = (text: string): SignalTopic => AI_TOPICS.find(([, re]) => re.test(text))?.[0] ?? 'other';

/** The flags in "doesn’t fit: name mismatch, story mismatch (paper of Dec 23)". */
const FLAG_WORDS: Record<string, [SignalTopic, string]> = {
   'name mismatch': ['name', 'The name on a paper is not theirs'],
   'name mismatch after id': ['name', 'The name on a paper is not the one on their ID'],
   'name unsure': ['name', 'We can’t tell if the name on a paper is theirs'],
   'story mismatch': ['story', 'A paper doesn’t fit what they told us'],
   'salary not landed': ['pay', 'A paper on its own did not show the pay coming in'],
   'payslip sent before period end': ['pay', 'A payslip was sent before its pay period ended'],
   'income below stated': ['pay', 'The papers show less pay than they told us']
};

/** A big first letter; a picture in front ("🎥 intro: …") goes, the row has its own. */
const capital = (s: string) => {
   const t = s.replace(/^(?:\p{Extended_Pictographic}\uFE0F?\s*)+/u, '');
   return t ? t[0].toUpperCase() + t.slice(1) : s;
};
const isoDay = (iso: string) =>
   new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** "GCash statement (Dec 6): ₱0 in over 12 days · betting ₱950 on 2 days · other lenders ₱0 · partial" → what is wrong in it. */
const statementRaws = (line: string): Array<[SignalTopic, string]> => {
   const m = /^(.+?) statement(?: \(([^)]+)\))?: (.+)$/.exec(line);
   if (!m) return [];
   const [, app, on, rest] = m;
   const paper = `${app} history${on ? ` (${on})` : ''}`;
   const out: Array<[SignalTopic, string]> = [];
   for (const part of rest.split(' · ')) {
      const bet = /^betting (₱[\d,]+)(.*)$/.exec(part);
      const lender = /^other lenders (₱[\d,]+)/.exec(part);
      if (bet) {
         if (bet[1] !== '₱0') out.push(['betting', `${bet[1]}${bet[2]}, ${paper}`]);
      } else if (/gambling|may be betting|^betting found/.test(part)) out.push(['betting', `${paper}: ${part.replace(/^🎰\s*/u, '')}`]);
      else if (lender) {
         if (lender[1] !== '₱0') out.push(['lenders', `Paid ${lender[1]} to other lenders, ${paper}`]);
      } else if (part.startsWith('other name on it')) out.push(['name', `${paper}: ${part}`]);
      else if (/^could not (?:open|check)/.test(part)) out.push(['unread', `${paper}: ${part}`]);
      else if (part === 'partial' || part === 'not finished' || part === 'no statement') {
         const days = /over (\d+) days?/.exec(rest)?.[1];
         out.push([
            'history',
            part === 'partial' && days ? `${paper} shows only ${days} days` : `${paper}: ${part === 'partial' ? 'not complete' : part}`
         ]);
      }
   }
   if (/^₱0 in over/.test(rest)) out.push(['history', `${paper} shows no money coming in`]);
   return out;
};

/** The income check's lines. Numbers that are only for reading (scores, counts) give nothing here: they are under "Everything we checked". */
const incomeRaws = (line: string): Raw[] => {
   const at = (topic: SignalTopic, text: string, red = false): Raw => ({ topic, text, red });
   if (line.startsWith('fake / ')) return [at('fake', capital(line.replace(/^fake \/ /, '')), true)];
   if (line.startsWith('AI stamp on a photo')) return [at('ai_photo', AI_PHOTO_LINE)];
   if (line.startsWith('weak signs')) return [at('papers', capital(line))];
   if (line.startsWith('not read by any AI yet: ')) return [at('unread', capital(line.slice('not read by any AI yet: '.length)))];
   if (/^a (?:payslip|paper) is in another person/.test(line)) return [at('name', capital(line))];
   if (line.startsWith('no proof of income')) return [at('pay', 'No proof of income anywhere yet')];
   if (line.startsWith('doesn’t fit: '))
      return line
         .slice('doesn’t fit: '.length)
         .split(/, (?![^(]*\))/)
         .map((part) => {
            const [, flag, paper = ''] = /^(.*?)( \(paper of [^)]+\))?$/.exec(part) ?? [part, part];
            const words = FLAG_WORDS[flag];
            return words ? { ...at(words[0], `${words[1]}${paper}`), general: true as const } : at('papers', capital(part));
         });
   const link = /^proof link (\d{4}-\d{2}-\d{2}): (.+)$/.exec(line);
   if (link) {
      if (link[2] === 'some') return [];
      return [
         at(
            'papers',
            link[2] === 'serious'
               ? `The AI had serious worries about the proof link of ${isoDay(link[1])}`
               : `Proof link of ${isoDay(link[1])}: ${link[2]}`
         )
      ];
   }
   const declined = /^\d+ sends?: .*?, (\d+) declined/.exec(line);
   if (declined) return [at('papers', `The team declined ${declined[1]} of their papers`)];
   return statementRaws(line).map(([topic, text]) => at(topic, text));
};

const CHECK_TOPIC: Record<string, SignalTopic> = {
   account: 'account',
   identity: 'identity',
   shared: 'same_person',
   linked_bad: 'linked',
   linked_new: 'home',
   mule: 'scan',
   device: 'device',
   call: 'call',
   loans: 'loans',
   prescreen: 'prescreen',
   ai_review: 'other',
   income: 'papers'
};

const checkRaws = (check: RiskCheck): Raw[] => {
   const red = check.status === 'stop';
   const topic = CHECK_TOPIC[check.key] ?? 'other';
   let out: Raw[];
   if (check.key === 'income') out = check.lines.flatMap(incomeRaws);
   else if (check.key === 'call')
      out = check.lines
         .flatMap((l) => l.replace(/^call sheet red flags: /, '').split(/\n|•/))
         .map((l) => l.trim())
         .filter(Boolean)
         .map((text) => ({ topic, text: capital(text), red }));
   else if (check.key === 'prescreen') {
      // The score line is for reading; it is the reason only when nothing else is.
      const said = check.lines.filter((l) => !/^(?:read [^:]+: )?score /.test(l));
      out = (said.length ? said : check.lines).map((text) => {
         const own = topicOf(text);
         return { topic: !red && PRESCREEN_OWN.has(own) ? own : topic, text: capital(text), red };
      });
   } else
      out = check.lines.map((text) => ({
         topic:
            check.key === 'identity' && /^same |duplicated/.test(text)
               ? 'same_person'
               : check.key === 'mule' && !red && /internet|far-apart|phone\/browser/.test(text)
                 ? 'device'
                 : topic,
         text: capital(text),
         red,
         ...(/^3\+ accounts on one internet line/.test(text) ? { general: true as const } : {})
      }));
   // A red or yellow check never goes silent: with nothing readable left, its own first line is said.
   if (check.key === 'income' && !out.length && !red)
      return [{ topic: 'papers', text: 'The AI was not fully sure about their papers', red, filler: true }];
   if (!out.length || (red && !out.some((r) => r.red)))
      out.push({ topic: check.key === 'income' ? 'fake' : topic, text: capital(check.lines[0] ?? check.title), red });
   return out;
};
/** What pre-screening can find that other checks find too. */
const PRESCREEN_OWN = new Set<SignalTopic>(['lenders', 'betting', 'name', 'same_person']);
const PAPER_TOPICS = new Set<SignalTopic>([
   'pay',
   'betting',
   'lenders',
   'math',
   'through',
   'name',
   'story',
   'ai_photo',
   'unread',
   'papers',
   'history',
   'fake'
]);

const words = (s: string) => new Set(s.toLowerCase().match(/[a-z₱\d,]{3,}/g) ?? []);
/** Nearly the same words. */
const alike = (a: string, b: string): boolean => {
   const x = words(a);
   const y = words(b);
   if (!x.size || !y.size) return a === b;
   const both = [...x].filter((w) => y.has(w)).length;
   return both / Math.min(x.size, y.size) >= 0.7;
};

const NOT_SEEN = /not (?:clearly )?(?:seen|in their)|never lands?|can['’]t see/i;
const notSeen = (text: string) => saysNotLanded(text) || NOT_SEEN.test(text);
const UNCHECKED = /couldn['’]t be checked|could not be checked|unchecked|incomplete|cannot confirm/i;

/** "Salary is not seen landing: MariBank shows…" under the title "Pay not seen coming in" → "MariBank shows…". */
const withoutTitle = (text: string, topic: SignalTopic): string => {
   const cut = /^([^:₱]{4,45}): (.{15,})$/.exec(text);
   return cut && topic === 'pay' && notSeen(cut[1]) ? capital(cut[2]) : text;
};

const titleOf = (topic: SignalTopic, texts: string[]): string =>
   topic === 'pay' && texts.some(notSeen)
      ? 'Pay not seen coming in'
      : topic === 'betting' && texts.every((t) => UNCHECKED.test(t))
        ? 'Betting not fully checked'
        : TITLE[topic];

const usd = (n: unknown) =>
   `$${Number(n ?? 0)
      .toFixed(2)
      .replace(/\.00$/, '')}`;
export const linkLine = (l: FundingLink): string =>
   `${l.status ?? 'none'}, ${l.loans} loan${l.loans === 1 ? '' : 's'}${Number(l.owed) > 0 ? `, owes ${usd(l.owed)}` : ''} (${l.via.join(', ')})`;

/**
 * Everything found about this borrower, one entry per issue, the most serious first. `links` are shown by the window itself
 * (with a way to open each account), so a line about one of those accounts is not said again here.
 */
export const fundSignals = (risk: RiskVerdict | null, review: BorrowerAiReview | null, links: FundingLink[] = []): FundRead => {
   const raws: Raw[] = [];
   const flagged = (risk?.checks ?? []).filter((c) => c.status === 'stop' || c.status === 'watch');
   const landedLine = (risk?.checks ?? []).flatMap((c) => c.lines).find((l) => l.startsWith('pay seen landing: ')) ?? null;
   const ownName = Boolean(landedLine && /under their own name/.test(landedLine));
   const linked = links.map((l) => l.username).filter((u): u is string => Boolean(u));
   const isLinked = (text: string) =>
      linked.some((u) => new RegExp(`@${u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w.-])`, 'i').test(text));

   for (const check of flagged) {
      // The other AI read is shown from its newest copy below; the one saved in the check only stands in for it.
      if (check.key === 'ai_review') {
         if (!review) for (const text of check.lines.slice(1)) raws.push({ topic: topicOf(text), text, red: false });
         if (!review && check.lines.length < 2)
            raws.push({ topic: 'other', text: `The AI’s read of this borrower says ${check.lines[0] ?? 'careful'}`, red: false });
         continue;
      }
      raws.push(...checkRaws(check).filter((r) => !(r.topic === 'same_person' && isLinked(r.text))));
   }
   const ai = [...(risk?.ai?.worries ?? []), ...(review?.flags ?? [])].filter((t) => t.trim());
   for (const text of ai) {
      // Our own look found that pay: the AI's "not seen landing" is older or about one paper alone.
      if (landedLine && !ownName && saysNotLanded(text)) continue;
      raws.push({ topic: topicOf(text), text, red: false });
   }
   if (ownName)
      raws.push({ topic: 'pay', text: 'The payslip’s pay came in, but under their own name. Ask which account it came from', red: false });
   if (review?.verdict === 'hold' && !review.flags?.length)
      raws.push({ topic: 'other', text: review.summary || 'The AI’s read of this borrower is a warning', red: false });
   // Raised by the AI with no worry written down: its summary is the reason.
   if (risk && risk.verdict !== 'go' && !raws.length && !links.length)
      raws.push({ topic: 'other', text: risk.ai?.summary || 'The check says careful, without a reason', red: risk.verdict === 'stop' });

   const said = raws.some((r) => !r.filler && PAPER_TOPICS.has(r.topic)) ? raws.filter((r) => !r.filler) : raws;
   const groups: Array<{ topic: SignalTopic; raws: Raw[] }> = [];
   for (const raw of said) {
      const home =
         raw.topic === 'other'
            ? groups.find((g) => g.raws.some((r) => alike(r.text, raw.text)))
            : groups.find((g) => g.topic === raw.topic);
      if (home) home.raws.push(raw);
      else groups.push({ topic: raw.topic, raws: [raw] });
   }

   // With the accounts themselves on screen, an AI sentence about them adds nothing.
   const shown = groups.filter((g) => !(g.topic === 'same_person' && links.length && g.raws.every((r) => !r.red)));
   const signals = shown.map(({ topic, raws: all }, i): FundSignal => {
      const red = all.filter((r) => r.red);
      const texts: string[] = [];
      for (const r of [...all.filter((x) => !x.general), ...all.filter((x) => x.general)]) if (!texts.includes(r.text)) texts.push(r.text);
      const title = titleOf(topic, texts);
      const key = `${topic}-${i}`;
      if (red.length) {
         const lines = [...new Set(red.map((r) => r.text))];
         return { key, topic, tone: 'bad', title, lines, more: texts.filter((t) => !lines.includes(t)) };
      }
      if (topic === 'ai_photo')
         return { key, topic, tone: 'warn', title, lines: [AI_PHOTO_LINE], more: texts.filter((t) => t !== AI_PHOTO_LINE) };
      // The one that says what the title says; of those the one with an amount says the most, otherwise the first.
      const fits =
         topic === 'pay' && texts.some(notSeen)
            ? texts.filter(notSeen)
            : topic === 'betting' && texts.some((t) => !UNCHECKED.test(t))
              ? texts.filter((t) => !UNCHECKED.test(t))
              : texts;
      const best = fits.find((t) => /₱[\d,]*[1-9]/.test(t)) ?? fits[0];
      const more = texts.filter((t) => t !== best && !texts.some((x) => x !== t && x.startsWith(t)));
      return { key, topic, tone: 'warn', title, lines: [withoutTitle(best, topic)], more };
   });
   signals.sort((a, b) => (a.tone === b.tone ? ORDER.indexOf(a.topic) - ORDER.indexOf(b.topic) : a.tone === 'bad' ? -1 : 1));
   return {
      signals,
      payLanded:
         landedLine && !ownName
            ? capital(landedLine.replace('pay seen landing: the payslip’s ', '').replace(/ \(one paper[^)]*\)/, ''))
            : null
   };
};

/** users.monthly_income as a line: what they tapped at sign-up, or the band we placed them in, said as ours (saidPay.ts). */
export const payBandLine = (code: string | undefined): string | null => {
   const band = claimedIncome(code);
   if (!band) return null;
   return `${isPlacedBand(code) ? 'Pay band we placed them in' : 'Sign-up answer'}: ${band.label} a month`;
};
