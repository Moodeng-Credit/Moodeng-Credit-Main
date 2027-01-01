// Income interview: the DECISION half (team-only). The tier the proven figure points at, the graduated bars
// (spec 3.12), the interview score and rank, the reasons a person decides, and the team card lines. Split out
// of the engine (interview.ts) so the applicant's phone never loads a tier, a bar or a team note: only the
// server (intakeInterviewServer.ts / intakeInterviewWire.ts / intakeInterviewHelp.ts) and the tests import
// this. The server keeps an identical copy (supabase/functions/_shared/intakeInterviewDecide.ts) apart from
// the import lines; src/test/interviewSync.test.ts checks the text, src/test/bundleNoTiers.test.ts that no
// borrower page reaches it.
import { LADDER_GROUPS, ladderGroupForEvidence, ladderGroupForMonthlyPhp } from '@/app/admin/ladderTiers';
import {
   debtsMonthly,
   type Evidence,
   FACT_LABEL,
   type FactId,
   FACTS,
   type FactStatus,
   type FactValue,
   type InterviewState,
   limitsOf,
   openContradictions,
   provenOf,
   usedPhp,
   type Via
} from '@/lib/intake/interview';
import {
   betSaidLess,
   type Desperation,
   desperationScore,
   falsehoodSignals,
   type Signal,
   WALLET_LINE_START
} from '@/lib/intake/interviewSignals';

export type Tier = 1 | 2 | 3 | 4 | 5;
const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;
/** The tier a proven monthly figure belongs to: the ladder's own edges (ladderGroupForMonthlyPhp). */
export const tierOfPhp = (php: number): Tier => ladderGroupForMonthlyPhp(php).tier as Tier;
/** The team's name for a tier, from the ladder's own table (admin-only). */
export const tierNameOf = (t: Tier): string => LADDER_GROUPS[`g${t}` as keyof typeof LADDER_GROUPS].name;
/** The team note when the proven figure points above what an AI-read proof may place (spec 0: a person decides). */
export const REVIEW5_LINE = 'Shows over ₱25,000 — a person can move them to tier 5';

/**
 * ONE source of truth for the tier: the ladder's own proven-income rule (ladderGroupForEvidence: the lower of
 * said and shown, no proof ⇒ at most tier 2, an AI-read proof at most tier 4, edges ₱10,000 / 14,000 /
 * 20,000 / 25,000 with the upper edges inclusive). Money from family is placed as the income questions place it
 * (the lowest tier; a person decides). Null = nothing to go on. src/test/interviewTierRule.test.ts feeds the
 * same evidence to this, to the ladder and to the income questions' evaluator and compares.
 */
export const proposedTier = (s: InterviewState, ev: Evidence): { tier: Tier; review5: boolean } | null => {
   const placed = ladderGroupForEvidence(s.story.saidMonthly, provenOf(s, ev));
   if (!placed) return null;
   if (s.facts.source.value === 'family') return { tier: 1, review5: false };
   return { tier: placed.group.tier as Tier, review5: placed.review5 };
};

// ── graduated strictness (spec 3.12) ────────────────────────────────────────────────────────────────
/** One band of proven income and its bar. `upTo` is inclusive; null = no upper end. */
export type Bar = { band: string; upTo: number | null; pass: number; allProofs: boolean; minorAllowed: number | null };
/**
 * The default bars (telegram_bot_settings.interview_bars holds the live list, same shape, so they can be
 * tuned without a deploy). minorAllowed null = minor flags never stop it on their own. allProofs = income proof,
 * 30-day history AND one bill. With the 30-day statement rule (spec "3.11 update", prescreen_config.history_all)
 * EVERY bar also needs the history (decide: historyMissing); the proof itself may be it.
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
   /** They said more than the papers show and then agreed with the papers: both figures in one line for the team. Null = it did not happen. */
   agreed: string | null;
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
export const NO_SHOW_VIDEO = 'No “show us where you earn” video we could use: watch what they sent, or ask for it before a yes';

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
export const decide = (s: InterviewState, evidence: Evidence, bars: readonly Bar[] = DEFAULT_BARS): Decision => {
   // NOT THEIRS (2026-12-13): they said the proof is someone else's. Its figure then proves nothing about THEIR
   // income: said only (tier 2 at most), with "The proof is not in their name" for the person who decides. The
   // questions already asked are not changed by this (provenOf still steers them); only the outcome is.
   const ev: Evidence = s.facts.proof_own.value === 'not_mine' ? { ...evidence, provenPhp: null } : evidence;
   const proven = provenOf(s, ev);
   const claim = s.story.saidMonthly;
   const used = usedPhp(s, ev);
   const placed = proposedTier(s, ev);
   const tier = placed?.tier ?? null;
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
   // Engine 2: they explained it in their own words (what it was is in `unresolved`): not "did not answer".
   const gapTold = (s.engine ?? 1) > 1 && Boolean(s.contras.said_vs_shown?.answer);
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
              : gapAnswer || gapTold
                ? null
                : 'unanswered'
         : null,
      saidPhp: claim,
      shownPhp: proven,
      // (a wallet that is not explained is turnover to ask about, not a lie)
      unresolved: unresolved.filter((u) => !u.startsWith('Said ₱') && !u.startsWith(WALLET_LINE_START)),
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
      // (STATEMENT STEP: no statement could be given and it is with a person: not listed as missing)
      ...(lim.history && !ev.hasHistory && !ev.historyToPerson ? ['30-day e-wallet / bank history'] : []),
      ...(lim.bill && !ev.hasBill ? ['one bill'] : [])
   ];
   const why: string[] = [];
   if (used == null) why.push('No monthly figure given and no readable proof');
   else if (proven == null)
      why.push(
         s.story.lumpExcluded ? 'The proof includes money that is not their pay: income not proven' : 'Income is said only, not proven'
      );
   if (placed?.review5) why.push(REVIEW5_LINE);
   if (gapNow && claim! >= 2 * proven! && gapAnswer !== 'proof_right')
      why.push(`Said at least twice what the proof shows (${peso(claim!)} vs ${peso(proven!)})`);
   for (const u of unresolved) why.push(`Does not add up: ${u}`);
   // Engine 2: an explanation never clears anyone by itself, also when their papers bear it out.
   const foundPhp = s.story.shownFix ?? s.story.lateFix;
   const fixed =
      foundPhp != null && evidence.provenPhp != null
         ? `They are paid on day ${(s.story.payDays ?? []).join(' and ')}: on those days their papers show ${peso(foundPhp)} a month (we first read ${peso(evidence.provenPhp)})`
         : null;
   if (fixed) why.push(`${fixed}: check it`);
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
   if (s.pasted) why.push('A typed answer looks pasted from an AI tool');
   if (falsehoods.some((f) => f.weight >= 9))
      why.push(
         falsehoods
            .filter((f) => f.weight >= 9)
            .map((f) => f.line)
            .join('; ')
      );
   if (desperation.band === 'desperate') why.push(`Under heavy money pressure: ${desperation.reasons.slice(0, 2).join(', ')}`);
   // With the statement rule the 30-day history (and, tiers 1–2, one bill) is missing for EVERY income level.
   if (tier != null && (tier <= 3 || ev.history30) && missingEvidence.length)
      why.push(`Missing for this income level: ${missingEvidence.join(', ')}`);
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
   // Spec "3.11 update": with the statement rule every bar also needs the 30-day history (the proof may be it).
   const historyMissing = ev.history30 && !ev.hasHistory && !ev.historyToPerson;
   const passes =
      proven != null &&
      interviewScore >= bar.pass &&
      majorFlags.length === 0 &&
      (bar.minorAllowed == null || minorFlags.length <= bar.minorAllowed) &&
      (!bar.allProofs || allProofs) &&
      !historyMissing;
   if (!passes && proven != null && majorFlags.length === 0)
      personWhy.push(
         `Below the bar for ${bar.band}: ${interviewScore}/${bar.pass}${bar.allProofs && !allProofs ? ', a proof is missing' : historyMissing ? ', the 30-day history is missing' : ''}${bar.minorAllowed != null && minorFlags.length > bar.minorAllowed ? `, ${minorFlags.length} minor flag${minorFlags.length === 1 ? '' : 's'}` : ''}`
      );
   if (ev.lateBill === 'over2' && !personWhy.includes('A bill is more than 2 months late'))
      personWhy.push('A bill is more than 2 months late');
   if (ev.desperation.lateWithLender && !personWhy.includes('Late with a lender')) personWhy.push('Late with a lender');
   // Under ₱10,000 stays with a person even on a pass (1d: no loans by default; the stricter choice).
   if (tier === 1 && passes) personWhy.push('Under ₱10,000: passes the strict bar — a person confirms');
   // RULE (3.10 addendum 2, George 2026-11-30): for tiers 1–2 a video question answered only by typing does not
   // satisfy the video ask. The typed text is kept as context; the interview cannot reach auto ✅ and goes to a
   // person / the call queue, where the same questions are asked live. Not a major flag: help rounds still run.
   const couldntRecord = lim.route === 'low' && s.video.typed > 0;
   if (couldntRecord) personWhy.push(COULDNT_RECORD);
   // RULE (George 2026-12-22): asked to show where they earn and no usable video came: a person asks for it before
   // any yes, whatever the reason was. Not a major flag either: help rounds still run.
   if (lim.show && s.vids.v_show && !s.vids.v_show.ok) personWhy.push(NO_SHOW_VIDEO);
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
   // What they said first is kept apart (story.saidFirst): `claim` is the papers' figure by now, and the tier goes on following that.
   const agreed =
      gapAnswer === 'proof_right' && s.story.saidFirst != null
         ? `Said: ${peso(s.story.saidFirst)} · Papers: ${peso(evidence.provenPhp ?? claim ?? 0)} · Agreed the papers are right`
         : null;
   const l3 = unresolved.length
      ? `Does not add up: ${unresolved[0]}.`
      : agreed
        ? `${agreed}.`
        : gapAnswer && (gapNow || gapAnswer === 'sales' || gapAnswer === 'proof_right')
        ? `Said ${firstSaid != null ? peso(firstSaid) : 'more'} — ${GAP_WORDS[gapAnswer]}.`
        : fixed
          ? `${fixed}.`
        : s.contras.wallet_turnover?.status === 'resolved'
          ? `Wallet money explained: ${s.contras.wallet_turnover.answer}.`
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
      tierName: tier ? tierNameOf(tier) : null,
      basis: proven != null ? 'proven' : used != null ? 'said_capped' : 'none',
      provenPhp: proven,
      saidPhp: claim,
      usedPhp: used,
      agreed,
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
   /** Our AI has not read it (busy, no credit): never counted as "did not answer". */
   unread?: boolean;
   /** Our AI listened and made out no words (a muffled voice, a loud TV, nobody talking). */
   unheard?: boolean;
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
      const unread = videos.filter((v) => v.unread).length;
      const noAnswer = videos.filter((v) => !v.answers && !v.unread && !v.unheard).length;
      const unheard = videos.filter((v) => v.unheard).length;
      const story = videos
         .filter((v) => v.answers)
         .map((v) => v.english.split('\n')[0])
         .filter(Boolean)
         .slice(0, 2);
      for (const line of story) combined.push(`   ${line}`.slice(0, 220));
      if (unread) combined.push(`   ${unread} video${unread === 1 ? '' : 's'} not read yet by our AI`);
      if (unheard) combined.push(`   ${unheard} video${unheard === 1 ? '' : 's'} where we heard no words`);
      if (d.unresolved.length) combined.push(`   Does not add up: ${d.unresolved[0]}`.slice(0, 220));
      else if (noAnswer) combined.push(`   ${noAnswer} video${noAnswer === 1 ? '' : 's'} did not answer the question`);
   }
   const per = videos.flatMap((v) => [
      `▶️ ${v.question.slice(0, 80)} (${v.unread ? 'not read yet' : `${v.lang || '?'}, ${v.seconds}s${v.typed ? ', typed' : ''}${v.unheard ? ', no words heard' : v.answers ? '' : ', did not answer'}`})${v.url ? ` ${v.url}` : ''}`,
      ...v.english
         .split('\n')
         .slice(0, 2)
         .map((l) => `   ${l}`.slice(0, 220))
   ]);
   // The third line had something else to say first.
   const agreed = d.agreed && !d.summary[2].startsWith(d.agreed) ? [`${d.agreed}.`] : [];
   return [head, ...d.summary, ...agreed, ...d.extra, rank, decision, ...combined.slice(0, 5), ...per];
};
