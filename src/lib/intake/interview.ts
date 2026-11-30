// Income interview (docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md 3.9, 3.10, 3.11): the engine.
// A fixed list of seven FACTS, short video answers for poorer applicants, "this does not add up"
// follow-ups from the rules table (interviewSignals.ts), and hard caps, so nobody is ever stuck:
//   - each fact: ask → simpler, with an example → buttons only; then "not given" and on,
//   - 8 questions (10 once a video is used, 12 for the two lowest tiers), one "one last thing" inside it,
//   - at most 3 follow-ups, at most 4 AI classifications.
// Deterministic: the next question is worked out from the state and the evidence alone. The AI never
// chooses a question; it may classify a typed answer (applyAnswer's `ai`) and re-word a follow-up from a
// strict template (the server validates it, else the rule-written text here is used).
// The applicant never sees a tier. Pure: no browser, no Deno, no clock.
// The server keeps an identical copy (supabase/functions/_shared/intakeInterview.ts) apart from the
// import lines; src/test/interviewSync.test.ts checks the text.
import { BANDS, type IntakeAnswers, type IntakeReads, keptPhp, proofRead, readFor, statementIncomeRead, statementToPerson } from '@/lib/intake/cards';
import {
   type GapId,
   type HouseholdId,
   isDontKnow,
   isEmojiOnly,
   isRefuse,
   isSame,
   looksPasted,
   parseAmount,
   parseFollow,
   parseGap,
   parseHousehold,
   parseOptionPick,
   parsePayday,
   parseProofOwn,
   parseSource,
   parseWorkKind,
   parseYesNo,
   type PaydayId,
   perOf,
   type ProofOwnId,
   type SourceId,
   toMonthly
} from '@/lib/intake/interviewParse';
import {
   type BetSaid,
   betSaidLess,
   type BettingRead,
   type Contradiction,
   type ContraId,
   type Desperation,
   type DesperationInput,
   desperationScore,
   falsehoodSignals,
   findContradictions,
   needTodayWording,
   type Signal,
   type Story
} from '@/lib/intake/interviewSignals';

export type ILang = 'en' | 'fil';
type T = Record<ILang, string>;
const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;

// ── tiers (spec 1d; admin-only) ─────────────────────────────────────────────────────────────────────
export type Tier = 1 | 2 | 3 | 4 | 5;
export const TIER_NAME: Record<Tier, string> = { 1: 'NO LOAN', 2: 'STARTER', 3: 'CORE', 4: 'GROWTH', 5: 'PRIME' };
/** under ₱10,000 → 1 · ₱10,000–14,000 → 2 · over ₱14,000–20,000 → 3 · over ₱20,000–25,000 → 4 · over ₱25,000 → 5. */
export const tierOfPhp = (php: number): Tier => (php < 10_000 ? 1 : php <= 14_000 ? 2 : php <= 20_000 ? 3 : php <= 25_000 ? 4 : 5);
/** Unproven income cannot place above this tier. */
export const UNPROVEN_TOP: Tier = 2;

// ── the facts ───────────────────────────────────────────────────────────────────────────────────────
/** The seven facts, most important first (this is also the order they are asked in). */
export const FACTS = ['kept', 'gap', 'proof_own', 'source', 'payday', 'debts', 'household'] as const;
export type FactId = (typeof FACTS)[number];
export const FACT_LABEL: Record<FactId, string> = {
   kept: 'what they keep a month',
   gap: 'said vs shown',
   proof_own: 'proof is theirs and recent',
   source: 'where it comes from',
   payday: 'when money comes in',
   debts: 'debts paid monthly',
   household: 'who else lives on it'
};
export type FactStatus = 'proven' | 'said' | 'not_given';
export type Via = 'card' | 'tap' | 'typed' | 'video' | 'ai';
export type FactValue = string | number | null;
export type FactState = {
   /** null = still open. */
   status: FactStatus | null;
   value: FactValue;
   tries: number;
   via: Via | null;
   /** Half an answer ("meron" with no amount): kept as "said" if nothing better comes. */
   partial: FactValue;
   /** They said they don't know / would rather not: never asked again. */
   explicit: boolean;
};
export type VideoId = 'v_work' | 'v_pay' | 'v_costs' | 'v_workpay' | 'v_show';
export const VIDEO_FACTS: Record<VideoId, FactId[]> = {
   v_work: ['source'],
   v_pay: ['payday'],
   v_costs: ['debts'],
   v_workpay: ['source', 'payday'],
   v_show: []
};

export const MAX_TRIES = 3;
export const MAX_FOLLOWS = 3;
export const MAX_AI = 4;
export const MAX_VIDEO_TRIES = 2;
export const VIDEO_SECONDS = 45;
export const SHOW_SECONDS = 30;

/** What Gemini read from one recorded answer (the server validates the shape; intakeInterviewAi.ts). */
export type VideoRead = {
   answers: boolean;
   lang: string;
   seconds: number;
   transcript: string;
   /** Two short English lines for the team. */
   english: string;
   amounts: Array<{
      php: number;
      per: 'day' | 'week' | 'half' | 'month' | 'year' | 'project' | 'total' | null;
      what: 'pay' | 'sales' | 'keep' | 'costs' | 'debt' | 'transfer' | null;
   }>;
   months: number | null;
   work: string | null;
   role: 'worker' | 'foreman' | 'owner' | null;
   pattern: PaydayId | null;
   people: number | null;
   tenure_months: number | null;
   /** For a follow-up: the tap answer their words match, if any. */
   pick: string | null;
   auth: { reading: boolean; prompted: boolean; lying_down: boolean; person_visible: boolean | null };
   show: { visible: string; matches: boolean | null } | null;
};

/** What the proofs show, worked out by the server from its own reads (never the phone's). */
export type Evidence = {
   hasProof: boolean;
   readable: boolean;
   provenPhp: number | null;
   docType: string | null;
   own: boolean | null;
   recent: boolean | null;
   proofAgeMonths: number | null;
   lumpPhp: number | null;
   hasHistory: boolean;
   /** STATEMENT STEP: no statement could be given; it is with a person (the history is never asked again). */
   historyToPerson: boolean;
   hasBill: boolean;
   bet: BettingRead | null;
   betSaid: BetSaid | null;
   history: { stopsEarly: boolean; missing: boolean; short: boolean } | null;
   editedProof: boolean;
   aiMadeProof: boolean;
   linkedDocument: boolean;
   leftOverPhp: number | null;
   /** A late bill from the cards: none / under 2 months / more than 2 months. */
   lateBill: 'none' | 'under2' | 'over2' | null;
   desperation: Partial<DesperationInput>;
};
export const NO_EVIDENCE: Evidence = {
   hasProof: false,
   readable: false,
   provenPhp: null,
   docType: null,
   own: null,
   recent: null,
   proofAgeMonths: null,
   lumpPhp: null,
   hasHistory: false,
   historyToPerson: false,
   hasBill: false,
   bet: null,
   betSaid: null,
   history: null,
   editedProof: false,
   aiMadeProof: false,
   linkedDocument: false,
   leftOverPhp: null,
   lateBill: null,
   desperation: {}
};

export type StepLog = {
   seq: number;
   qid: string;
   kind: 'fact' | 'unit' | 'video' | 'follow' | 'photo';
   fact: FactId | null;
   video: VideoId | null;
   contra: ContraId | null;
   level: number;
   mode: 'tap' | 'video';
   raw: string;
   parsed: FactValue;
   /** How the answer was understood. */
   how: 'parser' | 'ai' | 'buttons' | 'video' | 'photo' | 'not_given';
   ms: number | null;
   last: boolean;
   /** 6m, videos: retakes, seconds spoken, language, typed after a failed recording. */
   retakes: number | null;
   seconds: number | null;
   lang: string | null;
   typedFallback: boolean;
   /** This answer settled a "does not add up" follow-up. */
   resolved: boolean;
};

export type InterviewState = {
   v: 1;
   facts: Record<FactId, FactState>;
   vids: Partial<Record<VideoId, { tries: number; done: boolean; ok: boolean; failed: boolean }>>;
   contras: Partial<Record<ContraId, { tries: number; status: 'open' | 'resolved' | 'unresolved'; line: string; answer: string | null }>>;
   story: {
      saidMonthly: number | null;
      salesMonthly: number | null;
      videoMonthly: number | null;
      lumpMonths: number | null;
      workKind: string | null;
      role: 'worker' | 'foreman' | 'owner' | null;
      pattern: string | null;
      tenureMonths: number | null;
      showVisible: string | null;
      showMatches: boolean | null;
      /** The big transfer is (partly) not their pay: the proof's figure no longer counts as proven. */
      lumpExcluded: boolean;
      /** "That was sales": the kept amount is asked once more, after costs. */
      keptRounds: number;
      /** A small amount with no day / week / month: the unit is asked back. */
      unitPhp: number | null;
   };
   asked: number;
   videos: number;
   follows: number;
   ai: number;
   lastAsk: boolean;
   /** Photo asks already made, by what was asked for. */
   photoAsked: string[];
   photos: number;
   flags: string[];
   video: { retakes: number; seconds: number; typed: number; langs: string[]; reading: boolean; prompted: boolean; lyingDown: boolean };
   changed: number;
   pasted: boolean;
   needToday: boolean;
   closed: null | 'complete' | 'cap' | 'silence';
   last: StepLog | null;
};

const openFact = (): FactState => ({ status: null, value: null, tries: 0, via: null, partial: null, explicit: false });
export const emptyState = (): InterviewState => ({
   v: 1,
   facts: {
      kept: openFact(),
      gap: openFact(),
      proof_own: openFact(),
      source: openFact(),
      payday: openFact(),
      debts: openFact(),
      household: openFact()
   },
   vids: {},
   contras: {},
   story: {
      saidMonthly: null,
      salesMonthly: null,
      videoMonthly: null,
      lumpMonths: null,
      workKind: null,
      role: null,
      pattern: null,
      tenureMonths: null,
      showVisible: null,
      showMatches: null,
      lumpExcluded: false,
      keptRounds: 0,
      unitPhp: null
   },
   asked: 0,
   videos: 0,
   follows: 0,
   ai: 0,
   lastAsk: false,
   photoAsked: [],
   photos: 0,
   flags: [],
   video: { retakes: 0, seconds: 0, typed: 0, langs: [], reading: false, prompted: false, lyingDown: false },
   changed: 0,
   pasted: false,
   needToday: false,
   closed: null,
   last: null
});

const clone = (s: InterviewState): InterviewState => JSON.parse(JSON.stringify(s)) as InterviewState;
const flag = (s: InterviewState, f: string) => {
   if (!s.flags.includes(f)) s.flags.push(f);
};
const said = (s: InterviewState, fact: FactId, value: FactValue, via: Via) => {
   s.facts[fact] = { ...s.facts[fact], status: 'said', value, via, partial: null };
};

// ── evidence from the income cards ──────────────────────────────────────────────────────────────────
const NAME_WARN = /\b(name|someone else|another person|different person|not match|does not match|mismatch)\b/i;
const OLD_WARN = /\b(old|older|outdated|expired|months ago|last year|not recent|stale)\b/i;
/** Do the name on the proof and the account's name share a word of 3+ letters? Null when either is missing. */
export const nameMatches = (holder: string | null | undefined, account: string | null | undefined): boolean | null => {
   const words = (x: string) =>
      x
         .toLowerCase()
         .normalize('NFKD')
         .replace(/[\u0300-\u036f]/g, '')
         .split(/[^a-z]+/)
         .filter((w) => w.length >= 3);
   if (!holder || !account) return null;
   const a = words(holder);
   const b = new Set(words(account));
   if (!a.length || !b.size) return null;
   return a.some((w) => b.has(w));
};
/**
 * The evidence the interview works from, out of the income cards' answers and the server's reads (with the
 * history facts the reader worked out in code: largest transfers in, dates covered, betting, lender
 * repayments). `extra` = what other checks stored (edited / AI-made proof, linked accounts, urgency) and
 * the account's name, to compare with the name on the proof.
 */
export const evidenceOf = (
   a: IntakeAnswers,
   reads: IntakeReads,
   extra: Partial<Evidence> & { accountName?: string | null } = {}
): Evidence => {
   const proof = readFor(a, reads, 'proof');
   const shown = proofRead(a, reads);
   // STATEMENT STEP: the statement that shows money coming in stands in for the income proof.
   const stmt = statementIncomeRead(a, reads);
   const gcash = readFor(a, reads, a.work === 'family' ? 'proof' : 'gcash');
   const bill = readFor(a, reads, 'bill');
   const warnings = proof?.warnings ?? [];
   // The history with the most to say: the 30-day history when there is one, else a statement sent as the proof.
   const hist = (gcash?.readable ? gcash.history : null) ?? (proof?.readable ? proof.history : null) ?? null;
   const old = gcash?.readable && gcash.betting && gcash.betting.count > 0 ? gcash.betting : null;
   const rent = a.rent ? (a.rent.mode === 'none' ? 0 : (a.rent.amount ?? 0)) : null;
   const bills = a.bills ? (a.bills.none ? 0 : (a.bills.amount ?? 0)) : null;
   const debts = a.debts?.has === 'yes' ? (a.debts.monthly ?? 0) : 0;
   const income = (shown?.monthly_php as number | undefined) ?? (a.band ? BANDS[a.band].mid : null);
   const apps = a.debts?.has === 'yes' && (a.debts.who ?? []).includes('app');
   const named = nameMatches(proof?.holder_name, extra.accountName);
   const age = proof?.age_months ?? null;
   const lump = (proof?.readable ? proof.history?.largest_in?.[0]?.php : null) ?? hist?.largest_in?.[0]?.php ?? null;
   const rest: Partial<Evidence> & { accountName?: string | null } = { ...extra };
   const extraPressure = extra.desperation;
   delete rest.accountName;
   delete rest.desperation;
   return {
      ...NO_EVIDENCE,
      hasProof: (a.proof?.files?.length ?? 0) > 0 || Boolean(stmt),
      readable: Boolean(proof?.readable) || Boolean(stmt),
      provenPhp: (shown?.monthly_php as number | undefined) ?? null,
      docType: proof?.doc_type ?? null,
      own: named === false || warnings.some((w) => NAME_WARN.test(w)) ? false : named === true ? true : null,
      recent: age != null ? age <= 2 : warnings.some((w) => OLD_WARN.test(w)) ? false : null,
      proofAgeMonths: age,
      lumpPhp: lump,
      hasHistory: Boolean(gcash?.readable) || (a.gcash?.files?.length ?? 0) > 0,
      historyToPerson: statementToPerson(reads),
      hasBill: Boolean(bill?.readable) || (a.bill?.files?.length ?? 0) > 0,
      bet: hist
         ? hist.bet
         : old
           ? {
                total: old.total_php,
                shareOfIn: null,
                days: 0,
                count: old.count,
                names: [],
                patterns: { cashin_then_bet: 0, late_night: 0, after_loan: 0 },
                lenderOut: 0,
                lenders: [],
                hold: false,
                holdWhy: []
             }
           : null,
      history: hist ? { stopsEarly: hist.stops_early, missing: hist.missing, short: hist.short } : null,
      betSaid: (a.g1 as BetSaid | undefined) ?? null,
      leftOverPhp: income != null && rent != null && bills != null ? income - rent - bills - debts : null,
      lateBill: a.late ? (a.late.v === 'no' ? 'none' : a.late.v === 'little' ? 'under2' : 'over2') : null,
      ...rest,
      desperation: {
         lateBills: a.late ? a.late.v !== 'no' : null,
         lendingApps: hist && hist.bet.lenders.length >= 2 ? hist.bet.lenders.length : apps ? 1 : a.debts ? 0 : null,
         lateWithLender: a.debts?.has === 'yes' ? a.debts.late === 'yes' || a.appdebt?.why === 'late' : null,
         borrowToRepay: a.purpose?.v === 'loan' || a.backup === 'app' ? true : null,
         ...(extraPressure ?? {})
      }
   };
};

const PAYDAY_FROM_FAM: Record<string, PaydayId> = { start: 'end', d15: 'd1530', end: 'end', changes: 'changes' };
/** The state the interview starts from: every fact the income cards already answered is filled in, so only what is missing or contradicted is asked. */
export const seedState = (a: IntakeAnswers = {}, ev: Evidence = NO_EVIDENCE): InterviewState => {
   const s = emptyState();
   const kept = keptPhp(a);
   const band = a.band ? BANDS[a.band] : null;
   // A band is a range: its lower end is what they claimed, unless the proof's figure sits inside the band
   // they picked (then they agree, and the proof's figure is the claim too).
   const inBand = band && ev.provenPhp != null && ev.provenPhp >= band.lo && (band.hi == null || ev.provenPhp < band.hi);
   const claim = kept && kept > 0 ? kept : band ? (inBand ? (ev.provenPhp as number) : band.lo > 0 ? band.lo : band.mid) : null;
   if (claim != null) {
      s.story.saidMonthly = claim;
      said(s, 'kept', claim, 'card');
   }
   if (a.sales) s.story.salesMonthly = a.sales;
   if (a.work) said(s, 'source', a.work === 'student' ? 'none' : a.work, 'card');
   if (a.payday) said(s, 'payday', a.payday, 'card');
   else if (a.famwhen) said(s, 'payday', PAYDAY_FROM_FAM[a.famwhen] ?? 'changes', 'card');
   if (a.people) said(s, 'household', a.people, 'card');
   if (a.debts) said(s, 'debts', a.debts.has === 'yes' ? (a.debts.monthly ?? 'yes') : 0, 'card');
   const m = a.mismatch2?.v ?? a.mismatch?.v;
   if (m) {
      said(s, 'gap', m, 'card');
      s.contras.said_vs_shown = { tries: 1, status: 'resolved', line: '', answer: m };
      if (m === 'cash') flag(s, 'rest_in_cash');
      if (m === 'other_account') flag(s, 'other_account');
      if (m === 'sales') s.story.keptRounds = 1;
      if (m === 'proof_right' && ev.provenPhp) {
         s.story.saidMonthly = ev.provenPhp;
         s.facts.kept.value = ev.provenPhp;
      }
   }
   return s;
};

// ── what the engine derives ─────────────────────────────────────────────────────────────────────────
/** The proof's monthly figure, unless they told us the big transfer is not (all) their pay. */
export const provenOf = (s: InterviewState, ev: Evidence): number | null =>
   ev.provenPhp && ev.provenPhp > 0 && !s.story.lumpExcluded ? ev.provenPhp : null;
/** The figure the tier follows: the LOWER of said and shown; said alone is capped at tier 2. Null = nothing to go on. */
export const usedPhp = (s: InterviewState, ev: Evidence): number | null => {
   const p = provenOf(s, ev);
   const c = s.story.saidMonthly;
   return p != null && c != null ? Math.min(p, c) : (p ?? c);
};
export const proposedTier = (s: InterviewState, ev: Evidence): Tier | null => {
   const used = usedPhp(s, ev);
   if (used == null) return null;
   const t = tierOfPhp(used);
   return provenOf(s, ev) == null ? (Math.min(t, UNPROVEN_TOP) as Tier) : t;
};
export const storyOf = (s: InterviewState, ev: Evidence): Story => ({
   saidMonthly: s.story.saidMonthly,
   provenMonthly: provenOf(s, ev),
   salesMonthly: s.story.salesMonthly,
   videoMonthly: s.story.videoMonthly,
   lumpPhp: s.story.lumpExcluded ? null : ev.lumpPhp,
   lumpMonths: s.story.lumpMonths,
   workKind: s.story.workKind,
   role: s.story.role,
   pattern: s.story.pattern ?? (typeof s.facts.payday.value === 'string' ? s.facts.payday.value : null),
   tenureMonths: s.story.tenureMonths,
   proofAgeMonths: ev.proofAgeMonths,
   showVisible: s.story.showVisible,
   showMatches: s.story.showMatches,
   bet: ev.bet && ev.bet.total > 0 ? { total: ev.bet.total, days: ev.bet.days, top: ev.bet.names[0] ?? null } : null
});
/** Contradictions still to ask about, most important first. */
export const openContradictions = (s: InterviewState, ev: Evidence): Contradiction[] =>
   findContradictions(storyOf(s, ev)).filter((c) => {
      const st = s.contras[c.id];
      return !st || st.status === 'open';
   });

/** The caps for this applicant right now (they follow the tier the figures point at; unknown = the strict set). */
export const limitsOf = (s: InterviewState, ev: Evidence) => {
   const tier = proposedTier(s, ev) ?? 2;
   const contra = Object.keys(s.contras).length > 0 || openContradictions(s, ev).length > 0;
   if (tier <= 2)
      return { tier, total: 12, videoCeiling: 7, base: ['v_work', 'v_pay', 'v_costs'] as VideoId[], show: true, history: true, bill: true };
   if (tier === 3) return { tier, total: 10, videoCeiling: 3, base: ['v_workpay'] as VideoId[], show: false, history: true, bill: false };
   return {
      tier,
      total: s.videos > 0 || contra ? 10 : 8,
      videoCeiling: 2,
      base: [] as VideoId[],
      show: false,
      history: contra,
      bill: false
   };
};

// ── wording ─────────────────────────────────────────────────────────────────────────────────────────
type Opt = { id: string; label: T };
const o = (id: string, en: string, fil: string): Opt => ({ id, label: { en, fil } });
const UNSURE = o('unsure', 'I’m not sure', 'Hindi ako sigurado');
export const KEPT_BANDS: Array<Opt & { php: number }> = [
   { ...o('k1', 'Under ₱10,000', 'Mas mababa sa ₱10,000'), php: 7_500 },
   { ...o('k2', '₱10,000 to ₱14,000', '₱10,000 hanggang ₱14,000'), php: 10_000 },
   { ...o('k3', '₱14,001 to ₱20,000', '₱14,001 hanggang ₱20,000'), php: 14_001 },
   { ...o('k4', '₱20,001 to ₱25,000', '₱20,001 hanggang ₱25,000'), php: 20_001 },
   { ...o('k5', 'More than ₱25,000', 'Higit sa ₱25,000'), php: 25_001 }
];
export const FACT_OPTIONS: Record<Exclude<FactId, 'gap'>, Opt[]> = {
   kept: KEPT_BANDS,
   proof_own: [
      o('mine_recent', 'Yes, mine and recent', 'Oo, akin at bago'),
      o('mine_old', 'It’s mine but older', 'Akin pero luma na'),
      o('not_mine', 'It belongs to someone else', 'Sa ibang tao iyon')
   ],
   source: [
      o('job', 'I have a job', 'May trabaho ako'),
      o('sell', 'I sell or freelance', 'Nagbebenta o freelance ako'),
      o('family', 'Family sends money', 'Padala ng pamilya'),
      o('pension', 'Pension or government help', 'Pension o ayuda'),
      o('none', 'Nothing right now', 'Wala pa ngayon')
   ],
   payday: [
      o('d1530', '15th and 30th', 'Kinsenas at katapusan'),
      o('end', 'End of the month', 'Katapusan'),
      o('week', 'Every week', 'Linggo-linggo'),
      o('day', 'Every day', 'Araw-araw'),
      o('changes', 'It changes', 'Pabago-bago')
   ],
   debts: [
      o('d0', 'No debts', 'Walang utang'),
      o('d1', 'Yes, under ₱1,000 a month', 'Meron, wala pang ₱1,000 kada buwan'),
      o('d2', 'Yes, ₱1,000 to ₱3,000', 'Meron, ₱1,000 hanggang ₱3,000'),
      o('d3', 'Yes, more than ₱3,000', 'Meron, higit ₱3,000')
   ],
   household: [
      o('me', 'Just me', 'Ako lang'),
      o('few', '1 or 2 more people', '1 o 2 pang tao'),
      o('many', '3 or more people', '3 o higit pa')
   ]
};
/** A debts button as pesos a month, on the high side (the stricter reading). */
export const DEBT_BAND_PHP: Record<string, number> = { d0: 0, d1: 1000, d2: 3000, d3: 5000 };
export const debtsMonthly = (v: FactValue): number | null =>
   typeof v === 'number' ? v : typeof v === 'string' && v in DEBT_BAND_PHP ? DEBT_BAND_PHP[v] : null;

/** Level 1 = the simple question, 2 = simpler with an example, 3 = buttons only. */
export const FACT_COPY: Record<Exclude<FactId, 'gap'>, [T, T, T]> = {
   kept: [
      { en: 'About how much money do you keep each month?', fil: 'Mga magkano ang naiiwan sa’yo kada buwan?' },
      {
         en: 'No need to be exact. In one month, how many pesos come to you? Example: 12000',
         fil: 'Kahit hindi eksakto. Sa isang buwan, ilang piso ang napupunta sa’yo? Halimbawa: 12000'
      },
      { en: 'Tap the one closest to what you keep in a month.', fil: 'Piliin ang pinakamalapit sa naiiwan sa’yo sa isang buwan.' }
   ],
   proof_own: [
      {
         en: 'Is the proof you sent yours, from the last 2 months?',
         fil: 'Sa’yo ba ang patunay na pinadala mo, at mula sa huling 2 buwan?'
      },
      {
         en: 'Whose name is on that paper? Is it from this month or last month? Example: mine, last month',
         fil: 'Kaninong pangalan ang nasa papel? Ngayong buwan ba o nakaraang buwan? Halimbawa: akin, last month'
      },
      { en: 'Tap one about the proof you sent.', fil: 'Pumili ng isa tungkol sa patunay na pinadala mo.' }
   ],
   source: [
      { en: 'Where does your money come from?', fil: 'Saan galing ang pera mo?' },
      {
         en: 'What do you do to earn? Example: cashier, I sell food, my husband sends money',
         fil: 'Ano ang ginagawa mo para kumita? Halimbawa: cashier, nagtitinda ng pagkain, padala ng asawa'
      },
      { en: 'Tap the one that fits you best.', fil: 'Piliin ang pinakabagay sa’yo.' }
   ],
   payday: [
      { en: 'When does your money usually come in?', fil: 'Kailan kadalasang pumapasok ang pera mo?' },
      {
         en: 'What day do you get paid? Example: every 15 and 30, or every Saturday',
         fil: 'Anong araw ka sumasahod? Halimbawa: kada 15 at 30, o kada Sabado'
      },
      { en: 'Tap how often money comes in.', fil: 'Piliin kung gaano kadalas pumapasok ang pera.' }
   ],
   debts: [
      { en: 'Are you paying any debt every month?', fil: 'May binabayaran ka bang utang kada buwan?' },
      {
         en: 'Loans, 5-6, lending apps, hulugan: how much do you pay for them in one month? Example: none, or 1500',
         fil: 'Utang, 5-6, lending app, hulugan: magkano ang binabayad mo sa isang buwan? Halimbawa: wala, o 1500'
      },
      { en: 'Tap what you pay for debts in a month.', fil: 'Piliin ang binabayad mo sa utang sa isang buwan.' }
   ],
   household: [
      { en: 'Who else lives on this money?', fil: 'Sino pa ang umaasa sa perang ito?' },
      {
         en: 'How many people do you feed with this money, not counting you? Example: my wife and 2 kids',
         fil: 'Ilang tao ang pinapakain mo sa perang ito, bukod sa’yo? Halimbawa: asawa at 2 anak'
      },
      { en: 'Tap how many people live on this money.', fil: 'Piliin kung ilan ang umaasa sa perang ito.' }
   ]
};
/** Sellers are asked what is left after costs (spec 3.8: only that is income). */
export const KEPT_SELLER: [T, T, T] = [
   {
      en: 'After your costs, about how much is left for you each month?',
      fil: 'Pagkatapos ng gastos sa paninda, mga magkano ang naiiwan sa’yo kada buwan?'
   },
   {
      en: 'Take your sales, then take away what you spend on goods. How many pesos are left? Example: 9000',
      fil: 'Kunin ang benta, tapos ibawas ang puhunan sa paninda. Ilang piso ang natitira? Halimbawa: 9000'
   },
   { en: 'Tap the one closest to what is left for you in a month.', fil: 'Piliin ang pinakamalapit sa natitira sa’yo sa isang buwan.' }
];
export const VIDEO_COPY: Record<VideoId, [T, T]> = {
   v_work: [
      {
         en: 'Tell us about a normal work day: what you do and who pays you.',
         fil: 'Ikuwento ang karaniwang araw mo sa trabaho: ano ang ginagawa mo at sino ang nagbabayad sa’yo.'
      },
      {
         en: 'In your own words: what is your work, and who gives you your pay?',
         fil: 'Sa sarili mong salita: ano ang trabaho mo, at sino ang nagbibigay ng bayad mo?'
      }
   ],
   v_pay: [
      {
         en: 'How and when do you get paid? Daily, weekly, or at the end?',
         fil: 'Paano at kailan ka binabayaran? Arawan, lingguhan, o sa dulo?'
      },
      { en: 'Say how much you get each time, and how often.', fil: 'Sabihin kung magkano ang natatanggap mo kada bayad, at gaano kadalas.' }
   ],
   v_costs: [
      {
         en: 'What do you have to pay each month, and what is left?',
         fil: 'Ano ang mga binabayaran mo kada buwan, at magkano ang natitira?'
      },
      {
         en: 'Name your monthly payments one by one, then say what is left for you.',
         fil: 'Isa-isahin ang binabayaran mo kada buwan, tapos sabihin kung magkano ang natitira sa’yo.'
      }
   ],
   v_workpay: [
      {
         en: 'Tell us what work you do, who pays you, and when you get paid.',
         fil: 'Sabihin kung ano ang trabaho mo, sino ang nagbabayad, at kailan ka binabayaran.'
      },
      {
         en: 'In your own words: your work, and how often you get paid.',
         fil: 'Sa sarili mong salita: ang trabaho mo, at gaano kadalas ang bayad sa’yo.'
      }
   ],
   v_show: [
      {
         en: 'Show us where you earn: your stall, tools, workplace, or the app where your pay arrives. Say one sentence about it.',
         fil: 'Ipakita kung saan ka kumikita: tindahan, gamit, pinagtatrabahuhan, o ang app kung saan pumapasok ang bayad mo. Magsabi ng isang pangungusap tungkol dito.'
      },
      {
         en: 'Point your camera at your work place or tools for 15 seconds and say what it is.',
         fil: 'Itutok ang camera sa pinagtatrabahuhan o gamit mo nang 15 segundo at sabihin kung ano ito.'
      }
   ]
};
export const PHOTO_COPY: Record<string, T> = {
   proof: {
      en: 'Send one photo that shows your money coming in: a payslip, or your GCash history.',
      fil: 'Mag-send ng isang photo na nagpapakita ng pumapasok mong pera: payslip, o GCash history.'
   },
   other_account: {
      en: 'Send one screenshot of the other account or app where the rest comes in.',
      fil: 'Mag-send ng isang screenshot ng ibang account o app kung saan pumapasok ang iba.'
   },
   history: {
      en: 'Send screenshots of your GCash or bank history for the last 30 days. You can add several.',
      fil: 'Mag-send ng screenshots ng GCash o bank history mo sa huling 30 araw. Puwedeng marami.'
   },
   bill: {
      en: 'Send a photo of one bill in your home, like electricity or water.',
      fil: 'Mag-send ng photo ng isang bill sa bahay ninyo, tulad ng kuryente o tubig.'
   }
};
export const UI_COPY = {
   tapOrType: { en: 'Tap one, or type it.', fil: 'Pumili ng isa, o i-type.' },
   tapOrNumber: { en: 'Tap one, or type the number.', fil: 'Pumili ng isa, o i-type ang number.' },
   sellerHelp: { en: 'Sales are not the same as what you keep.', fil: 'Iba ang benta sa naiiwan sa’yo.' },
   video: { en: 'Record 15 to 45 seconds. Any language.', fil: 'Mag-record ng 15 hanggang 45 segundo. Kahit anong wika.' },
   show: {
      en: 'Record 15 to 30 seconds. No other people need to be in it.',
      fil: 'Mag-record ng 15 hanggang 30 segundo. Hindi kailangang may ibang tao.'
   },
   followSub: { en: 'Tap one, or record a short answer.', fil: 'Pumili ng isa, o mag-record ng maikling sagot.' },
   last: { en: 'One last thing and we’re done. ', fil: 'Isa na lang at tapos na tayo. ' },
   unit: { en: 'Is {x} for one day, one week, or one month?', fil: 'Ang {x} ba ay para sa isang araw, isang linggo, o isang buwan?' },
   addPhoto: { en: 'Add a photo', fil: 'Mag-add ng photo' },
   noPhoto: { en: 'I don’t have one right now', fil: 'Wala ako ngayon' },
   typeInstead: { en: 'Type it instead', fil: 'I-type na lang' },
   progress: { en: '{n} of about {of}', fil: '{n} sa mga {of}' },
   thanks: { en: 'Thank you. That’s all we need for now.', fil: 'Salamat. Iyan lang ang kailangan namin sa ngayon.' },
   welcomeBack: { en: 'Welcome back. Let’s pick up where we stopped.', fil: 'Welcome back. Ituloy natin kung saan tayo huminto.' }
} as const;
const UNIT_OPTIONS: Opt[] = [
   o('day', 'One day', 'Isang araw'),
   o('week', 'One week', 'Isang linggo'),
   o('half', '15 days (kinsenas)', '15 araw (kinsenas)'),
   o('month', 'One month', 'Isang buwan')
];
const PHOTO_OPTIONS: Opt[] = [o('add', UI_COPY.addPhoto.en, UI_COPY.addPhoto.fil), o('none', UI_COPY.noPhoto.en, UI_COPY.noPhoto.fil)];

/** What the AI gets to re-word a follow-up (strict template; the server validates the output). */
export type FollowTemplate = {
   contra: ContraId;
   a: { what: string; php: number | null };
   b: { what: string; php: number | null };
   work: string | null;
   lang: ILang;
   options: Array<{ id: string; label: string }>;
   followups_left: number;
   fallback: string;
};

export type Question =
   | {
        done: false;
        id: string;
        kind: 'fact' | 'unit' | 'video' | 'follow' | 'photo';
        fact: FactId | null;
        video: VideoId | null;
        contra: ContraId | null;
        photo: string | null;
        level: 1 | 2 | 3;
        mode: 'tap' | 'video';
        text: string;
        sub: string | null;
        options: Array<{ id: string; label: string }>;
        allowType: boolean;
        allowVideo: boolean;
        allowPhoto: boolean;
        maxSeconds: number | null;
        last: boolean;
        progress: { n: number; of: number };
        template: FollowTemplate | null;
     }
   | { done: true; why: 'complete' | 'cap' | 'closed' };
type Ask = Extract<Question, { done: false }>;

// ── the next question ───────────────────────────────────────────────────────────────────────────────
const factNeeded = (s: InterviewState, ev: Evidence, f: FactId): boolean => {
   const st = s.facts[f];
   if (st.status !== null || st.tries >= MAX_TRIES || st.explicit) return false;
   if (f === 'gap') return false; // asked as the said_vs_shown follow-up
   // Not asked when the proof already gives the figure (only what is missing or contradicted is asked).
   if (f === 'kept') return s.story.keptRounds === 1.5 || (s.story.saidMonthly == null && provenOf(s, ev) == null);
   if (f === 'proof_own') return ev.hasProof && ev.readable && !(ev.own === true && ev.recent === true);
   return true;
};
const videoDue = (s: InterviewState, ev: Evidence, v: VideoId): boolean => {
   const lim = limitsOf(s, ev);
   const st = s.vids[v];
   if (st?.done || (st?.tries ?? 0) >= MAX_VIDEO_TRIES || s.videos >= lim.videoCeiling) return false;
   if (v === 'v_show') return lim.show && !earlyStop(s, ev);
   return lim.base.includes(v);
};
/** Early stop (3.10 addendum): the base videos were answered and everything agrees with a proven figure. */
export const earlyStop = (s: InterviewState, ev: Evidence): boolean => {
   const lim = limitsOf(s, ev);
   return (
      lim.base.every((v) => s.vids[v]?.ok) &&
      provenOf(s, ev) != null &&
      Object.keys(s.contras).filter((c) => c !== 'said_vs_shown' || s.contras.said_vs_shown?.answer !== 'proof_right').length === 0 &&
      openContradictions(s, ev).length === 0
   );
};
const coveredByVideo = (s: InterviewState, ev: Evidence, f: FactId): boolean =>
   (Object.keys(VIDEO_FACTS) as VideoId[]).some((v) => VIDEO_FACTS[v].includes(f) && videoDue(s, ev, v));
const photoDue = (s: InterviewState, ev: Evidence): string | null => {
   const lim = limitsOf(s, ev);
   if (s.contras.said_vs_shown?.answer === 'other_account' && s.facts.gap.via !== 'card' && !s.photoAsked.includes('other_account'))
      return 'other_account';
   if (lim.history && !ev.hasHistory && !ev.historyToPerson && !s.photoAsked.includes('history')) return 'history';
   if (lim.bill && !ev.hasBill && !s.photoAsked.includes('bill')) return 'bill';
   return null;
};

const fill = (t: string, vars: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));
const labels = (opts: Opt[], lang: ILang) => opts.map((x) => ({ id: x.id, label: x.label[lang] }));

const factAsk = (s: InterviewState, f: Exclude<FactId, 'gap'>, lang: ILang, last: boolean): Omit<Ask, 'progress'> => {
   const level = (last ? 3 : Math.min(3, s.facts[f].tries + 1)) as 1 | 2 | 3;
   const seller = f === 'kept' && (s.facts.source.value === 'sell' || s.story.keptRounds > 0);
   const copy = seller ? KEPT_SELLER : FACT_COPY[f];
   const opts = level === 3 ? [...FACT_OPTIONS[f], UNSURE] : FACT_OPTIONS[f];
   return {
      done: false,
      id: `fact:${f}`,
      kind: 'fact',
      fact: f,
      video: null,
      contra: null,
      photo: null,
      level,
      mode: 'tap',
      text: `${last ? UI_COPY.last[lang] : ''}${copy[level - 1][lang]}`,
      sub:
         level === 3
            ? null
            : seller && level === 1
              ? UI_COPY.sellerHelp[lang]
              : f === 'kept' || f === 'debts'
                ? UI_COPY.tapOrNumber[lang]
                : UI_COPY.tapOrType[lang],
      options: labels(opts, lang),
      allowType: level < 3,
      allowVideo: false,
      allowPhoto: f === 'kept' || f === 'proof_own',
      maxSeconds: null,
      last,
      template: null
   };
};
const followAsk = (s: InterviewState, ev: Evidence, c: Contradiction, lang: ILang, last: boolean): Omit<Ask, 'progress'> => {
   const tries = s.contras[c.id]?.tries ?? 0;
   const text = c.ask[Math.min(1, tries)][lang];
   const options = c.options.map((x) => ({ id: x.id, label: x.label[lang] }));
   const lim = limitsOf(s, ev);
   return {
      done: false,
      id: `follow:${c.id}`,
      kind: 'follow',
      fact: c.id === 'said_vs_shown' ? 'gap' : null,
      video: null,
      contra: c.id,
      photo: null,
      level: (tries + 1) as 1 | 2,
      mode: 'tap',
      text: `${last ? UI_COPY.last[lang] : ''}${text}`,
      sub: s.videos < lim.videoCeiling ? UI_COPY.followSub[lang] : UI_COPY.tapOrType[lang],
      options,
      allowType: true,
      allowVideo: s.videos < lim.videoCeiling,
      allowPhoto: false,
      maxSeconds: VIDEO_SECONDS,
      last,
      template: {
         contra: c.id,
         a: c.a,
         b: c.b,
         work: s.story.workKind,
         lang,
         options,
         followups_left: Math.max(0, MAX_FOLLOWS - s.follows - 1),
         fallback: text
      }
   };
};
const videoAsk = (s: InterviewState, v: VideoId, lang: ILang): Omit<Ask, 'progress'> => {
   const st = s.vids[v];
   const tries = st?.tries ?? 0;
   return {
      done: false,
      id: `video:${v}`,
      kind: 'video',
      fact: null,
      video: v,
      contra: null,
      photo: null,
      level: Math.min(2, tries + 1) as 1 | 2,
      mode: 'video',
      text: VIDEO_COPY[v][Math.min(1, tries)][lang],
      sub: v === 'v_show' ? UI_COPY.show[lang] : UI_COPY.video[lang],
      options: [],
      // "Type instead" only after a recording that could not be made or processed.
      allowType: Boolean(st?.failed) && v !== 'v_show',
      allowVideo: true,
      allowPhoto: false,
      maxSeconds: v === 'v_show' ? SHOW_SECONDS : VIDEO_SECONDS,
      last: false,
      template: null
   };
};
const photoAsk = (what: string, lang: ILang, last: boolean): Omit<Ask, 'progress'> => ({
   done: false,
   id: `photo:${what}`,
   kind: 'photo',
   fact: null,
   video: null,
   contra: null,
   photo: what,
   level: 1,
   mode: 'tap',
   text: `${last ? UI_COPY.last[lang] : ''}${PHOTO_COPY[what][lang]}`,
   sub: null,
   options: labels(PHOTO_OPTIONS, lang),
   allowType: false,
   allowVideo: false,
   allowPhoto: true,
   maxSeconds: null,
   last,
   template: null
});

/** Open facts that have not had their first ask yet, and videos not started (what a retry must leave room for). */
const firstAsksLeft = (s: InterviewState, ev: Evidence, except: FactId | null) =>
   FACTS.filter((f) => f !== except && factNeeded(s, ev, f) && s.facts[f].tries === 0 && !coveredByVideo(s, ev, f)).length +
   (['v_work', 'v_pay', 'v_costs', 'v_workpay', 'v_show'] as VideoId[]).filter((v) => videoDue(s, ev, v) && !s.vids[v]).length;

const pick = (s: InterviewState, ev: Evidence, lang: ILang): Omit<Ask, 'progress'> | null => {
   const lim = limitsOf(s, ev);
   const regular = lim.total - 1; // the last slot is kept for "one last thing"
   if (s.asked < regular) {
      // A small amount with no unit: ask the unit back.
      if (s.story.unitPhp != null) {
         return {
            done: false,
            id: 'unit:kept',
            kind: 'unit',
            fact: 'kept',
            video: null,
            contra: null,
            photo: null,
            level: 1,
            mode: 'tap',
            text: fill(UI_COPY.unit[lang], { x: peso(s.story.unitPhp) }),
            sub: null,
            options: labels(UNIT_OPTIONS, lang),
            allowType: true,
            allowVideo: false,
            allowPhoto: false,
            maxSeconds: null,
            last: false,
            template: null
         };
      }
      // The key fact first: the figures decide which questions follow.
      if (factNeeded(s, ev, 'kept')) return factAsk(s, 'kept', lang, false);
      // Evidence by tier (3.11): the 30-day history and one bill, each asked once.
      const photo = photoDue(s, ev);
      if (photo) return photoAsk(photo, lang, false);
      // Contradictions come before missing facts: one at a time, most important first.
      if (s.follows < MAX_FOLLOWS) {
         const c = openContradictions(s, ev)[0];
         if (c) return followAsk(s, ev, c, lang, false);
      }
      for (const v of lim.base) if (videoDue(s, ev, v)) return videoAsk(s, v, lang);
      for (const f of FACTS) {
         if (f === 'gap' || f === 'kept' || !factNeeded(s, ev, f) || coveredByVideo(s, ev, f)) continue;
         // A re-ask must leave room for every fact that has not been asked once.
         if (s.facts[f].tries > 0 && s.asked + firstAsksLeft(s, ev, f) >= regular) continue;
         return factAsk(s, f, lang, false);
      }
      if (videoDue(s, ev, 'v_show')) return videoAsk(s, 'v_show', lang);
   }
   // "One last thing": the single most important thing still missing.
   if (!s.lastAsk && s.asked < lim.total) {
      const kept = s.facts.kept;
      if (s.story.saidMonthly == null && provenOf(s, ev) == null && !kept.explicit) return factAsk(s, 'kept', lang, true);
      if (provenOf(s, ev) == null && !s.story.lumpExcluded && !s.photoAsked.includes('proof') && !ev.hasProof)
         return photoAsk('proof', lang, true);
      const c = s.follows < MAX_FOLLOWS ? openContradictions(s, ev)[0] : null;
      if (c) return followAsk(s, ev, c, lang, true);
      const f = FACTS.find(
         (x) =>
            x !== 'gap' &&
            x !== 'kept' &&
            s.facts[x].status === null &&
            !s.facts[x].explicit &&
            s.facts[x].tries < MAX_TRIES &&
            (x !== 'proof_own' || factNeeded(s, ev, x))
      );
      if (f) return factAsk(s, f as Exclude<FactId, 'gap'>, lang, true);
   }
   return null;
};

/**
 * The question to show now, or done. Does not change the state: after a silence the same question comes
 * back, so they resume where they left off.
 */
export const nextQuestion = (s: InterviewState, ev: Evidence, lang: ILang = 'en'): Question => {
   if (s.closed) return { done: true, why: 'closed' };
   const lim = limitsOf(s, ev);
   if (s.asked >= lim.total) return { done: true, why: 'cap' };
   const q = pick(s, ev, lang);
   if (!q) return { done: true, why: s.asked >= lim.total - 1 ? 'cap' : 'complete' };
   const left =
      FACTS.filter((f) => f !== 'gap' && factNeeded(s, ev, f)).length +
      (['v_work', 'v_pay', 'v_costs', 'v_workpay', 'v_show'] as VideoId[]).filter((v) => videoDue(s, ev, v)).length +
      Math.min(MAX_FOLLOWS - s.follows, openContradictions(s, ev).length) +
      (photoDue(s, ev) ? 1 : 0);
   return { ...q, progress: { n: s.asked + 1, of: Math.min(lim.total, Math.max(s.asked + 1, s.asked + Math.max(1, left))) } };
};

// ── answers ─────────────────────────────────────────────────────────────────────────────────────────
export type RawAnswer =
   | { kind: 'option'; id: string; ms?: number | null }
   /** numbered: a Messenger reply, where "2" picks the second option. afterFailedVideo: typed on a video card. */
   | { kind: 'text'; text: string; ms?: number | null; numbered?: boolean }
   /** read null = the recording could not be made or processed. */
   | { kind: 'video'; read: VideoRead | null; retakes?: number; ms?: number | null }
   /** A photo instead of words: the caller sent it to the proof reader and passes the evidence WITH it. */
   | { kind: 'photo'; ok: boolean; ms?: number | null };
/** The AI's classification of one typed answer (strict JSON; see intakeInterviewAi.ts). failed = no usable reply. */
export type AiRead =
   | { failed: true }
   | { failed?: false; fact: string | null; value: string | number | null; answered: boolean; off_topic: boolean; note: string };

const INCOME_WORDS = /\b(sweldo|sahod|suweldo|salary|kita ko|kinikita|income|naiiwan|take ?home|sweldo ko|sahod ko)\b/i;
const CORRECTION = /\b(mali|pala|correction|i mean|ibig kong sabihin|sorry|ay|actually|hindi pala|di pala|sayop)\b/i;

/** A typed (or AI-read) value as this fact's value, or undefined when it does not fit. */
export const coerce = (fact: FactId, v: unknown): FactValue | undefined => {
   if (v == null) return undefined;
   const text = String(v);
   if (fact === 'kept') {
      const n = typeof v === 'number' ? v : parseAmount(text)?.monthly;
      return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 9_999_999 ? Math.round(n) : undefined;
   }
   if (fact === 'debts') {
      if (typeof v === 'number') return v >= 0 && v <= 9_999_999 ? Math.round(v) : undefined;
      if (text in DEBT_BAND_PHP) return text;
      if (parseYesNo(text) === 'no') return 0;
      const n = parseAmount(text);
      return n ? (n.monthly ?? n.php) : undefined;
   }
   if (fact === 'gap') return ['proof_right', 'sales', 'cash', 'other_account'].includes(text) ? text : (parseGap(text) ?? undefined);
   if (fact === 'proof_own') return ['mine_recent', 'mine_old', 'not_mine'].includes(text) ? text : (parseProofOwn(text)?.id ?? undefined);
   if (fact === 'source') return ['job', 'sell', 'family', 'pension', 'none'].includes(text) ? text : (parseSource(text) ?? undefined);
   if (fact === 'payday')
      return ['d1530', 'end', 'week', 'day', 'changes', 'project'].includes(text) ? text : (parsePayday(text) ?? undefined);
   if (fact === 'household')
      return ['me', 'few', 'many'].includes(text)
         ? text
         : typeof v === 'number'
           ? v <= 0
              ? 'me'
              : v <= 2
                ? 'few'
                : 'many'
           : (parseHousehold(text)?.id ?? undefined);
   return undefined;
};

const setKept = (s: InterviewState, monthly: number, via: Via) => {
   if (s.story.saidMonthly != null && s.story.saidMonthly !== monthly) {
      s.changed += 1;
   }
   s.story.saidMonthly = monthly;
   said(s, 'kept', monthly, via);
   if (s.story.keptRounds === 1.5) s.story.keptRounds = 2;
   if (monthly === 0) flag(s, 'no_income');
};
const setFact = (s: InterviewState, f: FactId, value: FactValue, via: Via) => {
   if (f === 'kept' && typeof value === 'number') return setKept(s, value, via);
   said(s, f, value, via);
   if (f === 'source') {
      if (value === 'none') flag(s, 'no_income');
   }
   if (f === 'payday' && typeof value === 'string') s.story.pattern = s.story.pattern ?? value;
   if (f === 'proof_own' && value !== 'mine_recent') flag(s, value === 'not_mine' ? 'proof_not_theirs' : 'proof_old');
};
/** One failed try. After the third (or a plain "I'd rather not"), the fact is closed as not given, or as said when half an answer came. */
const failTry = (s: InterviewState, f: FactId, opts: { explicit?: boolean; toButtons?: boolean } = {}) => {
   const st = s.facts[f];
   st.tries = opts.toButtons ? Math.max(st.tries + 1, 2) : st.tries + 1;
   if (opts.explicit) st.explicit = true;
   if (st.tries >= MAX_TRIES || opts.explicit) {
      st.status = st.partial != null ? 'said' : 'not_given';
      st.value = st.partial;
      st.via = st.partial != null ? 'typed' : null;
   }
};

type Understood = {
   value?: FactValue;
   partial?: FactValue;
   unit?: number;
   note?: string[];
   dontKnow?: boolean;
   refuse?: boolean;
   same?: boolean;
};
/** The parser's reading of a typed answer to a fact question. Empty = not understood. */
export const understand = (fact: FactId, text: string): Understood => {
   if (isDontKnow(text)) return { dontKnow: true };
   if (isRefuse(text)) return { refuse: true };
   if (isSame(text)) return { same: true };
   if (fact === 'kept') {
      const a = parseAmount(text);
      if (a) {
         const note = [
            ...(a.range ? ['range_lower'] : []),
            ...(a.assumedK ? ['assumed_thousands'] : []),
            ...(a.per && a.per !== 'month' ? [`per_${a.per}`] : [])
         ];
         return a.monthly == null ? { unit: a.php, note } : { value: a.monthly, note };
      }
      if (parseYesNo(text) === 'no' || parseSource(text) === 'none') return { value: 0 };
      return {};
   }
   if (fact === 'debts') {
      const yn = parseYesNo(text);
      const a = parseAmount(text);
      if (a) return { value: a.monthly ?? a.php, note: a.range ? ['range_lower'] : [] };
      if (yn === 'no' || /\b(walang utang|no debts?|wala akong utang|debt ?free|walay utang)\b/i.test(text)) return { value: 0 };
      if (yn === 'yes' || /\b(utang|loan|hulugan|5-?6|lending|gloan|ggives|home credit|motor)\b/i.test(text)) return { partial: 'yes' };
      return {};
   }
   if (fact === 'proof_own') {
      const p = parseProofOwn(text);
      return p ? (p.partial ? { partial: 'no_unclear' } : { value: p.id }) : {};
   }
   if (fact === 'gap') {
      const g = parseGap(text);
      return g ? { value: g } : {};
   }
   if (fact === 'source') {
      const v = parseSource(text);
      return v ? { value: v } : {};
   }
   if (fact === 'payday') {
      const v = parsePayday(text);
      return v ? { value: v } : {};
   }
   const h = parseHousehold(text);
   return h ? { value: h.id } : {};
};

/** Would the AI be asked about this answer? (Typed, not read by the parser, budget left.) */
export const needsAi = (s: InterviewState, ev: Evidence, raw: RawAnswer): boolean => {
   if (raw.kind !== 'text' || s.ai >= MAX_AI || isEmojiOnly(raw.text) || raw.text.trim().length < 2) return false;
   const q = nextQuestion(s, ev, 'en');
   if (q.done) return false;
   if (
      raw.numbered &&
      parseOptionPick(
         raw.text,
         q.options.map((x) => x.label)
      ) != null
   )
      return false;
   if (q.kind === 'fact' && q.fact) {
      if (crossFact(q.fact, raw.text)) return false;
      const u = understand(q.fact, raw.text);
      return !(u.value !== undefined || u.partial !== undefined || u.unit !== undefined || u.dontKnow || u.refuse || u.same);
   }
   if (q.kind === 'follow') return !isDontKnow(raw.text) && !followPick(q, raw.text);
   return false;
};

/** "ay mali, 15k pala sweldo ko" while another fact is being asked: a correction to the kept amount. */
const crossFact = (asked: FactId, text: string): number | null => {
   if (asked === 'kept' || asked === 'debts' || !INCOME_WORDS.test(text) || !CORRECTION.test(text)) return null;
   const a = parseAmount(text);
   return a?.monthly ?? null;
};
const followPick = (q: Ask, text: string): { id: string; months?: number } | null => {
   const f = parseFollow(text);
   const ids = q.options.map((x) => x.id);
   if (q.contra === 'said_vs_shown') {
      const g = parseGap(text);
      return g ? { id: g } : null;
   }
   if (q.contra === 'betting_seen') {
      const yn = parseYesNo(text);
      if (/\b(mas mababa|less|hindi ganyan kalaki|di ganyan|konti lang|maliit lang)\b/i.test(text)) return { id: 'bet_less' };
      if (/\b(hindi ako|di ako|not me|someone else|iba ang gumamit|kapatid|asawa|pinsan|anak ko|hiniram)\b/i.test(text))
         return { id: 'bet_not_me' };
      return yn === 'yes' ? { id: 'bet_yes' } : yn === 'no' ? { id: 'bet_not_me' } : null;
   }
   if (q.contra === 'video_vs_said') {
      const a = parseAmount(text);
      if (a?.monthly != null) return { id: 'amount', months: a.monthly };
      return /\b(pabago|iba-?iba|changes|depende|varies)\b/i.test(text) ? { id: 'varies' } : null;
   }
   if (!f) {
      const yn = parseYesNo(text);
      if (q.contra === 'pay_pattern' && yn) return { id: yn === 'yes' ? 'team' : 'daily' };
      if (q.contra === 'lump_vs_rate' && q.level === 2 && yn) return yn === 'yes' ? { id: 'team' } : null;
      if (q.contra === 'sales_vs_keep' && yn) return { id: yn === 'yes' ? 'keep' : 'sales' };
      return null;
   }
   if (f.id === 'months') return q.contra === 'lump_vs_rate' || q.contra === 'dates' ? { id: 'months', months: f.months } : null;
   return ids.includes(f.id) ? { id: f.id } : null;
};

/**
 * For a recorded answer to a follow-up: which tap answer their words match, worked out ONCE on the server
 * (which has the transcript) and carried on the read, so the phone (which never gets the transcript) and
 * the server's replay settle the follow-up the same way.
 */
export const settleVideoPick = (q: Question, read: VideoRead): VideoRead => {
   if (q.done || q.kind !== 'follow') return read;
   if (read.pick && q.options.some((x) => x.id === read.pick)) return read;
   const p = followPick(q, `${read.english} ${read.transcript}`);
   if (!p) return read;
   return {
      ...read,
      pick: q.options.some((x) => x.id === p.id) ? p.id : read.pick,
      months: p.id === 'months' && p.months != null ? p.months : read.months
   };
};

/** What one recorded answer adds to the story and the facts. */
const absorb = (s: InterviewState, ev: Evidence, r: VideoRead) => {
   s.video.seconds += Math.max(0, Math.round(r.seconds || 0));
   if (r.lang && !s.video.langs.includes(r.lang)) s.video.langs.push(r.lang);
   if (r.auth?.reading) s.video.reading = true;
   if (r.auth?.prompted) s.video.prompted = true;
   if (r.auth?.lying_down) s.video.lyingDown = true;
   const kind = r.work ? (parseWorkKind(r.work) ?? r.work) : null;
   if (kind) s.story.workKind = kind;
   // A role they gave in answer to a follow-up is not overwritten by a later video's guess.
   if (r.role && s.story.role !== 'foreman') s.story.role = r.role;
   if (r.tenure_months != null) s.story.tenureMonths = r.tenure_months;
   if (r.months != null && ev.lumpPhp) {
      if (s.story.lumpMonths != null && s.story.lumpMonths !== r.months) s.changed += 1;
      s.story.lumpMonths = r.months;
   }
   if (r.pattern) {
      s.story.pattern = r.pattern;
      if (s.facts.payday.status === null) said(s, 'payday', r.pattern, 'video');
   }
   if (kind && s.facts.source.status === null) said(s, 'source', kind === 'vendor' ? 'sell' : 'job', 'video');
   if (r.people != null && s.facts.household.status === null)
      said(s, 'household', r.people <= 0 ? 'me' : r.people <= 2 ? 'few' : 'many', 'video');
   for (const a of r.amounts ?? []) {
      if (!Number.isFinite(a.php) || a.php <= 0) continue;
      const monthly =
         a.per && a.per !== 'project' && a.per !== 'total' ? toMonthly(a.php, a.per) : a.per == null && a.php >= 3000 ? a.php : null;
      if ((a.what === 'pay' || a.what === 'keep') && monthly != null) {
         s.story.videoMonthly = s.story.videoMonthly == null ? monthly : Math.min(s.story.videoMonthly, monthly);
         if (s.story.saidMonthly == null) setKept(s, monthly, 'video');
      }
      if (a.what === 'sales' && monthly != null) s.story.salesMonthly = monthly;
      if (a.what === 'debt' && monthly != null && s.facts.debts.status === null) said(s, 'debts', monthly, 'video');
   }
   if (r.show) {
      s.story.showVisible = r.show.visible;
      s.story.showMatches = r.show.matches;
   }
};

const resolveContra = (s: InterviewState, ev: Evidence, c: Contradiction, id: string, months: number | undefined, via: Via): boolean => {
   const st = s.contras[c.id] ?? { tries: 0, status: 'open' as const, line: c.line, answer: null };
   s.contras[c.id] = st;
   st.line = c.line;
   const done = (answer: string) => {
      st.status = 'resolved';
      st.answer = answer;
      return true;
   };
   const m = id.match(/^months_(\d+)$/);
   const n = m ? Number(m[1]) : id === 'months' ? months : undefined;
   if (c.id === 'lump_vs_rate' || c.id === 'pay_pattern') {
      if (n != null && c.id === 'lump_vs_rate') {
         if (s.story.lumpMonths != null && s.story.lumpMonths !== n) {
            s.changed += 1;
            flag(s, 'changed_period');
         }
         s.story.lumpMonths = n;
         const still = findContradictions(storyOf(s, ev)).find((x) => x.id === 'lump_vs_rate');
         if (!still) return done(`${n} months`);
         st.line = still.line;
         return false;
      }
      if (id === 'team') {
         s.story.role = 'foreman';
         s.story.lumpExcluded = Boolean(ev.lumpPhp);
         flag(s, 'team_money');
         return done('money for a team');
      }
      if (id === 'not_pay') {
         s.story.lumpExcluded = true;
         flag(s, 'transfer_not_pay');
         return done('part of it is not their pay');
      }
      if (id === 'worker_lump') {
         s.story.pattern = 'project';
         flag(s, 'unusual_pay');
         return done('paid once at the end');
      }
      if (id === 'daily') {
         s.story.pattern = 'day';
         return done('paid daily or weekly');
      }
      return false;
   }
   if (c.id === 'said_vs_shown') {
      if (!['proof_right', 'sales', 'cash', 'other_account'].includes(id)) return false;
      said(s, 'gap', id, via);
      if (id === 'proof_right' && ev.provenPhp) setKept(s, ev.provenPhp, via);
      if (id === 'sales') {
         s.story.salesMonthly = s.story.salesMonthly ?? s.story.saidMonthly;
         if (s.story.keptRounds === 0) {
            s.story.keptRounds = 1.5;
            s.story.saidMonthly = null;
            s.facts.kept = openFact();
         }
      }
      if (id === 'cash') flag(s, 'rest_in_cash');
      if (id === 'other_account') flag(s, 'other_account');
      return done(id);
   }
   if (c.id === 'betting_seen') {
      if (!['bet_yes', 'bet_less', 'bet_not_me'].includes(id)) return false;
      if (id !== 'bet_yes') flag(s, id === 'bet_less' ? 'bet_says_less' : 'bet_says_not_them');
      return done(id);
   }
   if (c.id === 'sales_vs_keep') {
      if (id === 'sales') {
         if (s.story.keptRounds === 0) {
            s.story.keptRounds = 1.5;
            s.story.saidMonthly = null;
            s.facts.kept = openFact();
         }
         return done('that was sales');
      }
      if (id === 'keep') {
         flag(s, 'keeps_all_sales');
         return done('says it is what they keep');
      }
      return false;
   }
   if (c.id === 'video_vs_said') {
      const lo = Math.min(s.story.saidMonthly ?? Infinity, s.story.videoMonthly ?? Infinity);
      const hi = Math.max(s.story.saidMonthly ?? 0, s.story.videoMonthly ?? 0);
      const v = id === 'use_low' || id === 'varies' ? lo : id === 'use_high' ? hi : id === 'amount' && months != null ? months : null;
      if (v == null || !Number.isFinite(v)) return false;
      setKept(s, v, via);
      s.story.videoMonthly = v;
      if (id === 'varies') flag(s, 'income_varies');
      return done(id === 'varies' ? 'it changes; lower figure used' : peso(v));
   }
   if (c.id === 'dates') {
      if (id === 'longer' || n != null) {
         s.story.tenureMonths = Math.max(s.story.tenureMonths ?? 0, n ?? s.story.lumpMonths ?? ev.proofAgeMonths ?? 0);
         s.changed += 1;
         return done('has worked there longer');
      }
      if (id === 'proof_old') {
         setFact(s, 'proof_own', 'mine_old', via);
         return done('proof is from older work');
      }
      return false;
   }
   // show_mismatch: any answer is kept for the team; the mismatch itself still goes to a person.
   if (id === 'show_again') {
      const v = s.vids.v_show;
      if (v) {
         v.done = false;
         v.tries = Math.min(v.tries, MAX_VIDEO_TRIES - 1);
      }
      s.story.showVisible = null;
      s.story.showMatches = null;
      st.status = 'open';
      st.answer = 'will show again';
      return true;
   }
   if (id === 'other_place' || id === 'changed_job') {
      flag(s, 'show_mismatch');
      return done(id === 'other_place' ? 'works in two places' : 'changed jobs');
   }
   return false;
};

/**
 * One answer to the question on screen → the new state (the old one is not touched). `ai` is the server's
 * classification when the parser could not read a typed answer (needsAi); a failed AI call just moves to
 * the next wording. state.last is the measurement row for this step.
 */
export const applyAnswer = (state: InterviewState, ev: Evidence, raw: RawAnswer, ai?: AiRead): InterviewState => {
   const q = nextQuestion(state, ev, 'en');
   if (q.done) return state;
   const s = clone(state);
   s.asked += 1;
   if (q.last) s.lastAsk = true;
   if (ai) s.ai += 1;
   const log: StepLog = {
      seq: s.asked,
      qid: q.id,
      kind: q.kind,
      fact: q.fact,
      video: q.video,
      contra: q.contra,
      level: q.level,
      mode: raw.kind === 'video' ? 'video' : q.mode,
      raw:
         raw.kind === 'text'
            ? raw.text.slice(0, 500)
            : raw.kind === 'option'
              ? `[${raw.id}]`
              : raw.kind === 'video'
                ? '[video]'
                : '[photo]',
      parsed: null,
      how: 'not_given',
      ms: raw.ms ?? null,
      last: q.last,
      retakes: null,
      seconds: null,
      lang: null,
      typedFallback: false,
      resolved: false
   };
   s.last = log;
   let answer: RawAnswer = raw;
   if (raw.kind === 'text') {
      if (needTodayWording(raw.text)) s.needToday = true;
      if (looksPasted(raw.text, raw.ms ?? null)) {
         s.pasted = true;
         flag(s, 'pasted_answer');
      }
      // A numbered Messenger reply, or the option's own words.
      const at =
         q.options.length && (raw.numbered || q.kind !== 'fact' || q.fact !== 'kept')
            ? parseOptionPick(
                 raw.text,
                 q.options.map((x) => x.label)
              )
            : null;
      if (at != null && (raw.numbered || !/^\s*\d+\s*$/.test(raw.text))) answer = { kind: 'option', id: q.options[at].id, ms: raw.ms };
   }

   // A photo instead of words: it went to the proof reader. No try is lost; the evidence decides.
   if (answer.kind === 'photo') {
      s.photos += 1;
      log.how = 'photo';
      log.parsed = answer.ok ? 'read' : 'not read';
      if (q.kind === 'photo' && q.photo) s.photoAsked.push(q.photo);
      else if (q.kind === 'fact' && q.fact && q.fact !== 'kept') failTry(s, q.fact);
      else if (q.kind === 'fact' && q.fact === 'kept' && !answer.ok) failTry(s, 'kept');
      else if (q.kind === 'fact' && q.fact === 'kept' && provenOf(s, ev) != null && s.story.saidMonthly == null)
         setKept(s, provenOf(s, ev) as number, 'tap');
      else if (q.kind === 'fact' && q.fact === 'kept') failTry(s, 'kept');
      if (q.kind === 'video' && q.video) bumpVideo(s, q.video, false, true);
      if (q.kind === 'follow' && q.contra) bumpContra(s, ev, q.contra);
      return s;
   }

   if (q.kind === 'photo') {
      s.photoAsked.push(q.photo as string);
      log.how = answer.kind === 'option' ? 'buttons' : 'not_given';
      log.parsed = 'none';
      flag(s, `no_${q.photo}`);
      return s;
   }

   if (q.kind === 'unit') {
      const php = s.story.unitPhp as number;
      s.story.unitPhp = null;
      const per =
         answer.kind === 'option'
            ? answer.id
            : answer.kind === 'text'
              ? (perOf(answer.text.toLowerCase()) ?? perOf(`per ${answer.text.toLowerCase()}`))
              : null;
      const ok = per === 'day' || per === 'week' || per === 'half' || per === 'month' || per === 'year';
      if (!ok) flag(s, 'unit_unclear');
      const monthly = toMonthly(php, ok ? per : 'month');
      setKept(s, monthly, answer.kind === 'option' ? 'tap' : 'typed');
      log.how = ok ? (answer.kind === 'option' ? 'buttons' : 'parser') : 'not_given';
      log.parsed = monthly;
      return s;
   }

   if (q.kind === 'video' && q.video) {
      const v = q.video;
      if (answer.kind === 'video') {
         s.videos += 1;
         s.video.retakes += answer.retakes ?? 0;
         log.retakes = answer.retakes ?? 0;
         if (!answer.read) {
            bumpVideo(s, v, false, true);
            return s;
         }
         log.seconds = Math.round(answer.read.seconds || 0);
         log.lang = answer.read.lang;
         log.how = 'video';
         absorb(s, ev, answer.read);
         log.parsed = answer.read.answers ? 'answers' : 'does not answer';
         bumpVideo(s, v, answer.read.answers, false);
         return s;
      }
      if (answer.kind === 'text' && state.vids[v]?.failed) {
         // Typed after a failed recording: read with the parsers, tagged typed.
         s.video.typed += 1;
         log.typedFallback = true;
         flag(s, 'typed_instead_of_video');
         const text = answer.text;
         const src = parseSource(text);
         const kind = parseWorkKind(text);
         const pay = parsePayday(text);
         const amt = parseAmount(text);
         let got = false;
         if (kind) {
            s.story.workKind = kind;
            got = true;
         }
         if (src && s.facts.source.status === null) said(s, 'source', src, 'typed');
         if (src) got = true;
         if (pay) {
            s.story.pattern = pay;
            if (s.facts.payday.status === null) said(s, 'payday', pay, 'typed');
            got = true;
         }
         if (amt?.monthly != null && v !== 'v_costs') {
            if (s.story.saidMonthly == null) setKept(s, amt.monthly, 'typed');
            got = true;
         }
         if (v === 'v_costs' && (amt || parseYesNo(text) === 'no')) {
            if (s.facts.debts.status === null) said(s, 'debts', amt ? (amt.monthly ?? amt.php) : 0, 'typed');
            got = true;
         }
         log.how = got ? 'parser' : 'not_given';
         log.parsed = got ? 'typed' : null;
         bumpVideo(s, v, got, false);
         return s;
      }
      // Anything else on a video card (a tap is not offered): counts as a recording that did not work.
      bumpVideo(s, v, false, true);
      return s;
   }

   if (q.kind === 'follow' && q.contra) {
      const c = findContradictions(storyOf(state, ev)).find((x) => x.id === q.contra) as Contradiction;
      s.follows += 1;
      let id: string | null = null;
      let months: number | undefined;
      let via: Via = 'tap';
      if (answer.kind === 'option') {
         id = answer.id;
         log.how = 'buttons';
      } else if (answer.kind === 'video') {
         s.videos += 1;
         s.video.retakes += answer.retakes ?? 0;
         log.retakes = answer.retakes ?? 0;
         via = 'video';
         if (answer.read) {
            log.seconds = Math.round(answer.read.seconds || 0);
            log.lang = answer.read.lang;
            absorb(s, ev, answer.read);
            // Only the structured read is used here (pick / role / months), never the words: the phone does not
            // get the transcript, and both sides must settle it the same way (see settleVideoPick).
            const picked = answer.read.pick && c.options.some((x) => x.id === answer.read!.pick) ? answer.read.pick : null;
            id = picked ?? (answer.read.role === 'foreman' && c.options.some((x) => x.id === 'team') ? 'team' : null);
            months = answer.read.months ?? undefined;
            if (!id && months != null && (c.id === 'lump_vs_rate' || c.id === 'dates')) id = 'months';
            if (id) log.how = 'video';
         }
      } else if (answer.kind === 'text') {
         via = 'typed';
         const p = isDontKnow(answer.text) ? null : followPick(q, answer.text);
         if (p) {
            id = p.id;
            months = p.months;
            log.how = 'parser';
         } else if (ai && !ai.failed && ai.answered && ai.value != null && c.options.some((x) => x.id === String(ai.value))) {
            id = String(ai.value);
            via = 'ai';
            log.how = 'ai';
         }
      }
      const ok = id && id !== 'unsure' ? resolveContra(s, ev, c, id, months, via) : false;
      log.parsed = id;
      log.resolved = ok;
      if (!ok) {
         log.how = id === 'unsure' ? 'buttons' : id ? log.how : 'not_given';
         bumpContra(s, ev, c.id);
      }
      return s;
   }

   // A fact question.
   const f = q.fact as FactId;
   if (answer.kind === 'video') {
      failTry(s, f);
      return s;
   }
   if (answer.kind === 'option') {
      log.how = 'buttons';
      log.parsed = answer.id;
      if (answer.id === 'unsure') {
         failTry(s, f, { explicit: true });
         return s;
      }
      if (f === 'kept') {
         const band = KEPT_BANDS.find((b) => b.id === answer.id);
         if (!band) {
            failTry(s, f);
            return s;
         }
         setKept(s, band.php, 'tap');
         if (band.id === 'k1') flag(s, 'band_only');
         return s;
      }
      if (!FACT_OPTIONS[f as Exclude<FactId, 'gap'>]?.some((x) => x.id === answer.id)) {
         log.how = 'not_given';
         failTry(s, f);
         return s;
      }
      setFact(s, f, answer.id, 'tap');
      return s;
   }
   const text = answer.text;
   if (isEmojiOnly(text)) {
      const yn = parseYesNo(text);
      if (f === 'proof_own' && yn === 'yes') {
         setFact(s, f, 'mine_recent', 'typed');
         log.how = 'parser';
         log.parsed = 'mine_recent';
      } else failTry(s, f);
      return s;
   }
   const fix = crossFact(f, text);
   if (fix != null) {
      // They corrected the kept amount while another fact was asked: taken, and this fact is asked again (no try lost).
      setKept(s, fix, 'typed');
      flag(s, 'changed_answer');
      log.how = 'parser';
      log.parsed = fix;
      log.fact = 'kept';
      return s;
   }
   const u = understand(f, text);
   for (const n of u.note ?? []) flag(s, n);
   if (u.unit !== undefined) {
      s.story.unitPhp = u.unit;
      log.how = 'parser';
      log.parsed = u.unit;
      return s;
   }
   if (u.value !== undefined) {
      setFact(s, f, u.value, 'typed');
      log.how = 'parser';
      log.parsed = u.value;
      return s;
   }
   if (u.partial !== undefined) {
      s.facts[f].partial = u.partial;
      log.how = 'parser';
      log.parsed = u.partial;
      failTry(s, f);
      return s;
   }
   if (u.same) {
      // "Same as before": only means something when an earlier figure exists (their video, or half an answer).
      const before = f === 'kept' ? state.story.videoMonthly : state.facts[f].partial;
      if (before != null) {
         setFact(s, f, before, 'typed');
         log.how = 'parser';
         log.parsed = before;
      } else failTry(s, f);
      return s;
   }
   if (u.refuse) {
      failTry(s, f, { explicit: true });
      return s;
   }
   if (u.dontKnow) {
      // Straight to buttons, where "I'm not sure" is accepted.
      failTry(s, f, { toButtons: true });
      return s;
   }
   if (ai && !ai.failed && ai.answered && !ai.off_topic) {
      const target = (FACTS as readonly string[]).includes(ai.fact ?? '') ? (ai.fact as FactId) : f;
      const v = coerce(target, ai.value);
      if (v !== undefined && target === f) {
         setFact(s, f, v, 'ai');
         log.how = 'ai';
         log.parsed = v;
         return s;
      }
      if (v !== undefined && target !== 'gap' && s.facts[target].status === null) {
         // They answered a different question: kept for that fact, and this one is asked again.
         setFact(s, target, v, 'ai');
         log.how = 'ai';
         log.parsed = v;
         log.fact = target;
      }
   }
   failTry(s, f);
   return s;
};

function bumpVideo(s: InterviewState, v: VideoId, ok: boolean, failed: boolean) {
   const st = s.vids[v] ?? { tries: 0, done: false, ok: false, failed: false };
   st.tries += 1;
   st.failed = failed;
   if (ok) {
      st.done = true;
      st.ok = true;
   } else if (st.tries >= MAX_VIDEO_TRIES) st.done = true;
   s.vids[v] = st;
   if (v === 'v_show' && ok && s.contras.show_mismatch?.status === 'open')
      s.contras.show_mismatch.status = s.story.showMatches === false ? 'unresolved' : 'resolved';
}
function bumpContra(s: InterviewState, ev: Evidence, id: ContraId) {
   const c = findContradictions(storyOf(s, ev)).find((x) => x.id === id);
   const st = s.contras[id] ?? { tries: 0, status: 'open' as const, line: c?.line ?? '', answer: null };
   st.tries += 1;
   if (c) st.line = c.line;
   if (st.tries >= 2) st.status = 'unresolved';
   s.contras[id] = st;
}

/** They changed an earlier answer (Back in the app): the fact is asked again without using a question. */
export const reopenFact = (state: InterviewState, f: FactId): InterviewState => {
   if (f === 'gap' || state.closed) return state;
   const s = clone(state);
   s.changed += 1;
   flag(s, 'changed_answer');
   s.facts[f] = { ...openFact(), tries: Math.min(state.facts[f].tries, MAX_TRIES - 1) };
   if (f === 'kept') s.story.saidMonthly = null;
   return s;
};
/** Stop here (long silence, the window closed, they sent the pre-screening): what is open stays "not given". */
export const closeInterview = (state: InterviewState, why: 'complete' | 'cap' | 'silence'): InterviewState =>
   state.closed ? state : { ...clone(state), closed: why };

// ── graduated strictness (spec 3.12) ────────────────────────────────────────────────────────────────
/** One band of proven income and its bar. `upTo` is inclusive; null = no upper end. */
export type Bar = { band: string; upTo: number | null; pass: number; allProofs: boolean; minorAllowed: number | null };
/**
 * The default bars (telegram_bot_settings.interview_bars holds the live list, same shape, so they can be
 * tuned without a deploy). minorAllowed null = minor flags never stop it on their own.
 */
export const DEFAULT_BARS: readonly Bar[] = [
   { band: 'under ₱10,000', upTo: 9_999, pass: 85, allProofs: true, minorAllowed: 0 },
   { band: '₱10,000–12,000', upTo: 12_000, pass: 80, allProofs: true, minorAllowed: 1 },
   { band: '₱12,000–14,000', upTo: 14_000, pass: 75, allProofs: false, minorAllowed: 1 },
   { band: '₱14,000–20,000', upTo: 20_000, pass: 70, allProofs: false, minorAllowed: null },
   { band: 'over ₱20,000', upTo: null, pass: 65, allProofs: false, minorAllowed: null }
];
/** A settings value as bars, or the defaults when it is missing or malformed. */
export const toBars = (raw: unknown): readonly Bar[] => {
   if (!Array.isArray(raw) || raw.length < 2) return DEFAULT_BARS;
   const out: Bar[] = [];
   for (const r of raw as Array<Record<string, unknown>>) {
      const pass = Number(r?.pass);
      const upTo = r?.upTo == null ? null : Number(r.upTo);
      if (!Number.isFinite(pass) || pass < 0 || pass > 100 || (upTo != null && !Number.isFinite(upTo))) return DEFAULT_BARS;
      out.push({
         band: String(r.band ?? '').slice(0, 40) || 'band',
         upTo,
         pass,
         allProofs: r.allProofs === true,
         minorAllowed: r.minorAllowed == null ? null : Math.max(0, Number(r.minorAllowed) || 0)
      });
   }
   const sorted = out.filter((b) => b.upTo != null).sort((a, b) => (a.upTo as number) - (b.upTo as number));
   const open = out.filter((b) => b.upTo == null);
   return open.length === 1 ? [...sorted, open[0]] : DEFAULT_BARS;
};
/** The bar for a monthly figure. Nothing to go on = the strictest bar. */
export const barFor = (php: number | null, bars: readonly Bar[] = DEFAULT_BARS): Bar =>
   php == null ? bars[0] : (bars.find((b) => b.upTo == null || php <= b.upTo) ?? bars[bars.length - 1]);

// ── the decision ────────────────────────────────────────────────────────────────────────────────────
export type FactReport = { status: FactStatus; value: FactValue; tries: number; via: Via | 'proof' | null };
export type Decision = {
   /** The tier the PROVEN figure points at (admin-only; null = nothing to place them on). */
   tier: Tier | null;
   tierName: string | null;
   basis: 'proven' | 'said_capped' | 'none';
   provenPhp: number | null;
   saidPhp: number | null;
   usedPhp: number | null;
   confidence: 'high' | 'medium' | 'low';
   facts: Record<FactId, FactReport>;
   flags: string[];
   /** auto_ok = nothing here stops the usual automatic ✅; person = a person decides. The interview never approves by itself. */
   route: 'auto_ok' | 'person';
   personWhy: string[];
   /** Spec 3.12: the bar for their proven-income band and how they did against it. */
   bar: { band: string; pass: number; allProofs: boolean; minorAllowed: number | null; passes: boolean };
   /** Interview score 0–100 (money proven, facts given, consistency) and data completeness 0–100. */
   interviewScore: number;
   completeness: number;
   /** rank = interview score + data completeness (+ later the learned repay score). For filling call slots; never shown to applicants. */
   rank_score: number;
   /** Hook for the future scorecard (3.12 "Learning"): always null until a model exists and is validated. */
   learned_score: number | null;
   /** Below their bar with no major flag: may be picked for an "explore" slot. */
   explore_eligible: boolean;
   minorFlags: string[];
   majorFlags: string[];
   missingEvidence: string[];
   unresolved: string[];
   betting: { total: number; days: number; names: string[]; hold: boolean; saidLess: boolean } | null;
   falsehoods: Signal[];
   desperation: Desperation;
   /** The three plain lines for the team card. */
   summary: [string, string, string];
   /** 🎲 🧾 🌡 (spec 3.11). */
   extra: [string, string, string];
   questions: number;
   videos: number;
   follows: number;
   ai: number;
   ended: 'complete' | 'cap' | 'silence' | 'open';
};

/** The team's status note when a tier 1–2 video question was only typed (3.10 addendum 2). */
export const COULDNT_RECORD = 'Couldn’t record: a video question was answered only by typing — ask it live on the call';

const PAYDAY_WORDS: Record<string, string> = {
   d1530: 'Paid 15th/30th',
   end: 'Paid at the end of the month',
   week: 'Paid weekly',
   day: 'Paid daily',
   changes: 'Pay day changes',
   project: 'Paid in one lump at the end of a job'
};
const SOURCE_WORDS: Record<string, string> = {
   job: 'a job',
   sell: 'selling / freelance',
   family: 'family',
   pension: 'pension or government help',
   none: 'nothing right now'
};
const HOUSE_WORDS: Record<string, string> = { me: 'Lives on it alone', few: '1–2 others live on it', many: '3 or more others live on it' };
const GAP_WORDS: Record<string, string> = {
   proof_right: 'agreed the proof is right',
   sales: 'that was sales',
   cash: 'says the rest is cash (not counted)',
   other_account: 'says the rest is in another account'
};

/**
 * The decision-ready outcome, from PROVEN income only. Can be worked out at any moment (a silent
 * applicant still gets one): what is open counts as not given. Team-only; nothing here is shown to the applicant.
 */
export const decide = (s: InterviewState, ev: Evidence, bars: readonly Bar[] = DEFAULT_BARS): Decision => {
   const proven = provenOf(s, ev);
   const claim = s.story.saidMonthly;
   const used = usedPhp(s, ev);
   const tier = proposedTier(s, ev);
   const lim = limitsOf(s, ev);
   const report = (f: FactId): FactReport => {
      const st = s.facts[f];
      return {
         status: st.status ?? (st.partial != null ? 'said' : 'not_given'),
         value: st.status ? st.value : st.partial,
         tries: st.tries,
         via: st.via
      };
   };
   const facts = Object.fromEntries(FACTS.map((f) => [f, report(f)])) as Record<FactId, FactReport>;
   if (proven != null) facts.kept = { status: 'proven', value: used, tries: s.facts.kept.tries, via: 'proof' };
   if (facts.source.value === 'job' && ev.docType === 'payslip' && proven != null)
      facts.source = { ...facts.source, status: 'proven', via: 'proof' };
   if (ev.own === true && ev.recent === true) facts.proof_own = { status: 'proven', value: 'mine_recent', tries: 0, via: 'proof' };

   const gapNow = proven != null && claim != null && claim > 1.5 * proven;
   const gapAnswer = typeof s.facts.gap.value === 'string' ? s.facts.gap.value : null;
   const unresolved = [
      ...Object.values(s.contras)
         .filter((c) => c && c.status === 'unresolved')
         .map(
            (c) =>
               `${(c as { line: string }).line}${(c as { answer: string | null }).answer ? `; says ${(c as { answer: string }).answer}` : '; no clear answer'}`
         ),
      ...openContradictions(s, ev)
         .filter((c) => s.contras[c.id]?.status !== 'unresolved')
         .map((c) => `${c.line}; not asked or not answered`)
   ];
   const saidLess = Boolean(ev.bet) && betSaidLess(ev.betSaid, ev.bet?.total ?? 0);
   const betting =
      ev.bet && ev.bet.total > 0
         ? {
              total: ev.bet.total,
              days: ev.bet.days,
              names: ev.bet.names.slice(0, 3),
              hold: ev.bet.hold || (proven != null && ev.bet.total > proven / 5) || ev.bet.days >= 8,
              saidLess
           }
         : null;
   const nameMismatch = ev.own === false || facts.proof_own.value === 'not_mine';
   const falsehoods = falsehoodSignals({
      saidVsShown: gapNow
         ? claim! >= 2 * proven! && gapAnswer !== 'proof_right'
            ? 'twice'
            : gapAnswer === 'cash'
              ? 'cash'
              : gapAnswer
                ? null
                : 'unanswered'
         : null,
      saidPhp: claim,
      shownPhp: proven,
      unresolved: unresolved.filter((u) => !u.startsWith('Said ₱')),
      nameMismatch,
      history: ev.history,
      editedProof: ev.editedProof,
      aiMadeProof: ev.aiMadeProof,
      linkedDocument: ev.linkedDocument,
      betSaidLess: saidLess || s.flags.includes('bet_says_not_them'),
      videoReading: s.video.reading,
      videoPrompted: s.video.prompted,
      pastedAnswer: s.pasted,
      changedAnswers: s.changed
   });
   const debts = debtsMonthly(facts.debts.value);
   const desperation = desperationScore({
      leftOverPhp: ev.leftOverPhp,
      lateBills: null,
      lendingApps: null,
      lateWithLender: null,
      lenderRepayments: ev.bet ? ev.bet.lenderOut > 0 : null,
      urgentMax: null,
      needToday: s.needToday || null,
      borrowToRepay: null,
      linkedOrReRegistered: ev.linkedDocument || null,
      messageBurst: null,
      ...ev.desperation,
      ...(s.needToday ? { needToday: true } : {})
   });

   const missingEvidence = [
      ...(!ev.hasProof || !ev.readable ? ['income proof'] : []),
      ...(lim.history && !ev.hasHistory && !ev.historyToPerson ? ['30-day e-wallet / bank history'] : []),
      ...(lim.bill && !ev.hasBill ? ['one bill'] : [])
   ];
   const why: string[] = [];
   if (used == null) why.push('No monthly figure given and no readable proof');
   else if (proven == null)
      why.push(
         s.story.lumpExcluded ? 'The proof includes money that is not their pay: income not proven' : 'Income is said only, not proven'
      );
   if (tier === 5) why.push('Shows over ₱25,000: the top tier needs a person');
   if (gapNow && claim! >= 2 * proven! && gapAnswer !== 'proof_right')
      why.push(`Said at least twice what the proof shows (${peso(claim!)} vs ${peso(proven!)})`);
   for (const u of unresolved) why.push(`Does not add up: ${u}`);
   if (nameMismatch) why.push('The proof is not in their name');
   if (facts.proof_own.value === 'mine_old' || ev.recent === false) why.push('The proof is older than 2 months');
   if (facts.source.value === 'family') why.push('Money from family: a person approves these for now');
   if (facts.source.value === 'none' || s.flags.includes('no_income')) why.push('Says nothing is coming in right now');
   if (betting?.hold) why.push(`Betting: ${peso(betting.total)} on ${betting.days} day(s) in the history`);
   if (s.flags.includes('bet_says_not_them')) why.push('Says someone else made the betting payments from their account');
   if (s.flags.includes('unusual_pay')) why.push('Day/week work paid in one lump: check who the money is for');
   if (s.flags.includes('show_mismatch') || s.story.showMatches === false) why.push('The "show me" video does not fit the stated work');
   if (s.video.reading || s.video.prompted)
      why.push(s.video.prompted ? 'Someone was prompting them on video' : 'Reading from a screen on video');
   if (s.video.lyingDown) why.push('Recorded lying down');
   if (s.pasted) why.push('A typed answer looks pasted from an AI tool');
   if (falsehoods.some((f) => f.weight >= 9))
      why.push(
         falsehoods
            .filter((f) => f.weight >= 9)
            .map((f) => f.line)
            .join('; ')
      );
   if (desperation.band === 'desperate') why.push(`Under heavy money pressure: ${desperation.reasons.slice(0, 2).join(', ')}`);
   if (tier != null && tier <= 3 && missingEvidence.length) why.push(`Missing for this income level: ${missingEvidence.join(', ')}`);
   if (debts != null && used != null && debts >= used) why.push('Monthly debt payments are at or above what they keep');
   const personWhy = [...new Set(why)];

   const notGiven = FACTS.filter((f) => f !== 'gap' && facts[f].status === 'not_given' && !(f === 'proof_own' && !ev.hasProof));
   const confidence: Decision['confidence'] =
      proven == null || used == null || falsehoods.length >= 2
         ? 'low'
         : falsehoods.length === 0 && unresolved.length === 0 && notGiven.length <= 1
           ? 'high'
           : 'medium';

   // Spec 3.12: minor flags (a late bill under 2 months, one lending app not late, small betting under the
   // hold line) may be allowed by the band's bar; everything else that sends it to a person is major.
   const minorFlags = [
      ...(ev.lateBill === 'under2' ? ['a bill late under 2 months'] : []),
      ...(ev.desperation.lendingApps === 1 && !ev.desperation.lateWithLender ? ['one lending app, not late'] : []),
      ...(betting && !betting.hold ? [`small betting (${peso(betting.total)})`] : [])
   ];
   const SOFT = /^(Income is said only|No monthly figure|Missing for this income level|Shows over ₱25,000|Money from family)/;
   const majorFlags = [
      ...(ev.lateBill === 'over2' ? ['A bill is more than 2 months late'] : []),
      ...(ev.desperation.lateWithLender ? ['Late with a lender'] : []),
      ...personWhy.filter((w) => !SOFT.test(w))
   ];
   const bar = barFor(proven != null ? used : null, bars);
   // Interview score: money proven 40 (said only 15) + 6 for each of the five other facts + consistency 20
   // + evidence 10 (the 30-day history 5, one bill 5; an accepted alternative counts the same).
   const given = FACTS.filter((f) => f !== 'gap' && f !== 'kept' && facts[f].status !== 'not_given').length;
   const consistency = Math.max(0, 20 - 10 * unresolved.length - 5 * falsehoods.length - (s.changed >= 2 ? 5 : 0));
   const interviewScore = Math.min(
      100,
      (proven != null ? 40 : used != null ? 15 : 0) + 6 * given + consistency + (ev.hasHistory ? 5 : 0) + (ev.hasBill ? 5 : 0)
   );
   // Data completeness: the three proofs (income, 30-day history, one bill) and the base videos answered.
   const proofs = [ev.hasProof && ev.readable, ev.hasHistory, ev.hasBill].filter(Boolean).length;
   const baseDone = lim.base.length ? lim.base.filter((v) => s.vids[v]?.ok).length / lim.base.length : 1;
   const completeness = Math.round((proofs / 3) * 70 + baseDone * 30);
   const rank_score = Math.round(0.7 * interviewScore + 0.3 * completeness);
   const allProofs = ev.hasProof && ev.readable && ev.hasHistory && ev.hasBill;
   const passes =
      proven != null &&
      interviewScore >= bar.pass &&
      majorFlags.length === 0 &&
      (bar.minorAllowed == null || minorFlags.length <= bar.minorAllowed) &&
      (!bar.allProofs || allProofs);
   if (!passes && proven != null && majorFlags.length === 0)
      personWhy.push(
         `Below the bar for ${bar.band}: ${interviewScore}/${bar.pass}${bar.allProofs && !allProofs ? ', a proof is missing' : ''}${bar.minorAllowed != null && minorFlags.length > bar.minorAllowed ? `, ${minorFlags.length} minor flag${minorFlags.length === 1 ? '' : 's'}` : ''}`
      );
   if (ev.lateBill === 'over2' && !personWhy.includes('A bill is more than 2 months late'))
      personWhy.push('A bill is more than 2 months late');
   if (ev.desperation.lateWithLender && !personWhy.includes('Late with a lender')) personWhy.push('Late with a lender');
   // Under ₱10,000 stays with a person even on a pass (1d: no loans by default; the stricter choice).
   if (tier === 1 && passes) personWhy.push('Under ₱10,000: passes the strict bar — a person confirms');
   // RULE (3.10 addendum 2, George 2026-11-30): for tiers 1–2 a video question answered only by typing does not
   // satisfy the video ask. The typed text is kept as context; the interview cannot reach auto ✅ and goes to a
   // person / the call queue, where the same questions are asked live. Not a major flag: help rounds still run.
   const couldntRecord = lim.tier <= 2 && s.video.typed > 0;
   if (couldntRecord) personWhy.push(COULDNT_RECORD);
   const route: Decision['route'] = passes && personWhy.length === 0 ? 'auto_ok' : 'person';
   const explore_eligible = !passes && majorFlags.length === 0 && proven != null;

   const proofWord = ev.docType === 'payslip' ? 'payslip' : ev.docType ? ev.docType.replace(/_/g, ' ') : 'proof';
   const l1 =
      proven != null
         ? `Keeps about ${peso(used as number)} a month (${proofWord}).`
         : claim != null
           ? `Says about ${peso(claim)} a month, not proven.`
           : 'Did not give a monthly figure; no readable proof.';
   const src = typeof facts.source.value === 'string' ? SOURCE_WORDS[facts.source.value] : null;
   const l2 =
      [
         typeof facts.payday.value === 'string' ? PAYDAY_WORDS[facts.payday.value] : null,
         src
            ? `From ${src}${s.story.workKind && s.story.workKind !== 'other' ? ` (${s.story.workKind}${s.story.role === 'foreman' ? ', foreman' : ''})` : ''}`
            : null,
         typeof facts.household.value === 'string' ? HOUSE_WORDS[facts.household.value] : null,
         debts != null
            ? debts === 0
               ? 'No monthly debts'
               : `Pays about ${peso(debts)} a month in debts`
            : facts.debts.value === 'yes'
              ? 'Has monthly debts (amount not given)'
              : null
      ]
         .filter(Boolean)
         .join('. ') || 'Payday, household and debts not given';
   const firstSaid = s.story.salesMonthly && gapAnswer === 'sales' ? s.story.salesMonthly : claim;
   const l3 = unresolved.length
      ? `Does not add up: ${unresolved[0]}.`
      : gapAnswer && (gapNow || gapAnswer === 'sales' || gapAnswer === 'proof_right')
        ? `Said ${firstSaid != null ? peso(firstSaid) : 'more'} — ${GAP_WORDS[gapAnswer]}.`
        : s.contras.lump_vs_rate?.status === 'resolved'
          ? `Big transfer explained: ${s.contras.lump_vs_rate.answer}.`
          : notGiven.length
            ? `Not given: ${notGiven.map((f) => FACT_LABEL[f]).join(', ')}.`
            : 'No gaps between what they said and the proof.';
   const extra: [string, string, string] = [
      betting
         ? `🎲 Betting: ${peso(betting.total)} · ${betting.days} day${betting.days === 1 ? '' : 's'} · ${betting.names.join(', ') || 'names not read'}${betting.saidLess ? ' · said much less' : ''}`
         : ev.hasHistory
           ? '🎲 Betting: none seen'
           : '🎲 Betting: no history to read',
      falsehoods.length ? `🧾 Falsehood signals: ${falsehoods.length} · ${falsehoods[0].line}` : '🧾 Falsehood signals: none',
      `🌡 ${desperation.band}${desperation.reasons.length ? `: ${desperation.reasons.slice(0, 2).join(', ')}` : ''}${desperation.note ? ` — ${desperation.note}` : ''}`
   ];
   return {
      tier,
      tierName: tier ? TIER_NAME[tier] : null,
      basis: proven != null ? 'proven' : used != null ? 'said_capped' : 'none',
      provenPhp: proven,
      saidPhp: claim,
      usedPhp: used,
      confidence,
      facts,
      flags: couldntRecord ? [...s.flags, 'couldnt_record'] : [...s.flags],
      route,
      personWhy,
      bar: { band: bar.band, pass: bar.pass, allProofs: bar.allProofs, minorAllowed: bar.minorAllowed, passes },
      interviewScore,
      completeness,
      rank_score,
      learned_score: null,
      explore_eligible,
      minorFlags,
      majorFlags,
      missingEvidence,
      unresolved,
      betting,
      falsehoods,
      desperation,
      summary: [l1, `${l2}.`.replace(/\.\.$/, '.'), l3],
      extra,
      questions: s.asked,
      videos: s.videos,
      follows: s.follows,
      ai: s.ai,
      ended: s.closed ?? 'open'
   };
};

/** Does the interview's outcome stop an automatic ✅? (It never approves anyone by itself.) */
export const blocksAuto = (d: Decision | null): boolean => !d || d.route !== 'auto_ok';

/** One recorded answer as the team sees it. */
export type VideoLine = {
   qid: string;
   question: string;
   english: string;
   lang: string;
   seconds: number;
   answers: boolean;
   url: string | null;
   typed?: boolean;
};
/**
 * The team card block: the tier line, the three summary lines, 🎲 🧾 🌡, then ONE combined summary across
 * all videos (at most 5 lines) and a line per video with its link.
 */
export const teamCardLines = (d: Decision, videos: VideoLine[] = []): string[] => {
   const head = `🗣 Income interview: ${d.tier ? `tier ${d.tier} ${d.tierName}` : 'no tier'} (${d.basis === 'proven' ? 'proven' : d.basis === 'said_capped' ? 'said only, capped' : 'nothing to go on'}) · confidence ${d.confidence} · ${d.questions} question${d.questions === 1 ? '' : 's'}`;
   const rank = `📊 rank ${d.rank_score} · bar ${d.bar.pass} · score ${d.interviewScore} · minor: ${d.minorFlags.length}${d.majorFlags.length ? ` · major: ${d.majorFlags.length}` : ''}${d.explore_eligible ? ' · explore-eligible' : ''}`;
   const decision =
      d.route === 'person'
         ? `⏸ A person decides: ${d.personWhy.slice(0, 3).join('; ')}`
         : '✅ Nothing from the interview stops an automatic ✅';
   const combined: string[] = [];
   if (videos.length) {
      const langs = [...new Set(videos.map((v) => v.lang).filter(Boolean))].join(', ');
      const secs = videos.reduce((n, v) => n + (v.seconds || 0), 0);
      combined.push(
         `🎥 ${videos.length} video${videos.length === 1 ? '' : 's'} · ${secs}s spoken · ${langs || 'language not read'}${videos.some((v) => v.typed) ? ' · some typed instead' : ''}`
      );
      const noAnswer = videos.filter((v) => !v.answers).length;
      const story = videos
         .filter((v) => v.answers)
         .map((v) => v.english.split('\n')[0])
         .filter(Boolean)
         .slice(0, 2);
      for (const line of story) combined.push(`   ${line}`.slice(0, 220));
      if (d.unresolved.length) combined.push(`   Does not add up: ${d.unresolved[0]}`.slice(0, 220));
      else if (noAnswer) combined.push(`   ${noAnswer} video${noAnswer === 1 ? '' : 's'} did not answer the question`);
   }
   const per = videos.flatMap((v) => [
      `▶️ ${v.question.slice(0, 80)} (${v.lang || '?'}, ${v.seconds}s${v.typed ? ', typed' : ''}${v.answers ? '' : ', did not answer'})${v.url ? ` ${v.url}` : ''}`,
      ...v.english
         .split('\n')
         .slice(0, 2)
         .map((l) => `   ${l}`.slice(0, 220))
   ]);
   return [head, ...d.summary, ...d.extra, rank, decision, ...combined.slice(0, 5), ...per];
};

/** Every string an applicant can be shown by the engine (for the banned-words test and the report). */
export const applicantStrings = (): string[] => {
   const out: string[] = [];
   const add = (t: T) => out.push(t.en, t.fil);
   for (const c of [...Object.values(FACT_COPY), KEPT_SELLER]) c.forEach(add);
   for (const c of Object.values(VIDEO_COPY)) c.forEach(add);
   for (const c of Object.values(PHOTO_COPY)) add(c);
   for (const c of Object.values(UI_COPY)) add(c);
   for (const opts of [...Object.values(FACT_OPTIONS), UNIT_OPTIONS, PHOTO_OPTIONS, [UNSURE]]) for (const x of opts) add(x.label);
   const story: Story = {
      saidMonthly: 18_000,
      provenMonthly: 9_000,
      salesMonthly: 18_000,
      videoMonthly: 40_000,
      lumpPhp: 100_000,
      lumpMonths: 3,
      workKind: 'construction',
      role: null,
      pattern: 'project',
      tenureMonths: 1,
      proofAgeMonths: 6,
      showVisible: 'office',
      showMatches: false,
      bet: { total: 3200, days: 9, top: 'BingoPlus' }
   };
   for (const c of findContradictions(story)) {
      c.ask.forEach(add);
      for (const x of c.options) add(x.label);
   }
   return out;
};
export type { GapId, HouseholdId, ProofOwnId, SourceId };
