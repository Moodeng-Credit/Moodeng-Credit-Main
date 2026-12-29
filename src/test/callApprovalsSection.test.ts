import { act, type ComponentProps, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { Link, MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AdminCallApprovalRow } from '@/app/admin/adminSupabase';
import CallDecisionBar, { type CallSheetDecision } from '@/app/admin/call/CallDecisionBar';

type ReactActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
(globalThis as ReactActGlobal).IS_REACT_ACT_ENVIRONMENT = true;

const api = vi.hoisted(() => ({
   rows: [] as unknown[],
   decide: vi.fn(),
   reject: vi.fn(),
   approve: vi.fn(),
   override: vi.fn(),
   after: vi.fn(),
   sentBack: [] as Array<{ userId: string; at: string }>
}));

vi.mock('@/app/admin/adminSupabase', () => ({
   getAdminCallApprovals: async () => api.rows,
   getAfterCall: api.after,
   decideAdminCall: api.decide,
   rejectAdminUser: api.reject,
   approveAdminUser: api.approve,
   overrideRejectUser: api.override,
   forgetRequests: () => undefined,
   listSentBackSince: async () => api.sentBack,
   getAdminCallFaces: async (ids: string[]) =>
      Object.fromEntries(ids.map((id) => [id, { avatar: id === 'next' ? 'https://example.com/next.jpg' : null, clip: null, photos: [] }]))
}));
vi.mock('@/app/admin/indonesiaAdmin', () => ({
   fetchIndonesiaProfiles: async () => new Map(),
   telegramUrl: () => null,
   whatsappChatUrl: () => null
}));
vi.mock('@/app/admin/useAdminLive', () => ({ useAdminLiveReload: () => undefined }));
vi.mock('@/app/admin/CallBrief', () => ({ default: ({ userId }: { userId: string }) => createElement('div', { 'data-brief': userId }) }));
vi.mock('@/app/admin/CallSheet', () => ({
   default: ({ row, decision, onClose }: { row: AdminCallApprovalRow; decision?: CallSheetDecision; onClose: () => void }) =>
      createElement(
         'div',
         { 'data-sheet': row.userId },
         decision ? createElement(CallDecisionBar, { decision, onClose, onNext: decision.onNext }) : null
      )
}));
vi.mock('@/app/admin/WaitingToBookSection', () => ({ default: () => createElement('div', { 'data-view': 'waiting' }) }));
vi.mock('@/app/admin/CalendarSection', () => ({ default: () => createElement('div', { 'data-view': 'hours' }) }));

const { default: CallApprovalsSection } = await import('@/app/admin/CallApprovalsSection');
const { default: AfterCallSection } = await import('@/app/admin/calls/AfterCallSection');

// Noon local time, so "today" has room on both sides.
const NOON = new Date(2026, 9, 10, 12, 0, 0).getTime();
const at = (minFromNoon: number) => new Date(NOON + minFromNoon * 60000).toISOString();
const row = (over: Partial<AdminCallApprovalRow>): AdminCallApprovalRow => ({
   userId: 'u',
   name: 'Test Person',
   username: null,
   loanAccessStatus: 'none',
   callStartsAt: null,
   host: 'emma',
   joinUrl: 'https://example.com/call',
   attendance: null,
   outcome: null,
   outcomeAt: null,
   request: null,
   ...over
});

let host: HTMLDivElement;
let root: Root;
const counted = vi.fn();
// Stands in for the admin search: links to a call sheet while Calls is open.
const Links = () =>
   createElement(
      'nav',
      { 'data-at': useLocation().search },
      ['ana', 'ben'].map((id) => createElement(Link, { key: id, to: `/admin/calls?sheet=${id}` }, id))
   );
const mount = async (url = '/admin/calls') => {
   window.history.replaceState(null, '', url);
   await act(async () => {
      root.render(
         createElement(
            MemoryRouter,
            { initialEntries: [url] },
            createElement(Links),
            createElement(CallApprovalsSection, { onCountChange: counted })
         )
      );
   });
   await act(async () => {
      await Promise.resolve();
   });
};
const order = () => Array.from(host.querySelectorAll('[data-flip]')).map((el) => el.getAttribute('data-flip'));
const card = (id: string) => host.querySelector(`#call-${id}`) as HTMLElement;

beforeEach(() => {
   vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
   vi.setSystemTime(NOON);
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
   api.sentBack = [];
   for (const fn of [api.decide, api.reject, api.approve, api.override, api.after, counted]) fn.mockReset();
   api.after.mockResolvedValue([]);
   window.localStorage.clear();
   api.rows = [
      row({ userId: 'later', name: 'Later Lina · @later · later@example.com', callStartsAt: at(120) }),
      row({ userId: 'live', name: 'Live Leo · @live · live@example.com', callStartsAt: at(-5) }),
      row({ userId: 'next', name: 'Next Nina · @next · next@example.com', callStartsAt: at(30) }),
      row({
         userId: 'done',
         name: 'Done Dan · @done · done@example.com',
         callStartsAt: at(-90),
         outcome: 'attended',
         outcomeAt: at(-70),
         loanAccessStatus: 'approved'
      })
   ];
});

afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.useRealTimers();
   vi.restoreAllMocks();
   window.history.replaceState(null, '', '/');
});

const button = (within: ParentNode, text: string) =>
   Array.from(within.querySelectorAll('button')).find((b) => b.textContent?.includes(text)) as HTMLButtonElement;
const press = async (el: HTMLElement) => {
   await act(async () => {
      el.click();
   });
};
const sheet = (id: string) => host.querySelector(`[data-sheet="${id}"]`) as HTMLElement;

describe('Calls: deciding, counting and the views', () => {
   const old = (days: number) => at(-days * 24 * 60);
   beforeEach(() => {
      api.rows = [
         row({ userId: 'ana', name: 'Ana Reyes', callStartsAt: old(9) }),
         row({ userId: 'ben', name: 'Ben Cruz', callStartsAt: old(5), host: 'george' }),
         row({ userId: 'cely', name: 'Cely Lim', callStartsAt: old(3), outcome: 'attended', outcomeAt: old(3) })
      ];
      vi.spyOn(window, 'confirm').mockReturnValue(true);
   });

   it('counts every host, and says how many the filter hides', async () => {
      window.localStorage.setItem('moodeng_admin_calls_host', 'emma');
      await mount();
      // Ana waits for more than a week: under her own line, and not in the count.
      expect(order()).toEqual(['cely', 'ana']);
      expect(host.textContent).toContain('Older than a week, still undecided 1');
      expect(counted).toHaveBeenLastCalledWith(2);
      expect(host.textContent).toContain('1 more to decide for other hosts');
      expect(card('ana').textContent).toContain('waiting 9 days');
      await press(button(host, 'Show all'));
      expect(order()).toEqual(['ben', 'cely', 'ana']);
      expect(host.textContent).not.toContain('for other hosts');
   });

   it('"Showed up" only says that they came: the yes for a loan is a press of its own', async () => {
      const set = (id: string, change: Partial<AdminCallApprovalRow>) => {
         api.rows = (api.rows as AdminCallApprovalRow[]).map((r) => (r.userId === id ? { ...r, ...change } : r));
      };
      api.decide.mockImplementation(async (input: { userId: string }) => {
         set(input.userId, { outcome: 'attended', outcomeAt: at(0), loanAccessStatus: 'pending' });
         return { ok: true, summary: 'Came to the call. Still to decide: a loan, yes or no?' };
      });
      api.approve.mockImplementation(async (id: string) => {
         set(id, { loanAccessStatus: 'approved' });
         return { ok: true, summary: 'Approved for a loan' };
      });
      await mount('/admin/calls?sheet=ana');
      await press(button(card('ana'), 'Showed up'));
      // Nothing is settled yet, on the row and on the sheet: the same two buttons.
      expect(api.approve).not.toHaveBeenCalled();
      for (const place of [card('ana'), sheet('ana')]) {
         expect(button(place, 'Showed up')).toBeUndefined();
         expect(button(place, 'Approve for loan')).toBeDefined();
         expect(button(place, 'Reject')).toBeDefined();
      }
      expect(sheet('ana').textContent).toContain('Still to decide');
      await press(button(sheet('ana'), 'Approve for loan'));
      expect(api.approve.mock.calls).toEqual([['ana']]);
      expect(sheet('ana').textContent).toContain('Approved for a loan');
      expect(button(sheet('ana'), 'Approve for loan')).toBeUndefined();
      await press(button(sheet('ana'), 'Next call'));
      expect(sheet('ana')).toBeNull();
      // Came, and the yes waits: "Decide later" leaves it on the list.
      await press(button(sheet('ben'), 'Showed up'));
      await press(button(sheet('ben'), 'Decide later'));
      expect(card('ben').textContent).toContain('waiting for our yes or no');
      expect(api.decide.mock.calls).toEqual([[{ userId: 'ana', decision: 'attended' }], [{ userId: 'ben', decision: 'attended' }]]);
      await press(button(sheet('ben'), 'Next call'));
      api.approve.mockReset();
      api.approve.mockResolvedValue({ ok: false, summary: 'Still checking their ID' });
      await press(button(sheet('cely'), 'Approve for loan'));
      expect(api.approve).toHaveBeenCalledWith('cely');
      expect(sheet('cely').textContent).toContain('Still checking their ID');
      api.reject.mockResolvedValue({ ok: true, summary: 'Rejected: Cely Lim' });
      await press(button(sheet('cely'), 'Reject'));
      expect(api.reject).toHaveBeenCalledWith('cely');
   });

   it('approved already: "Showed up" ends it, there is nothing left to decide', async () => {
      api.rows = [row({ userId: 'eve', name: 'Eve Go', callStartsAt: old(1), loanAccessStatus: 'approved' })];
      api.decide.mockImplementation(async () => {
         api.rows = (api.rows as AdminCallApprovalRow[]).map((r) => ({ ...r, outcome: 'attended', outcomeAt: at(0) }));
         return { ok: true, summary: 'Eve Go came to the call' };
      });
      await mount('/admin/calls?sheet=eve');
      await press(button(sheet('eve'), 'Showed up'));
      expect(sheet('eve').textContent).toContain('Eve Go came to the call');
      expect(button(sheet('eve'), 'Approve for loan')).toBeUndefined();
      expect(button(sheet('eve'), 'Back to the list')).toBeDefined();
   });

   it('After the call: three groups, who said yes and when, and the buttons only where a yes or no is missing', async () => {
      const today = (min: number) => at(min);
      const people = [
         { id: 'cely', group: 'decide', name: 'Cely Lim', callAt: old(3), host: 'emma', cameAt: old(3), cameBy: 'Emma', score: 4 },
         { id: 'fe', group: 'missing', facebookName: 'Fe Ong', username: 'moodeng-ab12cd', callAt: today(-120), host: 'george', cameAt: today(-100), yesAt: today(-90), yesBy: 'Emma', whose: 'them', line: 'Loan form not sent, still missing: electric bill.' },
         { id: 'gil', group: 'missing', name: 'Gil Yu', yesAt: today(-60), whose: 'us', line: 'Request for $15 held: nobody has looked.', loan: { id: 'l1', amount: 15, hold: 'awaiting_proof', sentAt: today(-50) } },
         { id: 'hana', group: 'money', name: 'Hana Lee', yesAt: old(1), yesBy: 'George', loan: { id: 'l2', amount: 20, sentAt: today(-30) } }
      ];
      api.after.mockImplementation(async () => people);
      await mount('/admin/calls?view=after');
      const chip = Array.from(host.querySelectorAll('.bento-chip')).find((b) => b.textContent?.startsWith('After the call'));
      expect(chip?.textContent).toBe('After the call4');
      const group = (title: string) => host.querySelector(`section[aria-label="${title}"]`) as HTMLElement;
      const decide = group('Waiting for our yes or no');
      const missing = group('Approved for a loan, something is missing');
      const money = group('Approved for a loan, waiting for money');
      expect(decide.textContent).toContain('marked by Emma');
      expect(decide.textContent).toContain('Call sheet, 4 of 5');
      expect(decide.textContent).not.toContain('Yes');
      const [fe, gil] = Array.from(missing.querySelectorAll('li'));
      // Their call was with George, the yes came from Emma: both are said.
      expect(fe.textContent).toContain('Fe Ong');
      expect(fe.textContent).toContain('Call with George, today at 10:00');
      expect(fe.textContent).toContain('Yes from Emma, 10:30');
      expect(fe.textContent).toContain('Their turn. Loan form not sent');
      expect(gil.textContent).toContain('By whom was not saved.');
      expect(gil.textContent).toContain('Our turn. Request for $15 held');
      expect(gil.querySelector('a[href="/admin/requests?user=gil"]')).not.toBeNull();
      expect(money.textContent).toContain('Yes from George, yesterday');
      expect(money.textContent).toContain('$20 is on the board since 11:30');
      for (const g of [missing, money]) expect(g.querySelectorAll('button')).toHaveLength(0);
      expect(host.textContent).not.toMatch(/[✅❌🚫⏭📋🎥👤📥⏳🟢🔓]/u);

      api.approve.mockImplementation(async () => {
         api.after.mockResolvedValue(people.map((p) => (p.id === 'cely' ? { ...p, group: 'missing', yesAt: today(0), yesBy: 'Emma', whose: 'them' } : p)));
         return { ok: true, summary: 'Approved for a loan: Cely Lim' };
      });
      await press(button(decide, 'Approve for loan'));
      expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('for a LOAN'));
      expect(api.approve).toHaveBeenCalledWith('cely');
      expect(host.textContent).toContain('Approved for a loan: Cely Lim');
      expect(group('Waiting for our yes or no').textContent).toContain('Nobody. Everyone who came has an answer.');
      expect(group('Approved for a loan, something is missing').textContent).toContain('Cely Lim');
   });

   it('After the call: a yes that has to wait is grey and says why, a no never is', async () => {
      const box = document.createElement('div');
      const own = createRoot(box);
      const run = vi.fn(async () => undefined);
      await act(async () =>
         own.render(
            createElement(
               MemoryRouter,
               null,
               createElement<ComponentProps<typeof AfterCallSection>>(AfterCallSection, {
                  people: [{ id: 'ina', group: 'decide', name: 'Ina Go', cameAt: at(-60) }],
                  error: null,
                  now: NOON,
                  rows: null,
                  busyId: null,
                  notice: null,
                  heldWords: () => 'Account they spend from not seen.',
                  actionsFor: () => [
                     { key: 'approve', label: 'Approve for loan', tone: 'main', locked: true, run },
                     { key: 'reject', label: 'Reject', tone: 'bad', run }
                  ],
                  onOpenSheet: () => undefined
               })
            )
         )
      );
      expect(button(box, 'Approve for loan').disabled).toBe(true);
      expect(button(box, 'Reject').disabled).toBe(false);
      expect(box.textContent).toContain('Account they spend from not seen.');
      await act(async () => own.unmount());
   });

   it('After the call: a list that did not load says so, and the calls still work', async () => {
      api.after.mockRejectedValue({ message: 'too slow' });
      await mount('/admin/calls?view=after');
      expect(host.querySelector('[role="alert"]')?.textContent).toContain('too slow');
      const calls = Array.from(host.querySelectorAll('.bento-chip')).find((b) => b.textContent?.startsWith('Calls')) as HTMLElement;
      await press(calls);
      expect(order()).toEqual(['ben', 'cely', 'ana']);
   });

   it('takes back a loan yes on the sheet, never with the plain Reject', async () => {
      api.rows = [
         row({ userId: 'dan', name: 'Dan Sy', callStartsAt: old(1), outcome: 'attended', outcomeAt: old(1), loanAccessStatus: 'approved' })
      ];
      api.override.mockResolvedValue({ ok: true, summary: 'No new loans for Dan Sy' });
      await mount('/admin/calls?sheet=dan');
      expect(sheet('dan').textContent).toContain('Approved for loan');
      expect(button(sheet('dan'), 'Decide later')).toBeUndefined();
      await press(button(sheet('dan'), 'Override reject: loan'));
      expect(api.override).toHaveBeenCalledWith('dan', 'loan');
      expect(api.reject).not.toHaveBeenCalled();
      expect(sheet('dan').textContent).toContain('No new loans for Dan Sy');
   });

   it('leaves a call for later without saving anything', async () => {
      await mount('/admin/calls?sheet=ana');
      await press(button(sheet('ana'), 'Decide later'));
      await press(button(sheet('ana'), 'Next call'));
      expect(sheet('ben')).not.toBeNull();
      expect(api.decide).not.toHaveBeenCalled();
      expect(counted).toHaveBeenLastCalledWith(2);
   });

   it('still says what happened when a decided request leaves the list', async () => {
      api.rows = [row({ userId: 'ask', name: 'Dina Uy', request: { id: 'r1', kind: 'approval', reason: null, createdAt: old(1) } })];
      api.decide.mockImplementation(async () => {
         api.rows = [];
         return { ok: true, summary: 'Approved: Dina Uy' };
      });
      await mount('/admin/calls?sheet=ask');
      await press(button(sheet('ask'), 'Approve for loan'));
      expect(api.decide).toHaveBeenCalledWith({ requestId: 'r1', decision: 'approved' });
      expect(sheet('ask').textContent).toContain('Approved: Dina Uy');
      expect(sheet('ask').textContent).toContain('No other calls to decide.');
   });

   it('offers no decision on a linked person who is not on the list', async () => {
      await mount('/admin/calls?sheet=stranger');
      expect(sheet('stranger').querySelector('button')).toBeNull();
   });

   it('shows the view in the link, with the call sheet still on top', async () => {
      await mount('/admin/calls?view=waiting&sheet=ben');
      expect(host.querySelector('[data-view="waiting"]')).not.toBeNull();
      expect(sheet('ben')).not.toBeNull();
      expect(counted).toHaveBeenLastCalledWith(2);
      await press(button(host, 'Calendar and hours'));
      expect(host.querySelector('[data-view="hours"]')).not.toBeNull();
      const calls = Array.from(host.querySelectorAll('.bento-chip')).find((b) => b.textContent?.startsWith('Calls')) as HTMLElement;
      expect(calls.textContent).toBe('Calls2');
      await press(calls);
      expect(order()).toEqual(['ben', 'cely', 'ana']);
   });

   it('opens each new linked sheet while Calls is open, and closing takes it out of the address', async () => {
      const nav = () => host.querySelector('nav') as HTMLElement;
      const link = (id: string) => nav().querySelector(`a[href$="${id}"]`) as HTMLElement;
      await mount();
      await press(link('ana'));
      expect(sheet('ana')).not.toBeNull();
      await press(link('ben'));
      expect(sheet('ana')).toBeNull();
      expect(sheet('ben')).not.toBeNull();
      await press(button(sheet('ben'), 'Decide later'));
      await press(button(sheet('ben'), 'Next call'));
      expect(nav().dataset.at).toBe('');
      await press(button(sheet('cely'), 'Decide later'));
      await press(button(sheet('cely'), 'Next call'));
      await press(button(sheet('ana'), 'Decide later'));
      await press(button(sheet('ana'), 'Back to the list'));
      expect(host.querySelector('[data-sheet]')).toBeNull();
      await press(link('ben'));
      expect(sheet('ben')).not.toBeNull();
   });

   it('remembers the list, in order, when a name is opened', async () => {
      await mount();
      await press(card('ben').querySelector('a[href="/admin/user/ben"]') as HTMLElement);
      expect(JSON.parse(window.localStorage.getItem('moodeng.admin.trail') ?? '{}')).toMatchObject({
         label: 'Calls',
         path: '/admin/calls',
         ids: ['ben', 'cely', 'ana']
      });
   });
});

describe('CallApprovalsSection (Calls screen)', () => {
   it("shows one host's calls when picked, and remembers it", async () => {
      api.rows = (api.rows as AdminCallApprovalRow[]).map((r) => (r.userId === 'next' ? { ...r, host: 'george' } : r));
      await mount();
      expect(order()).toEqual(['live', 'next', 'later']);
      const george = Array.from(host.querySelectorAll('[role="group"] button')).find(
         (b) => b.textContent === 'george'
      ) as HTMLButtonElement;
      await act(async () => {
         george.click();
      });
      expect(order()).toEqual(['next']);
      expect(card('next').textContent).toContain('Up next');
      expect((host.querySelector('aside') as HTMLElement).textContent).toContain('1 call · 1 to go');
      expect(window.localStorage.getItem('moodeng_admin_calls_host')).toBe('george');
      window.localStorage.removeItem('moodeng_admin_calls_host');
   });

   it('shows the call on now, then the next one, then the rest', async () => {
      await mount();
      expect(order()).toEqual(['live', 'next', 'later']);
      expect(card('live').textContent).toContain('On now');
      expect(card('live').textContent).toContain('Live Leo');
      expect(card('live').textContent).toContain('Showed up');
      expect(card('next').textContent).toContain('Up next');
      // Their picture when we have one, their initial when we don't.
      expect(card('next').querySelector('img')?.getAttribute('src')).toBe('https://example.com/next.jpg');
      expect(card('later').querySelector('img')).toBeNull();
      // The brief is written for the people at the top only.
      expect(Array.from(host.querySelectorAll('[data-brief]')).map((el) => el.getAttribute('data-brief'))).toEqual(['live', 'next']);
      // The next call shows its decision buttons and a way to the full profile without opening anything.
      expect(card('next').textContent).toContain('Showed up');
      expect(card('next').textContent).toContain('Reject');
      expect(
         Array.from(card('next').querySelectorAll('a[href="/admin/user/next"]')).some((a) => a.textContent?.includes('Full profile'))
      ).toBe(true);
      // Later calls are one line: short name only, no email.
      expect(card('later').textContent).toContain('Later Lina');
      expect(card('later').textContent).not.toContain('later@example.com');
   });

   it('says the next call in words, and its main button opens the call sheet', async () => {
      await mount();
      expect(card('next').textContent).toContain('in 30 minutes');
      expect(card('next').textContent).toContain('With Emma');
      // The page's own labels carry no emoji: a sign is drawn beside the words.
      expect(host.textContent).not.toMatch(/[✅❌🚫⏭📋🎥👤📥⏳🟢]/u);
      await press(button(card('next'), 'Get ready'));
      expect(sheet('next')).not.toBeNull();
   });

   it('keeps "No show" and "Reject" one tap away on the top card, each asking first', async () => {
      const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
      api.decide.mockResolvedValue({ ok: true, summary: 'Saved' });
      await mount();
      await press(button(card('live'), 'No show'));
      await press(button(card('live'), 'Reject'));
      expect(ask).toHaveBeenCalledTimes(2);
      expect(api.decide).not.toHaveBeenCalled();
      ask.mockReturnValue(true);
      await press(button(card('live'), 'No show'));
      expect(api.decide).toHaveBeenCalledWith({ userId: 'live', decision: 'no_show' });
   });

   it('lists the whole day on the schedule, finished calls included', async () => {
      await mount();
      const schedule = host.querySelector('aside') as HTMLElement;
      expect(schedule.textContent).toContain('Today');
      expect(schedule.textContent).toContain('4 calls · 3 to go');
      const names = Array.from(schedule.querySelectorAll('ol button')).map((b) => b.textContent ?? '');
      expect(names.map((n) => (n.match(/Done Dan|Live Leo|Next Nina|Later Lina/) ?? [''])[0])).toEqual([
         'Done Dan',
         'Live Leo',
         'Next Nina',
         'Later Lina'
      ]);
      expect(names[0]).toContain('Approved');
      expect(names[1]).toContain('On now');
      expect(names[2]).toContain('Up next');
   });

   it('moves a call up the line when its time changes, and says so', async () => {
      await mount();
      api.rows = (api.rows as AdminCallApprovalRow[]).map((r) => (r.userId === 'later' ? { ...r, callStartsAt: at(15) } : r));
      await act(async () => {
         vi.advanceTimersByTime(30000);
         await Promise.resolve();
      });
      await act(async () => {
         await Promise.resolve();
      });
      expect(order()).toEqual(['live', 'later', 'next']);
      expect(card('later').textContent).toContain('Up next');
      expect(card('later').textContent).toContain('Time changed');
   });

   it('marks people who sent proof back since their call, until their call sheet is opened', async () => {
      // Done Dan's call was at -90 min: one send after it, one long before (not counted). Live Leo's call just began.
      api.sentBack = [
         { userId: 'done', at: at(-30) },
         { userId: 'done', at: at(-3000) },
         { userId: 'live', at: at(-1) }
      ];
      await mount();
      await act(async () => {
         await Promise.resolve();
      });
      const approved = Array.from(host.querySelectorAll('[role="tab"], button')).find((b) =>
         b.textContent?.startsWith('Approved')
      ) as HTMLButtonElement;
      await act(async () => {
         approved.click();
      });
      const pill = Array.from(card('done').querySelectorAll('button')).find((b) => b.textContent?.endsWith('new')) as HTMLButtonElement;
      expect(pill.textContent).toBe('1 new');
      await act(async () => {
         pill.click();
      });
      expect(host.querySelector('[data-sheet="done"]')).not.toBeNull();
   });
});
