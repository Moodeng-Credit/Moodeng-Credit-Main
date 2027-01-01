import { describe, expect, it } from 'vitest';

import {
   answerLines,
   bkkWhen,
   docViews,
   filterCounts,
   handleOf,
   inFilter,
   nameMatch,
   readLines,
   statusOf,
   toDetail,
   toListRows,
   userRowText
} from '@/app/admin/incomeCheck/incomeCheckModel';
import {
   DETAIL_BETTING,
   DETAIL_FUTURE,
   DETAIL_HALF,
   DETAIL_MISMATCH,
   DETAIL_NOT_YET,
   DETAIL_OFF_ROUTE,
   DETAIL_PASSED,
   DETAIL_PROOF_RIGHT,
   DETAIL_STANDARD_APP,
   DETAIL_UNREADABLE,
   FIX_IDS,
   LIST_ROWS,
   NOW,
   PEOPLE,
   PEOPLE_PASSED
} from '@/test/incomeCheckFixtures';

describe('income check adapter: the list', () => {
   const rows = toListRows(LIST_ROWS, PEOPLE);

   it('keeps the server order and every row with an id', () => {
      expect(rows.map((r) => r.id)).toEqual([FIX_IDS.half, FIX_IDS.mismatch, FIX_IDS.passed, FIX_IDS.notYet, FIX_IDS.future]);
      expect(toListRows([{ outcome: 'held' }, null, 'x'], [])).toEqual([]);
      expect(toListRows(null, null)).toEqual([]);
   });

   it('shows the handle, else the display name, else a short id; never more', () => {
      expect(rows[0].handle).toBe('@test_half');
      expect(rows[1].handle).toBe('Test Mismatch');
      expect(rows[2].handle).toBe('@test_passed');
      expect(rows[3].handle).toBe(`No account yet · ${FIX_IDS.notYet.slice(0, 8)}`);
      expect(handleOf(undefined, '00000000-aaaa', 'x')).toBe('Account 00000000');
   });

   it('said vs shown: a different band is a mismatch, the same band is not', () => {
      expect(rows[0]).toMatchObject({ saidLabel: '₱20–25k', shownPhp: 12000, mismatch: true, tier: '₱10–14k', group: 'g2', groupLabel: 'Tier 2 · STARTER' });
      expect(rows[2]).toMatchObject({ shownPhp: 22000, mismatch: false });
      expect(rows[3]).toMatchObject({ saidLabel: null, shownPhp: null, mismatch: false });
   });

   it('every result type gets its status', () => {
      expect(rows.map((r) => [r.status.key, r.status.label])).toEqual([
         ['needs', 'Needs a person'],
         ['held', 'Held · Good fit'],
         ['passed', 'Passed'],
         ['notyet', 'Not yet'],
         ['other', 'interview']
      ]);
      expect(statusOf('result', 'not_fit')).toMatchObject({ key: 'passed', tone: 'bad' });
      expect(statusOf('held', 'maybe').label).toBe('Held · maybe');
      expect(statusOf(null, 'pending').label).toBe('No result');
   });

   it('unknown values become plain text and bad shapes are dropped, never thrown', () => {
      const f = rows[4];
      expect(f).toMatchObject({
         saidLabel: 'b99',
         shownPhp: null,
         tier: 'tier7',
         group: 'tier-3',
         holds: [],
         flags: [],
         work: 'gig',
         finishedAt: 'not a date'
      });
      expect(bkkWhen(f.finishedAt, NOW)).toBe('—');
   });

   it('filters: needs a person / held / passed / not yet, with counts', () => {
      expect(filterCounts(rows)).toEqual({ all: 5, needs: 1, held: 2, passed: 1, notyet: 1 });
      expect(rows.filter((r) => inFilter(r, 'needs')).map((r) => r.id)).toEqual([FIX_IDS.half]);
   });

   it('Bangkok times: today, yesterday, a date', () => {
      expect(bkkWhen('2026-11-30T04:30:00Z', NOW)).toBe('Today 11:30');
      expect(bkkWhen('2026-11-29T02:00:00Z', NOW)).toBe('Yesterday 09:00');
      expect(bkkWhen('2026-11-20T02:00:00Z', NOW)).toBe('20 Nov 09:00');
   });

   it('the account page line', () => {
      expect(
         userRowText({ outcome: 'held', team_status: 'pending', group: 'g2', tier: 'b10', finished_at: '2026-11-30T04:30:00Z' }, NOW)
      ).toBe('Needs a person · Tier 2 · STARTER · band ₱10–14k · Today 11:30');
   });
});

describe('income check adapter: one applicant', () => {
   it('passed: verdict, call lines, numbers, placement as stored, the rich lending-app card', () => {
      const d = toDetail(DETAIL_PASSED, [PEOPLE_PASSED], NOW)!;
      expect(d.handle).toBe('@test_passed');
      expect(d.status.label).toBe('Passed');
      expect(d.verdict).toBe('Rules placed them in Tier 4 · GROWTH (band ₱20–25k), first loan $15.');
      expect(d.callLines).toHaveLength(2);
      expect(d.moneyIn).toMatchObject({ php: 22000, said: false });
      expect(d.costs.php).toBeNull();
      expect(d.costs.note).toBe('debts ₱1,500 · rent and bills not asked');
      expect(d.saidVsShown).toBe('Said ₱20–25k → payslip shows ₱22,000 · matches');
      expect(d.placement).toContainEqual(['Tier', 'Tier 4 · GROWTH']);
      expect(d.placement).toContainEqual(['Lending-app card', '₱20k+ version (“Other lending apps”)']);
      const app = d.answers.find((a) => a.card === 'appdebt')!;
      expect(app.title).toBe('Other lending apps');
      expect(app.value).toBe('Still owes ₱6,000 in total · why add Moodeng: My limit there is used up');
      expect(app.note).toMatch(/₱20k\+ version/);
      expect(d.nameLine).toBe('Name on the proof: TEST PASSED · matches the name they gave');
      expect(d.story.summary).toBe('The payslip fits what they said.');
      expect(d.team.autoCheck).toBe('approved · 74/100');
   });

   it('answers come in card order with the card titles', () => {
      const d = toDetail(DETAIL_PASSED, [], NOW)!;
      expect(d.answers.map((a) => a.card)).toEqual([
         'work',
         'payday',
         'worktime',
         'band',
         'proof',
         'debts',
         'appdebt',
         'purpose',
         'payback'
      ]);
      expect(d.answers[0]).toMatchObject({ title: 'What do you mainly do for money?', value: 'I have a job' });
      expect(d.answers.find((a) => a.card === 'worktime')?.value).toBe('Full-time · 5 days a week');
      expect(d.answers.find((a) => a.card === 'proof')).toMatchObject({ title: 'Show your payslips', value: '1 file sent' });
      expect(d.answers.find((a) => a.card === 'payback')?.value).toBe('From my next payday');
   });

   it('the standard lending-app card is labelled from its own list', () => {
      const d = toDetail(DETAIL_STANDARD_APP, [], NOW)!;
      const app = d.answers.find((a) => a.card === 'appdebt')!;
      expect(app.title).toBe('About the lending app');
      expect(app.value).toBe('Still owes ₱3,000 in total · why not borrow there again: My limit is used up');
      expect(app.note).toBe('Asked the standard version');
      expect(d.moneyIn).toMatchObject({ php: 12000, said: true });
      expect(d.docs).toEqual([]);
   });

   it('half-month payslip: the read is already doubled, said as such; nothing left over is red', () => {
      const d = toDetail(DETAIL_HALF, [], NOW)!;
      expect(d.status.key).toBe('needs');
      expect(d.mismatch).toBe(true);
      expect(d.verdict).toBe('Held for a person: Nothing left after rent, bills and debts.');
      const proof = d.docs[0];
      expect(proof.halfMonth).toBe(true);
      expect(proof.lines).toContain('Half a month (15 days) → about ₱12,000 a month (doubled)');
      expect(proof.tags.map((t) => t.t)).toContain('Half-month payslip');
      const bill = d.docs[1];
      expect(bill.isImage).toBe(false);
      expect(bill.lines).toEqual(expect.arrayContaining(['Amount due ₱1,240', 'Due 2026-11-20', '1 month unpaid']));
      expect(bill.tags.map((t) => t.t)).toEqual(['A little late', 'Name not visible']);
      expect(d.costs).toMatchObject({ php: 18500, note: 'rent ₱9,000 + bills ₱4,500 + debts ₱5,000' });
      expect(d.left).toMatchObject({ php: -6500, tone: 'bad', note: 'nothing left each month' });
      expect(d.answers.find((a) => a.card === 'debts')?.value).toBe('A bank or motorcycle loan · ₱5,000 a month · a payment is late');
   });

   it('mismatch with the "help us understand" card and the other account', () => {
      const d = toDetail(
         DETAIL_MISMATCH,
         [{ id: FIX_IDS.mismatch, display_name: 'Test Mismatch', team_decided_by: 'Admin A', team_decided_at: '2026-11-30T04:00:00Z' }],
         NOW
      )!;
      expect(d.status.label).toBe('Held · Good fit');
      expect(d.verdict).toBe('Held for a person: Said at least twice what the proof shows. Team: Good fit.');
      expect(d.saidVsShown).toBe('Said ₱20–25k → proof shows ₱9,000 ≠ mismatch');
      expect(d.helpCard).toBe(
         'Help us understand: said ₱20,000+, proof ₱9,000 → “It’s in another account”, then “That was sales, not what I keep” (keeps ₱12,000)'
      );
      expect(d.docs.map((x) => x.kindLabel)).toEqual(['Proof of income', 'The other account (help us understand)']);
      expect(d.docs[1].lines).toEqual(expect.arrayContaining(['→ ₱3,000 a month', 'Money in: ₱3,500 a month']));
      expect(d.answers.find((a) => a.card === 'mismatch2')?.value).toBe('That was sales, not what I keep · keeps about ₱12,000');
      expect(d.answers.find((a) => a.card === 'band')?.title).toBe('After costs, about how much is left for you?');
      expect(d.team).toMatchObject({ label: 'Good fit', reason: 'Checked on the call', by: 'Admin A' });
   });

   it('unreadable document: says so, flags it, other currency noted', () => {
      const d = toDetail(DETAIL_UNREADABLE, [], NOW)!;
      expect(d.docs[0].unreadable).toBe(true);
      expect(d.docs[0].lines[0]).toBe('Could not read it');
      expect(d.docs[0].tags.map((t) => t.t)).toEqual(['Not read', 'Other currency']);
      expect(d.holds).toEqual([{ code: 'no_read', label: 'Proof could not be read' }]);
      expect(d.saidVsShown).toBe('Said ₱14–20k → payslip not read');
      expect(d.moneyIn.note).toBe('said ₱14–20k, middle of it · payslip not read');
   });

   it('not yet: no numbers, a plain reason', () => {
      const d = toDetail(DETAIL_NOT_YET, [], NOW)!;
      expect(d.status.label).toBe('Not yet');
      expect(d.verdict).toBe('Not yet: student, no income of their own.');
      expect(d.moneyIn.php).toBeNull();
      expect(d.saidVsShown).toBe('No income of their own');
      expect(d.answers).toEqual([{ card: 'work', title: 'What do you mainly do for money?', value: 'I’m a student' }]);
   });

   it('betting: what the history shows, what they said, share of income', () => {
      const d = toDetail(DETAIL_BETTING, [], NOW)!;
      expect(d.gambling).toEqual([
         ['Found in their history', '₱2,600 · 14 payments'],
         ['“About how much a month?”', '₱500 – 2,000'],
         ['“Ever made you miss a bill?”', 'Once or twice']
      ]);
      expect(d.gamblingShare).toBe(29);
      expect(d.docs[0].tags.map((t) => t.t)).toContain('Betting seen');
      expect(d.answers.find((a) => a.card === 'billsby')?.value).toBe('Someone else · My aunt');
      expect(d.answers.find((a) => a.card === 'rent')?.value).toBe('₱2,000 a month · shares it');
      expect(d.costs.php).toBe(2000);
   });

   it('unknown future keys, options and outcomes render as plain text', () => {
      const d = toDetail(DETAIL_FUTURE, [], NOW)!;
      expect(d.status).toMatchObject({ key: 'other', label: 'interview' });
      expect(d.verdict).toBe('Result: interview. Team: maybe.');
      expect(d.holds).toEqual([{ code: 'interview_needed', label: 'interview_needed' }]);
      expect(d.flags).toEqual([]);
      expect(d.placement).toContainEqual(['interviewScore', '7']);
      expect(d.placement).toContainEqual(['Tier', 'tier-3']);
      const byCard = Object.fromEntries(d.answers.map((a) => [a.card, a]));
      expect(byCard.work.value).toBe('gig');
      expect(byCard.band.value).toBe('b30');
      expect(byCard.payday.value).toBe('monthly_twice');
      expect(byCard.proof.value).toBe('not-an-object');
      expect(byCard.interview).toMatchObject({ title: 'interview', value: '{"clip":"v1","minutes":3}' });
      expect(d.answers.at(-1)?.card).toBe('interview');
      expect(d.docs).toHaveLength(1);
      expect(d.docs[0].kindLabel).toBe('payslip_v2');
      expect(d.docs[0].lines).toEqual(expect.arrayContaining(['Looks like: pay_stub', 'holder_match: true']));
   });

   it('answers left behind on cards off their final route are marked and not counted', () => {
      const d = toDetail(DETAIL_OFF_ROUTE, [], NOW)!;
      const rent = d.answers.find((a) => a.card === 'rent')!;
      expect(rent.note).toBe('Left behind: not on their final route, not counted');
      expect(d.answers.find((a) => a.card === 'band')?.note ?? '').not.toContain('Left behind');
      expect(d.costs.php).toBeNull();
      expect(d.left.php).toBeNull();
   });

   it('"The proof is right" on the help-us-understand card: no mismatch marker', () => {
      const d = toDetail(DETAIL_PROOF_RIGHT, [], NOW)!;
      expect(d.mismatch).toBe(false);
      expect(d.saidVsShown).toBe('Said ₱20–25k → proof shows ₱9,000 · they said the proof is right');
      expect(d.helpCard).toContain('“The proof is right”');
   });

   it('nothing usable → null, not a crash', () => {
      expect(toDetail(null)).toBeNull();
      expect(toDetail({ name: 'x' })).toBeNull();
      expect(toDetail({ id: 'x' })?.verdict).toBe('No result saved yet.');
   });

   it('small helpers', () => {
      expect(nameMatch(null, ['a'])).toBeNull();
      expect(nameMatch('Someone Else', ['Test Person'])).toMatch(/does not match/);
      expect(nameMatch('TEST OTHER', ['Test Person'])).toMatch(/only partly matches/);
      expect(nameMatch('Person, Test M.', ['Test Person'])).toMatch(/· matches the name/);
      expect(readLines('nope', 'proof').lines).toEqual(['No AI read saved for this file']);
      expect(readLines({ status: 'timeout', readable: false }, 'proof').lines[0]).toBe('The AI read did not finish in time');
      // An old photo next to a new one: the days really shown, and no raw line for the key itself.
      const gap = readLines({ status: 'read', readable: true, statement: true, period_days: 401, shown_days: 7 }, 'gcash').lines.join('\n');
      expect(gap).toContain('Covers 7 days');
      expect(gap).not.toMatch(/401|shown_days/);
      expect(
         docViews(
            [
               { path: 'a/1.jpg', mime: 'image/png', kind: 'proof' },
               { path: 'a/2.jpg', mime: 'image/png', kind: 'proof' }
            ],
            { proof: { path: 'a/1.jpg', status: 'read', readable: true, monthly_php: 10000 } }
         )[1].lines
      ).toEqual(['Read together with the first file of this step']);
      expect(answerLines('bad', null, null)).toEqual([]);
   });
});
