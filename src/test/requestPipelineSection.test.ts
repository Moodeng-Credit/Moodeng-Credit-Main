import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PipelineFacts } from '@/app/admin/requestPipeline';
import { PIPELINE_FIXTURES } from '@/app/admin/requestPipelineFixtures';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const listRequestPipeline = vi.fn<() => Promise<PipelineFacts[]>>();
const forgetRequests = vi.fn();
const homeWorkDone = vi.fn();
const adminRequestApprove = vi.fn();
const adminPaperChecks = vi.fn();
const draftAskPapers = vi.fn();
const askForPapers = vi.fn();
vi.mock('@/app/admin/home/homeWorkStore', () => ({ homeWorkDone: (...args: unknown[]) => homeWorkDone(...args) }));
vi.mock('@/app/admin/teamNotesApi', async (real) => ({ ...(await real<object>()), loadTeamNotes: async () => [] }));
vi.mock('@/app/admin/adminSupabase', () => ({
   listRequestPipeline: () => listRequestPipeline(),
   forgetRequests: () => forgetRequests(),
   adminRequestApprove: (...args: unknown[]) => adminRequestApprove(...args),
   adminPaperChecks: (...args: unknown[]) => adminPaperChecks(...args),
   turnDownRequest: vi.fn(),
   draftAskPapers: (...args: unknown[]) => draftAskPapers(...args),
   askForPapers: (...args: unknown[]) => askForPapers(...args),
   getAdminCallFaces: async () => ({})
}));
// The PDF reader is not needed here, and neither is a real database client (the ID selfie asks it).
vi.mock('@/app/admin/user/files/pdfPages', () => ({ openPdf: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({
   isSupabaseBrowserConfigured: false,
   getSupabaseBrowserClient: () => ({ functions: { invoke: async () => ({ data: { sessions: [] }, error: null }) } })
}));
const sharedDossier = vi.fn();
vi.mock('@/app/admin/sharedLoads', () => ({
   sharedDossier: (...args: unknown[]) => sharedDossier(...args),
   sharedIncomeDocs: async () => [],
   shareInFlight: async () => []
}));
const loadFiles = vi.fn();
vi.mock('@/app/admin/user/files/filesApi', () => ({
   loadFiles: (...args: unknown[]) => loadFiles(...args),
   photoLinks: async () => ({}),
   freshLink: async () => 'https://x.test/a.jpg',
   saveLabelCheck: vi.fn()
}));
const noFiles = {
   docs: [],
   dossierDocs: [],
   proofs: [],
   statements: [],
   prescreens: [],
   messenger: [],
   scans: [],
   checks: [],
   sentFor: {}
};
const { default: RequestPipelineSection } = await import('@/app/admin/RequestPipelineSection');

let root: Root;
let host: HTMLDivElement;
const show = (props: Record<string, unknown> = {}, url = '/admin/requests') =>
   act(async () => root.render(createElement(MemoryRouter, { initialEntries: [url] }, createElement(RequestPipelineSection, props))));
const button = (text: string) => {
   const hit = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(text));
   if (!hit) throw new Error(`no button: ${text}`);
   return hit;
};
const nextFrame = () => new Promise((done) => requestAnimationFrame(done));
const tap = (text: string) => act(async () => button(text).click());

beforeEach(() => {
   host = document.createElement('div');
   document.body.append(host);
   root = createRoot(host);
   Element.prototype.scrollIntoView = vi.fn();
   listRequestPipeline.mockReset().mockResolvedValue(PIPELINE_FIXTURES);
   adminRequestApprove.mockReset();
   adminPaperChecks.mockReset().mockResolvedValue({ people: {}, not_checked: {}, at: '2026-01-22T03:00:00Z' });
   draftAskPapers.mockReset().mockResolvedValue({ ai: true, message: 'A payslip is enough, no COE needed.', notes: [] });
   askForPapers.mockReset().mockResolvedValue({ asked: 'Payslips for the whole month', remove_at: null });
   sharedDossier.mockReset().mockResolvedValue({
      loans: [],
      prescreens: [],
      user: { video_call_starts_at: '2026-12-10T05:00:00Z', video_call_host: 'Emma', video_call_outcome: 'attended' },
      call_screenings: [
         {
            by: 'Emma',
            created_at: '2026-12-10T05:30:00Z',
            score: 4,
            notes: 'Calm and clear.',
            red_flags: 'Late twice',
            answers: { role: 'Nurse' }
         }
      ]
   });
   loadFiles.mockReset().mockResolvedValue({ failed: [], input: noFiles });
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
});

describe('RequestPipelineSection', () => {
   it('after Approve the answer stays on screen although the person moved to another list', async () => {
      await show();
      await tap('Bea Cruz');
      await tap('Approve: put it on the board');
      const input = host.querySelector('input')!;
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'checked by hand');
         input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      adminRequestApprove.mockResolvedValue({ request: { hold: null } });
      listRequestPipeline.mockResolvedValue(
         PIPELINE_FIXTURES.map((f) => (f.user_id === 'u-bea' ? { ...f, request: { ...f.request!, hold: null } } : f))
      );
      await tap('Approve: put it on the board');
      expect(adminRequestApprove).toHaveBeenCalledWith('u-bea', 'checked by hand', '2026-01-22T03:00:00Z');
      // The menu and the other open tabs hear it at once.
      expect(homeWorkDone).toHaveBeenCalledWith('requests');
      expect(host.querySelector('[role=status]')?.textContent).toBe('Bea Cruz: approved. On the board now, fund it from there.');
   });

   it('what the loan is for: the pick from the interview beside what they wrote; no pick, no line', async () => {
      const dossier = (await sharedDossier()) as { user: object };
      await show();
      await tap('Bea Cruz');
      expect(host.querySelector('[data-testid="ask-picked-purpose"]')).toBeNull();
      act(() => root.unmount());
      root = createRoot(host);
      sharedDossier.mockResolvedValue({
         ...dossier,
         user: { ...dossier.user, loan_checkin: { from: 'sign_up', answers: {}, sign_up: { purpose: { v: 'school' } } } }
      });
      await show();
      await tap('Bea Cruz');
      expect(host.querySelector('[data-testid="ask-picked-purpose"]')?.textContent).toBe('In the interview they picked: School');
   });

   it('photos nobody checked for betting: said above the Approve button and again before the yes, which stays possible', async () => {
      const not_checked = [
         {
            paper: 'statement' as const,
            app: 'maya',
            sent_at: '2026-01-09T03:00:00Z',
            gambling_photos: 7,
            gambling_unchecked: 7,
            auto: false
         }
      ];
      listRequestPipeline.mockResolvedValue(PIPELINE_FIXTURES.map((f) => (f.user_id === 'u-bea' ? { ...f, not_checked } : f)));
      adminPaperChecks.mockResolvedValue({ people: {}, not_checked: { 'u-bea': not_checked }, at: '2026-01-22T03:00:00Z' });
      await show();
      await tap('Bea Cruz');
      const card = () => host.querySelector('.bento-ask')!.textContent ?? '';
      expect(card()).toContain('7 of 7 photos not checked for betting. Our reader will not read them by itself. Open the photos and look.');
      expect(card()).not.toContain('Approve anyway?');
      await tap('Approve: put it on the board');
      expect(card()).toContain('Maya history, Jan 9: 7 of 7 photos not checked for betting');
      expect(card()).toContain('Approve anyway?');
      await tap('Papers checked by hand');
      adminRequestApprove.mockResolvedValue({ request: { hold: null } });
      await tap('Approve: put it on the board');
      expect(adminRequestApprove).toHaveBeenCalledTimes(1);
   });

   it('the Approve form reads that person again: no yes before the answer, and what came in since is said', async () => {
      let answer: (v: unknown) => void = () => undefined;
      adminPaperChecks.mockReturnValue(new Promise((done) => (answer = done)));
      await show();
      await tap('Bea Cruz');
      expect(adminPaperChecks).not.toHaveBeenCalled();
      await tap('Approve: put it on the board');
      await tap('Papers checked by hand');
      expect(adminPaperChecks).toHaveBeenCalledWith(['u-bea']);
      const card = () => host.querySelector('.bento-ask')!.textContent ?? '';
      expect(card()).toContain('Checking what nobody looked at…');
      expect(button('Approve: put it on the board').disabled).toBe(true);
      const link = { paper: 'link', asked: 'Maya history', sent_at: '2026-01-22T02:00:00Z', history_files: 1 };
      await act(async () => answer({ people: {}, not_checked: { 'u-bea': [link] }, at: '2026-01-22T03:00:00Z' }));
      expect(card()).toContain('Maya history (proof link), Jan 22: 1 file not checked for betting');
      expect(card()).not.toContain('Checking what nobody looked at…');
      expect(button('Approve: put it on the board').disabled).toBe(false);
   });

   it('reads the list again when a request was removed elsewhere on the page', async () => {
      await show({ version: 0 });
      expect(host.textContent).toContain('Ivy Mercado');
      listRequestPipeline.mockResolvedValue(PIPELINE_FIXTURES.filter((f) => f.user_id !== 'u-ivy'));
      await show({ version: 1 });
      expect(host.textContent).not.toContain('Ivy Mercado');
   });

   it('opens the request picked in the search, and hands back one it does not have', async () => {
      const onFindDone = vi.fn();
      await show({ findRequestId: 'L-ivy', onFindDone });
      expect(button('Ivy Mercado').getAttribute('aria-expanded')).toBe('true');
      expect(onFindDone).toHaveBeenLastCalledWith('L-ivy', true);
      await show({ findRequestId: 'L-test', onFindDone });
      expect(onFindDone).toHaveBeenLastCalledWith('L-test', false);
   });

   it('says when the list could not be read, and never shows that as an empty list', async () => {
      listRequestPipeline.mockRejectedValue(new Error('no network'));
      await show();
      expect(host.querySelector('[role=alert]')?.textContent).toContain('Couldn’t load the requests.');
      expect(host.textContent).not.toContain('No open requests');
      expect(host.textContent).not.toContain('Nothing needs you');
      // A dash, not 0: we don't know.
      expect(button('Needs you').textContent).toBe('Needs you–');
   });

   it('one tap fills the reason for an approve', async () => {
      await show({ facts: PIPELINE_FIXTURES });
      await tap('Bea Cruz');
      await tap('Approve: put it on the board');
      expect(button('Approve: put it on the board').disabled).toBe(true);
      await tap('Papers checked by hand');
      expect(host.querySelector('input')?.value).toBe('Papers checked by hand');
      expect(button('Approve: put it on the board').disabled).toBe(false);
   });

   it('Remove asks the page for that request, and says so when the page has not loaded it', async () => {
      const onRemoveRequest = vi.fn(() => false);
      await show({ facts: PIPELINE_FIXTURES, onRemoveRequest });
      await tap('Ivy Mercado');
      await tap('Remove request');
      expect(onRemoveRequest).toHaveBeenCalledWith('L-ivy');
      expect(host.querySelector('[role=alert]')?.textContent).toContain('still loading');
   });

   it('a funded loan has no Remove button, and its scorecard opens on the whole page and back', async () => {
      await show({ facts: PIPELINE_FIXTURES, onRemoveRequest: () => true, renderRequest: (id: string) => `all about ${id}` });
      await tap('Closed');
      await tap('Fe Tan');
      expect(host.querySelector('[role=region]')?.textContent).not.toContain('Remove request');
      await tap('Open');
      await tap('Ivy Mercado');
      await tap('Scorecard and review note');
      expect(host.textContent).toContain('all about L-ivy');
      await tap('Back to requests');
      expect(button('Ivy Mercado').getAttribute('aria-expanded')).toBe('true');
   });

   it('an Indonesian loan can be paid once it is on the board, not before our check', async () => {
      const facts = PIPELINE_FIXTURES.map((f) => ({ ...f, market: 'ID' }));
      await show({ facts, renderRequest: (id: string) => `pay ${id}` });
      await tap('Ivy Mercado');
      expect(host.querySelector('[role=region]')?.textContent).not.toContain('Pay this loan');
      expect(host.querySelector('[role=region]')?.textContent).toContain('Payment, contact, scorecard and review note');
      await tap('Dan Lim');
      await tap('Pay this loan');
      expect(host.textContent).toContain('pay L-dan');
      await tap('Back to requests');
      expect(button('Dan Lim').getAttribute('aria-expanded')).toBe('true');
   });

   it('a click on a person drops down the documents they sent, each under the paper it is for, and one click opens it', async () => {
      const files = [{ path: 'u/slip.jpg', name: 'slip.jpg', mime: 'image/jpeg', size: 1 }];
      const slip = {
         id: 'd1',
         files,
         status: 'done',
         doc_type: 'payslip',
         verdict: 'looks_good',
         score: 82,
         flags: [],
         extracted: null,
         created_at: '2026-12-17T05:00:00Z'
      };
      loadFiles.mockResolvedValue({ failed: [], input: { ...noFiles, docs: [slip], sentFor: { d1: 'papers_payslips' } } });
      await show({ facts: PIPELINE_FIXTURES });
      await tap('Bea Cruz');
      expect(loadFiles).toHaveBeenCalledWith('u-bea', undefined, { fresh: false });
      const paper = host.querySelector('[data-paper=papers_payslips]')!;
      expect(paper.textContent).toContain('Right kind of document');
      expect(paper.textContent).toContain('Strong proof of income');
      await act(async () => paper.querySelector<HTMLButtonElement>('button[aria-label="Open Payslip"]')!.click());
      expect(host.querySelector('dialog')?.getAttribute('aria-label')).toBe('Payslip');
   });

   it('files that could not be read never look like nothing was sent', async () => {
      loadFiles.mockResolvedValue({ failed: ['proof page files'], input: noFiles });
      await show({ facts: PIPELINE_FIXTURES });
      await tap('Bea Cruz');
      expect(host.querySelector('[role=region] [role=alert]')?.textContent).toContain('Could not load: proof page files');
      expect(host.querySelector('[data-paper=papers_payslips]')?.textContent).toContain('Not loaded');
   });

   it('on a narrow screen a person takes the place of the list, and Back returns to their card', async () => {
      await show({ facts: PIPELINE_FIXTURES });
      // Nobody opens by itself there: the list is the page.
      expect(host.querySelector('[role=region]')).toBeNull();
      await tap('Bea Cruz');
      expect(document.activeElement?.textContent).toBe('Bea Cruz');
      expect(document.activeElement?.tagName).toBe('H2');
      expect(document.getElementById('request-u-bea')?.closest('[hidden]')).not.toBeNull();
      await act(async () => {
         host.querySelector<HTMLButtonElement>('button[aria-label="Back to Loan requests"]')!.click();
         await nextFrame();
      });
      expect(host.querySelector('[role=region]')).toBeNull();
      expect(document.activeElement?.id).toBe('request-u-bea');
   });

   it('on a narrow screen a link to one person opens them, and says so when they are not here', async () => {
      await show({}, '/admin/requests?person=u-dan');
      expect(host.querySelector('[role=region]')?.getAttribute('aria-label')).toBe('Request from Dan Lim');
      act(() => root.unmount());
      root = createRoot(host);
      await show({}, '/admin/requests?person=u-nobody');
      expect(host.querySelector('[role=status]')?.textContent).toBe('That person has no request on this page right now.');
      expect(host.querySelector('[role=region]')).toBeNull();
   });

   it('Escape closes the open form first, and only then the person', async () => {
      await show({ facts: PIPELINE_FIXTURES });
      await tap('Bea Cruz');
      await tap('Approve: put it on the board');
      const escape = () =>
         act(async () => {
            document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            await nextFrame();
         });
      await escape();
      expect(host.querySelector('form')).toBeNull();
      expect(document.activeElement?.textContent).toBe('Approve: put it on the board');
      await escape();
      expect(host.querySelector('[role=region]')).toBeNull();
      expect(document.activeElement?.id).toBe('request-u-bea');
   });

   describe('on a wide screen', () => {
      beforeEach(() => {
         vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1160);
      });
      afterEach(() => vi.restoreAllMocks());
      const opened = () => host.querySelector('[role=region]')?.getAttribute('aria-label');

      it('the first person who needs us is already open, next to the list, and nothing takes the focus', async () => {
         await show({ facts: PIPELINE_FIXTURES });
         const first = host.querySelector('[id^=request-u-]')!;
         expect(first.getAttribute('aria-expanded')).toBe('true');
         expect(first.closest('[hidden]')).toBeNull();
         expect(opened()).toBe(`Request from ${first.querySelector('.bento-card-name')?.textContent}`);
         expect(document.activeElement).toBe(document.body);
      });

      it('the request picked in the search wins over the one that opens by itself', async () => {
         await show({ facts: PIPELINE_FIXTURES, findRequestId: 'L-dan', onFindDone: vi.fn() });
         expect(opened()).toBe('Request from Dan Lim');
      });

      // The live page: the rows come from the database after the page is there, and by then it knows it is wide.
      describe('the list loads after the page', () => {
         const card = (n = 0) => host.querySelectorAll('[id^=request-u-]')[n]?.id;
         const gone = () => host.querySelector('[role=status]')?.textContent ?? '';

         it('a link to one person opens that person, not the first one', async () => {
            const onOpenRequest = vi.fn();
            await show({ onOpenRequest }, '/admin/requests?person=u-dan');
            expect(card()).not.toBe('request-u-dan');
            expect(opened()).toBe('Request from Dan Lim');
            expect(host.querySelectorAll('[aria-expanded=true]')).toHaveLength(1);
            // The page's own buttons were never pointed at somebody else.
            expect(onOpenRequest.mock.calls).toEqual([['L-dan']]);
            expect(gone()).toBe('');
         });

         it('also when they are on the Closed list, and not first there', async () => {
            await show();
            await tap('Closed');
            const last = [...host.querySelectorAll('[id^=request-u-]')].pop()!;
            expect(card()).not.toBe(last.id);
            const name = last.querySelector('.bento-card-name')?.textContent;
            act(() => root.unmount());
            root = createRoot(host);
            await show({}, `/admin/requests?person=${last.id.replace('request-', '')}`);
            expect(button('Closed').getAttribute('aria-pressed')).toBe('true');
            expect(opened()).toBe(`Request from ${name}`);
         });

         it('the request picked in the search opens, not the first one', async () => {
            const onOpenRequest = vi.fn();
            await show({ findRequestId: 'L-dan', onFindDone: vi.fn(), onOpenRequest });
            expect(opened()).toBe('Request from Dan Lim');
            expect(onOpenRequest.mock.calls).toEqual([['L-dan']]);
         });

         it('a searched request that is not here: nobody opens over the one the page shows itself', async () => {
            const onFindDone = vi.fn();
            const onOpenRequest = vi.fn();
            await show({ findRequestId: 'L-test', onFindDone, onOpenRequest });
            expect(onFindDone).toHaveBeenLastCalledWith('L-test', false);
            await show({ findRequestId: null, onFindDone, onOpenRequest });
            expect(opened()).toBeUndefined();
            expect(onOpenRequest).not.toHaveBeenCalled();
            expect(gone()).toBe('');
         });

         it('a link to someone who is not on this page says so and opens nobody by itself', async () => {
            const onOpenRequest = vi.fn();
            await show({ onOpenRequest }, '/admin/requests?person=u-nobody');
            expect(gone()).toBe('That person has no request on this page right now.');
            expect(opened()).toBeUndefined();
            expect(onOpenRequest).not.toHaveBeenCalled();
            // The reader goes on as always: a tap opens a person, a tab opens its first one.
            await tap('Bea Cruz');
            expect(opened()).toBe('Request from Bea Cruz');
            expect(gone()).toBe('');
            await tap('Closed');
            expect(host.querySelector('[aria-expanded=true]')?.id).toBe(card());
         });

         it('they open when a refresh brings them after all', async () => {
            listRequestPipeline.mockResolvedValue(PIPELINE_FIXTURES.filter((f) => f.user_id !== 'u-dan'));
            await show({}, '/admin/requests?person=u-dan');
            expect(gone()).toBe('That person has no request on this page right now.');
            listRequestPipeline.mockResolvedValue(PIPELINE_FIXTURES);
            await tap('Refresh');
            expect(opened()).toBe('Request from Dan Lim');
            expect(gone()).toBe('');
         });

         it('with no link the first person still opens by itself', async () => {
            await show();
            expect(host.querySelector('[aria-expanded=true]')?.id).toBe(card());
         });
      });

      it('another tab opens its own first person, never one who is not on it', async () => {
         await show({ facts: PIPELINE_FIXTURES });
         await tap('Bea Cruz');
         await tap('Closed');
         expect(opened()).not.toBe('Request from Bea Cruz');
         expect(host.querySelector('[aria-expanded=true]')?.id).toBe(host.querySelector('[id^=request-u-]')?.id);
      });

      it('the page is told which request is on screen', async () => {
         const onOpenRequest = vi.fn();
         await show({ facts: PIPELINE_FIXTURES, onOpenRequest });
         await tap('Dan Lim');
         expect(onOpenRequest).toHaveBeenLastCalledWith('L-dan');
      });
   });

   it('a paper with no file under it points at the other files, and those are open', async () => {
      const files = [{ path: 'u/x.jpg', name: 'x.jpg', mime: 'image/jpeg', size: 1 }];
      const odd = {
         id: 'd2',
         files,
         status: 'done',
         doc_type: 'other',
         verdict: null,
         score: 10,
         flags: [],
         extracted: null,
         created_at: '2026-12-17T05:00:00Z'
      };
      loadFiles.mockResolvedValue({ failed: [], input: { ...noFiles, docs: [odd] } });
      await show({ facts: PIPELINE_FIXTURES });
      await tap('Bea Cruz');
      expect(host.querySelector('[data-paper=papers_gscore]')?.textContent).toContain('The score can be typed in too');
      expect(host.querySelector<HTMLDetailsElement>('[role=region] details')?.open).toBe(true);
      expect(host.querySelectorAll('[data-testid=request-document]')).toHaveLength(1);
   });

   it('files that do not count: "Still needed" over them, never "Not sent"', async () => {
      const files = [{ path: 'u/old.jpg', name: 'old.jpg', mime: 'image/jpeg', size: 1 }];
      const old = {
         id: 'd3',
         files,
         status: 'done',
         doc_type: 'payslip',
         verdict: 'looks_good',
         score: 85,
         flags: [],
         extracted: null,
         created_at: '2026-11-27T05:00:00Z'
      };
      loadFiles.mockResolvedValue({ failed: [], input: { ...noFiles, docs: [old] } });
      const bea = PIPELINE_FIXTURES.map((f) => ({
         ...f,
         papers: f.papers?.map((p) => (p.id === 'papers_payslips' ? { id: p.id, label: p.label, state: 'missing' } : p)) ?? null
      }));
      await show({ facts: bea });
      await tap('Bea Cruz');
      const slips = host.querySelector('[data-paper=papers_payslips]')?.textContent ?? '';
      expect(slips).toContain('Still needed');
      expect(slips).not.toContain('Not sent');
      expect(host.querySelector('[role=region]')?.textContent).toContain('1 still needed');
   });

   it('the call sheet is in the opened request: flags, notes and answers', async () => {
      await show({ facts: PIPELINE_FIXTURES });
      await tap('Gia Torres');
      const panel = host.querySelector('[role=region]')!;
      for (const words of ['Came to the call', 'Late twice', 'Calm and clear.', 'Nurse', '4 of 5'])
         expect(panel.textContent).toContain(words);
   });

   it('a call that could not be read is never shown as no call', async () => {
      sharedDossier.mockRejectedValue(new Error('down'));
      await show({ facts: PIPELINE_FIXTURES });
      await tap('Gia Torres');
      expect(host.querySelector('[role=region]')?.textContent).toContain('Could not load the call');
      expect(host.querySelector('[role=region]')?.textContent).not.toContain('No call yet');
   });

   it('one button asks for every missing paper, and nothing goes out before Send', async () => {
      await show();
      await tap('Gia Torres');
      await tap('Ask for 2 missing papers');
      expect(host.querySelector('textarea')?.value).toBe('A payslip is enough, no COE needed.');
      expect(askForPapers).not.toHaveBeenCalled();
      await act(async () => button('Send').click());
      expect(askForPapers).toHaveBeenCalledWith('u-gia', ['papers_payslips', 'papers_bill'], 'A payslip is enough, no COE needed.');
      expect(host.querySelector('[role=status]')?.textContent).toContain('Gia Torres: asked for Payslips for the whole month.');
   });

   it('with Gemini down the papers can still be asked for', async () => {
      draftAskPapers.mockRejectedValue(new Error('down'));
      await show();
      await tap('Gia Torres');
      await tap('Ask for 2 missing papers');
      expect(host.textContent).toContain('Gemini did not answer');
      await act(async () => button('Send').click());
      expect(askForPapers).toHaveBeenCalledWith('u-gia', ['papers_payslips', 'papers_bill'], '');
   });

   it('a refusal from the server stays on screen, and the form stays open', async () => {
      askForPapers.mockRejectedValue(new Error('we asked them for this less than an hour ago'));
      await show();
      await tap('Gia Torres');
      await tap('Ask for 2 missing papers');
      await act(async () => button('Send').click());
      expect(host.querySelector('form [role=alert]')?.textContent).toBe('We asked them for this less than an hour ago');
   });

   it('turned down by a rule: it says so and that it closes by itself, with no decision to make', async () => {
      const facts = PIPELINE_FIXTURES.filter((f) => f.user_id === 'u-bea').map((f) => ({
         ...f,
         request: { ...f.request!, hold: 'not_sent' }
      }));
      await show({ facts });
      await act(async () => host.querySelector<HTMLButtonElement>('#request-u-bea')!.click());
      expect(host.querySelector('.bento-ask')?.textContent).toContain('It closes by itself.');
      expect(host.textContent).not.toContain('Decide on their page');
      expect(host.textContent).not.toContain('Our move');
   });

   it('the face, the name and the state of an opened request each open that part of their page', async () => {
      await show();
      await tap('Bea Cruz');
      const who = host.querySelector('.bento-who')!;
      const to = (selector: string) => who.querySelector(selector)?.getAttribute('href');
      expect(to('a.bento-photo')).toBe('/admin/user/u-bea');
      expect(to('h2 a')).toBe('/admin/user/u-bea');
      expect(who.querySelector('h2')?.textContent).toBe('Bea Cruz');
      expect(to('.bento-who-state a')).toBe('/admin/user/u-bea#s-decided');
      // The card on the board is one button that opens the request: no link inside it.
      expect(host.querySelector('#request-u-bea a')).toBeNull();
   });
});
