// Surprise video questions (George, 2026-12-16): three short questions a borrower answers on camera, taken from
// the papers they sent us, so someone who used another person's papers cannot prepare. This file only CHOOSES the
// questions (pure, no I/O); videoAnswers.ts stores them, shows them one by one and has the clips read.
//
// Rules the wording follows:
// - Neutral. It never says or hints that something is wrong, and it never tells them what we think the answer is
//   (the sender's name, the employer, the deduction lines stay on the team's side as `paper`).
// - Only facts we can trust: a paper whose numbers did not add up, or that mixes two accounts or currencies, is
//   not used at all. A wrong read must never turn into a question that makes an honest person look confused.
// - Only what an honest person still remembers: no transfer or payday from months ago.
// - Always three questions. Someone who borrowed before can be asked what the last loan went on. People with few
//   readable papers (paid in cash, for example) get some that need no paper, drawn by chance, so friends do not all
//   get the same three.
import { ownNameOnLine, saysEmployerSent } from './ownName.ts';
import { trueLines } from './payslipLines.ts';

export type Bi = { en: string; fil: string };
export type VideoQuestionKind =
   | 'slip_deductions'
   | 'slip_first_spent'
   | 'employer'
   | 'money_in'
   | 'money_out'
   | 'last_loan'
   | 'workday'
   | 'payback'
   | 'busy_day'
   | 'next_bill'
   | 'home';
export type VideoQuestion = {
   kind: VideoQuestionKind;
   /** What they see once the camera runs. */
   text: Bi;
   /** What the paper says: for the team and for the AI that compares. Never sent to the borrower's phone. */
   paper: string;
};

/** The parts of one income_documents row this file looks at. Everything is optional: old rows miss fields. */
export type PaperDoc = {
   doc_type?: string | null;
   created_at?: string | null;
   flags?: unknown;
   extracted?: {
      readable?: boolean;
      currency?: string | null;
      payslip?: {
         employer?: string | null;
         gross_pay?: number | null;
         total_deductions?: number | null;
         net_pay?: number | null;
         deduction_sections?: Array<{ label: string; amount: number }>;
         deduction_lines?: Array<{ label: string; amount: number }>;
      } | null;
      period_start?: string | null;
      period_end?: string | null;
      transactions?: Array<{ date?: string; description?: string; amount?: number }>;
      /** More than one account in one file (the two-accounts read): not used here, see usable(). */
      accounts?: unknown;
   } | null;
};
/** The parts of a pre_screenings row this file looks at (a new borrower's papers are read there). */
export type PreScreenFacts = {
   intake_reads?: Record<string, unknown> | null;
   payslip_month?: {
      slips?: Array<{ net_pay?: number | null; gross_pay?: number | null; employer?: string | null; period_end?: string | null }>;
   } | null;
} | null;
/** Every read of one photo (document_scans.facts): it has the payslip line by line, where the paper's own read often only
 * has the total. */
export type SlipScan = { facts?: unknown };
/** Their last loan that was paid out, for "what did you spend it on?". */
export type LastLoan = { loan_amount?: number | string | null; reason?: string | null; funded_at?: string | null } | null;

/** Warnings that mean "we may have read the numbers wrong" (or the paper itself is in doubt): nothing from it is asked. */
export const UNTRUSTED_FLAGS: ReadonlySet<string> = new Set([
   'running_balance',
   'balance_math',
   'payslip_math',
   'read_unreliable',
   'rows_incomplete',
   'gcash_list_gaps',
   'backup_reader_only',
   'read_slips',
   'name_mismatch',
   'name_unsure',
   'same_file_other_account'
]);
/** Not older than this: nobody remembers a transfer from three months ago, honest or not. */
export const FRESH_DAYS = 60;
/** What a pay packet went on first is forgotten sooner than that. */
export const FRESH_PAYDAY_DAYS = 45;
/** An older payslip says little about the job today. */
export const FRESH_SLIP_DAYS = 120;
export const FRESH_LOAN_DAYS = 90;
/** Smaller amounts are easily forgotten, and money that left more easily than money that came in. */
export const MIN_AMOUNT = 1500;
export const MIN_AMOUNT_OUT = 2000;
/** A deduction worth asking about: at least this share of the pay before deductions, and this many pesos. */
export const MIN_DEDUCTION_SHARE = 0.03;
export const MIN_DEDUCTION = 300;

// Money that is not a story: their own money moving, loans (ours included: PDAX), reversals.
const OWN_OR_LOAN =
   /\b(reversal|reversed|refund(ed)?|chargeback|returned|gloan|ggives|gcredit|loan|lending|lender|disbursement|cash ?advance|pdax|goalsave|gsave|savings?|interest|own account|paid amount due|cash[- ]?in|cashin|atm|withdrawal|balance|fee)\b|\bw\/d\b|wdl\b|transfer from [\d*•.# ]+ to [\d*•.# ]+/i;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const rec = (v: unknown): Record<string, unknown> | null =>
   v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

export const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_FIL = [
   'Enero',
   'Pebrero',
   'Marso',
   'Abril',
   'Mayo',
   'Hunyo',
   'Hulyo',
   'Agosto',
   'Setyembre',
   'Oktubre',
   'Nobyembre',
   'Disyembre'
];
/** "2026-12-03" → "3 December" / "Disyembre 3"; null when it is not a real date. */
export const dayOf = (ymd: unknown): Bi | null => {
   const m = typeof ymd === 'string' ? /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd) : null;
   if (!m) return null;
   const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
   const d = new Date(t);
   if (d.getUTCMonth() !== Number(m[2]) - 1) return null;
   return { en: `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`, fil: `${MONTHS_FIL[d.getUTCMonth()]} ${d.getUTCDate()}` };
};
const ageDays = (ymd: unknown, now: number): number | null => {
   const t = typeof ymd === 'string' ? Date.parse(ymd.slice(0, 10)) : NaN;
   return Number.isFinite(t) ? (now - t) / 86_400_000 : null;
};

const hasUntrustedFlag = (flags: unknown) =>
   Array.isArray(flags) && flags.some((f) => UNTRUSTED_FLAGS.has(String(rec(f)?.code ?? '')) && rec(f)?.severity !== 'info');
/** Pesos only: an amount in another currency would be asked about with the wrong sign in front of it. */
const isPeso = (currency: unknown) => currency == null || /^(php|₱|peso|pesos)$/i.test(String(currency).trim());

/** A read we can ask about. */
export const usable = (d: PaperDoc): boolean =>
   Boolean(d.extracted) &&
   d.extracted?.readable !== false &&
   !hasUntrustedFlag(d.flags) &&
   isPeso(d.extracted?.currency) &&
   !(Array.isArray(d.extracted?.accounts) && d.extracted.accounts.length > 1);

export type Row = { date: string; amount: number; text: string };
type SlipFact = {
   employer: string | null;
   gross: number | null;
   net: number | null;
   deductions: number | null;
   lines: Array<{ label: string; amount: number }>;
   end: string | null;
};

/** The three numbers of one slip belong together. A slip where they do not was read wrong, or mixes two pay periods. */
const slipAddsUp = (s: SlipFact): boolean => {
   if (s.gross != null && s.net != null && s.net > s.gross + 1) return false;
   if (s.gross == null || s.net == null || !s.deductions) return true;
   return Math.abs(s.gross - s.deductions - s.net) <= Math.max(20, s.gross * 0.01);
};

/** A "line" that is only the sum: "Total Deductions", "Deductions". */
const ONLY_A_TOTAL = /^\W*(total|all)?\W*deductions?\W*(total)?\W*$/i;
const near = (a: number | null, b: number | null) => a != null && b != null && Math.abs(a - b) <= 1;

/** The same payslip in the photo reads (same pay before deductions, same take-home), when its lines come to what was taken off. */
const linesFromScan = (s: SlipFact, scans: SlipScan[]): SlipFact['lines'] | null => {
   for (const scan of scans) {
      const p = rec(rec(scan?.facts)?.payslip);
      if (!p || !near(s.gross, num(p.gross_pay)) || !near(s.net, num(p.net_pay))) continue;
      const printed = (Array.isArray(p.deductions) ? p.deductions : []).flatMap((x) => {
         const label = str(rec(x)?.label);
         const amount = num(rec(x)?.amount);
         return label && amount && amount > 0 && !ONLY_A_TOTAL.test(label) ? [{ label, amount }] : [];
      });
      // Without a line that is no deduction ("Claim from previous month"): one of those hid every line (2026-12-24).
      const lines = trueLines(printed, (s.gross ?? 0) - (s.net ?? 0)) ?? [];
      const sum = lines.reduce((n, l) => n + l.amount, 0);
      if (lines.length && near(sum, (s.gross ?? 0) - (s.net ?? 0))) return lines;
   }
   return null;
};

/**
 * One entry per payslip, newest first. The pre-screening also keeps a "net_pay" for the whole upload, which is several
 * slips added together: it is NOT used, no paper of theirs shows that number.
 */
const slipsOf = (docs: PaperDoc[], pre: PreScreenFacts, now: number, scans: SlipScan[] = []): SlipFact[] => {
   const out: SlipFact[] = [];
   for (const d of docs.filter(usable)) {
      const p = d.extracted?.payslip;
      if (!p) continue;
      const lines = (p.deduction_lines?.length ? p.deduction_lines : (p.deduction_sections ?? [])).filter(
         (l) => num(l?.amount) && str(l?.label)
      );
      out.push({
         employer: str(p.employer),
         gross: num(p.gross_pay),
         net: num(p.net_pay),
         deductions: num(p.total_deductions),
         lines,
         end: str(d.extracted?.period_end)
      });
   }
   for (const s of pre?.payslip_month?.slips ?? []) {
      const gross = num(s.gross_pay);
      const net = num(s.net_pay);
      out.push({
         employer: str(s.employer),
         gross,
         net,
         deductions: gross != null && net != null && gross > net ? gross - net : null,
         lines: [],
         end: str(s.period_end)
      });
   }
   // Only the total was read: take the lines from the photo's read of the same payslip.
   for (const s of out) if (!s.lines.some((l) => !ONLY_A_TOTAL.test(l.label))) s.lines = linesFromScan(s, scans) ?? s.lines;
   const age = (s: SlipFact) => ageDays(s.end, now) ?? Infinity;
   return out.filter((s) => slipAddsUp(s) && age(s) <= FRESH_SLIP_DAYS).sort((a, b) => age(a) - age(b));
};

/** Money rows we can ask about, newest papers first, the same row seen on two papers counted once. */
export const rowsOf = (docs: PaperDoc[], pre: PreScreenFacts, now: number): Row[] => {
   const rows: Row[] = [];
   for (const d of docs.filter(usable))
      for (const t of d.extracted?.transactions ?? [])
         rows.push({ date: String(t.date ?? ''), amount: num(t.amount) ?? 0, text: str(t.description) ?? '' });
   for (const r of Object.values(pre?.intake_reads ?? {})) {
      const read = rec(r);
      const history = rec(read?.history);
      if (!read || !history || !isPeso(read.currency) || read.readable === false) continue;
      if (Array.isArray(read.warnings) && read.warnings.length) continue;
      for (const x of Array.isArray(history.largest_in) ? history.largest_in : []) {
         const row = rec(x);
         rows.push({ date: String(row?.date ?? ''), amount: num(row?.php) ?? 0, text: str(row?.text) ?? '' });
      }
   }
   const seen = new Set<string>();
   return rows.filter((r) => {
      const age = ageDays(r.date, now);
      if (!dayOf(r.date) || age == null || age < 0 || age > FRESH_DAYS) return false;
      if (r.amount > 0 ? r.amount < MIN_AMOUNT : -r.amount < MIN_AMOUNT_OUT) return false;
      if (OWN_OR_LOAN.test(r.text)) return false;
      const key = `${r.date}|${r.amount}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
   });
};

/** A small repeatable shuffle, so two people with the same kind of papers do not get the same three in the same order. */
export const seeded = (seed: string) => {
   let h = 2166136261;
   for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
   return () => {
      h = Math.imul(h ^ (h >>> 15), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      h ^= h >>> 16;
      return (h >>> 0) / 4294967296;
   };
};
const shuffle = <T>(list: T[], rnd: () => number): T[] => {
   const a = [...list];
   for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
   }
   return a;
};

const ONLY_TOTAL_READ = 'only the total was read, not the lines';
/** What was taken off, biggest first (the biggest is the one worth asking about), or that only the total was read. */
const takenOff = (lines: SlipFact['lines']): string => {
   const real = lines.filter((l) => !ONLY_A_TOTAL.test(l.label)).sort((a, b) => b.amount - a.amount);
   return ` (${
      real.length
         ? real
              .slice(0, 8)
              .map((l) => `${l.label} ${peso(l.amount)}`)
              .join(', ')
         : ONLY_TOTAL_READ
   })`;
};
/**
 * "What was taken off, and why?" when the paper we compare with only has the total: nothing they say about the lines can
 * be checked. Reads the saved paper line, older ones too ("₱1,600 taken off (Total Deductions ₱1,600)."). Pure.
 */
export const onlyTotalRead = (q: { kind: string; paper?: string | null }): boolean => {
   if (q.kind !== 'slip_deductions') return false;
   const inside = /taken off \((.*)\)\.?\s*$/.exec(q.paper ?? '')?.[1];
   return (
      !inside || inside === ONLY_TOTAL_READ || inside.split(/(?<=₱[\d,]+), /).every((l) => ONLY_A_TOTAL.test(l.replace(/₱[\d,]+\s*$/, '')))
   );
};

export type Fit = 'fits' | 'differs' | 'cant_tell';
/**
 * "Fits" only where the paper really shows it, decided in code, whatever the AI said. Also used on answers read before
 * this rule, when the team opens them. Not checked:
 * - what was taken off a payslip we only know the total of;
 * - "my employer sent it", about money that came in under their own name (George 2026-12-16: it was marked as fitting).
 * Pure.
 */
export const fairFit = <R extends { fit: Fit; why: string; english: string }>(
   q: { kind: string; paper?: string | null },
   read: R,
   ownNames: readonly (string | null | undefined)[]
): R => {
   if (read.fit !== 'fits') return read;
   if (onlyTotalRead(q))
      return {
         ...read,
         fit: 'cant_tell',
         why: 'Only the total taken off the payslip was read, so what they say it is for was not checked.'
      };
   if (q.kind === 'money_in' && saysEmployerSent(read.english) && ownNameOnLine(/“(.*)”/.exec(q.paper ?? '')?.[1] ?? '', ownNames))
      return { ...read, fit: 'cant_tell', why: 'The history shows their own name on this money, so it does not show that an employer sent it.' };
   return read;
};

const slipQuestions = (slips: SlipFact[], now: number): VideoQuestion[] => {
   const out: VideoQuestion[] = [];
   const cut = slips.find(
      (s) =>
         s.gross &&
         s.net &&
         s.deductions &&
         s.deductions >= MIN_DEDUCTION &&
         s.deductions >= s.gross * MIN_DEDUCTION_SHARE &&
         s.gross > s.net
   );
   if (cut?.gross && cut.net && cut.deductions)
      out.push({
         kind: 'slip_deductions',
         text: {
            en: `One of your payslips says ${peso(cut.gross)} before deductions and ${peso(cut.net)} take-home. What was taken off, and why?`,
            // FIL: native check
            fil: `Sabi sa isang payslip mo,${peso(cut.gross)} bago ang kaltas at ${peso(cut.net)} ang naiuwi mo. Ano ang mga kinaltas, at bakit?`
         },
         paper: `Payslip: ${peso(cut.gross)} before deductions, ${peso(cut.net)} take-home, ${peso(cut.deductions)} taken off${takenOff(cut.lines)}.`
      });
   const spent = slips.find((s) => s.net && s.net >= MIN_AMOUNT && (ageDays(s.end, now) ?? Infinity) <= FRESH_PAYDAY_DAYS);
   if (spent?.net) {
      const end = dayOf(spent.end);
      out.push({
         kind: 'slip_first_spent',
         text: {
            en: `One of your payslips says ${peso(spent.net)} take-home. What did you pay first with that money?`,
            // FIL: native check
            fil: `Sabi sa isang payslip mo, ${peso(spent.net)} ang naiuwi mo. Ano ang una mong binayaran gamit iyon?`
         },
         paper: `Payslip: ${peso(spent.net)} take-home${end ? `, pay period up to ${end.en}` : ''}. Compare with what left the account after payday.`
      });
   }
   const boss = slips.find((s) => s.employer);
   if (boss?.employer)
      out.push({
         kind: 'employer',
         text: {
            en: 'Which company is on your payslip, and what do you do there on a normal day?',
            // FIL: native check
            fil: 'Anong kumpanya ang nasa payslip mo, at ano ang ginagawa mo doon sa karaniwang araw?'
         },
         paper: `Payslip: employer ${boss.employer}.`
      });
   return out;
};

const moneyQuestions = (rows: Row[], rnd: () => number): { in: VideoQuestion | null; out: VideoQuestion | null } => {
   // One of the three biggest, not always the biggest: the biggest is the one they would prepare for.
   const pick = (list: Row[]) => {
      const top = [...list].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).slice(0, 3);
      return top.length ? top[Math.floor(rnd() * top.length)] : null;
   };
   const i = pick(rows.filter((r) => r.amount > 0));
   const o = pick(rows.filter((r) => r.amount < 0));
   const at = (r: Row) => dayOf(r.date) as Bi;
   return {
      in: i
         ? {
              kind: 'money_in',
              text: {
                 en: `On ${at(i).en}, ${peso(i.amount)} came into your account. Who sent it, and what was it for?`,
                 // FIL: native check
                 fil: `Noong ${at(i).fil}, may pumasok na ${peso(i.amount)} sa account mo. Sino ang nagpadala, at para saan ito?`
              },
              paper: `History: ${at(i).en}, +${peso(i.amount)}, “${i.text.slice(0, 160)}”.`
           }
         : null,
      out: o
         ? {
              kind: 'money_out',
              text: {
                 // Never "left your account": people read "left" as what remained and told us about their salary (2026-12-29).
                 en: `On ${at(o).en}, ${peso(-o.amount)} was sent out of your account. Where did it go?`,
                 // FIL: native check
                 fil: `Noong ${at(o).fil}, may lumabas na ${peso(-o.amount)} sa account mo. Saan ito napunta?`
              },
              paper: `History: ${at(o).en}, −${peso(-o.amount)}, “${o.text.slice(0, 160)}”.`
           }
         : null
   };
};

/** What the last loan went on: their own request says what it was for. */
const loanQuestion = (loan: LastLoan, now: number): VideoQuestion | null => {
   const amount = Number(loan?.loan_amount);
   const reason = str(loan?.reason);
   const paid = Date.parse(loan?.funded_at ?? '');
   if (!reason || !(amount > 0) || !Number.isFinite(paid) || paid > now || now - paid > FRESH_LOAN_DAYS * 86_400_000) return null;
   // The day as they saw it, in the Philippines.
   const day = dayOf(new Date(paid + 8 * 3_600_000).toISOString());
   if (!day) return null;
   const usd = `$${Number.isInteger(amount) ? amount : amount.toFixed(2)}`;
   return {
      kind: 'last_loan',
      text: {
         en: `You got a ${usd} loan on ${day.en}. What did you spend it on?`,
         // FIL: native check
         fil: `Nakakuha ka ng ${usd} na loan noong ${day.fil}. Saan mo ito ginastos?`
      },
      paper: `Their request for that loan said: “${reason.replace(/\s+/g, ' ').slice(0, 200)}”.`
   };
};

/** The ones that need no paper. */
const PLAIN: VideoQuestion[] = [
   {
      kind: 'workday',
      text: {
         en: 'Tell us about your last working day. What time did you start, and what did you do?',
         // FIL: native check
         fil: 'Ikuwento ang huling araw mo sa trabaho. Anong oras ka nagsimula, at ano ang mga ginawa mo?'
      },
      paper: 'No paper for this one. Compare with the job they told us.'
   },
   {
      kind: 'payback',
      text: {
         en: 'Which money will you use to pay your loan back, and what day does it arrive?',
         // FIL: native check
         fil: 'Anong pera ang gagamitin mo pambayad sa loan mo, at anong araw ito dumarating?'
      },
      paper: 'No paper for this one. Compare with their payday and their usual money in.'
   },
   {
      kind: 'busy_day',
      text: {
         en: 'What was your best day at work this month? What happened, and how much did you earn?',
         // FIL: native check
         fil: 'Ano ang pinakamagandang araw mo sa trabaho ngayong buwan? Ano ang nangyari, at magkano ang kinita mo?'
      },
      paper: 'No paper for this one. Compare with the job and pay they told us.'
   },
   {
      kind: 'next_bill',
      text: {
         en: 'Which bill do you pay next? How much is it, and what day is it due?',
         // FIL: native check
         fil: 'Anong bill ang susunod mong babayaran? Magkano ito, at anong araw ang due date?'
      },
      paper: 'No paper for this one. Compare with the bills they told us.'
   },
   {
      kind: 'home',
      text: {
         en: 'Who lives with you, and who else at home earns money?',
         // FIL: native check
         fil: 'Sino ang mga kasama mo sa bahay, at sino pa sa inyo ang kumikita?'
      },
      paper: 'No paper for this one. Compare with who they told us they live with.'
   }
];
const ABOUT_WORK: ReadonlySet<VideoQuestionKind> = new Set<VideoQuestionKind>(['workday', 'busy_day', 'employer']);

export const QUESTIONS = 3;

/**
 * The three questions for one person, easiest to talk about last. `seed` (the set's id) makes the choice repeatable
 * in tests; a person gets one set, saved, so a reload never draws new questions.
 */
export const pickVideoQuestions = (input: {
   docs: PaperDoc[];
   pre?: PreScreenFacts;
   loan?: LastLoan;
   scans?: SlipScan[];
   seed: string;
   now: number;
}): VideoQuestion[] => {
   const rnd = seeded(input.seed);
   const pre = input.pre ?? null;
   const money = moneyQuestions(rowsOf(input.docs, pre, input.now), rnd);
   const slip = shuffle(slipQuestions(slipsOf(input.docs, pre, input.now, input.scans), input.now), rnd);
   // One about money in, one about the payslip, then whatever else we hold; at most two about the payslip.
   const onFile = [money.in, slip[0], money.out, loanQuestion(input.loan ?? null, input.now), slip[1]]
      .filter((q): q is VideoQuestion => Boolean(q))
      .slice(0, QUESTIONS);
   // Then the ones that need no paper: how the loan gets paid back first, the rest drawn by chance. Never two about work.
   const picked = shuffle(onFile, rnd);
   for (const q of [
      ...PLAIN.filter((p) => p.kind === 'payback'),
      ...shuffle(
         PLAIN.filter((p) => p.kind !== 'payback'),
         rnd
      )
   ]) {
      if (picked.length >= QUESTIONS) break;
      if (ABOUT_WORK.has(q.kind) && picked.some((p) => ABOUT_WORK.has(p.kind))) continue;
      picked.push(q);
   }
   return picked;
};

/** How many of the questions have something on file to compare the answer with (0 = only the plain ones). */
export const paperCount = (list: Array<{ kind: string }>) => list.filter((q) => !PLAIN.some((p) => p.kind === q.kind)).length;
