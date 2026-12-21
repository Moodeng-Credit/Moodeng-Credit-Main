// EVIDENCE read-then-ask follow-ups (switch evidence_signup; evidence spec 2026-12-07, phase 2 "Read-then-ask"). After a
// sign-up document is read, at most 3 tap questions per document about what the read cannot know itself:
//   F-SENDER       who a big sender is
//   F-CASHIN       where cash they put in came from
//   F-DEDUCT       whether a loan / advance deduction on a payslip is still being paid
//   F-DEDUCT-LUMP  what the biggest part of one unlabelled lump of deductions (over 20% of gross) is
// Two halves, both pure (no I/O, no clock, no browser, no Deno):
//   asksOf        the SERVER (_shared/intakeRead.ts) picks the lines from the facts it worked out in code
//                 (_shared/scanFacts.ts) and keeps them, trimmed, on the saved read (read.asks). The borrower's answer
//                 RPC (public.evidence_signup_answer) copies amount, date and sender from THAT saved read: the phone
//                 never sends a fact.
//   followupsFor  the PHONE builds the questions from read.asks and the answers so far. The words are in
//                 src/app/screen/intake/copy.ts. No AI writes or rewords any of it.
// With the switch off nothing here runs: no read carries `asks`.
//
// The server keeps a copy (supabase/functions/_shared/intakeFollowups.ts) that must stay identical apart from the
// import lines; src/test/intakeSync.test.ts checks both the text and the results.
import type { IntakeRead, Text } from '@/lib/intake/cards';

export type AskCard = 'proof' | 'gcash' | 'extra';
export const ASK_CARDS: readonly AskCard[] = ['proof', 'gcash', 'extra'];
export type AskKind = 'sender' | 'cash_in' | 'deduct' | 'lump';
/**
 * One line the read cannot explain, as kept on the saved read. id = card + kind letter + place ("proof:s0", "gcash:c1",
 * "proof:d0", "proof:lump"). php = the amount (a deduction: each payday; lump: all deductions); date YYYY-MM-DD or
 * null; text = the sender or the deduction's label as printed (at most 60 characters), or null.
 */
export type ReadAsk = { id: string; kind: AskKind; php: number; date: string | null; text: string | null };
/** employer = the employer printed on a payslip (a sender with that name is not asked about on another document). */
export type ReadAsks = { list: ReadAsk[]; employer: string | null };
export type ReadWithAsks = IntakeRead & { asks?: ReadAsks };

/** What asksOf reads: the parts of scanFacts' result (supabase/functions/_shared/scanFacts.ts) it needs. */
export type AskFacts = {
   top_in: ReadonlyArray<{ php: number; date: string | null; sender: string | null }>;
   cash_in: ReadonlyArray<{ php: number; date: string | null }>;
   payslip: null | {
      employer: string | null;
      gross_pay: number | null;
      net_pay: number | null;
      total_deductions: number | null;
      deductions: ReadonlyArray<{ label: string; amount: number; kind: string }>;
   };
};

/** At most this many questions per document. */
export const MAX_ASKS = 3;
/** Money in under this is not worth a question (a few hundred pesos from a friend). */
export const MIN_ASK_PHP = 1_000;
/** Deductions as one lump are asked about over this share of gross pay (the counted-pay rule's 20%). */
export const LUMP_SHARE = 0.2;
export const ASK_TEXT_MAX = 60;
/** "Something else": one short line of their own words. */
export const ANSWER_TEXT_MAX = 80;
/** The most a peso box takes (7 digits), as cards.ts MAX_PESO. */
export const ASK_MAX_PESO = 9_999_999;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const round2 = (n: number) => Math.round(n * 100) / 100;
const okPhp = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
/** Printed text as one short line. "*" (a masked number) becomes "•" so it can never turn into bold on the card. */
const cleanText = (s: unknown): string =>
   typeof s === 'string' ? s.replace(/\*/g, '•').replace(/\s+/g, ' ').trim().slice(0, ASK_TEXT_MAX).trim() : '';
const nameWords = (s: string) =>
   s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9 ]+/g, ' ')
      .split(' ')
      .filter((w) => w.length > 1);
/**
 * Two names are the same sender or employer: every word of the shorter is in the longer (one word counts when it has
 * 4+ letters: "ACME" = "ACME Trading Corp"). Only ever used to SKIP a question. Pure.
 */
export const sameName = (a: string | null | undefined, b: string | null | undefined): boolean => {
   const x = nameWords(a ?? '');
   const y = nameWords(b ?? '');
   if (!x.length || !y.length) return false;
   const [short, long] = x.length <= y.length ? [x, y] : [y, x];
   if (short.length === 1 && short[0].length < 4) return false;
   return short.every((w) => long.includes(w));
};

const LETTER: Record<AskKind, string> = { sender: 's', cash_in: 'c', deduct: 'd', lump: 'lump' };
const KIND_ORDER: AskKind[] = ['sender', 'cash_in', 'deduct', 'lump'];

/**
 * SERVER: the lines one read cannot explain, biggest first, at most 3 (ids in that order). Senders: the largest money
 * in from someone who is not the holder (scanFacts already moved their own money to cash_in), one per sender, dated,
 * ₱1,000 or more. Cash in: their own money put in, dated, ₱1,000 or more. A payslip: each loan / advance deduction line
 * (only when the reader listed the lines themselves: `lines`), or, with no lines, all deductions as one lump when they
 * are over 20% of gross. Null when there is nothing to ask and no employer to remember. Pure.
 */
export const asksOf = (card: AskCard, facts: AskFacts, opts: { lines: boolean }): ReadAsks | null => {
   type Pick = Omit<ReadAsk, 'id'> & { at: number };
   const picks: Pick[] = [];
   let at = 0;
   const senders: string[] = [];
   const byPhp = <T extends { php: number }>(rows: readonly T[]) => [...rows].sort((p, q) => q.php - p.php);
   for (const r of byPhp(facts.top_in ?? [])) {
      const sender = cleanText(r.sender);
      if (!sender || !okPhp(r.php) || r.php < MIN_ASK_PHP || !ISO_DAY.test(r.date ?? '')) continue;
      if (senders.some((s) => sameName(s, sender) || s.toLowerCase() === sender.toLowerCase())) continue;
      senders.push(sender);
      picks.push({ kind: 'sender', php: round2(r.php), date: r.date, text: sender, at: at++ });
   }
   for (const r of byPhp(facts.cash_in ?? [])) {
      if (!okPhp(r.php) || r.php < MIN_ASK_PHP || !ISO_DAY.test(r.date ?? '')) continue;
      picks.push({ kind: 'cash_in', php: round2(r.php), date: r.date, text: null, at: at++ });
   }
   const p = facts.payslip;
   if (p) {
      if (opts.lines) {
         for (const d of p.deductions ?? []) {
            const label = cleanText(d.label);
            if (d.kind === 'loan_advance' && label && okPhp(d.amount))
               picks.push({ kind: 'deduct', php: round2(d.amount), date: null, text: label, at: at++ });
         }
      } else {
         const total = okPhp(p.total_deductions)
            ? p.total_deductions
            : okPhp(p.gross_pay) && typeof p.net_pay === 'number'
              ? p.gross_pay - p.net_pay
              : null;
         if (okPhp(p.gross_pay) && okPhp(total) && total > LUMP_SHARE * p.gross_pay)
            picks.push({ kind: 'lump', php: round2(total), date: null, text: null, at: at++ });
      }
   }
   const kept = picks
      .sort((x, y) => y.php - x.php || KIND_ORDER.indexOf(x.kind) - KIND_ORDER.indexOf(y.kind) || x.at - y.at)
      .slice(0, MAX_ASKS);
   const n: Record<string, number> = {};
   const list: ReadAsk[] = kept.map(({ kind, php, date, text }) => {
      const i = n[kind] ?? 0;
      n[kind] = i + 1;
      return { id: `${card}:${LETTER[kind]}${kind === 'lump' ? '' : i}`, kind, php, date, text };
   });
   const employer = cleanText(p?.employer) || null;
   return list.length || employer ? { list, employer } : null;
};

// ── Keeping it under the saved read's size cap ─────────────────────────────────────────────────────────
/** public.intake_save_read refuses a read longer than this (length(p_read::text)). */
export const READ_CAP = 8000;
/**
 * The length Postgres gives the read as jsonb text: it prints a space after every ":" and ",". Counting every ":" and
 * "," (also those inside strings) can only over-count, which is the safe side. Pure.
 */
export const pgJsonLength = (v: unknown): number => {
   const s = JSON.stringify(v) ?? '';
   return s.length + (s.match(/[:,]/g)?.length ?? 0);
};
/**
 * The read with its asks, dropping the smallest asks until it fits under the cap (with room to spare); the read as it
 * was when even no asks would not fit. Trims, never fails. Pure.
 */
export const withAsks = <R extends IntakeRead>(read: R, asks: ReadAsks | null, cap = READ_CAP - 200): R & { asks?: ReadAsks } => {
   if (!asks) return read;
   for (let k = asks.list.length; k >= 0; k -= 1) {
      if (k === 0 && !asks.employer) break;
      const next = { ...read, asks: { list: asks.list.slice(0, k), employer: asks.employer } };
      if (pgJsonLength(next) <= cap) return next;
   }
   return read;
};
/** The read without asks. Pure. */
export const withoutAsks = <R extends IntakeRead>(read: R): R => {
   if (!('asks' in read)) return read;
   const copy = { ...read } as R & { asks?: unknown };
   delete copy.asks;
   return copy;
};

// ── The answers ─────────────────────────────────────────────────────────────────────────────────────────
type Opt = { id: string; label: Text };
const o = (id: string, en: string, fil: string): Opt => ({ id, label: { en, fil } });
/** The tap answers per question (the database keeps the same ids: public.evidence_signup_answer). */
export const FOLLOWUP_OPTIONS: Record<AskKind, readonly Opt[]> = {
   sender: [
      o('employer', 'My employer', 'Ang amo ko'), // FIL: native check
      o('customer', 'A customer', 'Isang customer'), // FIL: native check
      o('family', 'Family', 'Pamilya'), // FIL: native check
      o('me', 'Me. I put cash in', 'Ako. Nag-cash in ako'), // FIL: native check
      o('unsure', 'Not sure', 'Hindi sigurado') // FIL: native check
   ],
   cash_in: [
      o('pay_cash', 'My pay, given in cash', 'Sweldo ko, ibinigay nang cash'), // FIL: native check
      o('sales', 'Sales from my business', 'Benta sa negosyo ko'), // FIL: native check
      o('lent', 'Someone lent it to me', 'May nagpahiram sa akin'), // FIL: native check
      o('savings', 'Savings at home', 'Ipon sa bahay'), // FIL: native check
      o('unsure', 'Not sure', 'Hindi sigurado') // FIL: native check
   ],
   deduct: [
      o('ongoing', 'Yes, for a while', 'Oo, matagal pa'), // FIL: native check
      o('ends_soon', 'It ends soon', 'Matatapos na'), // FIL: native check
      o('finished', 'It is finished', 'Tapos na'), // FIL: native check
      o('unsure', 'Not sure', 'Hindi sigurado') // FIL: native check
   ],
   lump: [
      o('tax', 'Tax, SSS, PhilHealth', 'Tax, SSS, PhilHealth'), // FIL: native check
      o('loan', 'A loan I am paying', 'Utang na binabayaran ko'), // FIL: native check
      o('advance', 'A cash advance', 'Cash advance'), // FIL: native check
      o('unsure', 'Not sure', 'Hindi sigurado') // FIL: native check
   ]
};
/**
 * "Not sure" (every question has it; on the sender and cash-in questions it is shown last, after "Something else"). It
 * is never an explanation: it names no one (a sender answered "Not sure" is still unknown, and may be asked about again
 * on another document), never makes anything shown or checked, and the team asks about it in the call.
 */
export const NOT_SURE = 'unsure';
/** "Something else" (a small link that opens one short line), on the sender and cash-in questions only. */
export const SOMETHING_ELSE: Opt = o('other', 'Something else', 'Iba pa'); // FIL: native check
export const otherAllowed = (kind: AskKind) => kind === 'sender' || kind === 'cash_in';
/** The lump answers that open "How much goes to it each payday?". */
export const lumpNeedsAmount = (kind: AskKind, option: string) => kind === 'lump' && (option === 'loan' || option === 'advance');
/** The kind an ask id says it is ("proof:s0" → sender), or null for anything else. Pure. */
export const kindOfAskId = (id: unknown): AskKind | null => {
   const m = typeof id === 'string' ? /^(proof|gcash|extra):(?:(s|c|d)[0-2]|(lump))$/.exec(id) : null;
   if (!m) return null;
   return m[3] ? 'lump' : m[2] === 's' ? 'sender' : m[2] === 'c' ? 'cash_in' : 'deduct';
};
/**
 * Is this a complete answer (the same rules as public.evidence_signup_answer)? An option of that question; text only
 * with "Something else" (1–80 characters); an amount only for a lump loan / advance (optional, whole pesos). Pure.
 */
export const answerOk = (kind: AskKind, option: string, text?: string | null, amount?: number | null): boolean => {
   const other = option === SOMETHING_ELSE.id && otherAllowed(kind);
   if (!other && !FOLLOWUP_OPTIONS[kind].some((x) => x.id === option)) return false;
   const t = typeof text === 'string' ? text.trim() : '';
   if (other ? !t || t.length > ANSWER_TEXT_MAX : text != null) return false;
   if (amount != null) return lumpNeedsAmount(kind, option) && Number.isInteger(amount) && amount >= 1 && amount <= ASK_MAX_PESO;
   return true;
};

// ── The questions on the phone ──────────────────────────────────────────────────────────────────────────
/** One answer given on this phone: the read it was about (its first file) and, for a sender, who. */
export type FollowupAnswer = { path: string; option: string; sender?: string | null };
/** Answers so far, by ask id. */
export type FollowupsSoFar = Record<string, FollowupAnswer>;
export type Followup = ReadAsk & { card: AskCard; options: readonly Opt[]; other: boolean };

const usableRead = (r: ReadWithAsks | undefined | null): r is ReadWithAsks & { asks: ReadAsks } =>
   Boolean(r && r.status === 'read' && r.readable && r.asks && Array.isArray(r.asks.list));
/**
 * Names already known: employers printed on payslips read so far, and senders they already said are their employer;
 * and every sender already answered about (one question per distinct sender, across documents). A sender answered
 * "Not sure" is not known. Pure.
 */
export const namesKnown = (reads: Partial<Record<AskCard, ReadWithAsks | undefined>>, soFar: FollowupsSoFar) => {
   const employers: string[] = [];
   const senders: string[] = [];
   for (const c of ASK_CARDS) {
      const r = reads[c];
      if (usableRead(r) && r.asks.employer) employers.push(r.asks.employer);
   }
   for (const a of Object.values(soFar)) {
      if (!a?.sender || a.option === NOT_SURE) continue;
      senders.push(a.sender);
      if (a.option === 'employer') employers.push(a.sender);
   }
   return { employers, senders };
};
/**
 * The questions still to ask about one document, biggest first, at most 3: the read's asks, without any already
 * answered for this same read, and without a sender who is the employer already named or was already asked about on
 * another document. `reads` = every read so far (for the names). Empty when the read has no asks (switch off). Pure.
 */
export const followupsFor = (
   card: AskCard,
   read: ReadWithAsks | undefined | null,
   soFar: FollowupsSoFar = {},
   reads: Partial<Record<AskCard, ReadWithAsks | undefined>> = {}
): Followup[] => {
   if (!usableRead(read)) return [];
   const known = namesKnown({ ...reads, [card]: read }, soFar);
   const out: Followup[] = [];
   for (const ask of read.asks.list) {
      const kind = kindOfAskId(ask?.id);
      if (!kind || kind !== ask.kind || !ask.id.startsWith(`${card}:`) || !okPhp(ask.php)) continue;
      const done = soFar[ask.id];
      if (done && done.path === read.path) continue;
      if (kind === 'sender') {
         if (!ask.text || known.employers.some((e) => sameName(e, ask.text))) continue;
         const elsewhere = Object.entries(soFar).some(
            ([id, a]) =>
               !id.startsWith(`${card}:`) && a?.sender && a.option !== NOT_SURE && (sameName(a.sender, ask.text) || a.sender === ask.text)
         );
         if (elsewhere) continue;
      }
      if (kind === 'deduct' && !ask.text) continue;
      out.push({ ...ask, card, options: FOLLOWUP_OPTIONS[kind], other: otherAllowed(kind) });
      if (out.length >= MAX_ASKS) break;
   }
   return out;
};
