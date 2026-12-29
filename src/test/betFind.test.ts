// Betting in a file from a proof link: the Gambling row, "What doesn't add up" and the truth funnel all say it.
import { describe, expect, it } from 'vitest';

import { truthFunnel } from '@/app/admin/truthFunnelModel';
import type { Dossier } from '@/app/admin/user/userDossierModel';

import { betsSeen, linkBet, paperSeen, passedByPerson, statementSeen } from '../../supabase/functions/_shared/betFind';
import { type DoubtInput, doubtPostLines, notAddingUp } from '../../supabase/functions/_shared/notAddingUp';

const AT = '2026-12-22T10:00:00.000Z';
const find = (over: object = {}) => ({
   at: AT,
   names: [
      { name: 'TestPlay', count: 9 },
      { name: 'TestBingo', count: 1 }
   ],
   php: 1390,
   open: 0,
   lines: ['2026-12-03 Payment to TestPlay 150.00 20.00'],
   paths: ['t/wallet/a.pdf'],
   from: '2026-12-03',
   to: '2026-12-11',
   counts: true,
   ...over
});
const link = (over: object = {}, row: object = {}) => ({
   bet_find: find(over),
   items: [{ id: 'wallet', label: 'GCash or Maya history' }],
   files: [{ item: 'wallet', path: 't/wallet/a.pdf' }],
   review: null as 'ok' | 'ask_again' | null,
   reviewed_by: null as string | null,
   reviewed_at: null as string | null,
   ...row
});
const WORDS = 'TestPlay (9 lines), TestBingo (1 line), ₱1,390 bet in all (3 Dec to 11 Dec), in the GCash or Maya history they sent';

describe('what a proof link shows', () => {
   it('names, how often, how much, which days, which paper', () => {
      expect(linkBet(link())).toEqual({
         from: 'link',
         text: WORDS,
         big: true,
         unsure: false,
         paths: ['t/wallet/a.pdf'],
         origin: 'proof_request'
      });
   });
   it('under ₱1,000 or not read is not the big one', () => {
      expect(linkBet(link({ php: 200 }))).toMatchObject({ big: false, unsure: false });
      expect(linkBet(link({ php: 0, open: 3 }))).toMatchObject({ big: false, text: expect.stringContaining('amount not read') });
   });
   it('another name, or only the AI says so: a person looks', () => {
      const other = linkBet(link({ counts: false, other_name: true }));
      expect(other).toMatchObject({ big: false, unsure: true, text: expect.stringContaining('another person’s name') });
      expect(linkBet(link({ names: [], maybe: ['Lucky Test'], php: 0, counts: false }))).toMatchObject({
         unsure: true,
         text: expect.stringContaining('May be betting: Lucky Test')
      });
   });
   it('nothing found, not checked yet, or odd data: nothing', () => {
      expect(linkBet(link({ names: [], php: 0, counts: false }))).toBeNull();
      expect(linkBet(link({}, { bet_find: null }))).toBeNull();
      expect(linkBet({ bet_find: 'x' })).toBeNull();
   });
   it('a person’s "Looks good" after it settles it, "Papers pass" does not', () => {
      const ok = { review: 'ok', reviewed_at: '2026-12-22T11:00:00Z' };
      expect(passedByPerson(link({}, { ...ok, reviewed_by: 'Mia' }))).toBe(true);
      expect(passedByPerson(link({}, { ...ok, reviewed_by: 'Papers pass' }))).toBe(false);
      expect(passedByPerson(link({}, { ...ok, reviewed_by: 'Papers last check' }))).toBe(false);
      expect(passedByPerson(link({}, { ...ok, reviewed_by: 'Mia', reviewed_at: '2026-12-22T09:00:00Z' }))).toBe(false);
      expect(passedByPerson(link())).toBe(false);
   });
});

describe('the other two places', () => {
   it('a 30-day history and proof of income', () => {
      expect(
         statementSeen({ bet_names: ['TestPlay'], bet_total_php: 3000, files: [{ path: 'u/1.jpg' }], status: 'complete' })
      ).toMatchObject({
         big: true,
         paths: ['u/1.jpg']
      });
      expect(statementSeen({ bet_names: ['casino'], bet_total_php: 3000 })).toMatchObject({ big: false, unsure: true });
      expect(statementSeen({ bet_names: [] })).toBeNull();
      const flags = [{ code: 'gambling', severity: 'red', detail: '🎰 Gambling in the history: 3 lines (TestPlay 3).' }];
      expect(paperSeen({ flags })).toMatchObject({
         big: true,
         text: 'Gambling in the history: 3 lines (TestPlay 3), in the proof of income they sent'
      });
      expect(paperSeen({ flags, decision: 'approved', decided_by: 'Mia' })).toBeNull();
      expect(paperSeen({ flags, decision: 'approved', decided_by: 'auto' })).not.toBeNull();
   });
   it('a name only the AI calls betting is a question, in every place the finds are shown', () => {
      const maybe = (detail: string) => [{ code: 'gambling_maybe', severity: 'orange', detail }];
      const flags = maybe('🎰 May be betting, not on our list: Perya Go. Please look at the photos.');
      const seen = paperSeen({ flags, files: [{ path: 'u/1.jpg' }] });
      expect(seen).toMatchObject({
         big: false,
         unsure: true,
         paths: ['u/1.jpg'],
         text: 'May be betting, not on our list: Perya Go, in the proof of income they sent'
      });
      expect(paperSeen({ flags: maybe('🎰 Our backup reader saw Perya Go on the photos. It can misread a word: please open them and look.') })?.text).toBe(
         'Our backup reader saw Perya Go on the photos, in the proof of income they sent'
      );
      expect(
         paperSeen({ flags: maybe('🎰 They told us a betting site themselves: Perya Go. They wrote “I play there”. Please ask how much and how often.') })?.text
      ).toBe('They told us a betting site themselves: Perya Go. They wrote “I play there”');
      // A name from the list says it all; a person who approved the paper has looked.
      expect(paperSeen({ flags: [...flags, { code: 'gambling', severity: 'red', detail: 'Gambling in the history: 1 line (TestPlay 1).' }] })).toMatchObject({ big: true, unsure: false });
      expect(paperSeen({ flags, decision: 'approved', decided_by: 'Mia' })).toBeNull();
   });
   it('a part that did not load is never "nothing found"', () => {
      expect(betsSeen({ links: null, statements: [], papers: [] })).toBeNull();
      expect(betsSeen({ links: [], statements: [], papers: [] })).toEqual([]);
      expect(betsSeen({ links: [link({ php: 100 }), link()], statements: null, papers: [] })?.map((b) => b.big)).toEqual([true, false]);
   });
});

describe('What doesn’t add up', () => {
   const base: DoubtInput = {
      now: Date.parse(AT),
      idName: null,
      evidence: [],
      docs: [],
      scans: [],
      loanForm: undefined,
      signUp: undefined,
      calls: [],
      video: undefined
   };
   it('is the first line, opens the paper, and goes in the post', () => {
      const d = notAddingUp({ ...base, bets: betsSeen({ links: [link()], statements: [], papers: [] }) });
      expect(d.lines[0]).toMatchObject({
         topic: 'gambling',
         label: 'Gambling',
         text: `${WORDS}.`,
         file: { kind: 'paper', path: 't/wallet/a.pdf', origin: 'proof_request' }
      });
      expect(doubtPostLines(d)[0]).toContain('• Gambling: TestPlay (9 lines)');
   });
   it('says clear only when all was looked at', () => {
      expect(notAddingUp({ ...base, bets: [] }).clear).toContain('gambling');
      expect(notAddingUp({ ...base, bets: null }).unread).toContain('gambling');
   });
});

describe('truth funnel', () => {
   const d = {
      user: { id: 'u', monthly_income: null, market: 'ph' },
      loans: [],
      income_docs: [],
      call_screenings: [],
      call_transcripts: [],
      access_requests: [],
      kyc_declines: [],
      no_shows: [],
      identities: [],
      prescreens: []
   } as unknown as Dossier;
   const row = { status: 'submitted', created_at: AT, submitted_at: AT, ai_read: { lines: ['x'], worry: 'some' } } as const;
   const step = (over: object, r: object = {}) =>
      truthFunnel(d, [{ ...row, ...link(over, r) } as never], Date.parse(AT)).find((s) => s.key === 'asked');
   it('₱1,000 or more is red, with what was found and the paper', () => {
      expect(step({})).toMatchObject({
         status: 'flag',
         evidence: expect.stringContaining('Gambling found'),
         reasons: [`🔴 ${WORDS}`],
         file: { path: 't/wallet/a.pdf' }
      });
   });
   it('a little is amber; a person’s OK settles it', () => {
      expect(step({ php: 100 })).toMatchObject({ status: 'check', evidence: expect.stringContaining('Some betting') });
      const ok = step({}, { review: 'ok', reviewed_by: 'Mia', reviewed_at: '2026-12-22T11:00:00Z' });
      expect(ok?.status).toBe('proven');
      expect(ok?.reasons).toBeUndefined();
   });
});
