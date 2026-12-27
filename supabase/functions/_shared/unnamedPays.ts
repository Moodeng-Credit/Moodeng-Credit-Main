// QR payments that carry no name, when they look like more than shopping (George, 2026-12-25: "how to flag it correctly").
//
// A bank or GCash line like "Qr Payment", "Pay via Scanned QR" or "Payment to Bancnet P2M Send" does not say who got the
// money. "Betting: none seen" is then true and says nothing: the name list has no name to look at. What people pay with a QR
// code is mostly food and shopping: other amounts every time, a few a day. A run looks different: THE SAME ROUND AMOUNT,
// three times or more, on one day.
//
// Tried on every history we hold (2026-12-25): most people with such lines have no run. Some who had one also had betting by
// name in other papers, for the others we do not know. So a run is a QUESTION, never a finding:
//   - the word betting is never used for it, its pesos are never added to what was bet, and nothing is held or turned down;
//   - the borrower is asked who got the money; the team sees the days and amounts and what they answered;
//   - only a name (on a paper, or in their own answer) makes it betting.
//
// What must not count: a payment that failed and came back ("Reversal"), one line seen on two screenshots, a line that does
// carry a name somewhere. Pure: no I/O, no clock, odd rows are skipped.

/** The parts of a reader's row this looks at (incomeDocs.ts ExtractedTransaction). */
type Row = { date?: unknown; amount?: unknown; description?: unknown; source_text?: unknown; balance?: unknown };
/** One such payment. k = what tells it from the next one: the time, else the balance after it, else its own number. */
export type UnnamedPay = { d: string; php: number; k: string };
/** The same amount `n` times on one day. */
export type UnnamedRun = { d: string; php: number; n: number };

export const RUN_MIN = 3;
export const RUN_PHP = 500;
const ROUND = 100;
const MAX_KEPT = 60;
const DAY = 86_400_000;

/** GCash's own line for a QR payment to a shop at another bank: "Payment to Bancnet P2M Send". Photos are often misread
 *  ("Bancel P2M Send", "BatacEP2M Real", "Branket PZM Send"): the same line. */
const BANCNET = /\bb[ar]\w{2,6}\s?p[2ze]m\s+(?:send|real|scad)\b/gi;
/** Says it is a QR or shop payment. qmp = QR merchant payment. */
const QR = /\bqr\b|\bqr ?ph\b|\bqr ?p ?ay|\bqmp\b|\bp2m(?:qr)?\b|\bpayment to merchant\b|\bscan(?:ned)? to pay\b/i;
/** Words such a line has without naming anybody. */
const NO_NAME = new Set(
   (
      'qr qrph qrpay qrcode qrp qmp code ph pay pays paid payment payments via by to from the a of and at on for scan scanned merchant merchants shop bancnet send sending sent ' +
      'instapay off us offus onus online mobile app transfer transaction txn trn ref reference no number invoice trace id amount today yesterday debit credit dr cr php peso pesos am pm out purchase ' +
      'jan feb mar apr may jun jul aug sep sept oct nov dec january february march april june july august september october november december'
   ).split(' ')
);
const REVERSED = /\brevers\w*|\brefund\w*|\breturned\b|\bfailed\b|\bcancel\w*|\bvoid\w*/i;
const CAME_BACK = /\b(reversal|reversed|refund(ed)?|chargeback|returned)\b/i;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const isoDay = (v: unknown): string | null => /^\d{4}-\d{2}-\d{2}(?!\d)/.exec(str(v))?.[0] ?? null;
const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;

/**
 * Money in that is only their own payment coming back ("Reversal of …", "Refund for card payment"): never money they got
 * (2026-12-27: a transfer that failed and came back was counted as money coming in). The one rule for it: income
 * (incomeDocs.notIncomeRows), a history's money in (intakeHistory.historyFacts), pay on a payday (intakeRead.payInput) and
 * what we ask about (scanFacts). The payment that went out stays as it is. Pure.
 */
export const cameBack = (row: Pick<Row, 'amount' | 'description'>): boolean => (num(row.amount) ?? 0) > 0 && CAME_BACK.test(str(row.description));

/** The words that could be a name: no numbers, dates, amounts or reference codes. */
const nameWords = (text: string): string[] =>
   text
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => /\p{L}{3,}/u.test(w) && !/\d/.test(w))
      .map((w) => w.toLowerCase())
      .filter((w) => !NO_NAME.has(w));

/** A QR payment whose line names nobody. Both the reader's words and the printed line must be without a name. Pure. */
export const isUnnamedPay = (row: Pick<Row, 'description' | 'source_text'>): boolean => {
   const [words, line] = [str(row.description), str(row.source_text)].map((t) => t.replace(BANCNET, 'p2m'));
   return QR.test(words || line) && !nameWords(words).length && !nameWords(line).length;
};

/** The time a line prints, as HH:MM (24 hours). */
const clock = (text: string): string | null => {
   const m = /\b([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\s*(am|pm)?\b/i.exec(text);
   if (!m) return null;
   const half = m[3]?.toLowerCase();
   const h = (Number(m[1]) % (half ? 12 : 24)) + (half === 'pm' ? 12 : 0);
   return `${String(h).padStart(2, '0')}:${m[2]}`;
};

/**
 * The unnamed QR payments of a round ₱500 or more in one read of one history, each once, without the ones that came back.
 * Pure.
 */
export const unnamedPays = (rows: readonly Row[] | null | undefined): UnnamedPay[] => {
   const list = Array.isArray(rows) ? rows.filter((r) => !!r && typeof r === 'object') : [];
   const seen = new Map<string, UnnamedPay>();
   for (const r of list) {
      const d = isoDay(r.date);
      const amount = num(r.amount);
      if (!d || amount == null || amount > -RUN_PHP || amount % ROUND !== 0 || !isUnnamedPay(r)) continue;
      const line = str(r.source_text) || str(r.description);
      const time = clock(line) ?? clock(str(r.description));
      const balance = num(r.balance);
      // A line with neither: its own printed number. The same words twice are then one line, seen twice.
      const k = time ? `t${time}${balance != null ? `|${balance}` : ''}` : balance != null ? `b${balance}` : `x${(line.match(/\d{6,}/g) ?? []).join('-')}`;
      const pay = { d, php: -amount, k };
      seen.set(`${d}|${pay.php}|${k}`, pay);
   }
   const pays = [...seen.values()];
   if (!pays.length) return [];
   // Money that came back takes one payment of the same amount with it, on that day or the day before.
   for (const r of list) {
      const d = isoDay(r.date);
      const amount = num(r.amount);
      if (!d || amount == null || amount <= 0 || !REVERSED.test(`${str(r.description)} ${str(r.source_text)}`)) continue;
      const at = Date.parse(d);
      const i = pays.findIndex((p) => p.php === amount && at - Date.parse(p.d) >= 0 && at - Date.parse(p.d) <= DAY);
      if (i >= 0) pays.splice(i, 1);
   }
   return pays.slice(0, MAX_KEPT);
};

/** The days with the same amount three times or more, the most money first. Pure. */
export const runsOf = (pays: readonly UnnamedPay[]): UnnamedRun[] => {
   const by = new Map<string, UnnamedRun>();
   for (const p of pays) {
      const run = by.get(`${p.d}|${p.php}`) ?? { d: p.d, php: p.php, n: 0 };
      run.n += 1;
      by.set(`${p.d}|${p.php}`, run);
   }
   return biggestFirst([...by.values()].filter((r) => r.n >= RUN_MIN));
};
const biggestFirst = (runs: UnnamedRun[]): UnnamedRun[] => runs.sort((a, b) => b.n * b.php - a.n * a.php || a.d.localeCompare(b.d));

/** Runs in one history. Pure. */
export const unnamedRuns = (rows: readonly Row[] | null | undefined): UnnamedRun[] => runsOf(unnamedPays(rows));

/**
 * The runs over several papers that can show the same days: a payment on two papers is one payment, so the paper that shows
 * most of a day counts, never the sum. Pure.
 */
export const mostRuns = (papers: ReadonlyArray<readonly UnnamedRun[]>): UnnamedRun[] => {
   const by = new Map<string, UnnamedRun>();
   for (const r of papers.flat()) {
      const before = by.get(`${r.d}|${r.php}`);
      if (!before || r.n > before.n) by.set(`${r.d}|${r.php}`, r);
   }
   return biggestFirst([...by.values()]);
};

/** Saved runs (jsonb) as they should be; anything odd is dropped. Pure. */
export const savedRuns = (raw: unknown): UnnamedRun[] =>
   (Array.isArray(raw) ? raw : []).flatMap((x) => {
      const p = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
      const d = isoDay(p.d);
      const [php, n] = [num(p.php), num(p.n)];
      return d && php != null && php > 0 && n != null && n >= RUN_MIN ? [{ d, php, n }] : [];
   });

// ── words ────────────────────────────────────────────────────────────────────
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayWords = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
const dayForThem = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;

/** For the team: "6 × ₱2,000 on 3 Nov, 4 × ₱1,000 on 5 Nov and 2 more days". Pure. */
export const runsWords = (runs: readonly UnnamedRun[]): string => {
   const shown = runs.slice(0, 3).map((r) => `${r.n} × ${peso(r.php)} on ${dayWords(r.d)}`);
   const more = runs.length - shown.length;
   return more > 0 ? `${shown.join(', ')} and ${more} more` : shown.join(' and ').replace(/ and (?=.* and )/, ', ');
};

/** The key of the line for the team (notAddingUp.ts) and of the flag on a paper. The question's id is this with d_ in front,
 *  wherever it is asked, so nobody is asked twice. */
export const UNNAMED_PAYS = 'unnamed_pays';
/** Said to the team with it. No betting word: askMore.ts sends no question whose team line has one. */
export const UNNAMED_ASK = 'Ask who got the money and what it was for: a supplier, a shop, a bill, or an online site?';
/** The team's line. Pure. */
export const unnamedText = (runs: readonly UnnamedRun[]): string => `QR payments of the same round amount again and again, with no name on them: ${runsWords(runs)}.`;

/** The question to them, about the biggest run: what we see and what we can't. No accusing. Pesos only, so no Indonesian. Pure. */
export const unnamedAsk = (runs: readonly UnnamedRun[]): { en: string; local: string } => {
   const r = runs[0];
   const [money, day] = [peso(r.php), dayForThem(r.d)];
   return {
      en: `Your history shows ${r.n} QR payments of ${money} on ${day}, but not who got the money. Who did you pay, and what was it for?`,
      // FIL: native check
      local: `May ${r.n} QR payment na tig-${money} sa history mo noong ${day}, pero hindi nakasulat kung sino ang nakatanggap. Sino ang binayaran mo, at para saan ito?`
   };
};
