// What is still missing from a borrower's papers, worked out from everything they sent (George, 2026-12-18).
//   A borrower sent one GCash history. It showed money coming in from a second GCash of theirs, nobody asked for that
//   one, and the AI said "lend". The second account, sent by chance later, had a betting line. Their first Deel screen
//   was half a month; "send the other half" only existed for payslips.
//
//   other_account   a wallet history shows transfers with another number on their Moodeng account, and no history of that
//                   number is on file. Load bought for that number is not a transfer (walletParty reads transfers only).
//   spending_account   most of the money leaves a bank account in transfers that name nobody (noNameTransfers.ts), and no
//                   history of another account over those days is on file. What they spend is in the account it went to.
//   rest_of_pay     earnings screens (Deel, Upwork, Grab) that together show less than a month.
//
// Only the paper closes one of these: a typed answer goes to the team and stops the question, never the hold. The hold
// means no automatic approval and no "lend" line. It is per borrower: the sign can be in an earlier send.
// Switch telegram_bot_settings.more_paper_asks: on (default) | off. Pure: no I/O, no clock.
import { walletParty } from './businessWallet.ts';
import { type NoNameOut, noNameOut } from './noNameTransfers.ts';
import type { AiDirection, BorrowerAnswer, BorrowerQuestion, Extracted } from './incomeDocs.ts';

export const MORE_ASKS_SWITCH = 'more_paper_asks';
export const moreAsksOn = (value: string | null | undefined): boolean => String(value ?? '').trim().toLowerCase() !== 'off';

export const OTHER_ACCOUNT_FLAG = 'other_account_not_sent';
export const REST_OF_PAY_FLAG = 'earnings_part_month';
export const SPENDING_ACCOUNT_FLAG = 'spending_account_not_sent';
const HOLD_FLAGS = new Set<string>([OTHER_ACCOUNT_FLAG, REST_OF_PAY_FLAG, SPENDING_ACCOUNT_FLAG]);
/** Question ids: shown on the loan form and the home card (the form hides only p0, p3 and p4). */
export const REST_OF_PAY_ID = 'p6';
export const OTHER_ACCOUNT_ID = 'p7';
export const SPENDING_ACCOUNT_ID = 'p9';

/** Small change between two wallets says nothing; from here the other account is part of their money. */
export const OTHER_ACCOUNT_MIN = 500;
/** How many days of the other account we ask for, today included. */
export const ASK_DAYS = 30;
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
   // unsure: after our ask they sent a wallet history that prints no number. A person looks; they are not asked again.
   | { key: 'other_account'; last4: string; moneyIn: number; moneyOut: number; unsure: boolean }
   | { key: 'rest_of_pay'; from: string; to: string; days: number }
   // unsure: after our ask they sent a bank history that may be the other account or the same one again.
   | ({ key: 'spending_account'; unsure: boolean } & NoNameOut);

/**
 * Their own other wallet, seen in a transfer and never sent. The one with the most money moved. `docs` newest first.
 * `numberOf` is incomeDocs.ts statementNumber: which number a history belongs to. A wallet history sent after our ask
 * that prints no number (screenshots often don't) may be that wallet: `unsure`, for a person. Pure.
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
   const unsure = askedAt > 0 && histories.slice(0, askedAt).some((d) => d.transactions.length > 0 && !numberOf(d.transactions));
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
   return top ? { key: 'other_account', last4: top[0].slice(-4), moneyIn: Math.round(top[1].in), moneyOut: Math.round(top[1].out), unsure } : null;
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

/** The days a history shows: its printed period, else its rows. */
const daysOf = (d: Pick<Doc, 'period_start' | 'period_end' | 'transactions'>): [number, number] | null => {
   const rows = d.transactions.map((t) => dayNo(t.date)).filter((n): n is number => n !== null);
   const a = dayNo(d.period_start) ?? (rows.length ? Math.min(...rows) : null);
   const b = dayNo(d.period_end) ?? (rows.length ? Math.max(...rows) : null);
   return a !== null && b !== null && b >= a ? [a, b] : null;
};

/** One history for spendingAccountMissing. `asked`: that send carried our ask. `settled`: the team approved it as it is. */
export type SpendingDoc = Extracted & { asked?: boolean; settled?: boolean };
/**
 * Most of the money leaves a bank account without a name, and no other account shows those days. `docs` newest first.
 * `two` and `numbered` are docAccounts.ts surelyTwoAccounts and printsNumber. The other account counts from half of the same
 * days on; which transfer went where is not checked, a person sees both. Pure.
 */
export const spendingAccountMissing = (
   docs: readonly SpendingDoc[],
   two: (a: Extracted, b: Extracted) => boolean,
   numbered: (d: Extracted) => boolean
): Extract<MissingPaper, { key: 'spending_account' }> | null => {
   for (const [i, d] of docs.entries()) {
      const found = d.settled ? null : noNameOut(d);
      if (!found) continue;
      const own = daysOf(d);
      const seen = docs
         .filter((o) => o !== d && o.transactions.length > 0 && two(d, o))
         .map(daysOf)
         .filter((p): p is [number, number] => p !== null)
         .map(([a, b]): [number, number] => (own ? [Math.max(a, own[0]), Math.min(b, own[1])] : [a, b]))
         .filter(([a, b]) => b >= a);
      // Half of the same days, or half of the last ASK_DAYS of them: those are the days we ask for, and with two months of
      // bank history they are less than half of it. Whoever sends exactly what we asked is not asked again.
      const last: [number, number] | null = own && [Math.max(own[0], own[1] - ASK_DAYS + 1), own[1]];
      const half = (span: [number, number]) =>
         daysCovered(seen.map(([a, b]): [number, number] => [Math.max(a, span[0]), Math.min(b, span[1])]).filter(([a, b]) => b >= a)) >= (span[1] - span[0] + 1) / 2;
      if (own && last ? half(own) || half(last) : seen.length) continue;
      const askedAt = docs.findIndex((o) => o.asked);
      const unsure = askedAt > 0 && docs.slice(0, askedAt).some((o, n) => n !== i && o.doc_type === 'bank_statement' && o.transactions.length > 0 && !numbered(o));
      return { key: 'spending_account', ...found, unsure };
   }
   return null;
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

/**
 * The days we ask for, with exact dates (George, 2026-12-31: never "the last 30 days"). `today` = the day of the ask in
 * Manila (yyyy-mm-dd). "December 2 to December 31, 2026", over New Year with both years. Pure.
 */
export const askedDays = (today: string): { en: string; fil: string; id: string } => {
   const to = new Date(`${today.slice(0, 10)}T00:00:00Z`);
   const from = new Date(to.getTime() - (ASK_DAYS - 1) * 86_400_000);
   const say = (d: Date, locale: string, year: boolean) =>
      d.toLocaleDateString(locale, { day: 'numeric', month: 'long', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' });
   const both = from.getUTCFullYear() !== to.getUTCFullYear();
   const span = (locale: string, word: string) => `${say(from, locale, both)} ${word} ${say(to, locale, true)}`;
   return { en: span('en-US', 'to'), fil: span('en-US', 'hanggang'), id: span('id-ID', 'sampai') };
};

/** What the team reads under "Still missing". Pure. */
export const missingPaperName = (m: MissingPaper): string =>
   m.key === 'rest_of_pay' ? 'the rest of the month’s pay' : m.key === 'spending_account' ? (m.unsure ? 'a person’s look at the bank history they sent (is it the account their money goes to?)' : 'the history of the account their money goes to') : m.unsure ? `a person’s look at the wallet they sent (is it …${m.last4}?)` : `the history of their other wallet (…${m.last4})`;

/** The team's flag. `said` = what they typed when we asked before. Pure. */
export const missingPaperFlag = (m: MissingPaper, said: string | null = null) => {
   const words = said ? ` They said: “${said.slice(0, 160)}”` : '';
   if (m.key === 'spending_account')
      return {
         code: SPENDING_ACCOUNT_FLAG,
         severity: 'info' as const,
         detail: `We can’t see where their money goes: ${m.n} transfers out with no name on them, ${peso(m.php)} of the ${peso(m.out)} that left. ${m.unsure ? 'They sent a bank history after we asked, but it prints no number: check that it is another account.' : 'Get the history of the account it went to before deciding.'}${words}`
      };
   return m.key === 'other_account'
      ? {
           code: OTHER_ACCOUNT_FLAG,
           severity: 'info' as const,
           detail: `They have another wallet (…${m.last4}) we have not seen: ${[m.moneyIn ? `${peso(m.moneyIn)} came in from it` : null, m.moneyOut ? `${peso(m.moneyOut)} went to it` : null].filter(Boolean).join(', ')}. ${m.unsure ? 'They sent a wallet history after we asked, but it prints no number: check that it is this one.' : 'Get its history before deciding.'}${words}`
        }
      : {
           code: REST_OF_PAY_FLAG,
           severity: 'info' as const,
           detail: `This shows ${m.days} days of pay (${shortDay(m.from)} to ${shortDay(m.to)}), not a month. The rest is still to come.${words}`
        };
};

/**
 * The question for the borrower. One ask for earnings: the loan form's row needs about two months of payments, so this
 * says the same and nobody is asked twice. `today` = the day of the ask in Manila, for the exact dates. Pure.
 */
export const missingPaperQuestion = (m: MissingPaper, country: 'Philippines' | 'Indonesia', today: string): BorrowerQuestion => {
   const id = country === 'Indonesia';
   const days = askedDays(today);
   if (m.key === 'other_account')
      return {
         id: OTHER_ACCOUNT_ID,
         team: `Their history shows transfers with their other wallet (…${m.last4}). Asked for that wallet from ${days.en}.`,
         en: `We also see your other account (number ending ${m.last4}). Please send its history too, from ${days.en}.`,
         local: id
            ? `Kami juga melihat akunmu yang lain (nomor berakhiran ${m.last4}). Tolong kirim riwayatnya juga, dari ${days.id}.` // ID: native check
            : `Nakita rin namin ang isa mo pang account (number na nagtatapos sa ${m.last4}). Paki-send din ang history nito, mula ${days.fil}.`, // FIL: native check
         kind: 'file'
      };
   if (m.key === 'spending_account')
      return {
         id: SPENDING_ACCOUNT_ID,
         team: `${m.n} transfers out name nobody (${peso(m.php)}). Asked for the account the money goes to, from ${days.en}.`,
         en: `Your bank history shows ${m.n} transfers out, ${peso(m.php)} in all, but not where the money went. Please send the history of the account you send it to (GCash, Maya or another bank), from ${days.en}.`,
         // Pesos only, so no Indonesian. FIL: native check
         local: `May ${m.n} transfer palabas sa bank history mo, ${peso(m.php)} lahat, pero hindi nakasulat kung saan napunta ang pera. Paki-send ang history ng account na pinapadalhan mo (GCash, Maya o ibang bank), mula ${days.fil}.`,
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
const ID_OF: Record<MissingPaper['key'], string> = { other_account: OTHER_ACCOUNT_ID, rest_of_pay: REST_OF_PAY_ID, spending_account: SPENDING_ACCOUNT_ID };
const ID_OF_FLAG: Record<string, string> = { [OTHER_ACCOUNT_FLAG]: OTHER_ACCOUNT_ID, [REST_OF_PAY_FLAG]: REST_OF_PAY_ID, [SPENDING_ACCOUNT_FLAG]: SPENDING_ACCOUNT_ID };
/** Sent after our ask, and only a person can say if it is the right one: they are not asked again. Pure. */
export const waitsForPerson = (m: MissingPaper): boolean => m.key !== 'rest_of_pay' && m.unsure;

/** What they typed the last time we asked for this paper (newest send first), or null. Pure. */
export const saidBefore = (key: MissingPaper['key'], earlier: ReadonlyArray<{ answers?: unknown }>): string | null => {
   for (const row of earlier) {
      const said = (Array.isArray(row.answers) ? (row.answers as BorrowerAnswer[]) : []).find((a) => a?.id === ID_OF[key])?.a;
      if (typeof said === 'string' && said.trim()) return said.trim();
   }
   return null;
};

const MORE_PAY = /\b(earnings?|payments?|payouts?|statements?|history|months?|invoices?|deel|upwork|grab|shopee|lazada)\b/i;
/** Our own ask for more earnings covers the AI's "can you send a longer Deel statement?": one ask, not two. Pure. */
export const asksForMorePay = (q: Pick<BorrowerQuestion, 'kind' | 'team' | 'en'>): boolean => q.kind === 'file' && MORE_PAY.test(`${q.team} ${q.en}`);

const WAIT = /Wait for .*? first\. What they sent so far looks fine: /;
/** A saved opinion ("LEND (lend, lend, lend): …") with the same rule as holdLend. Pure. */
export const holdNote = (note: string | null | undefined, waitingFor: readonly string[]): string | null => {
   const text = note?.trim() || null;
   const m = text && waitingFor.length ? /^(?:LEAN )?LEND( \([^)]*\))?: ([\s\S]*)$/.exec(text) : null;
   return m ? `MAYBE${m[1] ?? ''}: Wait for ${waitingFor.join(' and ')} first. What they sent so far looks fine: ${m[2]}` : text;
};

/**
 * What an undecided send must say now that we know what is missing: a new hold is written on it, one whose paper came in
 * is taken off together with its open ask (an answered ask stays). Null = it already says the right thing. Pure.
 */
export const restate = (
   row: { flags?: unknown; ai_note?: string | null; questions?: unknown; answers?: unknown },
   missing: readonly MissingPaper[]
): { flags: Array<{ code: string; severity: string; detail: string }>; ai_note: string | null; questions: BorrowerQuestion[] | null } | null => {
   const flags = (Array.isArray(row.flags) ? row.flags : []) as Array<{ code: string; severity: string; detail: string }>;
   const questions = Array.isArray(row.questions) ? (row.questions as BorrowerQuestion[]) : null;
   const codeOf = (m: MissingPaper) => missingPaperFlag(m).code;
   const want = new Set<string>(missing.map(codeOf));
   const gone = flags.filter((f) => HOLD_FLAGS.has(f.code) && !want.has(f.code));
   const added = missing.filter((m) => !flags.some((f) => f.code === codeOf(m)));
   const nowUnsure = missing.filter((m) => waitsForPerson(m) && flags.some((f) => f.code === codeOf(m) && !f.detail.includes('prints no number')));
   if (!gone.length && !added.length && !nowUnsure.length) return null;
   const answered = new Set((Array.isArray(row.answers) ? (row.answers as BorrowerAnswer[]) : []).map((a) => a?.id));
   // No longer missing, or sent and waiting for a person: the open ask goes.
   const closed = new Set(
      [...gone.map((f) => ID_OF_FLAG[f.code]), ...nowUnsure.map((m) => ID_OF[m.key])].filter((x) => !answered.has(x))
   );
   const left = questions?.filter((q) => !closed.has(q.id)) ?? null;
   const note = row.ai_note?.trim() || null;
   const restated = [...added, ...nowUnsure];
   return {
      flags: [
         ...flags.filter((f) => !gone.includes(f) && !nowUnsure.some((m) => codeOf(m) === f.code)),
         ...restated.map((m) => missingPaperFlag(m, saidBefore(m.key, [row])))
      ],
      ai_note: gone.length && !want.size ? (note?.replace(WAIT, 'The missing paper came in a later send, read that one too. ') ?? null) : holdNote(note, missing.map(missingPaperName)),
      questions: left?.length ? left : null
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
