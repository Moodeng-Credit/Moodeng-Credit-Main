import { afterEach, describe, expect, it, vi } from 'vitest';

import { afterAsk, alreadySent, askFacts, askHint, askPreview, linkAnswers } from '@/app/admin/askPapers';
import { requestCall } from '@/app/admin/requestCall';
import { askMissing, type PipelineFacts } from '@/app/admin/requestPipeline';
import { PIPELINE_FIXTURES } from '@/app/admin/requestPipelineFixtures';
import type { SentItem } from '@/app/admin/user/files/filesModel';

import { draftAsk } from '../../supabase/functions/_shared/askPapers';
import { PLAIN_MESSAGE, toAskDraft, toAskFacts } from '../../supabase/functions/_shared/askPapersDraft';
import { setMainAi } from '../../supabase/functions/_shared/mainAi';

// The AI switch is read from the database on the server; not here.
setMainAi({ gemini: false, key: null });

// Made-up people only.
const gia = PIPELINE_FIXTURES.find((f) => f.user_id === 'u-gia') as PipelineFacts;
const NOW = Date.parse('2026-12-18T05:00:00Z');

describe('what can be asked for', () => {
   it('the papers still missing on a request that waits, all together', () => {
      expect(askMissing(gia)?.papers.map((p) => p.id)).toEqual(['papers_payslips', 'papers_bill']);
      expect(askMissing(gia)?.open).toBeNull();
   });
   it('a link still out: says so, the papers go on it', () => {
      const link = { ...gia.link!, status: 'open', sent_at: '2026-12-18T01:00:00Z' };
      expect(askMissing({ ...gia, link })?.open).toEqual({ since: '2026-12-18T01:00:00Z', seen: true });
   });
   it('nothing to ask: not sent yet, on the board, a pass, not approved, or only waiting on us', () => {
      const req = gia.request!;
      expect(askMissing({ ...gia, request: null })).toBeNull();
      expect(askMissing({ ...gia, request: { ...req, hold: null } })).toBeNull();
      expect(askMissing({ ...gia, request: { ...req, hold: 'awaiting_call' } })).toBeNull();
      expect(askMissing({ ...gia, pass: { reason: 'ok', ends_at: '2027-01-01', by: null } })).toBeNull();
      expect(askMissing({ ...gia, access: 'rejected' })).toBeNull();
      expect(askMissing({ ...gia, papers: gia.papers!.map((p) => ({ ...p, state: 'waiting_team' })) })).toBeNull();
   });
});

describe('what they wrote on our links', () => {
   const link = {
      id: 'l1',
      items: [
         { id: 'work', kind: 'proof' as const, label: 'Your latest payslip' },
         { id: 'wallet', kind: 'proof' as const, label: 'GCash history' }
      ],
      answers: { work: { missing: true, text: 'My company gives no COE' } },
      submitted_at: '2026-12-17T10:00:00Z',
      reviewed_at: null
   };
   it('"I can’t get this" is kept with what we asked for, and that nobody looked', () => {
      expect(linkAnswers([link])).toEqual([
         { key: 'l1|work', asked: 'Your latest payslip', text: 'My company gives no COE', cant: true, at: link.submitted_at, looked: false }
      ]);
      expect(linkAnswers([{ ...link, reviewed_at: '2026-12-17T11:00:00Z' }])[0].looked).toBe(true);
      // Sent again after the look: new to us.
      expect(linkAnswers([{ ...link, reviewed_at: '2026-12-17T09:00:00Z' }])[0].looked).toBe(false);
   });
   it('a link they have not sent back has no answers', () => expect(linkAnswers([{ ...link, submitted_at: null }])).toEqual([]));
});

describe('DeepSeek’s draft', () => {
   const item = (key: string, name: string) => ({ key, name, place: 'Messenger', at: '2026-12-10T05:00:00Z' }) as SentItem;
   const items = [item('a.jpg', 'GCash history'), item('b.jpg', 'Payslip')];
   const ask = askMissing(gia)!;
   const facts = toAskFacts(askFacts(ask, [], items))!;
   it('gets papers, words and files, never who they are', () => {
      expect(JSON.stringify(askFacts(ask, [], items))).not.toMatch(/gia|torres|u-gia/i);
      expect(facts.files.map((f) => f.n)).toEqual([1, 2]);
      expect(toAskFacts({ papers: [] })).toBeNull();
   });
   it('may only point at a missing paper and a file on the list', () => {
      const d = toAskDraft(
         {
            message: 'Thank you! These last papers are all we need.',
            notes: [
               { paper: 'papers_payslips', kind: 'sent', file: 2, words: 'A payslip came in on Messenger.' },
               { paper: 'papers_bill', kind: 'sent', file: 9, words: 'Not on the list' },
               { paper: 'papers_history', kind: 'sent', file: 1, words: 'Not missing' },
               // They wrote nothing, so there is nothing to quote.
               { paper: 'papers_bill', kind: 'said', words: 'They said they paid it' }
            ]
         },
         facts
      );
      expect(d.notes).toEqual([{ paper: 'papers_payslips', kind: 'sent', file: 2, words: 'A payslip came in on Messenger.' }]);
      expect(alreadySent(d)).toEqual(['papers_payslips']);
      expect(askHint('papers_payslips', d, items, [])).toEqual({
         words: 'They may have sent this already. A payslip came in on Messenger.',
         file: 'b.jpg',
         ai: true
      });
   });
   it.each([
      'You are approved once these come in.',
      'Send them and you get $60.',
      'Send it to us on Messenger please.',
      'Go to https://x.test now please.',
      'ok',
      42
   ])('an unfit message (%s) becomes our plain words', (message) => {
      expect(toAskDraft({ message, notes: [] }, facts).message).toBe(PLAIN_MESSAGE);
   });
   describe('when it runs', () => {
      afterEach(() => vi.unstubAllGlobals());
      const answer = (content: string, ok = true) =>
         vi.stubGlobal(
            'fetch',
            vi.fn(async () => ({ ok, status: ok ? 200 : 402, json: async () => ({ choices: [{ message: { content } }] }) }))
         );
      it('gives its words', async () => {
         answer(JSON.stringify({ message: 'Thank you! These last papers are all we need.', notes: [] }));
         expect(await draftAsk('k', facts)).toEqual({ ai: true, message: 'Thank you! These last papers are all we need.', notes: [] });
      });
      it.each([
         ['no key', undefined, '{}', true],
         ['out of credit', 'k', '{}', false],
         ['not JSON', 'k', 'sorry', true],
         ['empty', 'k', '', true]
      ])('%s: plain words, never an error', async (_name, key, content, ok) => {
         vi.spyOn(console, 'error').mockImplementation(() => undefined);
         answer(content, ok);
         expect(await draftAsk(key, facts)).toEqual({ ai: false, message: PLAIN_MESSAGE, notes: [] });
      });
   });
   it('files under the paper that don’t count are named without the AI', () => {
      const paper = { paper: { id: 'papers_payslips', label: 'Payslips', words: 'Not sent', tone: 'bad' as const }, items: [items[1]] };
      expect(askHint('papers_payslips', null, items, [paper])?.file).toBe('b.jpg');
      expect(askHint('papers_bill', null, items, [paper])).toBeNull();
   });
   it('says what they read and what happens next', () => {
      expect(askPreview(['Payslips', 'The bill'])).toBe('Your request is waiting, not rejected. Please send: Payslips, The bill.');
      expect(afterAsk('Gia', 'Payslips', null)).toBe('Gia: asked for Payslips. Their request stays until you decide.');
      expect(afterAsk('Gia', 'The bill', '2026-12-19T05:00:00Z')).toContain('is removed Dec 19, 12:00 PM');
   });
});

describe('the call in an opened request', () => {
   const user = {
      video_call_starts_at: '2026-12-10T05:00:00Z',
      video_call_host: 'Emma',
      video_call_outcome: 'attended' as string | null,
      video_call_joined_at: '2026-12-10T05:01:00Z',
      video_call_left_at: '2026-12-10T05:21:00Z'
   };
   const sheet = {
      call_starts_at: '2026-12-10T05:00:00Z',
      created_at: '2026-12-10T05:30:00Z',
      updated_at: null,
      by: 'Emma',
      score: 4,
      notes: 'Line one\nLine two',
      red_flags: ' ',
      answers: {
         role: 'Nurse',
         jobTime: 'gt12',
         exchanges: ['GCash', 'Coins'],
         ambition: 4,
         facebookUrl: 'javascript:alert(1)',
         showedCashInOut: true,
         addedEmma: false
      }
   };
   it('who, when, how long, the whole notes and the answers in words', () => {
      const c = requestCall({ user, call_screenings: [sheet] } as never, NOW);
      expect(c.status).toEqual({ words: 'Came to the call', tone: 'good' });
      expect(c.detail).toBe('Dec 10, 12:00 PM, with Emma, 20 min');
      expect(c.sheets[0]).toMatchObject({ score: 4, notes: 'Line one\nLine two', flags: null });
      expect(c.sheets[0].facts).toEqual([
         { label: 'Job', value: 'Nurse', href: undefined },
         { label: 'In this job', value: 'Over a year', href: undefined },
         { label: 'Cash out with', value: 'GCash, Coins', href: undefined },
         { label: 'Ambition', value: '4 of 5: Working on it', href: undefined },
         // Only a web address becomes a link.
         { label: 'Facebook', value: 'javascript:alert(1)', href: undefined }
      ]);
      expect(c.sheets[0].ticks).toEqual([
         { label: 'Showed cash in and out', yes: true },
         { label: 'Added Emma', yes: false }
      ]);
   });
   it('a typed address opens only a site we know, in any answer', () => {
      const answers = {
         role: 'https://evil.test/login',
         loanUse: 'https://facebook.com.evil.test/x',
         referredBy: 'https://www.facebook.com/sample.person',
         tiktokUrl: 'https://www.tiktok.com/@sample.person'
      };
      const { facts } = requestCall({ user, call_screenings: [{ ...sheet, answers }] } as never, NOW).sheets[0];
      expect(facts).toEqual([
         { label: 'Job', value: answers.role, href: undefined },
         { label: 'Loan is for', value: answers.loanUse, href: undefined },
         { label: 'Referred by', value: answers.referredBy, href: answers.referredBy },
         { label: 'TikTok', value: answers.tiktokUrl, href: answers.tiktokUrl }
      ]);
   });
   it.each([
      [{ video_call_outcome: 'no_show' }, [], 'Missed the call'],
      [{ video_call_outcome: null, video_call_starts_at: '2026-12-20T05:00:00Z' }, [], 'Call is booked'],
      [{ video_call_outcome: null }, [], 'Nobody marked the call'],
      [{ video_call_outcome: null }, [sheet], 'Call sheet filled in'],
      [{ video_call_outcome: null, video_call_starts_at: null }, [], 'No call yet']
   ])('%j says %s', (u, call_screenings, words) => {
      expect(requestCall({ user: { ...user, ...u }, call_screenings } as never, NOW).status.words).toBe(words);
   });
});
