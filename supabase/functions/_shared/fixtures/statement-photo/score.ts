// Scores one Test lab run ("Statement photo reader" → Download rows (JSON)) against this fixture's truth.json.
// No network. Usage, from the repo root:
//   deno run --allow-read supabase/functions/_shared/fixtures/statement-photo/score.ts <downloaded.json> [truth.json] [--signs]
// --signs scores the balance-check copy of the rows (balance_signs.rows) instead of the rows as read.
// A plain rows array ([{date, amount, balance, reference?, time?, source_text?}, …]) works too.

type Row = { date: string; time?: string | null; amount: number; balance: number | null; reference?: string | null; source_text?: string };
type TruthRow = { n: number; date: string; date_time: string; reference: string; amount: number; balance: number };
type Truth = { rows: TruthRow[]; ending_balance: number; total_debit: number; total_credit: number; lowest_balance: number };
type Printed = { total_debit: number | null; total_credit: number | null; ending_balance: number | null } | null;

const args = Deno.args.filter((a) => !a.startsWith('--'));
const useSigns = Deno.args.includes('--signs');
if (!args[0]) {
   console.error('usage: score.ts <downloaded.json> [truth.json] [--signs]');
   Deno.exit(2);
}
const input = JSON.parse(await Deno.readTextFile(args[0])) as unknown;
const truth = JSON.parse(await Deno.readTextFile(args[1] ?? new URL('./truth.json', import.meta.url).pathname)) as Truth;

const result = (Array.isArray(input) ? { rows: input } : input) as {
   rows?: Row[];
   balance_signs?: { rows?: Row[] };
   printed?: Printed;
   label?: string;
   stats?: Record<string, unknown>;
};
const rows: Row[] = (useSigns ? result.balance_signs?.rows : result.rows) ?? [];

const near = (a: number | null | undefined, b: number) => a != null && Math.abs(a - b) < 0.005;
const digits = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '');
const refOf = (r: Row) => {
   const own = digits(r.reference);
   if (own.length >= 6) return own;
   return (r.source_text ?? '').match(/(?<!\d)\d{13}(?!\d)/)?.[0] ?? null;
};
// truth "2026-11-03 06:53 PM" → "18:53"
const time24 = (dt: string) => {
   const m = dt.match(/(\d{2}):(\d{2}) (AM|PM)$/);
   if (!m) return null;
   const h = (Number(m[1]) % 12) + (m[3] === 'PM' ? 12 : 0);
   return `${String(h).padStart(2, '0')}:${m[2]}`;
};

// 1. By reference number. 2. The rest by date + amount size (sign may be wrong), closest balance first.
const byRef = new Map(truth.rows.map((t) => [t.reference, t]));
const used = new Set<number>();
const match: Array<{ row: Row; t: TruthRow; how: 'ref' | 'date_amount' } | { row: Row; t: null; how: 'none' }> = rows.map((row) => {
   const ref = refOf(row);
   const t = ref ? byRef.get(ref) : undefined;
   if (t && !used.has(t.n)) {
      used.add(t.n);
      return { row, t, how: 'ref' as const };
   }
   return { row, t: null, how: 'none' as const };
});
for (const m of match) {
   if (m.t) continue;
   const cands = truth.rows.filter(
      (t) => !used.has(t.n) && t.date === m.row.date.slice(0, 10) && near(Math.abs(m.row.amount), Math.abs(t.amount))
   );
   cands.sort((a, b) => Math.abs((m.row.balance ?? 1e12) - a.balance) - Math.abs((m.row.balance ?? 1e12) - b.balance));
   if (cands[0]) {
      used.add(cands[0].n);
      Object.assign(m, { t: cands[0], how: 'date_amount' });
   }
}
const matched = match.filter((m): m is { row: Row; t: TruthRow; how: 'ref' | 'date_amount' } => m.t !== null);

// Order errors: matched rows not in the paper's order = matched − longest run that keeps the paper's order (either way).
const lis = (xs: number[]) => {
   const tails: number[] = [];
   for (const x of xs) {
      let lo = 0;
      let hi = tails.length;
      while (lo < hi) {
         const mid = (lo + hi) >> 1;
         if (tails[mid] < x) lo = mid + 1;
         else hi = mid;
      }
      tails[lo] = x;
   }
   return tails.length;
};
const seq = matched.map((m) => m.t.n);
const orderErrors = seq.length - Math.max(lis(seq), lis(seq.map((n) => -n)));

const moneyIn = rows.filter((r) => r.amount > 0).reduce((s, r) => s + r.amount, 0);
const moneyOut = rows.filter((r) => r.amount < 0).reduce((s, r) => s - r.amount, 0);
const truthIn = truth.total_credit;
const truthOut = truth.total_debit;
const balances = rows.map((r) => r.balance).filter((b): b is number => b != null);
const peso = (n: number | null | undefined) =>
   n == null ? '—' : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const printed = result.printed ?? null;
const printedOk = (k: 'total_debit' | 'total_credit' | 'ending_balance', want: number) =>
   printed?.[k] == null ? 'not read' : near(printed[k], want) ? 'right' : `wrong (${peso(printed[k])})`;

const lines: Array<[string, string]> = [
   ['reader', `${result.label ?? '(rows only)'}${useSigns ? ' — balance-check signs' : ''}`],
   ['rows read', String(rows.length)],
   ['rows on the paper', String(truth.rows.length)],
   ['matched by reference', String(matched.filter((m) => m.how === 'ref').length)],
   ['matched by date + amount', String(matched.filter((m) => m.how === 'date_amount').length)],
   ['missing (on paper, not read)', String(truth.rows.length - matched.length)],
   ['invented (read, not on paper)', String(rows.length - matched.length)],
   ['sign errors', String(matched.filter((m) => Math.sign(m.row.amount) !== Math.sign(m.t.amount)).length)],
   ['amount errors', String(matched.filter((m) => !near(Math.abs(m.row.amount), Math.abs(m.t.amount))).length)],
   ['balance errors', String(matched.filter((m) => !near(m.row.balance, m.t.balance)).length)],
   ['date errors', String(matched.filter((m) => m.row.date.slice(0, 10) !== m.t.date).length)],
   ['time errors (time read)', String(matched.filter((m) => m.row.time && m.row.time !== time24(m.t.date_time)).length)],
   ['order errors', String(orderErrors)],
   ['money in (read / paper)', `${peso(moneyIn)} / ${peso(truthIn)}`],
   ['money out (read / paper)', `${peso(moneyOut)} / ${peso(truthOut)}`],
   ['lowest balance (read / paper)', `${peso(balances.length ? Math.min(...balances) : null)} / ${peso(truth.lowest_balance)}`],
   ['printed Total Debit', printedOk('total_debit', truth.total_debit)],
   ['printed Total Credit', printedOk('total_credit', truth.total_credit)],
   ['printed Ending Balance', printedOk('ending_balance', truth.ending_balance)]
];
if (result.stats)
   lines.push([
      'seconds / cost',
      `${result.stats.wall_seconds ?? '?'} s / $${Number(result.stats.cost_usd ?? 0).toFixed(4)}${result.stats.error ? ` / error: ${result.stats.error}` : ''}`
   ]);
const w = Math.max(...lines.map(([k]) => k.length));
for (const [k, v] of lines) console.log(`${k.padEnd(w)}  ${v}`);
