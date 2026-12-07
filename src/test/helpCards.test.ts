// "Help Moodeng say yes" (evidence spec phase 4): the pure card picker. Made-up borrowers only.
import { describe, expect, it } from 'vitest';

import { SEND_DIRECT } from '@/app/documents/incomeDocKinds';
import {
   CHECKLIST,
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
const facts = (over: Partial<HelpFacts> = {}): HelpFacts => ({ ...HELP_FACTS_OFF, on: true, month: '2026-11', ...over });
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
         bill: 'yes',
         gscore: true,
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
         bill: false,
         gscore: true,
         job: true,
         jobStart: false,
         pay: true,
         hidden: ['history']
      });
      expect(parseHelpFacts({ on: true, month: '2026-13' }).month).toBeNull();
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

   it('nothing on file: the history card, with GCash when nothing else is known', () => {
      const v = view(facts());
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
      expect(v.done).toEqual([]);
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
      const v = view(facts({ payslip: 'half', history: true }));
      expect(v.kind).toBe('cards');
      if (v.kind !== 'cards') return;
      expect(v.open.map((c) => [c.id, c.title, c.button, c.to])).toEqual([
         ['other_half', 'Send the other half of **November**', 'Add payslip', '/documents?again=1&send=payslip']
      ]);
      expect(v.done).toEqual([{ id: 'history', label: 'A month of history' }]);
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
      const v = view(facts({ payslip: 'full' }));
      expect(v.kind === 'cards' && v.open.map((c) => c.id)).toEqual(['history']);
      expect(v.kind === 'cards' && v.done).toEqual([{ id: 'other_half', label: 'Your pay for November' }]);
      expect(openIds(facts({ payslip: 'none' }))).toEqual(['history']);
   });

   it('a history the team marked off (e.g. betting in it) is on file: never asked again', () => {
      // The server answers history: true for any readable month, whatever it shows (an 'off' claim is not missing).
      expect(openIds(facts({ history: true }))).toEqual([]);
   });

   it('bill and GScore: rows in the table, never shown while no place can take them', () => {
      const bill = HELP_CARDS.find((r) => r.id === 'bill')!;
      const gscore = HELP_CARDS.find((r) => r.id === 'gscore')!;
      expect(bill.to).toBeNull();
      expect(gscore.to).toBeNull();
      expect(openIds(facts({ payLands: 'gcash' }))).toEqual(['history']);
      // Their words are ready for when they can be shown
      const ctx = { facts: facts(), month: '2026-11', lang: 'en' as const };
      expect(bill.title(ctx)).toBe('Take a photo of your **electric bill**');
      expect(gscore.title(ctx)).toBe('Take a screenshot of your **GScore**');
      // GScore applies to GCash users only
      expect(gscore.applies(facts({ payLands: 'gcash' }))).toBe(true);
      expect(gscore.applies(facts({ payLands: null, sentApp: 'gcash' }))).toBe(true);
      expect(gscore.applies(facts({ payLands: 'maya', sentApp: 'gcash' }))).toBe(false);
      expect(gscore.applies(facts({ payLands: 'bank' }))).toBe(false);
      // Once a place exists, they show in order after history and the other half
      const live = HELP_CARDS.map((r) => ({ ...r, to: r.to ?? (() => '/somewhere') }));
      const v = view(facts({ history: true, payLands: 'gcash' }), 'en', { rows: live });
      expect(v.kind === 'cards' && v.open.map((c) => c.id)).toEqual(['bill', 'gscore']);
   });

   it('Not now hides that card only (server list, or just tapped)', () => {
      expect(openIds(facts({ payslip: 'half', hidden: ['history'] }))).toEqual(['other_half']);
      const v = view(facts({ payslip: 'half' }), 'en', { hiddenNow: ['other_half'] });
      expect(v.kind === 'cards' && v.open.map((c) => c.id)).toEqual(['history']);
   });

   it('everything left is behind Not now: nothing at all (no empty box)', () => {
      expect(view(facts({ hidden: ['history'] }))).toEqual({ kind: 'none' });
      expect(view(facts({ payslip: 'half', history: true }), 'en', { hiddenNow: ['other_half'] })).toEqual({ kind: 'none' });
   });

   it('all done: the checked list, only the rows on file for them', () => {
      const v = view(facts({ history: true, job: true, pay: true, payLands: 'gcash', payslip: 'full' }));
      expect(v).toEqual({
         kind: 'all_done',
         checklist: [
            { id: 'job', label: 'Your job' },
            { id: 'pay', label: 'Your pay' },
            { id: 'pay_lands', label: 'Where it lands' },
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
   it('every link opens the Documents page straight on a document it knows', () => {
      for (const f of [facts(), facts({ payLands: 'maya' }), facts({ payLands: 'bank' }), facts({ payslip: 'half' })]) {
         const v = view(f);
         for (const card of v.kind === 'cards' ? v.open : []) {
            const url = new URL(card.to, 'https://moodeng.app');
            expect(url.pathname).toBe('/documents');
            expect(url.searchParams.get('again')).toBe('1');
            expect(Object.keys(SEND_DIRECT)).toContain(url.searchParams.get('send'));
         }
      }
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
