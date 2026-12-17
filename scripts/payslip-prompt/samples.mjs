// Made-up payslips for compare.ts (nobody here is real), drawn as phone-sized pictures plus one PDF.
//   node scripts/payslip-prompt/samples.mjs <folder>
// expected.json next to them says what a person reads on each one; null = not printed.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2];
if (!out) throw new Error('Say which folder: node scripts/payslip-prompt/samples.mjs <folder>');
mkdirSync(out, { recursive: true });

const n = (x) => x.toLocaleString('en-PH', { minimumFractionDigits: 2 });
const rows = (list) => list.map(([a, b]) => `<tr><td>${a}</td><td class="r">${typeof b === 'number' ? n(b) : b}</td></tr>`).join('');
const slip = ({ company, name, period, head = [], earn, blocks, gross, net, foot = [] }) => `
<h2>${company}</h2><p class="c">PAYSLIP</p>
<table>${rows([['Employee', name], ['Pay period', period], ...head])}</table>
<h4>EARNINGS</h4><table>${rows(earn)}<tr class="t"><td>GROSS PAY</td><td class="r">${n(gross)}</td></tr></table>
<div class="cols">${blocks
   .map(
      ([label, list]) =>
         `<div><h4>${label.toUpperCase()}</h4><table>${rows(list)}<tr class="t"><td>Total</td><td class="r">${n(list.reduce((s, x) => s + x[1], 0))}</td></tr></table></div>`
   )
   .join('')}</div>
<table><tr class="t net"><td>NET PAY</td><td class="r">₱${n(net)}</td></tr></table><table>${rows(foot)}</table>`;
const GOV = [
   ['SSS', 450],
   ['PhilHealth', 225],
   ['Pag-IBIG', 100]
];

const SAMPLES = [
   {
      file: 'both-printed.png',
      html: slip({
         company: 'Bright Bakery Inc.',
         name: 'Carla Demo',
         period: 'Nov 16 - Nov 30, 2026',
         head: [['Payout date', 'Dec 5, 2026']],
         earn: [
            ['Basic pay', 9000],
            ['Overtime', 1000]
         ],
         blocks: [['Government deductions', GOV]],
         gross: 10000,
         net: 9225,
         foot: [['Credited to', 'BDO SA ****1234']]
      }),
      expect: {
         employer: 'bright bakery',
         gross_pay: 10000,
         total_deductions: 775,
         net_pay: 9225,
         sections: 1,
         period_end: '2026-11-30',
         pay_date: '2026-12-05',
         paid_to: 'bdo'
      }
   },
   {
      // The trap: the period end must never be given as the pay date.
      file: 'neither-printed.png',
      html: slip({
         company: 'Hilltop Garments Corp.',
         name: 'Rico Sample',
         period: 'November 1 - 15, 2026',
         earn: [['Basic pay', 7150]],
         blocks: [['Government deductions', GOV]],
         gross: 7150,
         net: 6375
      }),
      expect: {
         employer: 'hilltop garments',
         gross_pay: 7150,
         total_deductions: 775,
         net_pay: 6375,
         sections: 1,
         period_end: '2026-11-15',
         pay_date: null,
         paid_to: null
      }
   },
   {
      file: 'three-blocks-ewallet.png',
      html: slip({
         company: 'Southgate Manpower Services',
         name: 'Jenny Halimbawa',
         period: '11/01/2026 - 11/30/2026',
         head: [
            ['PAY DATE', '11/30/2026'],
            ['PAID VIA', 'GCash 0917-***-0000']
         ],
         earn: [
            ['Basic pay', 18000],
            ['Allowance', 1500]
         ],
         blocks: [
            ['Government deductions', GOV],
            [
               'Other deductions',
               [
                  ['Uniform', 300],
                  ['Cash bond', 200]
               ]
            ],
            ['Loan deductions', [['SSS salary loan', 1150]]]
         ],
         gross: 19500,
         net: 17075
      }),
      expect: {
         employer: 'southgate manpower',
         gross_pay: 19500,
         total_deductions: 2425,
         net_pay: 17075,
         sections: 3,
         period_end: '2026-11-30',
         pay_date: '2026-11-30',
         paid_to: 'gcash'
      }
   },
   {
      file: 'paid-in-cash.png',
      html: slip({
         company: 'Aling Demo Eatery',
         name: 'Paolo Kunwari',
         period: 'Nov 23 - Nov 29, 2026',
         head: [
            ['Pay date', 'Nov 30, 2026'],
            ['Mode of payment', 'CASH']
         ],
         earn: [['6 days x 520', 3120]],
         blocks: [['Deductions', [['Cash advance', 500]]]],
         gross: 3120,
         net: 2620
      }),
      expect: {
         employer: 'aling demo',
         gross_pay: 3120,
         total_deductions: 500,
         net_pay: 2620,
         sections: 1,
         period_end: '2026-11-29',
         pay_date: '2026-11-30',
         paid_to: null
      }
   },
   {
      // Two traps: a person called Maya on the account line, and the day it was printed.
      file: 'account-name-maya.png',
      html: slip({
         company: 'Northwind Call Center Inc.',
         name: 'Maya Santos',
         period: 'Nov 16 - Nov 30, 2026',
         head: [['Payroll account name', 'Maya Santos']],
         earn: [
            ['Basic pay', 12500],
            ['Night differential', 1250]
         ],
         blocks: [
            ['Government deductions', GOV],
            ['Taxes', [['Withholding tax', 420]]]
         ],
         gross: 13750,
         net: 12555,
         foot: [['Date printed', 'Dec 8, 2026']]
      }),
      expect: {
         employer: 'northwind call center',
         gross_pay: 13750,
         total_deductions: 1195,
         net_pay: 12555,
         sections: 2,
         period_end: '2026-11-30',
         pay_date: null,
         paid_to: null
      }
   },
   {
      file: 'payslip.pdf',
      html: slip({
         company: 'Lakeside Logistics Inc.',
         name: 'Dennis Halimbawa',
         period: 'December 1, 2026 to December 15, 2026',
         head: [
            ['Date credited', 'December 18, 2026'],
            ['Bank', 'Union Bank of the Philippines']
         ],
         earn: [
            ['Basic pay', 11000],
            ['Holiday pay', 800]
         ],
         blocks: [
            ['Government deductions', GOV],
            ['Other deductions', [['Canteen', 340]]]
         ],
         gross: 11800,
         net: 10685
      }),
      expect: {
         employer: 'lakeside logistics',
         gross_pay: 11800,
         total_deductions: 1115,
         net_pay: 10685,
         sections: 2,
         period_end: '2026-12-15',
         pay_date: '2026-12-18',
         paid_to: 'union'
      }
   },
   {
      // Not a payslip: the history read must not change with the new words.
      file: 'gcash-history.png',
      html: `<h2>GCash</h2><p class="c">Transaction History · Carla Demo · Nov 1 - Nov 30, 2026</p><table>${rows([
         ['Nov 2 · Send Money to JU*N D.', '-3,500.00'],
         ['Nov 5 · Received from BRIGHT BAKERY INC', '+9,225.00'],
         ['Nov 6 · Pay Bills MERALCO', '-1,250.00'],
         ['Nov 12 · Pay QR SARI STORE', '-240.00'],
         ['Nov 20 · Received from BRIGHT BAKERY INC', '+9,225.00'],
         ['Nov 28 · Send Money to ME*Y R.', '-2,000.00']
      ])}</table>`,
      expect: {
         employer: null,
         gross_pay: null,
         total_deductions: null,
         net_pay: null,
         sections: 0,
         pay_date: null,
         paid_to: null,
         transactions: 6,
         money_in: 18450
      }
   }
];

const CSS = `body{font:15px Arial;margin:24px;width:430px;color:#111;background:#fff}h2{margin:0;text-align:center}
.c{text-align:center;margin:4px 0 14px}h4{margin:14px 0 4px}table{width:100%;border-collapse:collapse}td{padding:4px;border-bottom:1px solid #ddd}
.r{text-align:right}.t td{font-weight:bold;border-top:1px solid #333}.net td{font-size:18px}.cols{display:flex;gap:14px}.cols>div{flex:1;font-size:12px}`;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 478, height: 700 }, deviceScaleFactor: 2 });
for (const s of SAMPLES) {
   await page.setContent(`<meta charset="utf-8"><style>${CSS}</style>${s.html}`);
   if (s.file.endsWith('.pdf')) await page.pdf({ path: join(out, s.file), format: 'A5', printBackground: true });
   else await page.screenshot({ path: join(out, s.file), fullPage: true });
}
await browser.close();
writeFileSync(join(out, 'expected.json'), JSON.stringify(Object.fromEntries(SAMPLES.map((s) => [s.file, s.expect])), null, 2));
console.log(`${SAMPLES.length} samples in ${out}`);
