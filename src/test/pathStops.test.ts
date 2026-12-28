import { describe, expect, it } from 'vitest';

import { betWhere, decisionWords, pathStops, type StopKey } from '@/app/admin/stuck/pathStops';
import { type Checklist, parseChecklist, type PathFacts } from '@/app/admin/stuck/stuckModel';

import { personPath } from '../../supabase/functions/_shared/personPath';
import { type Gaps, openItems, pathWithItems } from '../../supabase/functions/_shared/stuckItems';

const NOW = Date.parse('2026-12-28T09:00:00Z');
const history = { id: 'papers_history', name: 'one month of GCash or bank history', words: 'here', tone: 'done' };
const payslips = { id: 'papers_payslips', name: 'payslips for the whole month', words: 'here', tone: 'done' };
const lands = { id: 'papers_pay_lands', name: 'where their pay arrives', words: 'not here yet', tone: 'theirs' };
const facts = (over: Partial<PathFacts>): PathFacts => ({
   user_id: 'u',
   stage: 'decision',
   blocker: 'team_decision',
   contact: 'messenger',
   interview_sent: true,
   interview_graded: true,
   papers_known: true,
   papers: [history, payslips],
   ...over
});
const list = (lines: Checklist['lines'], over: Partial<Checklist> = {}): Checklist => ({
   answer: 'us',
   line: '',
   lines,
   betting: [],
   decided: null,
   ...over
});
const bet = (state: Checklist['lines'][number]['state'], text: string) => ({ key: 'betting', label: 'Betting', state, text });
const view = (f: Partial<PathFacts>, c?: Checklist | null, gaps: Gaps = {}) => {
   const line = personPath(facts(f), NOW);
   const items = openItems(gaps, line);
   const out = pathStops(pathWithItems(line, items), items, c);
   const stop = (key: StopKey) => out.groups.flatMap((g) => g.stops).find((s) => s.key === key);
   return { ...out, stop };
};

describe('the clear line of dots', () => {
   it('a finished interview is not a yes: only good papers and our own yes have a tick', () => {
      const v = view({});
      expect(
         v.groups
            .flatMap((g) => g.stops)
            .filter((s) => s.mark === 'good')
            .map((s) => s.key)
      ).toEqual(['payslip', 'history']);
      expect([v.stop('interview')?.mark, v.stop('interview')?.word]).toEqual(['sent', 'Sent']);
      expect([v.stop('yes')?.mark, v.stop('yes')?.word, v.stop('yes')?.pin]).toEqual(['look', 'Yes or no?', 1]);
   });

   it('a yes for a call never reads as a yes for a loan', () => {
      const f = { stage: 'book_call', blocker: 'call_not_booked', yes: true };
      expect(view(f).stop('yes')?.word).toBe('For a call');
      expect(view(f, list([], { decided: { what: 'call', by: 'Rosa', at: null } })).stop('yes')?.word).toBe('For a call');
      expect(view({ ...f, stage: 'form' }, list([], { decided: { what: 'loan', by: null, at: null } })).stop('yes')?.word).toBe(
         'For a loan'
      );
      expect(view(f).stop('call')).toMatchObject({ mark: 'missing', word: 'Not booked', here: true, pin: 1 });
   });

   it('the payslips are here and nobody asked where the pay arrives: good so far, not a pale dot', () => {
      const gaps: Gaps = { items: [{ id: 'papers_pay_lands', who: 'later', words: 'where their pay arrives' }] };
      const v = view({ papers: [history, payslips, lands] }, null, gaps);
      expect(v.stop('payslip')).toMatchObject({ mark: 'part', word: 'Good so far', pin: null });
      // Nobody asked for it, so it holds nobody up.
      expect(v.items.find((i) => i.key === 'papers_pay_lands')?.pin).toBeNull();
   });

   it('betting: how much and where; "could not be read" is not betting', () => {
      const found = list([bet('person', 'betting seen in what they sent')], {
         betting: [
            { src: 'statement', at: '2026-12-20T05:00:00Z', php: 680, open: true, names: ['Made-up Bingo'] },
            { src: 'paper', at: null, php: 50, open: false, names: [] }
         ]
      });
      // The largest, not a sum: the same bets can be on two papers.
      expect(view({}, found).stop('betting')).toMatchObject({ mark: 'bad', word: '₱680+' });
      expect(betWhere(found)).toBe('₱680 or more, in their GCash or bank history, found Dec 20 (Made-up Bingo); ₱50, in a proof of income');
      expect(view({}, list([bet('done', 'none seen')])).stop('betting')).toMatchObject({ mark: 'good', word: 'None seen', pin: null });
      expect(view({}, list([bet('person', 'papers our betting check could not read')])).stop('betting')).toMatchObject({
         mark: 'look',
         word: 'Not all read'
      });
      expect(view({}, list([bet('later', 'we can tell once their money history is here')])).stop('betting')).toMatchObject({
         mark: 'later',
         word: 'Not checked'
      });
      expect(view({}).stop('betting')).toBeUndefined();
   });

   it('the pins: where they stand is number 1, and every button has the number of its dot', () => {
      const c = list([
         bet('person', 'betting seen in what they sent'),
         {
            key: 'pay',
            label: 'Pay',
            state: 'person',
            text: 'said far more income than the proof shows',
            warn: ['said far more income than the proof shows']
         },
         { key: 'job', label: 'Job', state: 'person', text: 'work we check by hand', warn: ['work we check by hand'] }
      ]);
      const v = view({}, c);
      expect(v.items.map((i) => [i.pin, i.name])).toEqual([
         [1, 'Your yes or no'],
         [1, 'Job'],
         [2, 'Pay'],
         [3, 'Betting']
      ]);
      expect(v.stop('payslip')).toMatchObject({ mark: 'look', pin: 2 });
      expect(v.stop('betting')?.pin).toBe(3);
   });

   it('how far: what is not needed does not count', () => {
      expect([view({}).done, view({}).total]).toEqual([5, 11]);
      expect(pathStops(null, [], null)).toEqual({ groups: [], items: [], done: 0, total: 0 });
   });

   it('says who said yes, to what and when, or that nobody has', () => {
      const at = '2026-12-28T09:43:00Z';
      expect(decisionWords(list([]))).toBe('Nobody has said yes or no yet.');
      expect(decisionWords(list([], { decided: { what: 'call', by: 'Rosa', at } }))).toBe(
         'Rosa said yes for a video call, Dec 28, 4:43 PM. Not for a loan yet.'
      );
      expect(decisionWords(list([], { decided: { what: 'call', by: 'auto (2h, no team decision)', at: null } }))).toBe(
         'Our app said yes for a video call. Not for a loan yet.'
      );
      expect(decisionWords(list([], { decided: { what: 'loan', by: null, at } }))).toBe('Approved for a loan, Dec 28, 4:43 PM.');
      // The database does not say it yet: nothing is claimed.
      expect(decisionWords(list([], { decided: undefined }))).toBe('');
      expect(decisionWords(parseChecklist({ answer: 'us', lines: [] }))).toBe('');
      expect(parseChecklist({ answer: 'us', lines: [], decided: null })?.decided).toBeNull();
   });
});
