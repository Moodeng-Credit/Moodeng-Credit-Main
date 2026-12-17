// What is still missing from a borrower's papers, worked out from everything they sent (George, 2026-12-18).
//   A borrower sent one GCash history. It showed money coming in from a second GCash of theirs, nobody asked for that
//   one, and the AI said "lend". The second account, sent by chance later, had a betting line. Their first Deel screen
//   was half a month; "send the other half" only existed for payslips.
//
//   other_account   a wallet history shows transfers with another number on their Moodeng account, and no history of that
//                   number is on file. Load bought for that number is not a transfer (walletParty reads transfers only).
//   rest_of_pay     earnings screens (Deel, Upwork, Grab) that together show less than a month.
//
// Only the paper closes one of these: a typed answer goes to the team and stops the question, never the hold. The hold
// means no automatic approval and no "lend" line. It is per borrower: the sign can be in an earlier send.
// Switch telegram_bot_settings.more_paper_asks: on (default) | off. Pure: no I/O, no clock.
import { walletParty } from './businessWallet.ts';
import type { AiDirection, BorrowerAnswer, BorrowerQuestion, Extracted } from './incomeDocs.ts';

export const MORE_ASKS_SWITCH = 'more_paper_asks';
export const moreAsksOn = (value: string | null | undefined): boolean => String(value ?? '').trim().toLowerCase() !== 'off';

export const OTHER_ACCOUNT_FLAG = 'other_account_not_sent';
export const REST_OF_PAY_FLAG = 'earnings_part_month';
const HOLD_FLAGS = new Set<string>([OTHER_ACCOUNT_FLAG, REST_OF_PAY_FLAG]);
/** Question ids: shown on the loan form and the home card (the form hides only p0, p3 and p4). */
export const REST_OF_PAY_ID = 'p6';
export const OTHER_ACCOUNT_ID = 'p7';

/** Small change between two wallets says nothing; from here the other account is part of their money. */
export const OTHER_ACCOUNT_MIN = 500;
/** Earnings screens covering fewer days than this are not a month of pay. */
export const MONTH_DAYS = 26;

/** One account they sent. `asked`: that send already carried our ask for the other wallet. */
type Doc = Pick<Extracted, 'doc_type' | 'period_start' | 'period_end' | 'transactions'> & { asked?: boolean };
const WALLETS = new Set<Extracted['doc_type']>(['gcash_history', 'maya_history']);
const EARNINGS = new Set<Extracted['doc_type']>(['freelance_earnings', 'gig_earnings', 'seller_payout']);
export const isEarnings = (t: Extracted['doc_type']): boolean => EARNINGS.has(t);

const lastTen = (phone: string | null | undefined): string | null => {
   const d = String(phone ?? '').replace(/\D/g, '');
   return d.length >= 10 ? d.slice(-10) : null;
};
const dayNo = (iso: string | null | undefined): number | null => {
   const at = /^\d{4}-\d{2}-\d{2}/.test(String(iso ?? '')) ? Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`) : NaN;
   return Number.isFinite(at) ? Math.round(at / 86_400_000) : null;
};

export type MissingPaper =
   | { key: 'other_account'; last4: string; moneyIn: number; moneyOut: number }
   | { key: 'rest_of_pay'; from: string; to: string; days: number };

/**
 * Their own other wallet, seen in a transfer and never sent. The one with the most money moved. `docs` newest first.
 * `numberOf` is incomeDocs.ts statementNumber: which number a history belongs to. A wallet history sent after our ask
 * that prints no number (screenshots often don't) is taken as that wallet: nobody is asked for ever. Pure.
 */
export const otherAccountMissing = (
   docs: readonly Doc[],
   phones: readonly (string | null | undefined)[],
   numberOf: (tx: Array<{ description: string }>) => string | null
): Extract<MissingPaper, { key: 'other_account' }> | null => {
   const theirs = new Set(phones.map(lastTen).filter((n): n is string => n !== null));
   if (!theirs.size) return null;
   const histories = docs.filter((d) => WALLETS.has(d.doc_type) && Array.isArray(d.transactions));
   const sent = new Set(histories.map((d) => lastTen(numberOf(d.transactions))).filter(Boolean));
   const askedAt = histories.findIndex((d) => d.asked);
   if (askedAt > 0 && histories.slice(0, askedAt).some((d) => d.transactions.length && !numberOf(d.transactions))) return null;
   const moved = new Map<string, { in: number; out: number }>();
   for (const d of histories) {
      const own = lastTen(numberOf(d.transactions));
      // Which side is theirs is not clear: their one known number may simply be this history's own.
      if (!own) continue;
      for (const t of d.transactions) {
         const other = walletParty(t);
         if (!other || other === own || !theirs.has(other) || sent.has(other) || !Number.isFinite(t.amount)) continue;
         const row = moved.get(other) ?? { in: 0, out: 0 };
         if (t.amount > 0) row.in += t.amount;
         else row.out -= t.amount;
         moved.set(other, row);
      }
   }
   const [top] = [...moved.entries()].filter(([, m]) => m.in + m.out >= OTHER_ACCOUNT_MIN).sort((a, b) => b[1].in + b[1].out - (a[1].in + a[1].out));
   return top ? { key: 'other_account', last4: top[0].slice(-4), moneyIn: Math.round(top[1].in), moneyOut: Math.round(top[1].out) } : null;
};

/** The days covered by these periods, each day once. */
const daysCovered = (periods: Array<[number, number]>): number => {
   let days = 0;
   let until = -Infinity;
   for (const [a, b] of [...periods].sort((x, y) => x[0] - y[0])) {
      days += Math.max(0, b - Math.max(a, until + 1) + 1);
      until = Math.max(until, b);
   }
   return days;
};

/** This send is an earnings screen, and with the earlier ones it still shows less than a month. Pure. */
export const restOfPayMissing = (doc: Doc, others: readonly Doc[]): Extract<MissingPaper, { key: 'rest_of_pay' }> | null => {
   if (!EARNINGS.has(doc.doc_type) || !doc.transactions?.length) return null;
   const period = (d: Doc): [number, number] | null => {
      const a = dayNo(d.period_start);
      const b = dayNo(d.period_end);
      return a !== null && b !== null && b >= a ? [a, b] : null;
   };
   const own = period(doc);
   // No dates printed: we can't say what is missing.
   if (!own) return null;
   const days = daysCovered([own, ...others.filter((d) => EARNINGS.has(d.doc_type)).map(period).filter((p): p is [number, number] => p !== null)]);
   return days >= MONTH_DAYS ? null : { key: 'rest_of_pay', from: doc.period_start!.slice(0, 10), to: doc.period_end!.slice(0, 10), days };
};

const shortDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const peso = (n: number) => `₱${n.toLocaleString('en-US')}`;

/** What the team reads under "Still missing". Pure. */
export const missingPaperName = (m: MissingPaper): string =>
   m.key === 'other_account' ? `the history of their other wallet (…${m.last4})` : 'the rest of the month’s pay';

/** The team's flag. `said` = what they typed when we asked before. Pure. */
export const missingPaperFlag = (m: MissingPaper, said: string | null = null) => {
   const words = said ? ` They said: “${said.slice(0, 160)}”` : '';
   return m.key === 'other_account'
      ? {
           code: OTHER_ACCOUNT_FLAG,
           severity: 'info' as const,
           detail: `They have another wallet (…${m.last4}) we have not seen: ${[m.moneyIn ? `${peso(m.moneyIn)} came in from it` : null, m.moneyOut ? `${peso(m.moneyOut)} went to it` : null].filter(Boolean).join(', ')}. Get its history before deciding.${words}`
        }
      : {
           code: REST_OF_PAY_FLAG,
           severity: 'info' as const,
           detail: `This shows ${m.days} days of pay (${shortDay(m.from)} to ${shortDay(m.to)}), not a month. The rest is still to come.${words}`
        };
};

/**
 * The question for the borrower. One ask for earnings: the loan form's row needs about two months of payments, so this
 * says the same and nobody is asked twice. Pure.
 */
export const missingPaperQuestion = (m: MissingPaper, country: 'Philippines' | 'Indonesia'): BorrowerQuestion => {
   const id = country === 'Indonesia';
   if (m.key === 'other_account')
      return {
         id: OTHER_ACCOUNT_ID,
         team: `Their history shows transfers with their other wallet (…${m.last4}). Asked for that wallet's last 30 days.`,
         en: `We also see your other account (number ending ${m.last4}). Please send its last 30 days too.`,
         local: id
            ? `Kami juga melihat akunmu yang lain (nomor berakhiran ${m.last4}). Tolong kirim riwayat 30 hari terakhirnya juga.` // ID: native check
            : `Nakita rin namin ang isa mo pang account (number na nagtatapos sa ${m.last4}). Paki-send din ang huling 30 days nito.`, // FIL: native check
         kind: 'file'
      };
   const dates = m.from === m.to ? shortDay(m.from) : `${shortDay(m.from)} to ${shortDay(m.to)}`;
   const datesFil = m.from === m.to ? shortDay(m.from) : `${shortDay(m.from)} hanggang ${shortDay(m.to)}`;
   const datesId = m.from === m.to ? shortDay(m.from) : `${shortDay(m.from)} sampai ${shortDay(m.to)}`;
   return {
      id: REST_OF_PAY_ID,
      team: `The earnings screen shows ${dates} only. Asked for the other payments, two months back.`,
      en: `This shows your pay for ${dates} only. Please send your other payments too, from the last 2 months.`,
      local: id
         ? `Ini hanya menunjukkan penghasilanmu ${datesId}. Tolong kirim pembayaran lainnya juga, dari 2 bulan terakhir.` // ID: native check
         : `${datesFil} lang na sahod ang nakikita dito. Paki-send din ang iba mong payments sa huling 2 months.`, // FIL: native check
      kind: 'file'
   };
};
const ID_OF: Record<MissingPaper['key'], string> = { other_account: OTHER_ACCOUNT_ID, rest_of_pay: REST_OF_PAY_ID };

/** What they typed the last time we asked for this paper (newest send first), or null. Pure. */
export const saidBefore = (key: MissingPaper['key'], earlier: ReadonlyArray<{ answers?: unknown }>): string | null => {
   for (const row of earlier) {
      const said = (Array.isArray(row.answers) ? (row.answers as BorrowerAnswer[]) : []).find((a) => a?.id === ID_OF[key])?.a;
      if (typeof said === 'string' && said.trim()) return said.trim();
   }
   return null;
};

/** Our own ask for more earnings covers the AI's "can you send a longer statement?": one ask, not two. Pure. */
export const asksForMorePay = (q: Pick<BorrowerQuestion, 'kind'>): boolean => q.kind === 'file';

/**
 * A paper we waited for came in: the earlier sends stop saying it is missing and stop asking for it (an ask they already
 * answered stays, with the answer). Their AI note stays, with that added. Null = nothing to change. Pure.
 */
export const settled = <F extends { code: string; severity: string; detail: string }>(
   row: { flags: F[] | null | undefined; ai_note: string | null | undefined; questions?: unknown; answers?: unknown },
   came: readonly MissingPaper['key'][]
): { flags: F[]; ai_note: string | null; questions?: BorrowerQuestion[] | null } | null => {
   const codes = new Set<string>(came.map((k) => (k === 'other_account' ? OTHER_ACCOUNT_FLAG : REST_OF_PAY_FLAG)));
   const flags = row.flags ?? [];
   const gone = flags.filter((f) => codes.has(f.code));
   if (!gone.length) return null;
   const note = row.ai_note?.trim() || null;
   const answered = new Set((Array.isArray(row.answers) ? (row.answers as BorrowerAnswer[]) : []).map((a) => a?.id));
   const ids = new Set(came.map((k) => ID_OF[k]).filter((x) => !answered.has(x)));
   const asked = Array.isArray(row.questions) ? (row.questions as BorrowerQuestion[]) : null;
   const left = asked?.filter((q) => !ids.has(q.id));
   return {
      ...(asked && left!.length < asked.length ? { questions: left!.length ? left! : null } : {}),
      flags: flags.filter((f) => !codes.has(f.code)),
      ai_note: note && note.includes('Wait for ') ? note.replace(/Wait for .*? first\. What they sent so far looks fine: /, 'The missing paper came in a later send, read that one too. ') : note
   };
};

/** Is something still missing on this saved send? Pure. */
export const heldForPaper = (flags: ReadonlyArray<{ code: string }> | null | undefined): boolean => (flags ?? []).some((f) => HOLD_FLAGS.has(f.code));

/**
 * The AI only read what was sent: while a paper is missing its "lend" is not shown as one. MAYBE, and the note says what
 * to wait for. The reads' own votes stay as they were. A "decline" is never softened. Pure.
 */
export const holdLend = (ai: AiDirection | null, waitingFor: readonly string[]): AiDirection | null =>
   !ai || !waitingFor.length || (ai.direction !== 'LEND' && ai.direction !== 'LEAN LEND')
      ? ai
      : { ...ai, direction: 'MAYBE', note: `Wait for ${waitingFor.join(' and ')} first. What they sent so far looks fine: ${ai.note}` };
