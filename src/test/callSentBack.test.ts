// Call sheet "Since the call" card: shows only proof asked for / sent since the call (newest first), stays
// hidden when nothing came after the call, falls back to the last 3 days without a call time, and tags NEW.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import CallSentBack from '@/app/admin/CallSentBack';

const admin = vi.hoisted(() => ({
   listProofRequests: vi.fn(),
   listParkedForInfo: vi.fn(async () => ({})),
   adminPaperChecks: vi.fn(async () => ({ people: {}, not_checked: {} }) as Record<string, unknown>),
   listIncomeDocumentsForUser: vi.fn(),
   listIncomeDocuments: vi.fn(async () => []),
   proofFileUrl: vi.fn(async () => 'https://example.test/f.jpg'),
   incomeDocumentUrl: vi.fn(async () => 'https://example.test/f.jpg'),
   resendProofRequest: vi.fn(),
   reviewProofRequest: vi.fn(),
   decideIncomeDocument: vi.fn()
}));
vi.mock('@/app/admin/adminSupabase', () => admin);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CALL = '2026-12-02T05:00:00.000Z';

const request = (id: string, createdAt: string, extra: Record<string, unknown> = {}) => ({
   id,
   token: `tok-${id}`,
   items: [{ id: 'cf_bank', kind: 'file', label: `Bank statement ${id}` }],
   message: null,
   status: 'submitted',
   answers: {},
   files: [{ item: 'cf_bank', path: `p/${id}.pdf`, name: `${id}.pdf`, mime: 'application/pdf' }],
   created_by: 'Emma_Moodeng',
   created_at: createdAt,
   expires_at: '2026-12-09T00:00:00.000Z',
   sent_at: createdAt,
   sent_via: ['push'],
   opened_at: createdAt,
   submitted_at: createdAt,
   submit_count: 1,
   review: null,
   review_note: null,
   reviewed_at: null,
   reviewed_by: null,
   ai_read: null,
   user: { id: 'u1', username: 'someone', display_name: 'Someone' },
   ...extra
});

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
   vi.clearAllMocks();
   window.localStorage.clear();
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
});

async function render(callStartsAt: string | null) {
   await act(async () => {
      root.render(h(MemoryRouter, null, h(CallSentBack, { userId: 'u1', callStartsAt })));
   });
   await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
   });
}

describe('CallSentBack', () => {
   it('shows what was asked and sent back after the call, not what came before', async () => {
      admin.listProofRequests.mockResolvedValue([
         request('after', '2026-12-02T07:16:00.000Z'),
         request('before', '2026-11-20T07:16:00.000Z')
      ]);
      admin.listIncomeDocumentsForUser.mockResolvedValue([]);
      await render(CALL);
      const card = host.querySelector('[data-testid="call-sent-back"]');
      expect(card).not.toBeNull();
      expect(card?.className).not.toContain('hidden');
      expect(card?.textContent).toContain('Bank statement after');
      expect(card?.textContent).not.toContain('Bank statement before');
      expect(card?.textContent).not.toContain('No proof of income sent yet');
   });

   it('papers that can’t all be true: red, above the other checks', async () => {
      const checks = [
         { tone: 'good', text: 'Payslip: the numbers add up' },
         { tone: 'warn', text: 'We can’t see yet if the pay landed' },
         { tone: 'warn', red: true, text: 'Two histories for the same days can’t both be true' }
      ];
      admin.listProofRequests.mockResolvedValue([
         request('one', '2026-12-02T07:16:00.000Z', {
            ai_read: { lines: ['A payslip'], worry: 'serious', at: '2026-12-02T07:20:00Z', checks }
         })
      ]);
      admin.listIncomeDocumentsForUser.mockResolvedValue([]);
      await render(CALL);
      const shown = [...host.querySelectorAll('[data-testid="paper-checks"] .papers-check')];
      expect(shown.map((c) => [c.getAttribute('data-tone'), c.textContent])).toEqual([
         ['bad', expect.stringContaining('can’t both be true')],
         ['warn', expect.stringContaining('We can’t see yet')]
      ]);
   });

   it('says what nobody checked right above "Looks good", once for all their links', async () => {
      admin.listProofRequests.mockResolvedValue([request('one', '2026-01-09T07:07:00.000Z'), request('two', '2026-01-09T09:09:00.000Z')]);
      admin.listIncomeDocumentsForUser.mockResolvedValue([]);
      admin.adminPaperChecks.mockResolvedValue({
         people: {},
         not_checked: { u1: [{ paper: 'link', asked: 'GCash or Maya history', sent_at: '2026-01-09T03:00:00Z', history_files: 2 }] }
      });
      await render('2026-01-09T05:00:00.000Z');
      const boxes = [...host.querySelectorAll('[data-testid="paper-warnings"]')];
      expect(boxes.map((b) => b.textContent)).toEqual(
         Array(2).fill('GCash or Maya history (proof link), Jan 9: 2 files not checked for bettingIs it still OK?')
      );
      expect(boxes[0].parentElement?.textContent).toMatch(/Looks good|We have what we need/);
      expect(admin.adminPaperChecks).toHaveBeenCalledTimes(1);
   });

   it('"Looks good" waits for that answer, and every action reads it again', async () => {
      admin.listProofRequests.mockResolvedValue([request('one', '2026-01-09T07:07:00.000Z')]);
      admin.listIncomeDocumentsForUser.mockResolvedValue([]);
      const answers: Array<(v: Record<string, unknown>) => void> = [];
      admin.adminPaperChecks.mockImplementation(() => new Promise((done) => answers.push(done)));
      await render('2026-01-09T05:00:00.000Z');
      const good = () => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Looks good'))!;
      expect(host.textContent).toContain('Checking what nobody looked at…');
      expect(good().disabled).toBe(true);
      await act(async () => answers[0]({ people: {}, not_checked: {}, at: '2026-01-09T08:00:00Z' }));
      expect(good().disabled).toBe(false);
      await act(async () => good().click());
      // With the time its warnings were read: it settles only what was on the screen.
      expect(admin.reviewProofRequest.mock.calls).toEqual([['one', 'ok', null, '2026-01-09T08:00:00Z']]);
      expect(answers).toHaveLength(2);
      expect(good().disabled).toBe(true);
      await act(async () => answers[1]({ people: {}, not_checked: {}, failed: true }));
      expect(host.textContent).toContain('Our checks: could not be loadedIs it still OK?');
      expect(good().disabled).toBe(false);
      admin.adminPaperChecks.mockReset().mockResolvedValue({ people: {}, not_checked: {} });
   });

   it('an old ask that came back after the call still shows', async () => {
      admin.listProofRequests.mockResolvedValue([
         request('old-ask', '2026-11-30T07:16:00.000Z', { submitted_at: '2026-12-02T08:00:00.000Z' })
      ]);
      admin.listIncomeDocumentsForUser.mockResolvedValue([]);
      await render(CALL);
      expect(host.textContent).toContain('Bank statement old-ask');
   });

   it('shows Messenger proof of income sent after the call', async () => {
      admin.listProofRequests.mockResolvedValue([]);
      admin.listIncomeDocumentsForUser.mockResolvedValue([
         {
            id: 'd-after',
            files: [{ path: 'u1/a.jpg', name: 'a.jpg', mime: 'image/jpeg' }],
            note: 'Sent on Messenger · after',
            status: 'done',
            verdict: 'needs_review',
            score: 55,
            memo: 'Payslip, November',
            created_at: '2026-12-02T06:52:00.000Z',
            checks: [],
            flags: [],
            extracted: null,
            user: { id: 'u1', username: 'someone', display_name: 'Someone', monthly_income: null }
         },
         {
            id: 'd-before',
            files: [],
            note: 'Sent on Messenger · before',
            status: 'done',
            verdict: 'looks_good',
            score: 90,
            memo: null,
            created_at: '2026-11-10T06:52:00.000Z',
            checks: [],
            flags: [],
            extracted: null,
            user: { id: 'u1', username: 'someone', display_name: 'Someone', monthly_income: null }
         }
      ]);
      await render(CALL);
      const card = host.querySelector('[data-testid="call-sent-back"]');
      expect(card?.className).not.toContain('hidden');
      expect(card?.textContent).toContain('(1 send)');
      expect(card?.textContent).not.toContain('No proof requests sent');
   });

   it('stays hidden when nothing came after the call', async () => {
      admin.listProofRequests.mockResolvedValue([request('before', '2026-11-20T07:16:00.000Z')]);
      admin.listIncomeDocumentsForUser.mockResolvedValue([]);
      await render(CALL);
      expect(host.querySelector('[data-testid="call-sent-back"]')?.className).toContain('hidden');
   });

   it('without a call time it shows the last 3 days', async () => {
      const recent = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const old = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
      admin.listProofRequests.mockResolvedValue([request('recent', recent), request('old', old)]);
      admin.listIncomeDocumentsForUser.mockResolvedValue([]);
      await render(null);
      const card = host.querySelector('[data-testid="call-sent-back"]');
      expect(card?.textContent).toContain('Sent in the last 3 days');
      expect(card?.textContent).toContain('Bank statement recent');
      expect(card?.textContent).not.toContain('Bank statement old');
   });

   it('tags what came after the last visit NEW, and remembers this visit', async () => {
      window.localStorage.setItem('moodeng.callSheetSeen.u1', String(Date.parse('2026-12-02T07:00:00.000Z')));
      admin.listProofRequests.mockResolvedValue([
         request('seen', '2026-12-02T06:00:00.000Z'),
         request('fresh', '2026-12-02T08:00:00.000Z')
      ]);
      admin.listIncomeDocumentsForUser.mockResolvedValue([]);
      await render(CALL);
      const cards = [...host.querySelectorAll('[data-testid="call-sent-back"] li.papers-card')];
      const fresh = cards.find((c) => c.textContent?.includes('Bank statement fresh'));
      const seen = cards.find((c) => c.textContent?.includes('Bank statement seen'));
      expect(fresh?.querySelector('[data-tone="new"]')?.textContent).toBe('New');
      expect(seen && !seen.querySelector('[data-tone="new"]')).toBe(true);
      expect(Number(window.localStorage.getItem('moodeng.callSheetSeen.u1'))).toBeGreaterThan(Date.parse('2026-12-02T07:00:00.000Z'));
   });

   it('an ask still waiting points to Messenger photos', async () => {
      admin.listProofRequests.mockResolvedValue([
         request('waiting', '2026-12-02T07:16:00.000Z', { status: 'open', files: [], submitted_at: null })
      ]);
      admin.listIncomeDocumentsForUser.mockResolvedValue([]);
      await render(CALL);
      expect(host.textContent).toContain('photos they sent on Messenger show under Proof of income');
   });

   it('a paper our AI could not read: said, and opened from here', async () => {
      const open = vi.spyOn(window, 'open').mockReturnValue(null);
      const papers = [
         { id: 'papers_history', label: 'One month of GCash or bank history', file: null },
         { id: 'papers_bill', label: 'The bill', file: 'u1/evidence/bill-1.jpg' }
      ];
      admin.listProofRequests.mockResolvedValue([request('a', '2026-12-02T06:00:00.000Z', { papers })]);
      admin.listIncomeDocumentsForUser.mockResolvedValue([]);
      await render(CALL);
      const rows = [...host.querySelectorAll('[data-testid="unread-paper"]')];
      expect(rows.map((row) => row.querySelector('.bento-state')?.textContent)).toEqual([
         'The bill: our AI could not read it. Please check it.'
      ]);
      await act(async () => rows[0].querySelector('button')?.click());
      expect(admin.incomeDocumentUrl).toHaveBeenCalledWith('u1/evidence/bill-1.jpg');
      expect(open).toHaveBeenCalledWith('https://example.test/f.jpg', '_blank', 'noopener');
   });
});
