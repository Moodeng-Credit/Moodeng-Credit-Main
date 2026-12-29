import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
   incomePaperNeedsDecision,
   incomePapersToDecide,
   incomePapersWaitingForClaude,
   loadIncomePapers,
   loadPapersToDecide,
   loadPreScreeningsToDecide,
   loadProofsToReview,
   personUndecided,
   preScreeningNeedsDecision,
   preScreeningsToDecide,
   proofNeedsReview,
   proofQueues,
   proofsToReview,
   rowsInQueue,
   waitingText,
   withOlderRows
} from '@/app/admin/approvals/papersToDecide';
import { paperGroup } from '@/app/admin/home/homeData';
import { orderGroups } from '@/app/admin/home/homeWorkModel';
import type { LinkAnswer } from '@/app/admin/proof/linkMarks';
import { forgetLinkAnswers, getAppLinks, loadLinkAnswers } from '@/app/admin/proof/linkMarksApi';

const stuck = vi.hoisted(() => ({ load: async (_ids: string[]): Promise<Map<string, unknown> | null> => null }));
vi.mock('@/app/admin/stuck/stuckApi', () => ({ loadStandings: (ids: string[]) => stuck.load(ids) }));
const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
const reads: Record<string, { data: unknown; error: unknown }> = {};
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc,
      from: (table: string) => {
         const chain: Record<string, unknown> = {};
         for (const m of ['select', 'is', 'eq', 'neq', 'order']) chain[m] = () => chain;
         chain.limit = () => Promise.resolve(reads[table]);
         return chain;
      }
   })
}));

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const person = { id: 'u1', username: 'ana_test', display_name: 'Ana Test', loan_access_status: 'none', account_status: 'active' };
const paper = { id: 'd1', created_at: '2026-12-10T00:00:00Z', decision: null, verdict: 'needs_review', risk: 'orange', user: person };
const screen = {
   id: 's1',
   name: 'Ben Test',
   user_id: 'u2',
   status: 'graded',
   created_at: '2026-12-10T00:00:00Z',
   team_decision: null,
   user: { loan_access_status: 'none', account_status: 'active' }
};

describe('people who already have an answer', () => {
   const approved = { ...person, loan_access_status: 'approved' };
   const rejected = { ...person, loan_access_status: 'rejected' };

   it('an approved person: only an income paper that looks fake still needs a look', () => {
      expect(incomePaperNeedsDecision({ ...paper, risk: 'red', user: approved })).toBe(true);
      expect(incomePaperNeedsDecision({ ...paper, risk: 'orange', user: approved })).toBe(false);
      expect(incomePaperNeedsDecision({ ...paper, risk: 'red', user: rejected })).toBe(false);
      expect(incomePaperNeedsDecision({ ...paper, risk: 'red', user: { ...approved, account_status: 'banned' } })).toBe(false);
   });

   it('a proof from an approved person needs review, from a rejected or blocked one it does not', () => {
      expect(proofNeedsReview({ status: 'submitted', user: approved })).toBe(true);
      expect(proofNeedsReview({ status: 'submitted', user: rejected })).toBe(false);
      expect(proofNeedsReview({ status: 'submitted', user: { ...approved, blocked_for_good_at: '2026-12-01T00:00:00Z' } })).toBe(false);
      expect(proofNeedsReview({ status: 'submitted', user: null })).toBe(true);
   });
});

describe('who is still undecided', () => {
   it('nobody said yes or no yet, or no account yet', () => {
      for (const s of [null, 'none', 'pending']) expect(personUndecided({ loan_access_status: s, account_status: 'active' })).toBe(true);
      expect(personUndecided(null)).toBe(true);
   });
   it('approved, rejected, banned, blocked and deleted people are settled', () => {
      for (const s of ['approved', 'rejected']) expect(personUndecided({ loan_access_status: s })).toBe(false);
      for (const s of ['banned', 'blocked', 'deleted'])
         expect(personUndecided({ loan_access_status: 'none', account_status: s })).toBe(false);
      expect(personUndecided({ loan_access_status: 'none', blocked_for_good_at: '2026-12-01T00:00:00Z' })).toBe(false);
   });
});

describe('which papers need a decision', () => {
   it('pre-screenings: sent in, undecided, person undecided', () => {
      expect(preScreeningNeedsDecision(screen)).toBe(true);
      expect(preScreeningNeedsDecision({ ...screen, user: null })).toBe(true);
      expect(preScreeningNeedsDecision({ ...screen, status: 'open' })).toBe(false);
      expect(preScreeningNeedsDecision({ ...screen, team_decision: 'good' })).toBe(false);
      expect(preScreeningNeedsDecision({ ...screen, user: { loan_access_status: 'rejected' } })).toBe(false);
   });
   it('income papers: undecided, person undecided, not waiting on the borrower', () => {
      expect(incomePaperNeedsDecision(paper)).toBe(true);
      expect(incomePaperNeedsDecision({ ...paper, decision: 'declined' })).toBe(false);
      expect(incomePaperNeedsDecision({ ...paper, user: { ...person, loan_access_status: 'approved' } })).toBe(false);
      expect(incomePaperNeedsDecision({ ...paper, verdict: 'resend' })).toBe(false);
      expect(incomePaperNeedsDecision({ ...paper, verdict: 'resend', risk: 'red' })).toBe(true);
      expect(incomePaperNeedsDecision({ ...paper, user: null })).toBe(false);
   });
   it('proof requests: only the ones sent in', () => {
      expect(['open', 'submitted', 'reviewed'].filter((status) => proofNeedsReview({ status }))).toEqual(['submitted']);
   });
});

describe('our own accounts', () => {
   const team = { ...person, is_test: true };
   it('never wait for a decision, and neither do the test cards', () => {
      expect(incomePaperNeedsDecision({ ...paper, user: team })).toBe(false);
      expect(proofNeedsReview({ status: 'submitted', user: team })).toBe(false);
      expect(preScreeningNeedsDecision({ ...screen, user: { ...screen.user, is_test: true } })).toBe(false);
      expect(preScreeningNeedsDecision({ ...screen, user: null, name: 'TEST CARD - please ignore' })).toBe(false);
      expect(preScreeningNeedsDecision({ ...screen, user: null, name: 'Testa Cardo' })).toBe(true);
   });
});

describe('who is held up comes first', () => {
   const approved = { ...person, id: 'u9', loan_access_status: 'approved' };
   it('income papers: someone without an answer goes above an old red paper of someone who can already borrow', () => {
      const list = incomePapersToDecide([{ ...paper, id: 'old', risk: 'red', created_at: '2026-11-01T00:00:00Z', user: approved }, paper]);
      expect(list.map((p) => [p.id, p.later])).toEqual([
         ['d1', false],
         ['old', true]
      ]);
      expect(list[1].why).toBe('Already approved, but this paper is marked red');
   });
   it('proofs: an open loan request goes above an older proof nothing waits on', () => {
      const row = { status: 'submitted', submitted_at: null, user: approved };
      const rows = [
         { ...row, id: 'old', created_at: '2026-11-01T00:00:00Z' },
         { ...row, id: 'asks', created_at: '2026-12-09T00:00:00Z', user: { ...approved, id: 'u8' } }
      ];
      expect(proofsToReview(rows, new Set(['u8'])).map((p) => [p.id, p.why])).toEqual([
         ['asks', 'Asking for a loan now'],
         ['old', 'Already approved, no request open']
      ]);
      // We could not read who is asking: the longest wait first, and nobody is said to be fine.
      expect(proofsToReview(rows).map((p) => [p.id, p.later, p.why])).toEqual([
         ['old', false, undefined],
         ['asks', false, undefined]
      ]);
   });
});

describe('proof links the app deals with by itself', () => {
   const now = Date.parse('2026-12-28T06:00:00Z');
   const row = (rowId: string, sent = '2026-12-28T03:00:00Z') => ({
      id: rowId,
      status: 'submitted',
      created_at: '2026-12-27T00:00:00Z',
      submitted_at: sent,
      items: [{ id: 'papers_bill' }],
      user: person
   });
   const says = (linkId: string, more: Partial<LinkAnswer>): LinkAnswer => ({
      id: linkId,
      mark: 'person',
      why: null,
      code: null,
      app_asks: 0,
      asks: false,
      closes: false,
      ...more
   });
   const rows = ['clean', 'asks', 'asked-twice', 'problem', 'person', 'unknown'].map((x) => row(x));
   const list = [
      says('clean', { mark: 'clean', closes: true }),
      says('asks', { mark: 'missing', asks: true }),
      says('asked-twice', { mark: 'missing', app_asks: 2 }),
      says('problem', { mark: 'problem' }),
      says('person', {})
   ];
   const answers = new Map(list.map((answer) => [answer.id, answer]));
   const ids = (papers: Array<{ id: string }>) => papers.map((p) => p.id).sort();

   it('are not counted: only the links a person has to look at are', () => {
      expect(ids(proofsToReview(rows, null, answers, now))).toEqual(['asked-twice', 'person', 'problem', 'unknown']);
      expect(ids(proofQueues(rows, null, answers, now).app)).toEqual(['asks', 'clean']);
   });
   it('are all counted when the database did not answer', () => {
      expect(proofsToReview(rows, null, null, now)).toHaveLength(rows.length);
   });

   describe('read for Home', () => {
      const sent = new Date(Date.now() - 2 * 3_600_000).toISOString();
      beforeEach(() => {
         forgetLinkAnswers();
         rpc.mockReset();
         reads.loans = { data: [], error: null };
         reads.proof_requests = { data: rows.map((r) => ({ ...r, submitted_at: sent })), error: null };
      });
      it('the count and the quiet line come from one read, and the answer is kept for 5 minutes', async () => {
         rpc.mockResolvedValue({ data: list, error: null });
         expect(ids(await loadProofsToReview())).toEqual(['asked-twice', 'person', 'problem', 'unknown']);
         expect(getAppLinks()).toEqual({ total: 2, asks: 1, closes: 1 });
         await loadProofsToReview();
         expect(rpc).toHaveBeenCalledExactlyOnceWith('admin_link_marks');
         await loadLinkAnswers(sent, Date.now() + 5 * 60_000);
         expect(rpc).toHaveBeenCalledTimes(2);
      });
      it('an answer from before the newest send is not used', async () => {
         rpc.mockResolvedValue({ data: list, error: null });
         await loadLinkAnswers(sent);
         await loadLinkAnswers(new Date(Date.now() + 1000).toISOString());
         expect(rpc).toHaveBeenCalledTimes(2);
      });
      it.each([
         ['an error', () => Promise.resolve({ data: null, error: { message: 'no such function' } })],
         ['a broken connection', () => Promise.reject(new Error('down'))]
      ])('%s: everything is counted and no quiet line is said', async (_what, answer) => {
         rpc.mockImplementation(answer);
         expect(await loadProofsToReview()).toHaveLength(rows.length);
         expect(getAppLinks().total).toBe(0);
      });
   });
});

describe('the lists', () => {
   it('are oldest first and link to where each is decided', () => {
      const list = preScreeningsToDecide([screen, { ...screen, id: 's2', user_id: null, user: null, created_at: '2026-12-01T00:00:00Z' }]);
      expect(list.map((p) => p.id)).toEqual(['s2', 's1']);
      expect(list[1]).toMatchObject({ userId: 'u2', name: 'Ben Test', href: '/admin/pre-screening?screen=s1' });
      expect(incomePapersToDecide([paper])[0]).toMatchObject({ userId: 'u1', name: 'Ana Test', href: '/admin/income-docs?doc=d1' });
   });
   it('an income paper says what the AI thought of it', () => {
      const says = (verdict: string | null) => incomePapersToDecide([{ ...paper, verdict }])[0].why;
      expect(['looks_good', 'needs_review', null].map(says)).toEqual([
         'Looks good to the AI',
         'The AI wants a person to look',
         'No yes or no yet'
      ]);
   });
   it('a proof waits since it was sent back, not since we asked', () => {
      const row = { id: 'p1', status: 'submitted', created_at: '2026-12-01T00:00:00Z', submitted_at: '2026-12-09T00:00:00Z', user: person };
      expect(proofsToReview([row])[0].waitingSince).toBe('2026-12-09T00:00:00Z');
   });
   it('says how long in plain words', () => {
      const now = Date.parse('2026-12-10T12:00:00Z');
      expect(waitingText('2026-12-10T01:00:00Z', now)).toBe('came in today');
      expect(waitingText('2026-12-09T01:00:00Z', now)).toBe('waiting 1 day');
      expect(waitingText('2026-12-01T01:00:00Z', now)).toBe('waiting 9 days');
   });
   it('keeps the queue order and skips rows that are gone', () => {
      const queue = incomePapersToDecide([paper, { ...paper, id: 'd2', created_at: '2026-12-02T00:00:00Z' }]);
      expect(rowsInQueue([{ id: 'd1' }, { id: 'x' }, { id: 'd2' }], queue).map((r) => r.id)).toEqual(['d2', 'd1']);
      expect(rowsInQueue([{ id: 'd1' }], queue).map((r) => r.id)).toEqual(['d1']);
   });
   it('fetches only waiting papers too old for the page, and ignores a broken link', async () => {
      const read = vi.fn(async (ids: string[]) => ids.map((x) => ({ id: x, created_at: '2026-11-01T00:00:00Z' })));
      const rows = [{ id: id(1), created_at: '2026-12-01T00:00:00Z' }];
      expect((await withOlderRows(rows, [id(1), id(2), null, 'broken'], read)).map((r) => r.id)).toEqual([id(1), id(2)]);
      expect(read).toHaveBeenCalledExactlyOnceWith([id(2)]);
   });
});

describe('whose turn it is, from Stuck people', () => {
   const now = Date.parse('2026-12-25T00:00:00Z');
   const asked = (since: string) => new Map([['u2', { stage: 'asked', whose: 'them', since }]]);
   const scored = { ...screen, score: 80 };

   it('someone we asked something is not waiting for us, until a week went by without an answer', () => {
      expect(preScreeningsToDecide([scored], asked('2026-12-23T00:00:00Z'), now)).toEqual([]);
      expect(preScreeningsToDecide([scored], asked('2026-12-17T00:00:00Z'), now)[0].why).toBe(
         'AI score 80 of 100 · we asked them something 8 days ago, no answer'
      );
   });
   it('names the score, their answer and the warning, and waits since we could decide', () => {
      const standing = {
         stage: 'decision',
         whose: 'us',
         since: '2026-12-24T08:00:00Z',
         detail: { answered_at: '2026-12-24T08:00:00Z' },
         team_line: 'They answered your question Dec 24: waiting 16 hours for your yes or no. To look at: borrowing to repay other loans.'
      };
      expect(preScreeningsToDecide([scored], new Map([['u2', standing]]), now)[0]).toMatchObject({
         why: 'AI score 80 of 100 · they answered your question · look at: borrowing to repay other loans',
         waitingSince: '2026-12-24T08:00:00Z'
      });
   });
   it('never says somebody answered when no answer is saved', () => {
      const why = (detail: Record<string, unknown>) =>
         preScreeningsToDecide([scored], new Map([['u2', { stage: 'decision', whose: 'us', since: null, detail }]]), now)[0].why;
      expect(why({ asked_at: '2026-11-29T00:00:00Z', answered: true })).toBe('AI score 80 of 100');
      expect(why({ asked_at: '2026-11-29T00:00:00Z', answered: false })).toBe('AI score 80 of 100 · asked on Messenger, never answered');
   });
   it('asks only about the people a yes or no waits for', async () => {
      const asked: string[][] = [];
      stuck.load = async (ids) => {
         asked.push(ids);
         return new Map();
      };
      const done = { ...scored, id: 's-done', user_id: 'u-done', user: { ...scored.user, loan_access_status: 'approved' } };
      const noAccount = { ...scored, id: 's-no-account', user_id: null, user: null };
      reads.pre_screenings = { data: [scored, done, noAccount], error: null };
      expect((await loadPreScreeningsToDecide()).map((p) => p.id)).toEqual([scored.id, 's-no-account']);
      expect(asked).toEqual([['u2']]);
      stuck.load = async () => null;
   });
   it('leaves nobody out when that cannot be read', async () => {
      reads.pre_screenings = { data: [scored], error: null };
      stuck.load = async () => {
         throw new Error('down');
      };
      expect((await loadPreScreeningsToDecide()).map((p) => p.why)).toEqual(['AI score 80 of 100']);
      stuck.load = async () => new Map([['u2', { stage: 'asked', whose: 'them', since: new Date().toISOString() }]]);
      expect(await loadPreScreeningsToDecide()).toEqual([]);
      stuck.load = async () => null;
   });
});

describe('papers that wait for Claude', () => {
   const error = 'read failed, our AI will try again by itself: photo reader: gemini 529: waits for Claude';
   const waits = { ...paper, id: 'd2', risk: null, error };
   const approved = { ...person, id: 'u9', loan_access_status: 'approved' };

   it('are nobody’s work, and are counted apart', async () => {
      reads.income_documents = { data: [paper, waits], error: null };
      const got = await loadIncomePapers();
      expect(got.toDecide.map((p) => p.id)).toEqual(['d1']);
      expect(got.waitingForClaude).toBe(1);
   });
   it('someone who may already borrow counts too; a closed or test account, a decided paper and a broken read do not', () => {
      expect(incomePapersWaitingForClaude([{ ...waits, user: approved }])).toBe(1);
      expect(
         incomePapersWaitingForClaude([
            { ...waits, user: { ...person, loan_access_status: 'rejected' } },
            { ...waits, user: { ...person, is_test: true } },
            { ...waits, user: null },
            { ...waits, decision: 'approved' },
            { ...waits, error: 'read failed: it took too long' }
         ])
      ).toBe(0);
   });
   it('one the server stopped waiting for is the team’s again', () => {
      const settled = { ...waits, error: 'read failed: photo reader: gemini 529: waits for Claude' };
      expect(incomePaperNeedsDecision(settled)).toBe(true);
      expect(incomePapersWaitingForClaude([settled])).toBe(0);
   });
});

describe('all good: one yes', () => {
   const ALL_GOOD = 'All good: every paper filled out correctly. One yes.';
   const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
   // A new pair of people each time: an answer is kept for 5 minutes.
   const people = (tag: string) => [
      { ...screen, id: 's-long', user_id: `${tag}-long`, created_at: ago(5), score: 60 },
      { ...screen, id: 's-clean', user_id: `${tag}-clean`, created_at: ago(1), score: 80 },
      { ...screen, id: 's-old', user_id: `${tag}-old`, created_at: ago(20), score: 70 }
   ];
   beforeEach(() => rpc.mockReset());

   it('goes first and says so; only this week’s people are asked about, once', async () => {
      reads.pre_screenings = { data: people('a'), error: null };
      rpc.mockResolvedValue({ data: ['a-clean'], error: null });
      const list = await loadPreScreeningsToDecide();
      expect(list.map((p) => p.id)).toEqual(['s-clean', 's-old', 's-long']);
      expect(list[0]).toMatchObject({ first: true, why: `${ALL_GOOD} · AI score 80 of 100` });
      expect(list[1].why).toBe('AI score 70 of 100');
      expect(rpc.mock.calls).toEqual([['admin_clean_for_loan', { p_users: ['a-long', 'a-clean'] }]]);
      expect((await loadPreScreeningsToDecide())[0].id).toBe('s-clean');
      expect(rpc).toHaveBeenCalledTimes(1);
   });
   it('is first on Home too, where the longest wait is on top', async () => {
      reads.pre_screenings = { data: people('h'), error: null };
      rpc.mockResolvedValue({ data: ['h-clean'], error: null });
      const info = { key: 'pre-screening', title: 'Pre-screenings', seeAllHref: '/admin/pre-screening' };
      const [group] = orderGroups([paperGroup(info, await loadPreScreeningsToDecide())]);
      expect(group.items.map((item) => item.id)).toEqual(['s-clean', 's-long']);
      expect(group.items[0].detail).toContain(ALL_GOOD);
   });
   it('asks again after 5 minutes', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
         reads.pre_screenings = { data: people('t'), error: null };
         rpc.mockResolvedValue({ data: [], error: null });
         await loadPreScreeningsToDecide();
         vi.setSystemTime(Date.now() + 4 * 60_000);
         await loadPreScreeningsToDecide();
         expect(rpc).toHaveBeenCalledTimes(1);
         vi.setSystemTime(Date.now() + 2 * 60_000);
         await loadPreScreeningsToDecide();
         expect(rpc).toHaveBeenCalledTimes(2);
      } finally {
         vi.useRealTimers();
      }
   });
   it.each([
      ['b', () => Promise.resolve({ data: null, error: { message: 'down' } })],
      ['c', () => Promise.reject(new Error('no network'))],
      [
         'd',
         () => {
            throw new Error('no client');
         }
      ]
   ])('a call that fails leaves the list as it was, and is not remembered (%s)', async (tag, call) => {
      const rows = people(tag);
      reads.pre_screenings = { data: rows, error: null };
      rpc.mockImplementation(call);
      const list = await loadPreScreeningsToDecide();
      expect(list).toEqual(preScreeningsToDecide(rows));
      expect(list.map((p) => p.id)).toEqual(['s-old', 's-long', 's-clean']);
      rpc.mockResolvedValue({ data: [`${tag}-clean`], error: null });
      expect((await loadPreScreeningsToDecide())[0].id).toBe('s-clean');
   });
   it('only the newest one of a person carries it: that card has the button', () => {
      const rows = [
         { ...screen, id: 'one', created_at: ago(3) },
         { ...screen, id: 'two', created_at: ago(1) }
      ];
      expect(preScreeningsToDecide(rows, null, Date.now(), new Set(['u2'])).map((p) => [p.id, Boolean(p.first)])).toEqual([
         ['two', true],
         ['one', false]
      ]);
   });
});

describe('loadPapersToDecide', () => {
   beforeEach(() => {
      reads.pre_screenings = { data: [screen], error: null };
      reads.income_documents = { data: [paper], error: null };
      reads.proof_requests = { data: [], error: null };
   });
   it('names a read that failed instead of passing it off as zero', async () => {
      reads.income_documents = { data: null, error: { message: 'down' } };
      const got = await loadPapersToDecide();
      expect(got.failed).toEqual(['income-paper']);
      expect(got.preScreenings).toHaveLength(1);
      expect(got.incomePapers).toEqual([]);
   });
   it('reports nothing failed when all is well', async () => {
      expect(await loadPapersToDecide()).toMatchObject({ failed: [], proofs: [], incomePapers: [{ id: 'd1' }] });
   });
});
