// What the walk of 2027-01-01 found on screens nobody had walked: a tap that says something, a page that never says
// "nothing to pay" when it does not know, and the interview without an empty page. Everyone here is made up.
import { act, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import LoansNotLoaded from '@/components/LoansNotLoaded';

import InterviewFlow from '@/app/screen/intake/InterviewFlow';
import { AskCard } from '@/app/screen/intake/interviewCards/cards';
import SendPage from '@/app/send/page';
import { writeKept } from '@/lib/keptField';
import { pointAtNext } from '@/lib/pointAtNext';
import { VoucherStatusPill } from '@/views/dashboard-v2/components/DashboardV2Sections';
import { ConnectHero, PrimaryButton } from '@/views/dashboard/components/connectKit';
import RequestStatusCard from '@/views/dashboard/components/RequestStatusCard';
import { RepayStoryHead } from '@/views/repay/RepayStory';

const READ = { answers: true, lang: 'tl', seconds: 20, transcript: 'x', english: 'Describes their work.', amounts: [], months: null, work: 'cashier', role: null, pattern: 'd1530', people: null, tenure_months: null, pick: null, auth: { reading: false, prompted: false, lying_down: false, person_visible: true }, show: null };
const api = vi.hoisted(() => ({
   startInterview: vi.fn(),
   saveStep: vi.fn(async () => true),
   classifySaved: vi.fn(async () => ({ failed: true })),
   readSavedVideo: vi.fn(),
   explainSaved: vi.fn(),
   followWording: vi.fn(async () => ({ ok: true, skip: true })),
   finishInterview: vi.fn(async () => undefined),
   helpTurn: vi.fn(),
   uploadInterviewClip: vi.fn()
}));
vi.mock('@/lib/intake/interviewApi', () => api);
vi.mock('@/lib/sendLink', async (real) => ({ ...(await real<object>()), fetchSendLink: vi.fn(async () => ({ stage: 'open', folder: 'f', paper: null, last: null })) }));
vi.mock('@/i18n/LocalizationProvider', async (real) => ({
   ...(await real<object>()),
   useLocalization: () => ({ locale: 'en', t: (k: string) => k, setLocale: () => undefined })
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const text = () => host.textContent ?? '';
const at = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const settle = (ms = 30) => act(async () => void (await new Promise((done) => setTimeout(done, ms))));
const show = async (el: ReactElement) => {
   await act(async () => root.render(h(MemoryRouter, null, el)));
   await settle();
};
const button = (t: string) => [...host.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.includes(t));
const tap = (el: Element | null | undefined) => act(async () => (el as HTMLElement).click());

beforeEach(() => {
   window.sessionStorage.clear();
   window.scrollTo = (() => undefined) as typeof window.scrollTo;
   window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} })) as never;
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
});

describe('a step mark', () => {
   it('is a button only when there is a step to go back to', async () => {
      const onPick = vi.fn();
      await show(h(RepayStoryHead, { step: 'source', title: 'Pick', onPick } as never));
      const marks = [...host.querySelectorAll('ol li')];
      expect(marks).toHaveLength(4);
      expect(marks.map((m) => Boolean(m.querySelector('button')))).toEqual([true, false, false, false]);
   });
});

describe('her words and her picture', () => {
   it('a tap brings the step’s button into view, and never presses it', async () => {
      const go = vi.fn();
      const seen = vi.fn();
      await show(h('div', null, h(ConnectHero, { title: 'Connect Facebook', subtitle: 'Only to message you.' }), h(PrimaryButton, { onClick: go }, 'Connect')));
      button('Connect')!.scrollIntoView = seen;
      await tap(host.querySelector('h3'));
      expect(seen).toHaveBeenCalledTimes(1);
      expect(go).not.toHaveBeenCalled();
   });
   it('nothing to point at: nothing happens', () => {
      const lone = document.createElement('p');
      host.append(lone);
      expect(() => pointAtNext(lone)).not.toThrow();
   });
});

describe('the request card', () => {
   const request = { loanId: 'l', amount: 10, reason: 'Medicine', stage: 'sent' } as never;
   it('on the board: her words open it there', async () => {
      const onOpen = vi.fn();
      await show(h(RequestStatusCard, { card: { key: 'on_board', now: 3, items: [] }, language: 'en', onAction: () => undefined, onOpen, request } as never));
      await tap(button('Moo-lenders can see your request'));
      expect(onOpen).toHaveBeenCalledTimes(1);
   });
   it('a paper that is missing opens what the button opens; one our team has is plain words', async () => {
      const onAction = vi.fn();
      const paper = { kind: 'paper', label: 'Your electric bill' };
      await show(h(RequestStatusCard, { card: { key: 'needs_you', now: 1, items: [paper] }, language: 'en', onAction, request } as never));
      await tap(button('electric bill'));
      expect(onAction).toHaveBeenCalledTimes(1);
      await show(h(RequestStatusCard, { card: { key: 'team', now: 2, items: [paper] }, language: 'en', onAction, request } as never));
      expect(text()).toContain('electric bill');
      expect(button('electric bill')).toBeUndefined();
   });
});

describe('the interview', () => {
   it('"One moment…" while the server works out the end, never an empty page', async () => {
      let end: (v: null) => void = () => undefined;
      api.helpTurn.mockReturnValue(new Promise((done) => (end = done)));
      const file = (c: string) => ({ files: [{ path: `${'a'.repeat(32)}/intake-${c}-1.jpg`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] });
      const onDone = vi.fn();
      api.startInterview.mockResolvedValue({
         on: true,
         engine: 3,
         steps: [
            { seq: 1, qid: 'video:v_workpay', kind: 'video', fact: null, raw: null, option_id: null, ms: 1, video: true, retakes: 0, pub: { read: READ } },
            { seq: 2, qid: 'fact:proof_own', kind: 'fact', fact: 'proof_own', raw: null, option_id: 'mine_recent', ms: 1, video: false, retakes: 0, pub: null },
            { seq: 3, qid: 'follow:open', kind: 'follow', fact: null, raw: null, option_id: 'skip', ms: 1, video: false, retakes: 0, pub: null }
         ],
         answers: { work: 'job', payday: 'd1530', worktime: { type: 'full', days: 6 }, band: 'b14', people: 'few', proof: file('proof'), gcash: file('gcash'), bill: file('bill'), debts: { has: 'no', who: [], monthly: null, late: null } },
         reads: { proof: { path: `${'a'.repeat(32)}/intake-proof-1.jpg`, status: 'read', readable: true, doc_type: 'payslip', monthly_php: 15_000, period_days: 30, currency: 'PHP', warnings: [] } }
      });
      await show(h(InterviewFlow, { token: 'a'.repeat(32), locale: 'en', onDone }));
      // Everything is answered already: this opens at the end, while the server still works it out.
      await settle(200);
      expect(api.finishInterview).toHaveBeenCalledTimes(1);
      expect(host.querySelector('.dlg')?.textContent).toContain('One moment…');
      expect(onDone).not.toHaveBeenCalled();
      await act(async () => end(null));
      await settle();
      expect(onDone).toHaveBeenCalledTimes(1);
   }, 20_000);
   it('"Type it instead" has a way back to the answers to tap', async () => {
      await show(h(AskCard, { lang: 'en', said: true, busy: false, options: [{ id: 'a', label: 'Yes, mine' }], allowType: true, onNext: () => undefined }));
      await tap(button('Type it instead'));
      expect(host.querySelector('.opt')).toBeNull();
      await tap(button('Show the answers to tap'));
      expect(host.querySelector('.opt')).not.toBeNull();
   });
});

describe('the link to send papers', () => {
   it('says that a picked file is gone after a reload', async () => {
      writeKept('send:picked', true);
      await show(h(SendPage));
      await settle(60);
      expect(at('lost-file')?.textContent).toContain('pick your file again');
   });
   it('a link that does not work has a person to write to', async () => {
      await show(h(SendPage, { preview: { link: null } }));
      expect([...host.querySelectorAll('a')].some((a) => a.textContent === 'Message us')).toBe(true);
   });
});

describe('what we do not know', () => {
   it('loans that did not come are not "nothing to pay", and there is a button', async () => {
      const onRetry = vi.fn();
      await show(h(LoansNotLoaded, { onRetry }));
      expect(text()).toContain('We could not load your loans');
      await tap(button('Try again'));
      expect(onRetry).toHaveBeenCalledTimes(1);
   });
   it('a status is words, not a pill that looks like a button', async () => {
      await show(h(VoucherStatusPill, { state: 'sent', onClaim: () => undefined }));
      expect(host.querySelector('button')).toBeNull();
      expect(host.querySelector('span')?.className).not.toMatch(/rounded-full|bg-/);
   });
});
