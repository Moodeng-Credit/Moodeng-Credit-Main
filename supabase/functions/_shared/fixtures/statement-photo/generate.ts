// TEST DATA ONLY (Admin → Test lab → "Statement photo reader"). A made-up GCash-style "Transaction History" for a
// made-up person (JUAN DELA CRUZ, 0917 000 0000), drawn the way borrowers send it on Messenger: phone screenshots of
// the PDF open in a phone PDF viewer, zoomed out so 2–3 tiny pages show at once. Every name, number and amount here
// is invented from a fixed seed; the counterparty numbers use the unassigned 0900 prefix.
//
// Run from the repo root (needs Google Chrome and macOS `sips`; nothing else):
//   deno run --allow-read --allow-write --allow-run supabase/functions/_shared/fixtures/statement-photo/generate.ts
// Writes, next to this file:
//   truth.json                                  every row, the opening/ending balance and the printed totals
//   gcash-statement-shot1.jpg / -shot2.jpg      720×1612 JPEG, 120–160 KB (what Messenger delivered)
//   gcash-statement-shot1-full.png / -shot2-…   1440×3224 PNG (what the phone had before Messenger)
// The rows and the page layout are fixed by the seed; Chrome's text rendering can differ by a pixel between machines.

const SEED = 20261107;
const DIR = new URL('.', import.meta.url).pathname;
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const HOLDER = 'JUAN DELA CRUZ';
const HOLDER_NO = '09170000000';
const FILE_NAME = 'enc-0917000_statement.pdf';
const ROWS = 130;
const OPENING = 214.35;

// --- rows ----------------------------------------------------------------------------------------------------------
const mulberry32 = (a: number) => () => {
   a |= 0;
   a = (a + 0x6d2b79f5) | 0;
   let t = Math.imul(a ^ (a >>> 15), 1 | a);
   t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
   return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const rnd = mulberry32(SEED);
const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
const between = (lo: number, hi: number) => lo + rnd() * (hi - lo);
const round2 = (n: number) => Math.round(n * 100) / 100;
const cents = (n: number) => (rnd() < 0.55 ? Math.round(n) : round2(n));

const PEERS = Array.from({ length: 24 }, () => `0900${String(Math.floor(rnd() * 1e7)).padStart(7, '0')}`);
const BANKS = ['BPI', 'BDO', 'UnionBank', 'Metrobank', 'Landbank', 'RCBC'];
const OUTLETS = ['7-Eleven', 'Palawan Pawnshop', 'Robinsons Supermarket', 'Puregold'];
const MERCHANTS = ['Puregold', 'Mercury Drug', 'Jollibee', 'Shopee', 'Grab', 'SM Supermarket', 'Lazada', 'Angkas'];
const BILLERS = ['Meralco', 'PLDT', 'Maynilad', 'Converge', 'Globe Postpaid'];

export type TruthRow = {
   n: number;
   date_time: string;
   date: string;
   description: string;
   reference: string;
   amount: number;
   debit: number | null;
   credit: number | null;
   balance: number;
   page: number;
   shots: number[];
};

const refs = new Set<string>();
const newRef = () => {
   for (;;) {
      const r = String(1 + Math.floor(rnd() * 9)) + String(Math.floor(rnd() * 1e12)).padStart(12, '0');
      if (!refs.has(r)) {
         refs.add(r);
         return r;
      }
   }
};

// Times: 130 distinct minutes in November 2026 (Manila time), oldest first.
const minutes = new Set<number>();
while (minutes.size < ROWS) minutes.add(Math.floor(between(6 * 60, 30 * 24 * 60 - 60)));
const times = [...minutes].sort((a, b) => a - b);
const stamp = (m: number) => {
   const day = Math.floor(m / 1440) + 1;
   const h24 = Math.floor((m % 1440) / 60);
   const min = m % 60;
   const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
   const date = `2026-11-${String(day).padStart(2, '0')}`;
   return { date, date_time: `${date} ${String(h12).padStart(2, '0')}:${String(min).padStart(2, '0')} ${h24 < 12 ? 'AM' : 'PM'}` };
};

// Big bank transfers in on fixed rows (a few, so the balance sometimes climbs to ~₱50k), the rest a random walk that
// keeps the balance at or above zero and often near it.
const BANK_ROWS = new Map([
   [9, 18500],
   [41, 44750],
   [77, 12000],
   [104, 9500]
]);
const rows: TruthRow[] = [];
let bal = OPENING;
for (let i = 0; i < ROWS; i++) {
   const { date, date_time } = stamp(times[i]);
   let description: string;
   let amount: number;
   const left = ROWS - i;
   if (BANK_ROWS.has(i)) {
      amount = BANK_ROWS.get(i)! + round2(between(0, 1) < 0.5 ? 0 : between(1, 99));
      description = `Received GCash from ${pick(BANKS)} with account ending in ${String(1000 + Math.floor(rnd() * 9000))}`;
   } else {
      // Near zero: money comes in. Lots of money: it goes out faster. The last rows drain it.
      const pIn = bal < 400 ? 0.85 : bal > 15000 ? 0.15 : left < 8 ? 0.1 : 0.42;
      if (rnd() < pIn) {
         if (rnd() < 0.2) {
            amount = cents(between(200, 2000));
            description = `Cash-in from ${pick(OUTLETS)}`;
         } else {
            amount = cents(between(60, bal > 15000 ? 1200 : 2200));
            description = `Transfer from ${pick(PEERS)} to ${HOLDER_NO}`;
         }
      } else {
         const kind = rnd();
         const cap = bal > 15000 ? bal * 0.35 : bal * 0.8;
         if (kind < 0.12) {
            amount = -Math.min(pick([50, 100, 300]), Math.floor(bal));
            description = 'Buy Load';
         } else if (kind < 0.24) {
            amount = -cents(Math.min(between(450, 2600), cap));
            description = `Bills Payment to ${pick(BILLERS)}`;
         } else if (kind < 0.5) {
            amount = -cents(Math.min(between(45, 1900), cap));
            description = `Payment to ${pick(MERCHANTS)}`;
         } else if (bal < 9000 && bal > 150 && rnd() < 0.55) {
            // Sends almost everything out (GCash balances often sit near zero).
            amount = -Math.floor(bal - between(0, 80));
            description = `Transfer from ${HOLDER_NO} to ${pick(PEERS)}`;
         } else {
            amount = -cents(Math.min(between(100, bal > 15000 ? 9000 : 3000), cap));
            description = `Transfer from ${HOLDER_NO} to ${pick(PEERS)}`;
         }
         if (-amount < 1) {
            amount = cents(between(150, 900));
            description = `Transfer from ${pick(PEERS)} to ${HOLDER_NO}`;
         }
      }
   }
   amount = round2(amount);
   bal = round2(bal + amount);
   if (bal < 0) throw new Error(`balance below zero at row ${i + 1}`);
   rows.push({
      n: i + 1,
      date_time,
      date,
      description,
      reference: newRef(),
      amount,
      debit: amount < 0 ? -amount : null,
      credit: amount > 0 ? amount : null,
      balance: bal,
      page: 0,
      shots: []
   });
}
const totalDebit = round2(rows.reduce((s, r) => s + (r.debit ?? 0), 0));
const totalCredit = round2(rows.reduce((s, r) => s + (r.credit ?? 0), 0));
const ending = rows[rows.length - 1].balance;
if (Math.abs(OPENING + totalCredit - totalDebit - ending) > 0.005) throw new Error('totals do not add up');

// --- pages ---------------------------------------------------------------------------------------------------------
// Page in its own (unscaled) units: Letter-size 612×792. The viewer shows it scaled by SCALE.
const PAGE_W = 612;
const PAGE_H = 792;
const ROW_H = 17;
const FIRST_TOP = 150; // page 1: title block, then the column header
const OTHER_TOP = 46;
const HEAD_H = 20;
const PER_PAGE = [26, 30, 30, 30, 14];
if (PER_PAGE.reduce((a, b) => a + b, 0) !== ROWS) throw new Error('rows per page must add up to ROWS');
const SCALE = 0.85;
const VIEW_W = 720;
const VIEW_H = 1612;
const BAR_H = 54;
const GAP = 10; // between pages, in screen px
const PAGE_LEFT = Math.round((VIEW_W - PAGE_W * SCALE) / 2);

let n = 0;
const pages = PER_PAGE.map((count, p) => {
   const top = p === 0 ? FIRST_TOP : OTHER_TOP;
   const list = rows.slice(n, n + count).map((r, j) => ({ ...r, y: top + HEAD_H + j * ROW_H }));
   n += count;
   for (const r of list) rows[r.n - 1].page = p + 1;
   return { top, list };
});
const pageScreenTop = (p: number) => BAR_H + GAP + p * (PAGE_H * SCALE + GAP);
const contentH = pageScreenTop(PER_PAGE.length) - BAR_H;

// Two screenshots: the first from the top, the second scrolled so the last page's totals sit near the bottom.
const totalsY = pages[4].top + HEAD_H + PER_PAGE[4] * ROW_H + 24;
const scrolls = [0, Math.round(pageScreenTop(4) + (totalsY + 52) * SCALE - VIEW_H)];
if (scrolls[1] + VIEW_H > BAR_H + contentH + 40) throw new Error('second screenshot runs past the last page');
scrolls.forEach((s, k) => {
   for (const page of pages) {
      const p = pages.indexOf(page);
      for (const r of page.list) {
         const yTop = pageScreenTop(p) + r.y * SCALE - s;
         if (yTop >= BAR_H && yTop + ROW_H * SCALE <= VIEW_H) rows[r.n - 1].shots.push(k + 1);
      }
   }
});
const shotCounts = [1, 2].map((k) => rows.filter((r) => r.shots.includes(k)).length);
const overlap = rows.filter((r) => r.shots.length === 2).length;
const missing = rows.filter((r) => !r.shots.length).length;
if (missing || shotCounts.some((c) => c < 60 || c > 70) || overlap < 2 || overlap > 5) {
   throw new Error(`layout: rows per shot ${shotCounts.join('/')}, overlap ${overlap}, missing ${missing}`);
}

const peso = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const COLS = [
   { label: 'Date and Time', x: 26, w: 86, align: 'left' },
   { label: 'Description', x: 114, w: 254, align: 'left' },
   { label: 'Reference No.', x: 370, w: 62, align: 'left' },
   { label: 'Debit', x: 432, w: 48, align: 'right' },
   { label: 'Credit', x: 482, w: 48, align: 'right' },
   { label: 'Balance', x: 532, w: 54, align: 'right' }
];
const cell = (text: string, c: (typeof COLS)[number], y: number, extra = '') =>
   `<div class="c${extra}" style="left:${c.x}px;top:${y}px;width:${c.w}px;text-align:${c.align}">${esc(text)}</div>`;

const pageHtml = (p: number) => {
   const page = pages[p];
   const parts: string[] = [];
   if (p === 0) {
      parts.push('<div class="brand" style="left:28px;top:26px">GCash</div>');
      parts.push('<div class="title" style="left:28px;top:56px">Transaction History</div>');
      parts.push(`<div class="meta" style="left:28px;top:84px">${HOLDER}</div>`);
      parts.push(
         `<div class="meta" style="left:28px;top:99px">${HOLDER_NO.slice(0, 4)} ${HOLDER_NO.slice(4, 7)} ${HOLDER_NO.slice(7)}</div>`
      );
      parts.push('<div class="meta" style="left:28px;top:114px">2026-11-01 to 2026-11-30</div>');
   }
   for (const c of COLS) parts.push(cell(c.label, c, page.top + 3, ' h'));
   parts.push(`<div class="rule" style="top:${page.top + HEAD_H - 2}px"></div>`);
   for (const r of page.list) {
      parts.push(cell(r.date_time, COLS[0], r.y + 3));
      parts.push(cell(r.description, COLS[1], r.y + 3));
      parts.push(cell(r.reference, COLS[2], r.y + 3));
      parts.push(cell(r.debit != null ? peso(r.debit) : '', COLS[3], r.y + 3));
      parts.push(cell(r.credit != null ? peso(r.credit) : '', COLS[4], r.y + 3));
      parts.push(cell(peso(r.balance), COLS[5], r.y + 3));
   }
   if (p === pages.length - 1) {
      const y = totalsY;
      parts.push(`<div class="rule" style="top:${y - 6}px"></div>`);
      parts.push(
         `<div class="c t" style="left:370px;top:${y}px;width:120px">ENDING BALANCE</div><div class="c t" style="left:526px;top:${y}px;width:60px;text-align:right">${peso(ending)}</div>`
      );
      parts.push(
         `<div class="c t" style="left:370px;top:${y + 15}px;width:120px">Total Debit</div><div class="c t" style="left:526px;top:${y + 15}px;width:60px;text-align:right">${peso(totalDebit)}</div>`
      );
      parts.push(
         `<div class="c t" style="left:370px;top:${y + 30}px;width:120px">Total Credit</div><div class="c t" style="left:526px;top:${y + 30}px;width:60px;text-align:right">${peso(totalCredit)}</div>`
      );
   }
   parts.push(`<div class="foot" style="top:${PAGE_H - 34}px">Page ${p + 1} of ${pages.length}</div>`);
   const top = pageScreenTop(p) - BAR_H;
   return `<div class="page" style="top:${top}px;left:${PAGE_LEFT}px">${parts.join('')}</div>`;
};

const html = (scroll: number, shot: number) => `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;padding:0;width:${VIEW_W}px;height:${VIEW_H}px;overflow:hidden;background:#3a3a3d;font-family:Arial,Helvetica,sans-serif}
.bar{position:fixed;left:0;top:0;width:${VIEW_W}px;height:${BAR_H}px;background:#202124;color:#e8eaed;z-index:2;display:flex;align-items:center;font-size:17px}
.bar .back{width:44px;text-align:center;font-size:22px}.bar .name{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.bar .pg{width:70px;font-size:14px;color:#bdc1c6}
.scroll{position:absolute;left:0;top:${BAR_H - scroll}px;width:${VIEW_W}px;height:${contentH}px}
.page{position:absolute;width:${PAGE_W}px;height:${PAGE_H}px;background:#fff;transform:scale(${SCALE});transform-origin:0 0;box-shadow:0 1px 3px rgba(0,0,0,.5)}
.c{position:absolute;font-size:8px;line-height:11px;color:#222;white-space:nowrap;overflow:hidden}
.h{font-weight:bold;color:#0a3d91}.t{font-weight:bold}
.rule{position:absolute;left:28px;width:558px;height:1px;background:#9aa7c7}
.brand{position:absolute;font-size:22px;font-weight:bold;color:#0b5fff}.title{position:absolute;font-size:15px;font-weight:bold;color:#222}
.meta{position:absolute;font-size:10px;color:#333}.foot{position:absolute;left:0;width:${PAGE_W}px;text-align:center;font-size:8px;color:#666}
</style></head><body><div class="bar"><div class="back">&#8592;</div><div class="name">${FILE_NAME}</div><div class="pg">${shot === 1 ? 1 : 4} / ${pages.length}</div></div>
<div class="scroll">${pages.map((_, p) => pageHtml(p)).join('')}</div></body></html>`;

const run = async (cmd: string, args: string[]) => {
   const out = await new Deno.Command(cmd, { args, stdout: 'null', stderr: 'piped' }).output();
   if (!out.success) throw new Error(`${cmd} failed: ${new TextDecoder().decode(out.stderr).slice(0, 400)}`);
};

const tmp = await Deno.makeTempDir({ prefix: 'statement-photo-' });
for (const [k, scroll] of scrolls.entries()) {
   const shot = k + 1;
   const page = `${tmp}/shot${shot}.html`;
   await Deno.writeTextFile(page, html(scroll, shot));
   const full = `${DIR}gcash-statement-shot${shot}-full.png`;
   await run(CHROME, [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--no-first-run',
      `--user-data-dir=${tmp}/chrome`,
      '--force-device-scale-factor=2',
      `--window-size=${VIEW_W},${VIEW_H}`,
      `--screenshot=${full}`,
      `file://${page}`
   ]);
   // Messenger's copy: half size, JPEG. Pick the quality that lands in 120–160 KB.
   const jpg = `${DIR}gcash-statement-shot${shot}.jpg`;
   let done = false;
   for (const q of [80, 76, 72, 68, 84, 64, 60, 88, 56, 52]) {
      await run('sips', [
         '-s',
         'format',
         'jpeg',
         '-s',
         'formatOptions',
         String(q),
         '-z',
         String(VIEW_H),
         String(VIEW_W),
         full,
         '--out',
         jpg
      ]);
      const size = (await Deno.stat(jpg)).size;
      if (size >= 120_000 && size <= 160_000) {
         console.log(`shot ${shot}: ${shotCounts[k]} rows, JPEG quality ${q}, ${size} bytes`);
         done = true;
         break;
      }
   }
   if (!done) throw new Error(`shot ${shot}: no JPEG quality gave 120–160 KB`);
}
await Deno.remove(tmp, { recursive: true });

const truth = {
   note: 'Made-up test statement. Not a real person, number or account.',
   seed: SEED,
   holder_name: HOLDER,
   holder_number: HOLDER_NO,
   period_start: '2026-11-01',
   period_end: '2026-11-30',
   order: 'oldest_first',
   opening_balance: OPENING,
   ending_balance: ending,
   total_debit: totalDebit,
   total_credit: totalCredit,
   lowest_balance: Math.min(...rows.map((r) => r.balance)),
   highest_balance: Math.max(...rows.map((r) => r.balance)),
   rows_per_page: PER_PAGE,
   rows_per_shot: shotCounts,
   overlap_rows: overlap,
   files: ['gcash-statement-shot1.jpg', 'gcash-statement-shot2.jpg'],
   full_quality_files: ['gcash-statement-shot1-full.png', 'gcash-statement-shot2-full.png'],
   rows
};
await Deno.writeTextFile(`${DIR}truth.json`, JSON.stringify(truth, null, 1) + '\n');
console.log(
   `rows ${ROWS}, in ${peso(totalCredit)}, out ${peso(totalDebit)}, ending ${peso(ending)}, lowest ${peso(truth.lowest_balance)}, highest ${peso(truth.highest_balance)}, overlap ${overlap}`
);
