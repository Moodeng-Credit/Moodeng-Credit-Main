// Money that leaves an account in transfers whose lines name nobody (George, 2026-12-28).
//
// A bank app can list every transfer as "Inter-bank fund transfer" and nothing else: no name, no number, no bank. A history
// like that has no betting line and no shop in it, so "where the money goes" was called shown, although it shows nothing.
// When most of the money out leaves like that, what they spend is in the account it went to.
//
// It is a QUESTION, never a finding: no points, no betting word, and nobody is turned down for it. They are asked for the
// other account (moreAsks.ts), and until it is here nothing is approved by itself.
//
// Not counted as a transfer: a cash withdrawal, a fee, a payment with a QR code (unnamedPays.ts), a bill. They are money out
// that we do see. Pure: no I/O, no clock, odd rows are skipped.

/** The parts of a reader's row this looks at (incomeDocs.ts ExtractedTransaction). */
type Row = { date?: unknown; amount?: unknown; description?: unknown; source_text?: unknown };
export type NoNameOut = { n: number; php: number; out: number };

/** From this share of the money out, the history does not show where the money goes. */
export const NO_NAME_SHARE = 0.6;
export const NO_NAME_MIN_ROWS = 8;
export const NO_NAME_MIN_PHP = 5_000;

const TRANSFER = /\btransfer(?:s|red)?\b|\binsta ?pay\b|\bpeso ?net\b|\bibft\b|\bsen[dt] money\b|\bmoney sent\b/i;
const NOT_A_TRANSFER = /\bfees?\b|\bcharges?\b|\bwithdraw\w*|\batm\b|\bcash ?out\b|\bqr\w*|\bp2m\w*|\bbills?\b|\bmerchant\b|\bpayment\b|\btax\b|\bloan\b|\brevers\w*|\brefund\w*|\breturned\b|\bfailed\b/i;
/** Words such a line has without saying who or where. */
const SAYS_NOTHING = new Set(
   (
      'transfer transfers transferred fund funds inter intra interbank bank banks instapay insta pay pesonet peso net ibft send sent sending money outbound outgoing out online mobile app web internet banking ' +
      'debit credit memo principal amount other another others account accounts acct the from via for with within and local external electronic real time transaction transactions txn trn trans ref reference number invoice trace ' +
      'date today yesterday php pesos posted completed successful success channel branch ' +
      'jan feb mar apr may jun jul aug sep sept oct nov dec january february march april june july august september october november december mon tue wed thu fri sat sun'
   ).split(' ')
);
/** An account or phone number, whole or masked: then the line does say where the money went. */
const NUMBER_OF_ACCOUNT = /[*•·xX#]{2,}\s?\d{3,}|(?<!\d)(?:\+?63|0)9\d{9}(?!\d)|\bto\s+(?:account\s+)?\d{6,}|\bending\b/i;
/** A name with letters hidden: "MA***O S." */
const HIDDEN_NAME = /\p{L}[*•]{2,}|[*•]{2,}\p{L}/u;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const amountOf = (r: Row): number => (typeof r.amount === 'number' && Number.isFinite(r.amount) ? r.amount : 0);
const saysWho = (text: string): boolean =>
   NUMBER_OF_ACCOUNT.test(text) ||
   HIDDEN_NAME.test(text) ||
   text
      .split(/[^\p{L}\p{N}]+/u)
      .some((w) => /\p{L}{3,}/u.test(w) && !/\d/.test(w) && !SAYS_NOTHING.has(w.toLowerCase()));

/** A transfer out whose line says neither who got it nor where it went. The reader's words and the printed line both. Pure. */
export const isNoNameTransfer = (row: Row): boolean => {
   const [words, line] = [str(row.description), str(row.source_text)];
   const all = `${words} ${line}`;
   return amountOf(row) < 0 && TRANSFER.test(all) && !NOT_A_TRANSFER.test(all) && !saysWho(words) && !saysWho(line);
};

/**
 * The transfers with no name when they are most of the money out of one bank history, else null. Pesos only. A GCash "Send
 * Money" goes to a person, not to an account of their own, so wallet histories are left out. Pure.
 */
export const noNameOut = (doc: { doc_type?: string | null; currency?: string | null; transactions?: readonly Row[] | null } | null | undefined): NoNameOut | null => {
   if (!doc || doc.doc_type !== 'bank_statement' || (doc.currency ?? 'PHP').toUpperCase() !== 'PHP' || !Array.isArray(doc.transactions)) return null;
   const rows = (doc.transactions as Row[]).filter((r) => !!r && typeof r === 'object' && amountOf(r) < 0);
   const sum = (list: Row[]) => Math.round(list.reduce((s, r) => s - amountOf(r), 0));
   const nameless = rows.filter(isNoNameTransfer);
   const [php, out] = [sum(nameless), sum(rows)];
   return nameless.length >= NO_NAME_MIN_ROWS && php >= NO_NAME_MIN_PHP && php >= out * NO_NAME_SHARE ? { n: nameless.length, php, out } : null;
};
