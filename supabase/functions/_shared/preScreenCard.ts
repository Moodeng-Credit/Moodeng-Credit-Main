// The team's pre-screening card (Discord #kyc and the Telegram Pre Screening group), from the saved row. Facts only:
// what they typed or said, what is printed on their papers, and what a check in code found (teamCard.ts for why).
//
// Until 2026-12-16 the card printed everything the AI wrote: three reads' warnings one after another (one fact up to 5
// times), a summary, a repay chance, a score per answer, "monthly" figures stretched from a few days. Two reads of the
// same paper disagreed on one card and nothing said so. All of that is still on the admin page; here:
//   - money is what the paper adds up to between its own dates, never stretched to a month
//   - pay lines are quoted as printed
//   - two reads that disagree are called out, and neither number is presented as the truth
// Nothing here decides anything: the saved grade, its flags and every auto rule are untouched. Pure.
import { type BetSize, betWords, isSmallBetting } from './betSize.ts';
import { type GoalCheck, type GoalCheckFailed, goalCardLines, isCheckFlag } from './goalCheck.ts';
import { CLAUDE_MODEL } from './claudeLine.ts';
import { BANDS, type BandId, type IntakeAnswers, type IntakeRead, OPTIONS } from './intakeCards.ts';
import { backupWords, type GamblingBackup, historyAfterBackup, withoutBackupRead } from './gamblingBackup.ts';
import { type GaveUp, gaveUpLine } from './gaveUp.ts';
import { type GradeLoad, tooBigLine } from './gradeSize.ts';
import { HOLD_LABEL, type HoldCode, PROOF_ONLY_HOLDS } from './intakeEvaluate.ts';
import { type LatePapers, latePapersWords } from './latePapers.ts';
import { type LeftOut, leftOutWords } from './leftOutPhotos.ts';
import { LYING_WORDS } from './prescreenV2.ts';
import { checklistFact, type PersonChecklist } from './personChecklist.ts';
import { sameName, strongName } from './proofGaps.ts';
import { dateRange, money, short, type TeamCard } from './teamCard.ts';
import { mostWebRuns, savedWebRuns, webRunsWords } from './webPays.ts';

type ProofRead = {
   readable?: boolean;
   ai_made?: boolean;
   doc_type?: string | null;
   holder_name?: string | null;
   currency?: string | null;
   period_start?: string | null;
   period_end?: string | null;
   months_covered?: number | null;
   monthly_in?: number | null;
   net_pay?: number | null;
   gross_pay?: number | null;
   total_deductions?: number | null;
   employer?: string | null;
   warnings?: string[];
};
export type PreScreenCardRow = {
   name: string;
   questions?: Array<{ id: string; kind?: string; text?: string }> | null;
   answers?: Array<{ q: string; text?: string | null }> | null;
   intake?: IntakeAnswers | null;
   intake_reads?: Partial<Record<string, IntakeRead>> | null;
   grade?: {
      overall?: number | null;
      unheard?: number;
      flags?: string[];
      graded_by?: string;
      answers?: Array<{ q: string; transcript?: string | null }>;
      income?: { files?: number; read?: ProofRead | null } | null;
      medical?: { severity?: string; has_problem?: boolean | null; condition?: string | null; who?: string | null; ungraded?: boolean; consistent?: boolean | null } | null;
      gambling?: { count?: number; bet?: BetSize; names?: Array<{ name: string; count: number }>; error?: string | null; checked?: { unread_scans?: number; skipped?: number } } | null;
      left_out_photos?: LeftOut | null;
      late_papers?: LatePapers | null;
      gambling_backup?: GamblingBackup | null;
      pdf_locked?: boolean;
      /** How a locked PDF was opened (never the password). */
      pdf_unlock_line?: string | null;
      urgency?: { urgent: string | null; caps: boolean } | null;
      lying_down?: boolean;
      /** Goals, evidence, answer (goalCheck.ts). */
      goal_check?: GoalCheck | GoalCheckFailed | null;
      /** The files were too big to load: nothing was read (gradeSize.ts). */
      too_big?: GradeLoad | null;
      /** The AI used up its tries and there is no score (gaveUp.ts). */
      gave_up?: GaveUp | null;
   } | null;
};
export type PreScreenCardInput = {
   row: PreScreenCardRow;
   url: string;
   /** "@user · Facebook: Name", null before sign-up. */
   account: string | null;
   refCode?: string | null;
   holds?: string[];
   /** The income questions ended in "not yet": why, in words. */
   notYet?: string | null;
   /** The first loan the income questions came out at, in USD. */
   firstLoan?: number | null;
   /** householdCardLines / walletLines / proofGaps' team text / the 30-day statement line, as the helpers write them. */
   home?: string[];
   wallet?: string[];
   missing?: string[];
   /** The one checklist (personChecklist.ts). With it, one line takes the place of "Goals", "Still missing" and "Not checked". */
   checklist?: PersonChecklist | null;
   statement?: string | null;
   /** What they said about lines on their own papers (paperAnswers.ts). */
   paperAnswers?: string[];
   buttons: TeamCard['buttons'];
};

const MAX_CHECKS = 6;
const MAX_AI = 2;
const DOC: Record<string, string> = {
   gcash_history: 'GCash history',
   maya_history: 'Maya history',
   bank_statement: 'Bank statement',
   payslip: 'Payslip',
   remittance: 'Remittance receipt',
   business_permit: 'Business permit',
   gig_earnings: 'Rider / driver earnings',
   seller_payout: 'Online shop income',
   freelance_earnings: 'Freelance earnings',
   sss_contributions: 'SSS contributions'
};
export const docName = (type: string | null | undefined) => DOC[type ?? ''] ?? 'Paper';
const isHistory = (type: string | null | undefined) => /_(history|statement)$/.test(type ?? '');

/** Without the leading emoji the older one-line helpers put on. Pure. */
const bare = (s: string) => s.replace(/^[\p{Extended_Pictographic}\u{FE0F}\u{200D}\s]+/u, '').trim();
const PAY_LINE = /\b(payroll|salary|sweldo|sahod|wages?|gaji)\b/i;
const PAY_WORDS = /\b([A-Z0-9&.'-]+ ){0,2}(payroll|salary|sweldo|sahod|wages?|gaji)( (credit|deposit))?\b/i;

const optionLabel = (list: ReadonlyArray<{ id: string; label: { en: string } }> | undefined, id: string | null | undefined) =>
   list?.find((o) => o.id === id)?.label.en ?? null;

const answerOf = (row: PreScreenCardRow, id: string) => row.answers?.find((a) => a.q === id)?.text?.trim() || null;

const jobFact = (row: PreScreenCardRow): string | null => {
   const typed = answerOf(row, 'job');
   const own = row.questions?.find((q) => /^job_q/.test(q.id) && (answerOf(row, q.id)?.length ?? 0) > 3);
   const said = own ? answerOf(row, own.id) : null;
   return [typed ? short(typed, 80) : null, said ? `“${short(said, 110)}”` : null].filter(Boolean).join(' · ') || null;
};

const earnsFact = (i: IntakeAnswers | null | undefined): string | null => {
   if (!i) return null;
   const band = i.band ? BANDS[i.band as BandId] : null;
   return [band ? `${band.short} a month` : null, i.sales ? `${money(i.sales)} a month in sales` : null].filter(Boolean).join(' · ') || null;
};

const purposeFact = (i: IntakeAnswers | null | undefined): string | null => {
   const p = i?.purpose as { v: string; other?: string; forWho?: string } | undefined;
   if (!p) return null;
   const label = p.v === 'other' && p.other ? `“${short(p.other, 60)}”` : optionLabel(OPTIONS.purpose, p.v);
   return label ? `${label}${p.forWho === 'family' ? ' (for a family member)' : p.forWho === 'me' ? ' (their own)' : ''}` : null;
};

const debtsFact = (i: IntakeAnswers | null | undefined): string | null => {
   const d = i?.debts;
   if (!d) return null;
   if (d.has === 'no') return 'Says no';
   return `Says yes${d.monthly ? `, pays ${money(d.monthly)} a month` : ''}${d.late === 'yes' ? ', and is late' : ''}`;
};

/** What each paper shows, in its own numbers. */
const paperFacts = (row: PreScreenCardRow): string[] => {
   const reads = row.intake_reads ?? {};
   const graded = row.grade?.income?.read ?? null;
   const out: string[] = [];
   const slip = reads.proof?.readable && reads.proof.doc_type === 'payslip' ? reads.proof : null;
   if (slip) {
      const got = slip.pay_halves?.got ?? [];
      const when = got.length ? got.join(', ') : dateRange(slip.period_start, slip.period_end);
      const pay =
         slip.monthly_php == null
            ? null
            : slip.pay_halves && !slip.pay_halves.full
              ? `${money(slip.monthly_php)} before deductions, only part of a month`
              : `about ${money(slip.monthly_php)} a month before deductions`;
      out.push([`${got.length > 1 ? `${got.length} payslips` : 'Payslip'}${when ? ` (${when})` : ''}`, pay].filter(Boolean).join(': '));
   } else if (graded?.readable && graded.doc_type === 'payslip') {
      const when = dateRange(graded.period_start, graded.period_end);
      const pay = [
         graded.net_pay != null ? `${money(graded.net_pay, graded.currency)} take-home` : null,
         graded.gross_pay != null ? `${money(graded.gross_pay, graded.currency)} before deductions` : null
      ].filter(Boolean);
      out.push([`Payslip${graded.employer ? ` from ${short(graded.employer, 40)}` : ''}${when ? ` (${when})` : ''}`, pay.join(', ')].filter(Boolean).join(': '));
   }
   const history = [reads.gcash, reads.proof].find((r) => r?.readable && r !== slip && (r.history?.lines ?? 0) > 0);
   const h = history?.history;
   if (history && h) {
      const when = dateRange(h.from, h.to);
      // The two reads name the paper differently (a MariBank statement read as a GCash history): don't pick one.
      const named = graded?.readable && isHistory(graded.doc_type) && graded.doc_type !== history.doc_type ? 'Bank or e-wallet history' : docName(history.doc_type);
      out.push(
         `${named}${when ? `, ${when}` : ''}${h.span_days ? ` (${h.span_days} days)` : ''}: ${money(h.money_in, history.currency)} came in`
      );
      const paid = (h.largest_in ?? []).filter((l) => PAY_LINE.test(l.text));
      if (paid.length) {
         const words = paid[0].text.match(PAY_WORDS)?.[0]?.trim();
         out.push(`Pay seen on it: ${paid.map((l) => `${money(l.php, history.currency)} on ${dateRange(l.date, l.date) ?? l.date}`).join(', ')}${words ? ` (“${words}”)` : ''}`);
      }
   } else if (graded?.readable && graded.doc_type && graded.doc_type !== 'payslip') {
      const when = dateRange(graded.period_start, graded.period_end);
      out.push(`${docName(graded.doc_type)}${when ? `, ${when}` : ''}`);
   }
   if (out.length) return out;
   if (row.grade?.pdf_locked) return ['A locked PDF we can’t open yet'];
   const files = row.grade?.income?.files ?? 0;
   return [files ? `Sent ${files} file${files === 1 ? '' : 's'}, none could be read. Open ${files === 1 ? 'it' : 'them'}.` : 'None sent'];
};

/** What the income on the paper is against what they said: only payslips, and only a wide gap on a history. */
const incomeGap = (row: PreScreenCardRow): string | null => {
   const band = row.intake?.band ? BANDS[row.intake.band as BandId] : null;
   if (!band) return null;
   const reads = row.intake_reads ?? {};
   const slip = reads.proof;
   if (slip?.readable && slip.doc_type === 'payslip' && slip.monthly_php != null && (slip.pay_halves?.full ?? true)) {
      if (slip.monthly_php < band.lo * 0.7) return `Says ${band.short} a month, the payslips come to ${money(slip.monthly_php)}`;
      return null;
   }
   const r = reads.gcash?.readable ? reads.gcash : null;
   const h = r?.history;
   if (!h || (r?.currency ?? 'PHP') !== 'PHP' || h.span_days < 20) return null;
   if (band.hi != null && h.money_in > band.hi * 3)
      return `Says ${band.short} a month, but ${money(h.money_in)} came in over ${h.span_days} days. Ask where it comes from.`;
   if (h.money_in < band.lo * 0.6) return `Says ${band.short} a month, but only ${money(h.money_in)} came in over ${h.span_days} days`;
   return null;
};

/** The grader's read and the income step's read of the same kind of paper: far apart = neither can be trusted. */
const readsDisagree = (row: PreScreenCardRow): string | null => {
   const a = row.grade?.income?.read;
   const b = row.intake_reads?.gcash;
   if (!a?.readable || !b?.readable || !isHistory(a.doc_type) || !a.monthly_in || !b.history?.money_in) return null;
   const monthly = b.monthly_php ?? (b.history.money_in / Math.max(b.history.span_days, 1)) * 30;
   const ratio = Math.max(a.monthly_in, monthly) / Math.max(1, Math.min(a.monthly_in, monthly));
   return ratio >= 1.6 ? 'Two AI reads of this history gave very different totals. Add it up yourself, don’t trust the number on this card.' : null;
};

/** Most of the pay is gone before it reaches them (about a fifth is normal). */
const bigDeductions = (row: PreScreenCardRow): string | null => {
   const r = row.grade?.income?.read;
   if (!r?.readable || !r.gross_pay || !r.total_deductions || r.total_deductions > r.gross_pay || r.total_deductions < r.gross_pay * 0.4) return null;
   return `Deductions take ${Math.round((r.total_deductions / r.gross_pay) * 100)}% of the payslip (${money(r.total_deductions, r.currency)} of ${money(r.gross_pay, r.currency)})`;
};

const gamblingCheck = (row: PreScreenCardRow): { found: string | null; notChecked: boolean } => {
   const g = row.grade?.gambling;
   if (g?.count)
      return {
         found: `${g.bet && isSmallBetting(g.bet) ? 'Betting' : 'Gambling'} in their history: ${(g.names ?? []).slice(0, 4).map((n) => (n.count > 1 ? `${n.name} ×${n.count}` : n.name)).join(', ')}${g.bet ? ` (${betWords(g.bet)})` : ''}`,
         notChecked: false
      };
   const bet = row.intake_reads?.gcash?.history?.bet as { count?: number; days?: number; total?: number; names?: string[] } | undefined;
   if (bet?.count) return { found: `Gambling in their history: ${(bet.names ?? []).slice(0, 4).join(', ')}, ${money(bet.total ?? 0)} on ${bet.days ?? 1} day${bet.days === 1 ? '' : 's'}`, notChecked: false };
   // Read by the backup reader: its own line says so (backupWords), and what it saw is never called a find here.
   const open = historyAfterBackup(g, row.grade?.gambling_backup);
   return { found: null, notChecked: Boolean(open && (open.error || open.checked?.unread_scans || open.checked?.skipped)) };
};

/** "Web Pay" with no name again and again (webPays.ts). Pesos only, and not on a paper in another person's name. */
const webPaysCheck = (row: PreScreenCardRow): string | null => {
   const own = [row.intake_reads?.gcash, row.intake_reads?.proof].filter((r) => (r?.currency ?? 'PHP').toUpperCase() === 'PHP' && !(r?.holder_name?.trim() && namesDiffer(r.holder_name, row.name)));
   const runs = mostWebRuns(own.map((r) => savedWebRuns(r?.history?.web_pays)));
   return runs.length ? `🎰 May be betting: “Web Pay” payments with no name, ${webRunsWords(runs)}` : null;
};

/** "looks edited: page 3 …" in plain words. */
export const editedCheck = (row: Pick<PreScreenCardRow, 'grade' | 'intake_reads'>): string | null => {
   const graded = row.grade?.income?.read;
   if (graded?.ai_made) return 'The paper looks made by an AI tool. Open it.';
   const all = [...(graded?.warnings ?? []), ...Object.values(row.intake_reads ?? {}).flatMap((r) => (Array.isArray(r?.warnings) ? r.warnings : []))];
   const w = all.find((x) => /edit|fake|tamper|altered|photoshop/i.test(x));
   return w ? `The paper may be edited, open it: ${short(w.replace(/^looks edited:\s*/i, '').replace(/\s*\([^)]*\)/g, ''), 150)}` : null;
};

/** Two names that can't be the same person's: no word shared, or only one (a shared surname) of two full names. Pure. */
export const namesDiffer = (a: string, b: string): boolean => {
   const same = sameName(a, b);
   if (same !== true) return same === false;
   const full = (x: string) => x.split(/[^\p{L}]+/u).filter((w) => w.length >= 3).length >= 2;
   return full(a) && full(b) && !strongName(a, b);
};

const namesCheck = (row: PreScreenCardRow): string | null => {
   const holders = [row.intake_reads?.proof?.holder_name, row.intake_reads?.gcash?.holder_name, row.grade?.income?.read?.holder_name].filter((n): n is string => Boolean(n?.trim()));
   const other = holders.find((n) => namesDiffer(n, row.name));
   return other ? `The paper is in the name of ${short(other, 60)}, they signed up as ${short(row.name, 60)}` : null;
};

/** Lines a check in code put in grade.flags (each starts with its own emoji), in the card's words. */
const codeFlags = (flags: string[]): string[] => {
   const photo = [...new Set(flags.filter((f) => /^📸 job photo/u.test(f)).map((f) => f.replace(/^📸 job photo \d+:\s*/u, '')))];
   const video = [...new Set(flags.filter((f) => /^🎥 \w+: /u.test(f)).map((f) => f.replace(/^🎥 \w+:\s*/u, '')))];
   return [
      ...flags.filter((f) => /^(🛂|💸|💼|🔎)/u.test(f)).map(bare),
      ...(photo.length ? [`Job photo: ${photo.join(', ')}`] : []),
      ...(video.length ? [`Video: ${video.join(', ')}`] : [])
   ];
};

/**
 * What is left of the AI's own warnings. Dropped: anything about money, papers or names (checked above, from the
 * papers; the AI heard names through speech-to-text and got them wrong), anything carrying one of our field names,
 * and repeats. Pure.
 */
export const aiNotesOf = (flags: string[]): string[] => {
   const out: string[] = [];
   const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3));
   for (const f of flags) {
      if (/^\p{Extended_Pictographic}/u.test(f) || /[a-z]_[a-z]/i.test(f)) continue;
      if (/₱|\bphp\b|peso|income|money|\bpay\b|\bpaid\b|payslip|document|statement|proof|inflow|salary|turnover|monthly|bank|gcash|edit|\bnames?\b|\d{3,}/i.test(f)) continue;
      const w = words(f);
      if (!w.size || out.some((o) => [...words(o)].filter((x) => w.has(x)).length >= Math.min(w.size, words(o).size) * 0.5)) continue;
      out.push(short(f, 140));
      if (out.length === MAX_AI) break;
   }
   return out;
};

export const preScreenCard = (input: PreScreenCardInput): TeamCard => {
   const { row } = input;
   const g = row.grade ?? null;
   // Only without a score: a grade that came after all never says it.
   const gaveUp = g && g.overall == null ? (g.gave_up ?? null) : null;
   const flags = g?.flags ?? [];
   const bet = gamblingCheck(row);
   const edited = editedCheck(row);
   const medical = g?.medical;
   const sick = Boolean(medical && (medical.has_problem || (medical.severity && medical.severity !== 'none')));
   const said = row.questions?.find((q) => q.kind === 'medical');
   const health = sick ? short(((said && answerOf(row, said.id)) || medical?.condition)?.replace(/\s+—\s+/g, ', '), 170) : null;
   const history = row.intake_reads?.gcash?.readable ? row.intake_reads.gcash.history : null;
   const lenders = ((history?.bet as { lenders?: string[]; lenderOut?: number } | undefined)?.lenders ?? []).slice(0, 4);
   const red = [
      bet.found,
      edited,
      medical?.severity === 'high' && !medical.ungraded && medical.consistent !== false
         ? 'A big or ongoing health cost. A warning only: you decide'
         : null
   ].filter((x): x is string => Boolean(x));
   const goals = goalCardLines(g?.goal_check);
   const checks = [
      g?.too_big ? tooBigLine(g.too_big) : gaveUp ? gaveUpLine(gaveUp) : null,
      ...red,
      webPaysCheck(row),
      backupWords(g),
      latePapersWords(withoutBackupRead(g?.late_papers, g?.gambling_backup)),
      leftOutWords(withoutBackupRead(g?.left_out_photos, g?.gambling_backup)),
      input.notYet ? `The income questions ended in “not yet”: ${input.notYet}` : null,
      namesCheck(row),
      readsDisagree(row),
      incomeGap(row),
      bigDeductions(row),
      lenders.length && row.intake?.debts?.has === 'no' ? `Says they owe nobody, but the history shows payments to ${lenders.join(', ')}` : null,
      history && history.span_days < 20 ? `The history covers only ${history.span_days} days` : null,
      ...(input.holds ?? []).filter((h) => !PROOF_ONLY_HOLDS.has(h as HoldCode)).map((h) => HOLD_LABEL[h as HoldCode] ?? null),
      ...goals.checks.map((x) => short(x, 260)),
      ...codeFlags(flags),
      g?.urgency?.urgent ? `Says it is urgent (“${short(g.urgency.urgent, 60)}”)` : null,
      g?.urgency?.caps ? 'Typed in CAPS' : null,
      ...(input.wallet ?? []).map((w) => short(bare(w), 170)),
      g?.lying_down ? `${LYING_WORDS}.` : null
   ].filter((x): x is string => Boolean(x));
   const blind = Boolean(g?.graded_by && !/^(?:gemini|claude)/i.test(g.graded_by));
   const unseen = [blind ? 'see the photo or the video' : null, bet.notChecked ? 'check for gambling' : null].filter(Boolean);
   // Too big to load, or out of tries: nothing was listened to, and the first check already says why.
   const unheard = g?.too_big || gaveUp ? 0 : (g?.unheard ?? 0);
   const missing = (input.missing ?? []).map((m) => bare(m).replace(/^Missing:\s*/i, '').replace(/\s+—\s+asked\b.*$/i, ''));
   const checklist = checklistFact(input.checklist ?? null, missing, [blind ? 'the photo and the video (our AI could not see them)' : null, bet.notChecked ? 'gambling (our AI could not check it)' : null].filter((x): x is string => Boolean(x)));
   const facts = [
      { label: 'Account', value: input.account ?? 'none yet' },
      { label: 'Read by Claude', value: g?.graded_by === CLAUDE_MODEL ? 'pictures from the video and written-down speech.' : null },
      { label: 'Checklist', value: checklist },
      { label: 'Job', value: jobFact(row) },
      { label: 'Says they earn', value: earnsFact(row.intake) },
      ...paperFacts(row).map((value, i) => ({ label: i ? 'Also' : 'Proof', value })),
      { label: 'Locked PDF', value: g?.pdf_unlock_line ? bare(g.pdf_unlock_line) : null },
      { label: '30-day history', value: input.statement ? bare(input.statement) : null },
      { label: 'Goals', value: checklist ? null : goals.fact },
      { label: 'They told us', value: (input.paperAnswers ?? []).join('; ') || null },
      { label: 'Loan is for', value: purposeFact(row.intake) },
      { label: 'Owes others', value: debtsFact(row.intake) },
      { label: 'First loan if approved', value: input.firstLoan ? `$${input.firstLoan}` : null },
      { label: 'Health', value: health },
      ...(input.home ?? []).map((value) => ({ label: 'Home', value: bare(value) })),
      { label: 'Still missing', value: checklist ? null : missing.join('; ') || null },
      { label: 'Not checked', value: unseen.length && !checklist ? `The AI could not ${unseen.join(', or ')}. Look yourself.` : null }
   ].filter((f): f is { label: string; value: string } => Boolean(f.value));
   return {
      title: `🎥 Pre-screening: ${row.name}`,
      url: input.url,
      tone: red.length ? 'bad' : checks.length || unseen.length ? 'check' : 'good',
      facts,
      checks: checks.slice(0, MAX_CHECKS),
      aiNotes: aiNotesOf(g?.goal_check && !('failed' in g.goal_check) ? flags.filter((f) => !isCheckFlag(f)) : flags),
      footer: [
         g?.overall != null ? `AI score ${g.overall}/100${blind ? ' (from their words only)' : ''}` : g?.too_big || gaveUp ? 'No AI score' : 'No AI score: watch the answers',
         unheard ? `${unheard} answer${unheard === 1 ? '' : 's'} not heard` : null,
         goals.footer,
         input.refCode ? `Affiliate link: ${input.refCode}` : null
      ]
         .filter(Boolean)
         .join(' · '),
      buttons: input.buttons
   };
};
