// The team's Telegram post for a proof of income, written again from nothing (George 2027-01-01: "totally unclear, not
// understandable", "totally redesign it"). The old one glued eight texts under each other: a verdict line with a score, a
// betting line, a limit line, an AI's opinion, ten ticks, the AI's wishes, what is on file and the reader's whole memo.
// Betting was said four times, the AI wrote "we must decline" under "you decide", and two weeks of money were shown as
// "a month".
//
// The new one is read from the top and can be put down after any part:
//   1. what happened and what is wanted of you, with who it is         (code)
//   2. what they sent, in one line, with the money it really shows      (code)
//   3. "In short": the story in two to four sentences                   (Claude from the facts here, plainSummary.ts; left out when it can't)
//   4. what was found, what is not proven yet, what to open yourself    (code, each thing once)
//   5. their loans with us, what else is on file, what a yes does       (code)
// Nothing here decides: the rules are applied before, and their own words are passed in. No score, no ticks for what is
// fine, no row numbers; all of that is one tap away on the admin page. Pure, words only.
import { GAMBLING_MAYBE_FLAG, GAMBLING_UNCHECKED_FLAG } from './incomeDocPhotos.ts';
import { plainDetail, SAID_INFO } from './incomePost.ts';
import { docName } from './preScreenCard.ts';
import { dateRange, money, short } from './teamCard.ts';

type Flag = { code: string; severity: string; detail: string };

export type ProofPostInput = {
   who: string;
   /** "@user · ID name: … · says they earn … a month" and "Asking $40 → repay $44", as the first post says them. */
   whoLine?: string | null;
   loanLine?: string | null;
   /** What the rules did with it. `decide` waits for the team's Approve / Reject. */
   outcome: 'approved' | 'turned_down' | 'decide' | 'sent_back';
   /** Why it approved itself, or what they were asked to send again, in the words the code already has. */
   outcomeWhy?: string | null;
   /**
    * A read nothing acts on by itself, in the line the caller already has for it: a newer paper came after it (paperWait.ts
    * TEAM_ONLY_LINE), or they are rejected or blocked (incomeDocs.ts BLOCKED_LINE).
    */
   onlyForTeam?: string | null;
   /** "A paper the AI would like", for the team and not asked of them (paperAskWords.ts wantedLine), as it is. */
   wanted?: string | null;
   /** The betting rule's own lines (incomeDocGambling.ts): what was found, what the rule did, how to undo it. */
   betting?: string | null;
   paper: {
      doc_type?: string | null;
      from?: string | null;
      currency?: string | null;
      period_start?: string | null;
      period_end?: string | null;
      /** Months it covers, as counted by the reader. */
      months?: number | null;
      /** Null = no name is printed on it; undefined = don't say. */
      holder?: string | null;
   };
   money: { in?: number | null; out?: number | null; net?: number | null; gross?: number | null; pay?: { amount: number; description: string } | null };
   flags: Flag[];
   /**
    * The ticks as saved on the row. The post shows no ticks, but a few of them carry something no flag says (the list's newest day,
    * money going out again, a payslip's account with no such deposit): those lines are kept.
    */
   checks?: Array<{ key: string; label: string; status: string; notes: string[] }>;
   /** Codes of looks of ours that got no answer (notLooked.ts): a person opens the file. */
   notLooked: ReadonlySet<string>;
   missing: string[];
   /** What they were asked now, in English. */
   asked: string[];
   /** One line per paper already on file (incomeCard.ts onFileLines). */
   onFile?: string | null;
   /** late = repaid after the due date; overdue = open and past it. */
   loans?: { repaid: number; late: number; open: number; overdue: number } | null;
   /** What a yes does to their limit; null = nothing to say. */
   limit?: string | null;
   /** Written by Claude from summaryFacts(); null = left out. */
   inShort?: string | null;
};

export const IN_SHORT_HEADING = '🗣 In short (an AI wrote this from the facts below)';
const MAX_FOUND = 6;

const first = (text: string) => text.split(/(?<=[.!?])\s+/)[0] ?? text;
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** "about 2 weeks", "about 1.2 months"; null under four days or without a count. Pure. */
const covers = (months: number | null | undefined): string | null => {
   if (months == null || !Number.isFinite(months) || months < 0.13) return null;
   if (months >= 0.95) return `about ${Math.round(months * 10) / 10} month${months >= 1.05 ? 's' : ''}`;
   const weeks = Math.max(1, Math.round(months * 4.3));
   return `about ${weeks} week${weeks === 1 ? '' : 's'}`;
};

/** "MariBank bank statement, Dec 17 to 31 (about 2 weeks) · ₱46,233 came in, ₱46,216 went out · no name printed on it". Pure. */
export const paperLine = (input: Pick<ProofPostInput, 'paper' | 'money'>): string | null => {
   const { paper: p, money: m } = input;
   if (!p.doc_type || p.doc_type === 'other') return null;
   const name = docName(p.doc_type);
   const from = p.from && !name.toLowerCase().includes(p.from.toLowerCase()) ? `${short(p.from, 40)} ` : '';
   const when = dateRange(p.period_start, p.period_end);
   // How long it covers is said for a history only: a payslip's dates are its pay period.
   const history = /history|statement/.test(p.doc_type);
   const span = !history || !when ? null : p.period_start?.slice(0, 10) === p.period_end?.slice(0, 10) ? 'one day' : covers(p.months);
   const shows =
      m.net != null || m.gross != null
         ? [m.net != null ? `${money(m.net, p.currency)} take-home` : null, m.gross != null ? `${money(m.gross, p.currency)} before deductions` : null].filter(Boolean).join(', ')
         : m.in || m.out
           ? `${money(m.in ?? 0, p.currency)} came in, ${money(m.out ?? 0, p.currency)} went out`
           : null;
   return [
      `📄 ${from}${from ? name[0].toLowerCase() + name.slice(1) : name}${when ? `, ${when}` : ''}${span ? ` (${span})` : ''}`,
      shows,
      m.pay ? `regular pay ${money(m.pay.amount, p.currency)} (“${short(m.pay.description, 40)}”)` : null,
      p.holder === null ? 'no name printed on it' : null
   ]
      .filter(Boolean)
      .join(' · ');
};

/** Whole sentences up to `max` characters: a line never stops in the middle of one ("Please ask for their…"). Pure. */
const wholeSentences = (text: string, max: number): string => {
   const parts = text.split(/(?<=[.!?])\s+/);
   let out = parts[0] ?? '';
   for (const next of parts.slice(1)) {
      if (out.length + 1 + next.length > max) break;
      out = `${out} ${next}`;
   }
   return out;
};
/** A check's sentence for this post: no computer dates of a PDF, no dash that reads as a comma. Pure. */
const plain = (f: Flag): string =>
   plainDetail({
      ...f,
      detail: wholeSentences(
         f.detail
            .replace(/\s*\(D:\d{8,}[^)]*\)/g, '')
            .replace(/\s+—\s+/g, ': '),
         190
      )
   });

const isBetting = (f: Flag) => f.code.startsWith('gambling') && f.code !== GAMBLING_UNCHECKED_FLAG;
/** A look of ours that got no answer, the one for betting too: nothing was found, a person opens the file (George, 2027-01-02: with the
 *  AI reader off, "could not be checked for gambling" stood in the title as "betting was found"). */
const isOpen = (f: Flag, notLooked: ReadonlySet<string>) => notLooked.has(f.code) || f.code === GAMBLING_UNCHECKED_FLAG;
const ORDER = ['red', 'orange', 'info'];
/** These carry advice after the fact ("Get the history … before deciding."): the fact is enough, the ask is under "Not proven yet". */
const FACT_ONLY = new Set(['other_account_not_sent', 'spending_account_not_sent']);

/** What the checks found, each thing once, betting first within its colour. Our own looks that got no answer are not here. Pure. */
export const foundLines = (input: Pick<ProofPostInput, 'flags' | 'notLooked' | 'betting'>): string[] => {
   const seen = new Set<string>();
   return input.flags
      .filter((f) => !isOpen(f, input.notLooked) && f.code !== 'read_unreliable' && f.code !== 'salary_landed')
      .filter((f) => f.severity === 'red' || f.severity === 'orange' || SAID_INFO.has(f.code))
      .sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity) || Number(isBetting(b)) - Number(isBetting(a)))
      .map((f) => {
         // The rule's own lines already say the amount and whose call it is: here only where it was seen.
         const detail = isBetting(f) && input.betting ? { ...f, detail: f.detail.split(/\s+Bet:/)[0] } : FACT_ONLY.has(f.code) ? { ...f, detail: first(f.detail) } : f;
         return `${f.severity === 'red' ? '🔴' : f.severity === 'orange' ? '🟠' : '•'} ${plain(detail)}`;
      })
      .filter((line) => !seen.has(line) && seen.add(line));
};

/** Said elsewhere in the post: the paper's line, "Not proven yet", "Open it yourself", the flags. */
const CHECK_SAID_ELSEWHERE = new Set(['recent', 'name', 'not_ai', 'consistent', 'paper_wanted']);
/** What a tick says that no flag does. A tick that passed says nothing here. Pure. */
export const checkLinesLeft = (input: Pick<ProofPostInput, 'checks' | 'flags'>): string[] =>
   (input.checks ?? [])
      .filter((c) => c.status !== 'pass' && !CHECK_SAID_ELSEWHERE.has(c.key) && c.notes?.[0])
      // "No pay seen arriving" is under "Not proven yet"; a note copied from a flag is under what was found.
      .filter((c) => !(c.key === 'income' && c.status === 'skip') && !input.flags.some((f) => c.notes.includes(f.detail)))
      .map((c) => {
         const note = wholeSentences(c.notes[0].replace(/\s+—\s+/g, ': '), 260);
         return `${c.status === 'fail' ? '🔴' : c.status === 'warn' ? '🟠' : '⚪'} ${c.label}: ${note[0].toLowerCase()}${note.slice(1)}`;
      });

/** What nobody could check for them, so a person opens the file. Pure. */
export const openLines = (input: Pick<ProofPostInput, 'flags' | 'notLooked'>): string[] => [
   ...new Set(input.flags.filter((f) => isOpen(f, input.notLooked) || f.code === 'read_unreliable').map((f) => `• ${plain(f)}`))
];

const loansLine = (l: NonNullable<ProofPostInput['loans']>): string | null => {
   if (!l.repaid && !l.open) return null;
   const parts = [
      l.repaid ? `${l.repaid} loan${l.repaid === 1 ? '' : 's'} repaid${l.late ? `, ${l.late} late` : ', none late'}` : l.late ? `${l.late} late` : null,
      l.open ? `${l.open} open now${l.overdue ? ', past its due date' : ''}` : null
   ].filter(Boolean);
   return `🤝 With us: ${parts.join(' · ')}`;
};

/** "Dec 1 to 16" for the dates in a line of onFileLines, and no totals: those are on the admin page. Pure. */
const onFileShort = (onFile: string | null | undefined): string | null => {
   const lines = (onFile ?? '').split('\n').filter(Boolean);
   if (!lines.length) return null;
   const locked = lines.filter((l) => l.startsWith('🔒')).map((l) => `🔒 ${l.replace(/^[^\s]+\s+/, '')}`);
   const names = lines
      .filter((l) => !l.startsWith('🔒'))
      .map((l) => {
         const m = l.replace(/^[^\s]+\s+/, '').match(/^(.+?)(?: \((20\d\d-\d\d-\d\d) to (20\d\d-\d\d-\d\d)\))?:/);
         return m ? `${m[1]}${m[2] ? ` ${dateRange(m[2], m[3])}` : ''}` : null;
      })
      .filter(Boolean);
   return [names.length ? `📁 Also on file: ${names.join(' · ')}` : null, ...locked].filter(Boolean).join('\n') || null;
};

/**
 * What a yes does to their limit. `plan` is incomeLadder.ts's own sentence; the monthly figure it stands on is said with it,
 * because on a history with no pay in it that figure is money passing through, not earnings. Pure.
 */
export const limitWords = (o: { outcome: ProofPostInput['outcome']; plan: string; monthlyPhp: number; payProven: boolean }): string | null => {
   if (o.outcome !== 'decide' && o.outcome !== 'approved') return null;
   const plan = o.plan.replace(/^Limit plan: /, 'limit ');
   const basis = `counted from about ₱${Math.round(o.monthlyPhp).toLocaleString('en-US')} a month${o.payProven ? '' : ', which is money coming in, not proven pay'}`;
   return `${o.outcome === 'decide' ? 'If you approve' : 'Their limit now'}: ${plan} (${basis})`;
};

const HEAD: Record<ProofPostInput['outcome'], string> = {
   approved: '✅ APPROVED BY ITSELF',
   turned_down: '🚫 TURNED DOWN BY ITSELF',
   decide: '👉 YOUR DECISION',
   sent_back: '↩️ SENT BACK TO THEM'
};

/** Why it waits for a person, in a few words: the worst thing first. Pure. */
export const whyItWaits = (input: Pick<ProofPostInput, 'flags' | 'missing' | 'betting' | 'notLooked'>): string => {
   const real = input.flags.filter((f) => !isOpen(f, input.notLooked));
   const serious = real.some((f) => f.severity === 'red' && !isBetting(f) && f.code !== 'ai_label');
   const bets = Boolean(input.betting) || real.some(isBetting);
   if (serious) return bets ? 'betting and a serious problem were found' : 'a check found a serious problem';
   if (bets) return Boolean(input.betting) || real.some((f) => isBetting(f) && f.code !== GAMBLING_MAYBE_FLAG) ? 'betting was found' : 'there may be betting';
   if (input.flags.some((f) => f.code === GAMBLING_UNCHECKED_FLAG)) return 'we could not check for betting';
   if (input.missing.length) return 'their income is not proven yet';
   if (real.some((f) => f.severity === 'red' || f.severity === 'orange')) return 'a check found something';
   if (input.flags.some((f) => isOpen(f, input.notLooked))) return 'we could not check everything ourselves';
   return 'every check passed';
};

const block = (heading: string, lines: string[]) => (lines.length ? [heading, ...lines].join('\n') : null);

/** The whole post. Telegram's team posts carry no formatting, so headings are capitals and an emoji. Pure. */
export const proofPostText = (input: ProofPostInput): string => {
   const nothing = input.outcome === 'approved' || input.outcome === 'turned_down' ? ' · nothing to do' : '';
   const why = input.outcome === 'decide' ? ` · ${whyItWaits(input)}` : '';
   // Nothing acts on such a read by itself, so it is not put to them as a decision; the buttons under it still work.
   const head = input.onlyForTeam && input.outcome === 'decide' ? '👀 FOR YOUR EYES' : HEAD[input.outcome];
   const found = [...foundLines(input), ...checkLinesLeft(input)];
   const top = [
      `${head} · ${input.who}${nothing}${why}`,
      input.onlyForTeam || null,
      input.outcomeWhy ? short(input.outcomeWhy, 300) : null,
      input.whoLine || null,
      input.loanLine || null,
      paperLine(input)
   ]
      .filter(Boolean)
      .join('\n');
   const asked = input.asked.length ? `We asked them: “${short(input.asked[0], 170)}”${input.asked.length > 1 ? ` and ${input.asked.length - 1} more` : ''}` : null;
   const bottom = [input.loans ? loansLine(input.loans) : null, onFileShort(input.onFile), input.limit && !input.onlyForTeam ? `🪜 ${input.limit}` : null].filter(Boolean).join('\n');
   return [
      top,
      input.inShort ? `${IN_SHORT_HEADING}\n${input.inShort}` : null,
      block('⚠️ FOUND', [...(input.betting ? [input.betting] : []), ...found.slice(0, MAX_FOUND), ...(found.length > MAX_FOUND ? [`and ${found.length - MAX_FOUND} more on the page`] : [])]),
      block(input.outcome === 'approved' ? '⚪ NOT PROVEN, AND APPROVED BY THE RULE ANYWAY' : '❌ NOT PROVEN YET', [...input.missing.map((m) => `• ${cap(m)}`), ...(input.missing.length && input.outcome === 'decide' && !input.onlyForTeam && !input.wanted ? ['Their list in the app asks them for these.'] : [])]),
      input.wanted || null,
      block('👀 OPEN IT YOURSELF', openLines(input)),
      asked,
      bottom || null
   ]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 3900);
};

/**
 * What Claude gets to write "In short" from: the same things the post shows, and nothing that names the person.
 * `first_reader_notes` is the opinion AI's note, marked as unchecked. Pure.
 */
export const summaryFacts = (input: ProofPostInput, more: { work?: string | null; firstReaderNote?: string | null; doesNotFit?: string[] } = {}) => ({
   what_the_rules_did: input.outcome === 'decide' ? `waits for a person: ${whyItWaits(input)}` : HEAD[input.outcome].replace(/^\S+\s/, '').toLowerCase(),
   only_for_the_team: input.onlyForTeam || null,
   already_said_above_your_text: paperLine(input)?.replace(/^📄\s*/, '') ?? 'a paper we could not name',
   they_said_and_ask: [input.whoLine?.replace(/@\S+\s*·?\s*/g, '').replace(/ID name: [^·]+·?\s*/g, '').trim() || null, input.loanLine || null].filter(Boolean),
   their_work_as_they_said_it: more.work ?? null,
   betting_rule: input.betting ? input.betting.split('\n').filter((l) => !/reopen|See all of it/i.test(l)).join(' ') : null,
   found_by_checks: [...foundLines({ ...input, betting: null }), ...checkLinesLeft(input)].map((l) => l.replace(/^\S+\s/, '')),
   not_proven_yet: input.missing,
   could_not_be_checked_by_us: openLines(input).map((l) => l.replace(/^•\s/, '')),
   loans_with_us: input.loans ? (loansLine(input.loans)?.replace(/^\S+\s+With us:\s*/, '') ?? null) : null,
   also_on_file: (input.onFile ?? '').split('\n').filter(Boolean),
   first_reader_notes_unchecked: more.firstReaderNote ? { note: short(more.firstReaderNote, 700), does_not_fit: more.doesNotFit ?? [] } : null
});
