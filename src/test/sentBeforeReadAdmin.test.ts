// Admin while a request that was sent before we had read its papers is held (migration 20261231235500): our software's turn is
// never "needs you", and never "nobody has looked". Made-up people (requestPipelineFixtures).
import { describe, expect, it } from 'vitest';

import { linkLine, linkMove, type MarkedLink } from '@/app/admin/proof/linkMarks';
import { currentStep, groupOf, groupRows, needsUsNow, type PipelineFacts, pipelineRow } from '@/app/admin/requestPipeline';
import { FIXTURE_NOW, PIPELINE_FIXTURES } from '@/app/admin/requestPipelineFixtures';
import { moveOf } from '@/app/admin/requestWalkModel';
import { type ReadWait, unsentVerdict, type WhyPaper } from '@/app/admin/unsentWhy';

const SINCE = '2026-12-16T02:00:00Z';
const dan = PIPELINE_FIXTURES.find((x) => x.user_id === 'u-dan')!;
const paper = (more: Partial<WhyPaper>): WhyPaper => ({ id: 'papers_history', label: 'Money history', state: 'done', ...more });
const row = (papers: WhyPaper[], read: ReadWait, link: Partial<NonNullable<PipelineFacts['link']>> | null = null) =>
   pipelineRow(
      {
         ...dan,
         papers,
         checks: [],
         request: { ...dan.request!, amount: 20, hold: 'awaiting_proof', hold_since: SINCE, read },
         link:
            link && ({ id: 'l', status: 'submitted', submitted_at: SINCE, created_at: SINCE, items: 1, ...link } as PipelineFacts['link'])
      },
      FIXTURE_NOW
   );

describe('Requests: held because we still read it', () => {
   it('a proof of income in Claude’s line: its own list, not "Needs you"', () => {
      const r = row([paper({})], { state: 'unread' });
      expect(r).toMatchObject({ whose: 'system', stage: 'our_check' });
      expect(groupOf(r)).toBe('reading');
      expect(needsUsNow(r, FIXTURE_NOW)).toBe(false);
      expect(groupRows([r], FIXTURE_NOW)[0].title).toBe('Claude reads their papers');
      expect(currentStep(r)?.words).toBe('Claude reads their proof of income at the next batch');
      expect(moveOf(r, FIXTURE_NOW).words).toContain('With Claude');
      // A person may still let it go, with a reason.
      expect(r.approve).not.toBeNull();
   });
   it('a paper of the loan form in Claude’s line, on the rule’s own link: the same', () => {
      const r = row([paper({ state: 'waiting_team', wait: 'claude' })], null, { own: true });
      expect(r.whose).toBe('system');
      expect(r.headline).toContain('Claude reads it at the next batch: History');
      expect(r.headline).not.toMatch(/nobody has looked|reader failed/);
   });
   it('one of them waits for a person: our move, as before', () => {
      const r = row(
         [paper({ state: 'waiting_team', wait: 'claude' }), paper({ id: 'papers_bill', label: 'Bill', state: 'waiting_team' })],
         { state: 'unread' }
      );
      expect(r.whose).toBe('us');
   });
   it('they sent something back on a link of ours: our move, as before', () => {
      expect(row([paper({})], { state: 'unread' }, {}).whose).toBe('us');
   });
   it('read and not enough, or a question of ours: their move, and it says what', () => {
      expect(row([paper({})], { state: 'needs', missing: 'weak' })).toMatchObject({ whose: 'borrower', stage: 'papers' });
      expect(row([paper({})], { state: 'needs', missing: 'weak' }).headline).toContain('not enough for this amount');
      expect(row([paper({})], { state: 'question' }).headline).toContain('our AI asked them something');
   });
   it('a person has to decide: our move', () => {
      const r = row([paper({})], { state: 'team' });
      expect(r.whose).toBe('us');
      expect(r.headline).toContain('a person decides');
   });
   it('a request of before: nothing changes', () => {
      expect(row([paper({})], null).headline).toContain('Nobody has looked yet');
      expect(row([paper({ state: 'waiting_team' })], null).headline).toContain('Our reader failed');
   });
});

it('the person page says it too', () => {
   const why = { access: 'approved', limit: 25, rule_on: true, park: true, pass: null, papers: [paper({})], out: null };
   const sent = { id: 'L', amount: 20, hold: 'awaiting_proof', hold_since: SINCE, created_at: SINCE };
   expect(unsentVerdict({ ...why, sent: { ...sent, read: { state: 'unread' } } }, null)?.headline).toContain(
      'Claude reads it at the next batch'
   );
   expect(unsentVerdict({ ...why, papers: [paper({ state: 'waiting_team', wait: 'claude' })], sent }, null)?.headline).toContain(
      'claude reads it at the next batch'
   );
   expect(unsentVerdict({ ...why, sent }, null)?.headline).toContain('nobody has looked yet');
});

it('Proof requests: a link with only papers in Claude’s line is not for the team', () => {
   const link = (items: MarkedLink['items']): MarkedLink => ({ id: 'l', status: 'submitted', submitted_at: SINCE, items });
   const claude = link([{ id: 'papers_history', claude: true }]);
   expect(linkMove(claude, null)).toEqual({ whose: 'app', does: 'reads' });
   expect(linkLine(claude, null)).toBe('Claude reads it at the next batch. Nothing to do.');
   expect(linkMove(link([{ id: 'papers_history', claude: true }, { id: 'papers_bill' }]), null)).toEqual({ whose: 'team' });
   expect(linkMove(link([]), null)).toEqual({ whose: 'team' });
});
