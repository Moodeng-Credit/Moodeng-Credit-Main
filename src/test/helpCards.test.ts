// "Help Moodeng say yes" (evidence spec phase 4): the pure card picker. Made-up borrowers only.
import { describe, expect, it } from 'vitest';

import { SEND_DIRECT } from '@/app/documents/incomeDocKinds';
import {
   CHECKLIST,
   gotItIn,
   HELP_CARDS,
   HELP_COPY,
   HELP_FACTS_OFF,
   type HelpCardRow,
   type HelpFacts,
   type HelpLanguage,
   historyApp,
   lastFullMonthManila,
   openHelpCards,
   parseHelpFacts
} from '@/lib/evidence/helpCards';

const TODAY = new Date('2026-12-07T03:00:00Z');
// A pay paper is on file unless a case says otherwise (the pay paper card has its own cases).
const facts = (over: Partial<HelpFacts> = {}): HelpFacts => ({ ...HELP_FACTS_OFF, on: true, month: '2026-11', payPaper: true, ...over });
const view = (f: HelpFacts, lang: HelpLanguage = 'en', extra: Partial<Parameters<typeof openHelpCards>[0]> = {}) =>
   openHelpCards({ facts: f, lang, today: TODAY, ...extra });
const openIds = (f: HelpFacts) => {
   const v = view(f);
   return v.kind === 'cards' ? v.open.map((c) => c.id) : [];
};

describe('parseHelpFacts', () => {
   it('anything but on: true is off', () => {
      for (const raw of [null, undefined, 'on', [], { on: 'true' }, { on: false, history: true }])
         expect(parseHelpFacts(raw)).toEqual(HELP_FACTS_OFF);
   });
   it('reads the server answer and drops unknown values', () => {
      const f = parseHelpFacts({
         on: true,
         month: '2026-11',
         pay_lands: 'gcash',
         sent_app: 'paypal',
         history: true,
         payslip: 'weird',
         pay_paper: 'yes',
         bill: 'yes',
         gscore: true,
         gscore_call: 'yes',
         job: true,
         job_start: false,
         pay: true,
         hidden: ['history', 'selfie', 3]
      });
      expect(f).toEqual({
         on: true,
         month: '2026-11',
         payLands: 'gcash',
         sentApp: null,
         history: true,
         payslip: 'none',
         payPaper: false,
         bill: false,
         gscore: true,
         gscoreCall: false,
         job: true,
         jobStart: false,
         pay: true,
         hidden: ['history']
      });
      expect(parseHelpFacts({ on: true, month: '2026-13' }).month).toBeNull();
   });
});

describe('the pay paper card', () => {
   it('reads pay_paper only when it is true', () => {
      expect(parseHelpFacts({ on: true, pay_paper: true }).payPaper).toBe(true);
      expect(parseHelpFacts({ on: true }).payPaper).toBe(false);
   });
   it('history on file, no pay paper: the payslip card, then the bill', () => {
      const v = view(facts({ history: true, payPaper: false, payLands: 'bank' }));
      expect(v.kind).toBe('cards');
      if (v.kind !== 'cards') return;
      expect(v.open.map((c) => [c.id, c.title, c.button, c.to, c.send])).toEqual([
         ['pay_paper', 'Send your **payslip**', 'Send payslip', '/documents?again=1&send=payslip', null],
         ['bill', 'Take a photo of your **electric bill**', 'Take photo', null, 'bill']
      ]);
      // A COE or contract sent alone is kept as a pay paper (2026-12-14): the card says it works too.
      expect(v.open[0].why).toBe('A payslip shows what your job pays. No payslip? A COE or client contract works too.');
      expect(v.done).toEqual([{ id: 'history', label: 'A month of history' }]);
   });
   it('nothing on file: history first, then the payslip', () => {
      expect(openIds(facts({ payPaper: false }))).toEqual(['history', 'pay_paper']);
   });
   it('a pay paper on file: a "Got it" row, never asked', () => {
      const v = view(facts({ history: true, payPaper: true }));
      expect(v.kind === 'cards' && v.open.map((c) => c.id)).toEqual(['bill']);
      expect(v.kind === 'cards' && v.done).toContainEqual({ id: 'pay_paper', label: 'A paper that shows your pay' });
   });
   it('a payslip for the month: the other-half card takes over (no payslip card, no second row)', () => {
      const v = view(facts({ history: true, payslip: 'half', payPaper: true }));
      expect(v.kind === 'cards' && v.open.map((c) => c.id)).toEqual(['other_half', 'bill']);
      expect(v.kind === 'cards' && v.done.map((d) => d.id)).toEqual(['history']);
   });
   it('"Not now" hides it; Filipino words', () => {
      expect(openIds(facts({ history: true, payPaper: false, hidden: ['pay_paper'] }))).toEqual(['bill']);
      const v = view(facts({ history: true, payPaper: false }), 'fil');
      expect(v.kind === 'cards' && v.open[0].title).toBe('I-send ang **payslip** mo');
   });
});

describe('months in Manila', () => {
   it('the last full month, by the Manila date', () => {
      expect(lastFullMonthManila(new Date('2026-12-07T03:00:00Z'))).toBe('2026-11');
      // 1 Jan 00:30 in Manila is still 31 Dec in UTC
      expect(lastFullMonthManila(new Date('2026-12-31T16:30:00Z'))).toBe('2026-12');
      expect(lastFullMonthManila(new Date('2026-01-15T00:00:00Z'))).toBe('2025-12');
   });
   it('the server month wins; today is the fallback', () => {
      const a = view(facts({ month: '2026-10' }));
      expect(a.kind === 'cards' && a.open[0].title).toBe('Send your **GCash history** for **October**');
      const b = view(facts({ month: null }));
      expect(b.kind === 'cards' && b.open[0].title).toBe('Send your **GCash history** for **November**');
   });
});

describe('openHelpCards', () => {
   it('switch off (or not loaded): nothing', () => {
      expect(view(HELP_FACTS_OFF)).toEqual({ kind: 'none' });
   });

   it('nothing on file: the history card first, with GCash when nothing else is known; then the bill', () => {
      expect(openIds(facts())).toEqual(['history', 'bill']);
      const v = view(facts({ bill: true }));
      expect(v.kind).toBe('cards');
      if (v.kind !== 'cards') return;
      expect(v.open).toHaveLength(1);
      expect(v.open[0]).toMatchObject({
         id: 'history',
         title: 'Send your **GCash history** for **November**',
         button: 'Send GCash history',
         to: '/documents?again=1&send=wallet_history',
         why: 'A full month of history helps Moodeng raise your limit sooner.'
      });
      expect(v.open[0].sheet.length).toBeLessThanOrEqual(3);
      expect(v.done).toEqual([
         { id: 'pay_paper', label: 'A paper that shows your pay' },
         { id: 'bill', label: 'One bill' }
      ]);
   });

   it('the app: where pay lands, else what they sent, else GCash (cash has no app)', () => {
      expect(historyApp({ payLands: 'maya', sentApp: 'gcash' })).toBe('maya');
      expect(historyApp({ payLands: 'bank', sentApp: null })).toBe('bank');
      expect(historyApp({ payLands: 'cash', sentApp: 'maya' })).toBe('maya');
      expect(historyApp({ payLands: null, sentApp: 'bank' })).toBe('bank');
      expect(historyApp({ payLands: 'cash', sentApp: null })).toBe('gcash');
      const v = view(facts({ payLands: 'bank' }));
      expect(v.kind === 'cards' && v.open[0].title).toBe('Send your **bank statement** for **November**');
      expect(v.kind === 'cards' && v.open[0].to).toBe('/documents?again=1&send=bank_statement');
   });

   it('half a month of payslips: the other half, after history (two cards at most)', () => {
      expect(openIds(facts({ payslip: 'half' }))).toEqual(['history', 'other_half']);
      const v = view(facts({ payslip: 'half', history: true, bill: true }));
      expect(v.kind).toBe('cards');
      if (v.kind !== 'cards') return;
      expect(v.open.map((c) => [c.id, c.title, c.button, c.to])).toEqual([
         ['other_half', 'Send the other half of **November**', 'Add payslip', '/documents?again=1&send=payslip']
      ]);
      expect(v.done).toEqual([
         { id: 'history', label: 'A month of history' },
         { id: 'bill', label: 'One bill' }
      ]);
   });

   it('never more than two open cards, most useful first', () => {
      const always = (id: HelpCardRow['id']): HelpCardRow => ({
         ...HELP_CARDS.find((r) => r.id === id)!,
         applies: () => true,
         done: () => false,
         to: () => '/x'
      });
      const rows = [always('history'), always('other_half'), always('bill'), always('gscore')];
      const v = view(facts(), 'en', { rows });
      expect(v.kind === 'cards' && v.open.map((c) => c.id)).toEqual(['history', 'other_half']);
   });

   it('a whole month of payslips: no card, a "Got it" row', () => {
      const v = view(facts({ payslip: 'full', bill: true }));
      expect(v.kind === 'cards' && v.open.map((c) => c.id)).toEqual(['history']);
      expect(v.kind === 'cards' && v.done).toEqual([
         { id: 'other_half', label: 'Your pay for November' },
         { id: 'bill', label: 'One bill' }
      ]);
      expect(openIds(facts({ payslip: 'none', bill: true }))).toEqual(['history']);
   });

   it('a history the team marked off (e.g. betting in it) is on file: never asked again', () => {
      // The server answers history: true for any readable month, whatever it shows (an 'off' claim is not missing).
      expect(openIds(facts({ history: true, bill: true }))).toEqual([]);
   });

   it('bill and GScore: the dashboard send sheet takes them (no link), after history and the other half', () => {
      const bill = HELP_CARDS.find((r) => r.id === 'bill')!;
      const gscore = HELP_CARDS.find((r) => r.id === 'gscore')!;
      expect(bill.to).toBeNull();
      expect(gscore.to).toBeNull();
      expect(bill.send).toBe('bill');
      expect(gscore.send).toBe('gscore');
      // Two cards at most, most useful first: history before the bill
      expect(openIds(facts({ payLands: 'gcash' }))).toEqual(['history', 'bill']);
      const ctx = { facts: facts(), month: '2026-11', lang: 'en' as const };
      expect(bill.title(ctx)).toBe('Take a photo of your **electric bill**');
      expect(gscore.title(ctx)).toBe('Take a screenshot of your **GScore**');
      // GScore applies to GCash users only
      expect(gscore.applies(facts({ payLands: 'gcash' }))).toBe(true);
      expect(gscore.applies(facts({ payLands: null, sentApp: 'gcash' }))).toBe(true);
      expect(gscore.applies(facts({ payLands: 'maya', sentApp: 'gcash' }))).toBe(false);
      expect(gscore.applies(facts({ payLands: 'bank' }))).toBe(false);
      const v = view(facts({ history: true, payLands: 'gcash' }));
      expect(v.kind === 'cards' && v.open.map((c) => [c.id, c.to, c.send])).toEqual([
         ['bill', null, 'bill'],
         ['gscore', null, 'gscore']
      ]);
      // Not a GCash user: no GScore card
      expect(openIds(facts({ history: true, payLands: 'maya' }))).toEqual(['bill']);
   });

   it('GScore "in the call" on the dashboard: the card goes, no Got it row, never All set (a read later still counts)', () => {
      expect(openIds(facts({ history: true, payLands: 'gcash', bill: true, gscoreCall: true }))).toEqual([]);
      const v = view(facts({ history: true, payLands: 'gcash', bill: true, gscoreCall: true, job: true }));
      expect(v).toEqual({ kind: 'none' });
      const other = view(facts({ payLands: 'gcash', bill: true, gscoreCall: true }));
      expect(other.kind === 'cards' && other.open.map((c) => c.id)).toEqual(['history']);
      expect(other.kind === 'cards' && other.done.map((d) => d.id)).toEqual(['pay_paper', 'bill']);
      const read = view(facts({ history: true, payLands: 'gcash', gscore: true, gscoreCall: true }));
      expect(read.kind === 'cards' && read.done.map((d) => d.id)).toEqual(['history', 'pay_paper', 'gscore']);
   });

   it('sent and read just now: a "Got it" row at once (doneNow), before the server answers', () => {
      const v = view(facts({ history: true, payLands: 'gcash' }), 'en', { doneNow: ['bill'] });
      expect(v.kind === 'cards' && v.open.map((c) => c.id)).toEqual(['gscore']);
      expect(v.kind === 'cards' && v.done.map((d) => [d.id, d.label])).toEqual([
         ['history', 'A month of history'],
         ['pay_paper', 'A paper that shows your pay'],
         ['bill', 'One bill']
      ]);
   });

   it('All set needs the bill (and the GScore for GCash users); behind Not now = nothing, never All set', () => {
      const base = { history: true, job: true, pay: true, payslip: 'full' as const };
      expect(view(facts({ ...base, payLands: 'maya' })).kind).toBe('cards');
      expect(view(facts({ ...base, payLands: 'maya', bill: true })).kind).toBe('all_done');
      expect(view(facts({ ...base, payLands: 'gcash', bill: true })).kind).toBe('cards');
      expect(view(facts({ ...base, payLands: 'gcash', bill: true, gscore: true })).kind).toBe('all_done');
      expect(view(facts({ ...base, payLands: 'gcash', bill: true, hidden: ['gscore'] }))).toEqual({ kind: 'none' });
      expect(view(facts({ ...base, payLands: 'maya', hidden: ['bill'] }))).toEqual({ kind: 'none' });
      const now = view(facts({ ...base, payLands: 'maya' }), 'en', { doneNow: ['bill'] });
      expect(now.kind === 'all_done' && now.checklist.map((c) => c.id)).toContain('bill');
   });

   it('Not now hides that card only (server list, or just tapped)', () => {
      expect(openIds(facts({ payslip: 'half', hidden: ['history'] }))).toEqual(['other_half', 'bill']);
      const v = view(facts({ payslip: 'half' }), 'en', { hiddenNow: ['other_half'] });
      expect(v.kind === 'cards' && v.open.map((c) => c.id)).toEqual(['history', 'bill']);
   });

   it('everything left is behind Not now: nothing at all (no empty box)', () => {
      expect(view(facts({ hidden: ['history', 'bill'] }))).toEqual({ kind: 'none' });
      expect(view(facts({ payslip: 'half', history: true }), 'en', { hiddenNow: ['other_half', 'bill'] })).toEqual({ kind: 'none' });
   });

   it('all done: the checked list, only the rows on file for them', () => {
      const v = view(facts({ history: true, job: true, pay: true, payLands: 'gcash', payslip: 'full', bill: true, gscore: true }));
      expect(v).toEqual({
         kind: 'all_done',
         checklist: [
            { id: 'job', label: 'Your job' },
            { id: 'pay', label: 'Your pay' },
            { id: 'pay_lands', label: 'Where it lands' },
            { id: 'bill', label: 'One bill' },
            { id: 'history', label: 'A month of history' }
         ]
      });
      const all = view(facts({ history: true, job: true, jobStart: true, pay: true, payLands: 'maya', bill: true }));
      expect(all.kind === 'all_done' && all.checklist.map((c) => c.label)).toEqual([
         'Your job',
         'When you started',
         'Your pay',
         'Where it lands',
         'One bill',
         'A month of history'
      ]);
   });

   it('Filipino', () => {
      const v = view(facts({ payslip: 'half' }), 'fil');
      expect(v.kind === 'cards' && v.open.map((c) => c.title)).toEqual([
         'I-send ang **GCash history** mo para sa **Nobyembre**',
         'I-send ang kabilang kalahati ng **Nobyembre**'
      ]);
   });

   it('deterministic', () => {
      const f = facts({ payslip: 'half', payLands: 'maya' });
      expect(view(f)).toEqual(view(f));
   });
});

describe('where the buttons go', () => {
   it('every link opens the Documents page straight on a document it knows; the rest open the send sheet', () => {
      for (const f of [
         facts(),
         facts({ payLands: 'maya' }),
         facts({ payLands: 'bank' }),
         facts({ payslip: 'half' }),
         facts({ history: true, payLands: 'gcash' })
      ]) {
         const v = view(f);
         for (const card of v.kind === 'cards' ? v.open : []) {
            if (card.to === null) {
               expect(['bill', 'gscore']).toContain(card.send);
               continue;
            }
            expect(card.send).toBeNull();
            const url = new URL(card.to, 'https://moodeng.app');
            expect(url.pathname).toBe('/documents');
            expect(url.searchParams.get('again')).toBe('1');
            expect(Object.keys(SEND_DIRECT)).toContain(url.searchParams.get('send'));
         }
      }
   });
});

describe('Bahasa, Thai and Vietnamese', () => {
   it('titles are whole sentences in the app language, the rest stays English for the page translation', () => {
      const title = (locale: 'id' | 'th' | 'vi', f: HelpFacts) => {
         const v = view(f, 'en', { locale });
         return v.kind === 'cards' ? v.open[0].title : '';
      };
      expect(title('id', facts())).toBe('Kirim **riwayat GCash** bulan **November**');
      expect(title('th', facts({ payLands: 'bank' }))).toBe('ส่ง**รายการเดินบัญชี** ของเดือน**พฤศจิกายน**');
      expect(title('vi', facts({ month: '2026-12' }))).toBe('Gửi **lịch sử GCash** của **tháng Mười Hai**');
      const v = view(facts(), 'en', { locale: 'id' });
      expect(v.kind === 'cards' && v.open[0].button).toBe('Send GCash history');
   });
   it('"Got it" on a finished row means received', () => {
      expect((['en', 'fil', 'id', 'th', 'vi'] as const).map(gotItIn)).toEqual([
         'Got it',
         'Natanggap na',
         'Sudah diterima',
         'ได้รับแล้ว',
         'Đã nhận'
      ]);
   });
});

describe('borrower words', () => {
   const ctxs = (['en', 'fil'] as const).flatMap((lang) =>
      [facts(), facts({ payLands: 'maya' }), facts({ payLands: 'bank' })].map((f) => ({ facts: f, month: '2026-11', lang }))
   );
   const all: string[] = [
      ...Object.values(HELP_COPY).flatMap((x) => [x.en, x.fil]),
      ...HELP_CARDS.flatMap((r) => [
         r.why.en,
         r.why.fil,
         ...r.sheet.flatMap((s) => [s.en, s.fil]),
         ...ctxs.flatMap((c) => [r.title(c), r.button(c), r.doneLabel(c)])
      ]),
      ...CHECKLIST.flatMap((c) => [c.label.en, c.label.fil])
   ];

   // George's banned words (evidence spec section 1 + the phase 4 brief). "GScore" (the GCash product) is the one exception.
   const BANNED = /gambl|sugal|desperate|lying|loan shark|wallet|pitaka|score|tier|rejected/i;
   it('never says a banned word (GScore allowed)', () => {
      expect(all.length).toBeGreaterThan(40);
      for (const s of all) expect(s.replace(/GScore/g, ''), s).not.toMatch(BANNED);
   });

   it('never a count, meter or progress', () => {
      for (const s of all) expect(s, s).not.toMatch(/\d+\s*(of|sa)\s*\d+|%|progress|meter/i);
   });

   it('the lock line is the agreed sentence (no "share", no "only we see it")', () => {
      expect(HELP_COPY.lock.en).toBe('We never post it or show it to anyone outside our team.');
      for (const s of all) expect(s, s).not.toMatch(/never share|only (we|the moodeng team) see/i);
   });

   it('never promises approval or an amount', () => {
      for (const s of all) expect(s, s).not.toMatch(/guarantee|you will get|approved|₱|\$/i);
   });

   it('every Why? sheet is 3 lines at most', () => {
      for (const r of HELP_CARDS) expect(r.sheet.length).toBeLessThanOrEqual(3);
   });
});
