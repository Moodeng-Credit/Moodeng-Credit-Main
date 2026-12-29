// What Admin → All tools → Claude's answers shows, worked out from the saved rows. Pure, so tests can check it.
// A row is one person in one batch (public.claude_reads): Claude's suggestion, what our main AI said about the same
// papers, whether a person called it right, and what the team decided since.

export type Outcome = 'lend' | 'ask' | 'reject';
/** history = the 30-day GCash, Maya or bank history. chat = a photo from the Messenger chat that did not become a paper. bill = the electric bill or the bill the loan pays, from the loan form. */
export type BetLooks = 'agent' | 'gambler' | 'cant_tell';
export type BetSays = 'agent' | 'for_others' | 'self' | 'denies' | 'nothing';
/** `looks` and the numbers beside it are written since 2026-12-28 (the batch's RULES.md): older answers do not have them. */
export type Betting = {
   found: boolean;
   names: string[];
   total_out: number | null;
   came_back?: number | null;
   from_people?: number | null;
   people?: number | null;
   looks?: BetLooks | null;
   they_say?: BetSays | null;
   looks_why?: string | null;
};

export type SendKind = 'sign_up' | 'income' | 'proof' | 'history' | 'chat' | 'bill';

export interface Sign {
   sign: string;
   proof: string;
}

export interface ClaudePaper {
   sent_as: SendKind;
   type: string;
   from_who: string | null;
   name: string | null;
   from: string | null;
   to: string | null;
   readable: boolean;
   problem: string | null;
}

export interface MainAiSaid {
   kind: SendKind;
   id: string;
   /** When they sent it. */
   at?: string | null;
   /** Pesos of betting our app found in it. */
   bet_php?: number | null;
   says: string | null;
   score?: number | null;
   auto?: string | null;
}

export interface ClaudeRead {
   id: string;
   batch_at: string;
   user_id: string | null;
   pre_screening_id: string | null;
   name: string;
   covers: Array<{ kind: SendKind; id: string; at: string }>;
   outcome: Outcome;
   repay_chance: number | null;
   read: {
      papers?: ClaudePaper[];
      monthly_income?: number | null;
      income_note?: string | null;
      betting?: Betting;
      good?: Sign[];
      bad?: Sign[];
      why?: string | null;
      questions?: string[];
      not_opened?: number;
      left_out?: number;
   };
   main_ai: MainAiSaid[];
   judged: 'right' | 'wrong' | null;
   right_outcome: Outcome | null;
   judged_note: string | null;
   judged_by: string | null;
   judged_at: string | null;
   team: Array<{ kind: SendKind; answer: string; by: string | null }>;
}

export const OUTCOME: Record<Outcome, { word: string; tone: 'good' | 'warn' | 'bad' }> = {
   lend: { word: 'Lend', tone: 'good' },
   ask: { word: 'Ask first', tone: 'warn' },
   reject: { word: 'Reject', tone: 'bad' }
};
export const OUTCOMES: readonly Outcome[] = ['lend', 'ask', 'reject'];

const RANK: Record<Outcome, number> = { lend: 0, ask: 1, reject: 2 };
const AUTO: Record<string, Outcome> = { approved: 'lend', declined: 'reject' };
/** Our main AI has its own words for each kind of paper: sign-ups good/ok/weak, income papers, worry on proof links. */
const SAYS: Record<string, Outcome> = {
   good: 'lend',
   looks_good: 'lend',
   none: 'lend',
   ok: 'ask',
   needs_review: 'ask',
   resend: 'ask',
   some: 'ask',
   weak: 'reject',
   serious: 'reject'
};

const careful = (answers: Array<Outcome | undefined>): Outcome | null =>
   answers.reduce<Outcome | null>((worst, a) => (a && (!worst || RANK[a] > RANK[worst]) ? a : worst), null);

const LOOKS: Record<BetLooks, string> = { agent: 'an agent', gambler: 'a gambler', cant_tell: "can't tell" };
const PILL: Record<BetLooks, { word: string; tone: 'warn' | 'bad' | 'plain' }> = {
   agent: { word: 'Looks like an agent', tone: 'warn' },
   gambler: { word: 'Looks like a gambler', tone: 'bad' },
   cant_tell: { word: "Can't tell", tone: 'plain' }
};
const THEY_SAY: Record<BetSays, string> = {
   agent: 'They say they are an agent.',
   for_others: 'They say it was for other people.',
   self: 'They say they bet themselves.',
   denies: 'They say it is not theirs.',
   nothing: 'They told us nothing about it.'
};

/**
 * Agent or gambler, as Claude read it from the money alone (people do not answer honestly about it). Null = no label yet
 * (an answer from before 2026-12-28). `clash` = what they say is kinder than what the money shows. It decides nothing.
 */
export const betLooks = (
   b: Betting | null | undefined
): { looks: string; numbers: string; says: string | null; why: string | null; clash: boolean } | null => {
   if (!b?.found || !b.looks || !(b.looks in LOOKS)) return null;
   const numbers = [
      b.total_out ? `${peso(b.total_out)} to the sites` : null,
      b.came_back ? `${peso(b.came_back)} came back` : b.total_out ? 'nothing came back' : null,
      b.from_people ? `${peso(b.from_people)} came in from ${b.people ? `${b.people} ` : ''}other people` : 'no money from other people'
   ]
      .filter(Boolean)
      .join(', ');
   const says = b.they_say && b.they_say in THEY_SAY ? THEY_SAY[b.they_say] : null;
   return {
      looks: LOOKS[b.looks],
      numbers,
      says,
      why: b.looks_why?.trim() || null,
      clash: b.looks === 'gambler' && (b.they_say === 'agent' || b.they_say === 'for_others' || b.they_say === 'denies')
   };
};

/** The same label as a pill. Null = no betting, or no label yet. Pure. */
export const betPill = (b: Betting | null | undefined): (typeof PILL)[BetLooks] | null =>
   b?.found && b.looks && b.looks in PILL ? PILL[b.looks] : null;

/** The answers where Claude found betting. Pure. */
export const withBetting = (rows: ClaudeRead[]): ClaudeRead[] => rows.filter((r) => r.read.betting?.found);

/** Betting our app found and Claude did not, in pesos: Claude missed it, or never got that paper. 0 = nothing missed. */
export const missedBet = (r: Pick<ClaudeRead, 'main_ai' | 'read'>): number =>
   r.read.betting?.found ? 0 : Math.max(0, ...r.main_ai.map((a) => Number(a.bet_php) || 0));

/**
 * What Gemini said about this person: people send again until a paper is good, so its newest answer for each kind of paper,
 * then the most careful of those. A no stays a no. Null = it had not answered yet.
 */
export const geminiSaid = (r: Pick<ClaudeRead, 'main_ai'>): Outcome | null => {
   const newest = new Map<SendKind, Outcome>();
   for (const a of [...r.main_ai].sort((x, y) => (x.at ?? '').localeCompare(y.at ?? ''))) {
      const answer = AUTO[a.auto ?? ''] ?? SAYS[a.says ?? ''];
      if (answer && newest.get(a.kind) !== 'reject') newest.set(a.kind, answer);
   }
   return careful([...newest.values()]);
};

const TEAM: Record<string, Outcome> = {
   good: 'lend',
   not_fit: 'reject',
   approved: 'lend',
   declined: 'reject',
   ok: 'lend',
   ask_again: 'ask'
};
/** Decided by a rule or an AI, not by a person: it says nothing about who was right. */
const byMachine = (by: string | null) => /^(auto\b|AI\b|Papers (?:pass|rule|last check)|Signed by them)/i.test((by ?? '').trim());
/** What a person on the team decided about the same papers. */
export const teamSaid = (r: Pick<ClaudeRead, 'team'>): Outcome | null =>
   careful(r.team.filter((t) => !byMachine(t.by)).map((t) => TEAM[t.answer]));

export interface Tally {
   toCheck: number;
   judged: number;
   claudeRight: number;
   /** Of the judged ones where Gemini had answered too. */
   geminiJudged: number;
   geminiRight: number;
   both: number;
   same: number;
}

/** Who was right how often. Only answers a person marked count; "the same" is over every person both have read. */
export const tally = (rows: ClaudeRead[]): Tally => {
   const judged = rows.filter((r) => r.judged && r.right_outcome);
   const withGemini = judged.filter((r) => geminiSaid(r));
   const both = rows.filter((r) => geminiSaid(r));
   return {
      toCheck: rows.filter((r) => !r.judged).length,
      judged: judged.length,
      claudeRight: judged.filter((r) => r.judged === 'right').length,
      geminiJudged: withGemini.length,
      geminiRight: withGemini.filter((r) => geminiSaid(r) === r.right_outcome).length,
      both: both.length,
      same: both.filter((r) => geminiSaid(r) === r.outcome).length
   };
};

const PAPER: Record<string, string> = {
   gcash_history: 'GCash history',
   maya_history: 'Maya history',
   bank_statement: 'Bank statement',
   payslip: 'Payslip',
   remittance: 'Remittance',
   business_permit: 'Business permit',
   gig_earnings: 'Gig earnings',
   seller_payout: 'Seller payout',
   freelance_earnings: 'Freelance earnings',
   sss_contributions: 'SSS contributions',
   check: 'Check',
   salary_letter: 'Salary letter',
   other: 'Other'
};
export const paperName = (type: string): string => PAPER[type] ?? type.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** "3 GCash history, 2 Payslip": what was read, in one line. */
export const papersLine = (papers: ClaudePaper[]): string => {
   const count = new Map<string, number>();
   for (const p of papers) count.set(paperName(p.type), (count.get(paperName(p.type)) ?? 0) + 1);
   return [...count].map(([name, n]) => (n > 1 ? `${name} (${n} files)` : name)).join(', ');
};

export const peso = (n: number): string => `₱${Math.round(n).toLocaleString('en-US')}`;

/** Where the team decides about these papers. Nothing on this page approves or turns anyone down. */
export const decidePath = (r: Pick<ClaudeRead, 'covers' | 'user_id'>): string => {
   const of = (kind: SendKind) => r.covers.find((c) => c.kind === kind)?.id;
   if (of('sign_up')) return `/admin/pre-screening?screen=${of('sign_up')}`;
   if (r.user_id) return `/admin/user/${r.user_id}`;
   return '/admin/pre-screening';
};

/** Not marked yet first; inside that, where Claude and Gemini differ first, then newest. */
export const inOrder = (rows: ClaudeRead[]): ClaudeRead[] =>
   [...rows].sort(
      (a, b) =>
         Number(Boolean(a.judged)) - Number(Boolean(b.judged)) ||
         Number(geminiSaid(a) === a.outcome) - Number(geminiSaid(b) === b.outcome) ||
         Date.parse(b.batch_at) - Date.parse(a.batch_at) ||
         a.id.localeCompare(b.id)
   );
