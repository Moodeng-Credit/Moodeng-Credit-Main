import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { claudeAllLink } from '@/app/admin/close/closeApi';
import type { CloseBoxProps } from '@/app/admin/close/CloseBox';
import { CLOSE_BOARD, CLOSE_EMPTY, CLOSE_NOW } from '@/app/admin/close/closeFixtures';
import {
   agoWords,
   aiWords,
   checkedWords,
   goesByWords,
   headline,
   inAll,
   joinedWords,
   kindOf,
   leftOutOf,
   nightWords,
   wantsParts,
   whenWords
} from '@/app/admin/close/closeModel';

import type { AskAnswer, AskTurn, CloseBoard } from '../../supabase/functions/_shared/closePeople';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const getAdminCallFaces = vi.fn<(ids: string[]) => Promise<object>>(async () => ({}));
vi.mock('@/app/admin/adminSupabase', () => ({ getAdminCallFaces: (ids: string[]) => getAdminCallFaces(ids) }));
vi.mock('@/lib/supabase/client', () => ({ isSupabaseBrowserConfigured: false, getSupabaseBrowserClient: () => ({}) }));

const { default: CloseBox } = await import('@/app/admin/close/CloseBox');

const onCheckNow = vi.fn();
const onOpenList = vi.fn();
const onStart = vi.fn<CloseBoxProps['onStart']>();
const onStop = vi.fn<CloseBoxProps['onStop']>();
const onAsk = vi.fn<(userId: string, turns: AskTurn[]) => Promise<AskAnswer>>();
const onSendDraft = vi.fn<CloseBoxProps['onSendDraft']>();

let root: Root;
let host: HTMLDivElement;
const show = (over: Partial<CloseBoxProps> = {}) =>
   act(async () =>
      root.render(
         createElement(
            MemoryRouter,
            null,
            createElement(CloseBox, {
               board: CLOSE_BOARD,
               failed: false,
               checking: false,
               aiName: 'our AI',
               now: CLOSE_NOW,
               onCheckNow,
               onOpenList,
               onStart,
               onStop,
               onAsk,
               onSendDraft,
               openInClaude: (id: string) => `claude://person/${id}`,
               ...over
            })
         )
      )
   );
const cardOf = (first: string) => {
   const hit = [...host.querySelectorAll('[data-testid=close-card]')].find(
      (c) => c.querySelector('.bento-close-first')?.textContent === first
   );
   if (!hit) throw new Error(`no card: ${first}`);
   return hit;
};
const buttonIn = (el: Element, text: string) => {
   const hit = [...el.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').includes(text));
   if (!hit) throw new Error(`no button: ${text}`);
   return hit;
};
const tap = (el: Element, text: string) => act(async () => buttonIn(el, text).click());
const mains = (el: Element) => el.querySelectorAll('.bento-btn[data-kind=go]');
const type = (input: HTMLInputElement, text: string) =>
   act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
   });

beforeEach(() => {
   host = document.createElement('div');
   document.body.append(host);
   root = createRoot(host);
   for (const fn of [onCheckNow, onOpenList, onStart, onStop, onAsk, onSendDraft, getAdminCallFaces]) fn.mockClear();
   onStart.mockReset().mockResolvedValue({ ok: true, at: new Date(CLOSE_NOW + 24 * 3_600_000).toISOString() });
   onStop.mockReset().mockResolvedValue({ ok: true });
   onAsk.mockReset().mockResolvedValue({ text: 'One paper is left.', draft: null });
   onSendDraft.mockReset().mockResolvedValue({ ok: true });
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
});

describe('Who is close to a loan: the words', () => {
   it('says times the way the viewer would', () => {
      const at = (h: number, day = 27) => new Date(2026, 11, day, h).toISOString();
      expect(whenWords(at(18), CLOSE_NOW)).toBe('today, 6 PM');
      expect(whenWords(at(9, 28), CLOSE_NOW)).toBe('tomorrow, 9 AM');
      expect(whenWords(at(9, 30), CLOSE_NOW)).toBe('Wednesday, 9 AM');
      expect(whenWords(at(12), CLOSE_NOW)).toBe('2 hours ago');
      expect(whenWords('after the call', CLOSE_NOW)).toBe('after the call');
      expect(agoWords(new Date(CLOSE_NOW - 20_000).toISOString(), CLOSE_NOW)).toBe('just now');
      expect(checkedWords(CLOSE_BOARD, CLOSE_NOW)).toBe('Checked 2 hours ago. Next check: today, 6 PM.');
      expect(checkedWords({ ...CLOSE_BOARD, nextAt: at(13) }, CLOSE_NOW)).toBe('Checked 2 hours ago. A new check is due.');
      // Sign-up times are on the team's clock, Bangkok, wherever the viewer sits.
      expect(joinedWords('2026-12-27T01:23:00Z', Date.parse('2026-12-27T05:00:00Z'))).toBe('today, 8:23 AM');
      expect(joinedWords('2026-12-26T14:00:00Z', Date.parse('2026-12-27T05:00:00Z'))).toBe('yesterday, 9 PM');
   });

   it('counts who needs us, who needs one press, and what the AI does', () => {
      expect(headline({ you: 3, press: 2, ai: 9 }, 'Claude')).toBe('3 need you. 2 need one press. Claude is doing 9.');
      expect(headline({ you: 1, press: 0, ai: 4 }, 'our AI')).toBe('1 needs you. Our AI is doing 4.');
      expect(headline({ you: 0, press: 0, ai: 0 }, 'Claude')).toBe('Nothing to do right now.');
      expect(aiWords('The AI reminds Rhea.', 'Claude')).toBe('Claude reminds Rhea.');
      expect(aiWords('The AI reminds Rhea.', 'our AI')).toBe('Our AI reminds Rhea.');
   });

   it('what the loan is for never stands next to the name: only the amount does', async () => {
      expect(wantsParts('$10 for school')).toEqual({ amount: '$10', what: 'Loan for school' });
      expect(wantsParts('$15.50')).toEqual({ amount: '$15.50', what: null });
      expect(wantsParts('For their shop')).toEqual({ amount: null, what: 'Loan for their shop' });
      expect(wantsParts(null)).toEqual({ amount: null, what: null });
      await show();
      const liza = cardOf('Liza');
      expect(liza.querySelector('.bento-close-wants')?.textContent).toBe('Wants $10');
      expect(liza.querySelector('.bento-close-name')?.textContent).toBe('LizaCustomer Service RepresentativeLoan for school');
      // Folded: the name and what is left, nothing beside them.
      expect(cardOf('Arnel').querySelector('.bento-close-wants')).toBeNull();
      expect(cardOf('Arnel').textContent).not.toContain('school');
   });

   it('a message nobody can receive is no button', () => {
      const jonast = CLOSE_BOARD.people.find((p) => p.first === 'Jonast')!;
      expect(kindOf(jonast)).toBe('ask');
      expect(kindOf({ ...jonast, message: { ...jonast.message!, ways: [] } })).toBe('none');
      expect(kindOf({ ...jonast, message: null })).toBe('none');
      expect(kindOf(jonast, { at: 'started', when: null, pressed: 0 })).toBe('ai');
   });
});

describe('Who is close to a loan: the box', () => {
   it('opens with one sentence, the check times, and four shelves in triage order', async () => {
      await show();
      expect(host.querySelector('h3')?.textContent).toBe('4 need you. 2 need one press. Our AI is doing 66.');
      expect(host.querySelector('[data-testid=close-checked]')?.textContent).toBe('Checked 2 hours ago. Next check: today, 6 PM.');
      expect([...host.querySelectorAll('h4')].map((h) => h.textContent)).toEqual([
         'Almost done 6',
         'New since yesterday 13',
         'On the way 11',
         'Just started, or quiet 60'
      ]);
      expect(host.querySelectorAll('[data-testid=close-lane-now] [data-testid=close-card][data-size=big]')).toHaveLength(6);
      // On the way: the first three, and the one that needs us even though it stands lower.
      expect([...host.querySelectorAll('[data-testid=close-lane-soon] .bento-close-first')].map((n) => n.textContent)).toEqual([
         'Gemma',
         'Arnel',
         'Joy',
         'Nestor'
      ]);
      await tap(host, 'Show all 11');
      expect(host.querySelectorAll('[data-testid=close-lane-soon] [data-testid=close-card][data-size=small]')).toHaveLength(11);
      await tap(host, 'Show fewer');
      // People's data stays out of recordings.
      const box = host.querySelector('[data-testid=close-box]')!;
      expect(box.classList.contains('ph-no-capture')).toBe(true);
      expect(box.getAttribute('data-clarity-mask')).toBe('true');
      await tap(host, 'Check now');
      expect(onCheckNow).toHaveBeenCalledTimes(1);
      await tap(host, 'Open the full list');
      expect(onOpenList).toHaveBeenCalledTimes(1);
   });

   it('every card has at most one main button, and none where the AI has it', async () => {
      await show();
      for (const card of host.querySelectorAll('[data-testid=close-card]')) {
         const kind = card.getAttribute('data-kind');
         const folded = card.hasAttribute('data-folded');
         expect(mains(card).length).toBe(!folded && (kind === 'you' || kind === 'ask') ? 1 : 0);
      }
      const maricel = cardOf('Maricel');
      expect(mains(maricel)[0].textContent).toBe('Say yes or no');
      expect(mains(maricel)[0].getAttribute('href')).toBe('/admin/requests?person=c-maricel');
      expect(maricel.textContent).toContain('New: Sent the payslip');
      // Why it needs us stands right above the button.
      expect(maricel.querySelector('.bento-close-why')?.textContent).toBe('All papers are read. Maricel waits for a yes or a no.');
      expect(maricel.querySelector('.bento-close-why')?.nextElementSibling).toBe(mains(maricel)[0]);
      expect(maricel.querySelector('article')?.getAttribute('aria-label')).toBe('Maricel Santos');
      // Colour is never the only sign: the row of grains has its count in words.
      expect(maricel.querySelector('.bento-close-steps')?.textContent).toBe('7 of 7 done, waiting 5 hours');
      expect(maricel.querySelectorAll('.bento-close-grains i[data-done]')).toHaveLength(7);
   });

   it('the AI has it: calm, says what and when, with a quiet way to stop', async () => {
      await show();
      const rhea = cardOf('Rhea');
      const calm = rhea.querySelector('[data-testid=close-calm]')!;
      expect(calm.textContent).toContain('Our AI is doing it');
      expect(calm.textContent).toContain('Our AI reminds Rhea about the electric bill.');
      expect(calm.textContent).toContain('Next: today, 6 PM. Sent 1 of 3, started by Emma. Nothing for you to do.');
      await tap(rhea, 'Stop the reminders');
      expect(onStop).toHaveBeenCalledWith('c-rhea');
      expect(rhea.textContent).toContain('Stopped. No more reminders go to Rhea.');
      expect(mains(rhea)).toHaveLength(0);
      // The AI does it by itself and nobody pressed anything: nothing to stop.
      await tap(cardOf('Arnel'), 'Show more about Arnel');
      expect([...cardOf('Arnel').querySelectorAll('button')].some((b) => b.textContent?.includes('Stop'))).toBe(false);
   });

   it('"Send it now" on an AI card shows the words first, and sends only on "Yes, send it"', async () => {
      await show();
      // Nothing to send, or reminders already running: no such link.
      expect([...cardOf('Rhea').querySelectorAll('button')].some((b) => b.textContent === 'Send it now')).toBe(false);
      const arnel = cardOf('Arnel');
      await tap(arnel, 'Show more about Arnel');
      expect(arnel.querySelector('[data-testid=close-words]')).toBeNull();
      await tap(arnel, 'Send it now');
      expect(onStart).not.toHaveBeenCalled();
      expect(arnel.querySelector('[data-testid=close-hurry] blockquote')?.textContent).toBe(
         'Hi Arnel! Your payslip is the next thing for your $15. Tap the button to send it.'
      );
      await tap(arnel, 'No');
      expect(arnel.querySelector('[data-testid=close-hurry]')).toBeNull();
      expect(onStart).not.toHaveBeenCalled();
      await tap(arnel, 'Send it now');
      await tap(arnel, 'Yes, send it');
      expect(onStart).toHaveBeenCalledWith('c-arnel');
      expect(arnel.querySelector('[data-testid=close-calm]')?.textContent).toContain('The message to Arnel went out.');
      expect(mains(arnel)).toHaveLength(0);
   });

   it('shows the exact words before the press, then turns into "being done"', async () => {
      await show();
      const jonast = cardOf('Jonast');
      expect(mains(jonast)[0].textContent).toBe('Let our AI do it');
      // The card stays short: the words open on a tap that stands in the same card as the button, and send nothing.
      expect(jonast.querySelector('[data-testid=close-words]')).toBeNull();
      expect(jonast.querySelector('.bento-close-why')?.textContent).toBe('Our AI writes to Jonast by Messenger, then keeps reminding.');
      const see = buttonIn(jonast.querySelector('article')!, 'See the message');
      expect(see.getAttribute('aria-expanded')).toBe('false');
      await act(async () => see.click());
      expect(see.getAttribute('aria-expanded')).toBe('true');
      expect(onStart).not.toHaveBeenCalled();
      expect(jonast.querySelector('article blockquote')).toBeNull();
      const words = jonast.querySelector('[data-testid=close-more] [data-testid=close-words]')!;
      expect(words.textContent).toContain('Our AI sends this by Messenger, then keeps reminding Jonast:');
      expect(words.querySelector('blockquote')?.textContent).toBe(CLOSE_BOARD.people.find((p) => p.first === 'Jonast')!.message!.text);
      expect(words.textContent).toContain('Their button: Send my GCash history');
      expect(jonast.querySelector('.bento-close-new')?.textContent).toBe('New');
      // No reminders after this one: it must not promise them.
      expect(cardOf('Dodong').querySelector('.bento-close-why')?.textContent).toBe('Our AI writes to Dodong by Messenger and email, once.');
      await tap(cardOf('Dodong'), 'See the message');
      expect(cardOf('Dodong').querySelector('figcaption')?.textContent).toBe(
         'Our AI sends this by Messenger and email once. After that it is up to them:'
      );
      await tap(jonast, 'Let our AI do it');
      expect(onStart).toHaveBeenCalledWith('c-jonast');
      expect(mains(jonast)).toHaveLength(0);
      const calm = jonast.querySelector('[data-testid=close-calm]')!;
      expect(calm.textContent).toContain('The message to Jonast went out.');
      expect(calm.textContent).toContain('Next: tomorrow, 2:10 PM.');
      // The keyboard lands on the new line, not on nothing.
      expect(document.activeElement).toBe(calm);
      expect(host.querySelector('h3')?.textContent).toBe('4 need you. 1 needs one press. Our AI is doing 67.');
   });

   it('a list worked out before the press does not bring the button back', async () => {
      await show();
      await tap(cardOf('Jonast'), 'Let our AI do it');
      // A check that was already running comes back: it is newer than the old list, older than the press.
      await show({ board: { ...CLOSE_BOARD, readAt: new Date(CLOSE_NOW - 60_000).toISOString() } });
      expect(cardOf('Jonast').getAttribute('data-kind')).toBe('ai');
      expect(mains(cardOf('Jonast'))).toHaveLength(0);
      // The next look was worked out after the press: now the list decides.
      await show({ board: { ...CLOSE_BOARD, readAt: new Date(CLOSE_NOW + 60_000).toISOString() } });
      expect(cardOf('Jonast').getAttribute('data-kind')).toBe('ask');
   });

   it('who does the next thing decides the card, not old reminders', async () => {
      const jonast = CLOSE_BOARD.people.find((p) => p.first === 'Jonast')!;
      const follow = { by: 'Emma', since: CLOSE_BOARD.readAt, sent: 3, max: 3 };
      expect(kindOf({ ...jonast, follow })).toBe('ask');
      expect(kindOf({ ...jonast, follow, plan: { doer: 'you', line: '', at: null } })).toBe('you');
      await show();
      await tap(host, 'Show all 11');
      await tap(cardOf('Gemma'), 'Show more about Gemma');
      expect(mains(cardOf('Gemma'))[0].textContent).toBe('Let our AI do it');
      expect(cardOf('Gemma').querySelector('[data-testid=close-calm]')).toBeNull();
   });

   it('a send that failed says so and keeps the button; a lost one says we do not know', async () => {
      onStart.mockResolvedValueOnce({ ok: false, words: 'Messenger did not take it.' });
      await show();
      const dodong = cardOf('Dodong');
      await tap(dodong, 'Let our AI do it');
      expect(dodong.querySelector('[role=alert]')?.textContent).toBe('It did not go out. Messenger did not take it.');
      expect(mains(dodong)).toHaveLength(1);
      expect((mains(dodong)[0] as HTMLButtonElement).disabled).toBe(false);
      onStart.mockRejectedValueOnce(new Error('network'));
      await tap(dodong, 'Let our AI do it');
      expect(dodong.querySelector('[role=alert]')?.textContent).toBe(
         "We do not know if it went out. Look at Dodong's Messenger before you press again."
      );
      expect(dodong.getAttribute('data-kind')).toBe('ask');
   });

   it('nobody to reach: plain words, no dead button', async () => {
      await show();
      const noel = cardOf('Noel');
      expect(mains(noel)).toHaveLength(0);
      expect(noel.textContent).toContain('Noel has to send the payslip.');
      const board: CloseBoard = {
         ...CLOSE_BOARD,
         people: CLOSE_BOARD.people.map((p) => (p.first === 'Jonast' ? { ...p, message: { ...p.message!, ways: [] } } : p))
      };
      await show({ board });
      expect(mains(cardOf('Jonast'))).toHaveLength(0);
      expect(cardOf('Jonast').textContent).toContain('We have no way to reach Jonast.');
   });

   const all = () => host.querySelector('[data-testid=close-all]')!;
   /** Looked at a moment ago, so nothing is checked first. */
   const fresh = { ...CLOSE_BOARD, readAt: new Date(CLOSE_NOW - 60_000).toISOString() };

   it('"Write to all" names who gets one, who does not and why, before anything goes out', async () => {
      await show({ board: fresh });
      await tap(all(), 'Write to all 2 who have to finish');
      expect(onCheckNow).not.toHaveBeenCalled();
      expect(all().querySelector('.bento-close-all-who')?.textContent).toBe('2 people get a message: Jonast, Gemma.');
      expect(all().textContent).toContain('It goes by Messenger, or by email when their chat is closed.');
      const { ai, you, lately, other } = leftOutOf(fresh.people, {});
      expect([lately, 2 + ai + you + lately + other]).toEqual([1, fresh.people.length]);
      expect(all().textContent).toContain(`Not in it: our AI is already on ${ai}. 1 heard from us in the last 20 hours.`);
      await tap(all(), 'No');
      expect(onStart).not.toHaveBeenCalled();
   });

   it('"Yes" sends each one once, marked as from the button for everybody, and names who did not get it', async () => {
      await show({ board: fresh });
      await tap(all(), 'Write to all 2');
      onStart.mockImplementation(async (id) => (id === 'c-gemma' ? { ok: false, words: 'No.' } : { ok: true }));
      await tap(all(), 'Yes, send to 2');
      expect(onStart.mock.calls).toEqual([
         ['c-jonast', true],
         ['c-gemma', true]
      ]);
      expect(all().querySelector('[role=alert]')?.textContent).toBe('1 sent. Not sent: Gemma. Look at their cards.');
      expect(cardOf('Jonast').getAttribute('data-kind')).toBe('ai');
      expect(cardOf('Gemma').querySelector('[role=alert]')?.textContent).toBe('It did not go out. No.');
   });

   it('while it sends, the names stay and it counts', async () => {
      await show({ board: fresh });
      await tap(all(), 'Write to all 2');
      let arrive = (_: { ok: boolean }) => {};
      onStart.mockImplementation((id) => (id === 'c-jonast' ? Promise.resolve({ ok: true }) : new Promise((done) => (arrive = done))));
      await tap(all(), 'Yes, send to 2');
      expect(all().querySelector('.bento-close-all-who')?.textContent).toBe('2 people get a message: Jonast, Gemma.');
      expect(buttonIn(all(), 'Sent 1 of 2…').disabled).toBe(true);
      expect(buttonIn(all(), 'No').disabled).toBe(true);
      await act(async () => arrive({ ok: true }));
      expect(all().querySelector('[role=status]')?.textContent).toBe('Done. 2 got a message.');
   });

   it('an old list is checked again first, and a check that fails sends nobody anything', async () => {
      await show();
      await tap(all(), 'Write to all 2');
      expect(onCheckNow).toHaveBeenCalledTimes(1);
      expect(buttonIn(all(), 'Checking everyone first').disabled).toBe(true);
      await show({ checking: true });
      await show({ failed: true });
      expect(all().textContent).toBe('Write to all 2 who have to finish');
      await tap(all(), 'Write to all 2');
      // Jonast did it in the meantime: the new list knows.
      await show({ board: { ...fresh, people: fresh.people.filter((p) => p.userId !== 'c-jonast') } });
      expect(all().querySelector('.bento-close-all-who')?.textContent).toBe('1 person gets a message: Gemma.');
      expect(onStart).not.toHaveBeenCalled();
   });

   it('Claude is offered only to who has it, and the link names nobody', async () => {
      await show({ board: fresh });
      await tap(all(), 'Write to all 2');
      expect(all().querySelector('a')).toBeNull();
      await show({ board: fresh, allInClaude: claudeAllLink('/made/up') });
      const link = all().querySelector('a')!;
      expect(link.textContent).toBe('Let Claude write them');
      const asked = new URL(link.href).searchParams;
      expect(asked.get('folder')).toBe('/made/up');
      expect(asked.get('q')).toContain('/made/up/.claude/skills/finish-everyone/SKILL.md');
      expect(asked.get('q')).toContain('Send nothing before I say yes.');
      expect(link.href).not.toMatch(/Jonast|Gemma|c-/);
   });

   it('nobody to write to: says so and why, with nothing to press but Close', async () => {
      await show({ board: { ...fresh, people: fresh.people.filter((p) => p.userId === 'c-joy') }, allInClaude: 'claude://x' });
      await tap(all(), 'Write to everyone who has to finish');
      expect(all().textContent).toBe('Nobody to write to right now.Not in it: 1 heard from us in the last 20 hours.Close');
   });

   it('says how it goes out: most people have no chat with us', () => {
      const [a, b] = CLOSE_BOARD.people.filter((p) => inAll(p));
      const mail = { ...b, message: { ...b.message!, ways: ['push', 'email'] } };
      expect(goesByWords([a, mail])).toBe('It goes to 1 by email or phone notification, and to 1 by Messenger.');
      expect(goesByWords([mail])).toBe('It goes by email or phone notification: they have no Messenger chat with us.');
   });

   it('somebody stopped by hand a moment ago is not in it, and night in the Philippines is said', () => {
      const jonast = CLOSE_BOARD.people.find((p) => p.userId === 'c-jonast')!;
      expect(inAll(jonast)).toBe(true);
      expect(inAll(jonast, { at: 'stopped', pressed: 1 })).toBe(false);
      expect(inAll({ ...jonast, message: { ...jonast.message!, all: undefined } })).toBe(false);
      expect(nightWords(Date.parse('2026-12-27T01:00:00Z'))).toBeNull();
      expect(nightWords(Date.parse('2026-12-27T11:59:00Z'))).toBeNull();
      expect(nightWords(Date.parse('2026-12-27T14:40:00Z'))).toBe('It is 10:40 PM in the Philippines now. Better after 9 AM.');
      expect(nightWords(Date.parse('2026-12-26T16:05:00Z'))).toContain('12:05 AM');
   });

   it('new since yesterday: three light rows with the time and what is next, the rest behind one button', async () => {
      await show();
      const lane = host.querySelector('[data-testid=close-lane-new]')!;
      const rows = () => [...lane.querySelectorAll('.bento-close-row')];
      expect(rows()).toHaveLength(3);
      expect(rows()[0].textContent).toMatch(/Grace signed up (today|yesterday), \d{1,2}(:\d\d)? [AP]M\s*Next: the payslip$/);
      expect(lane.querySelector('[data-testid=close-new-others]')?.textContent).toBe(
         '4 more signed up and are not in this list: we said no, they look like a no, they did not answer for a day, or there is nothing left to do.'
      );
      await tap(lane, 'Show all 13');
      expect(rows()).toHaveLength(13);
      await tap(lane, 'Show fewer');
      expect(rows()).toHaveLength(3);
      await act(async () => (rows()[0] as HTMLButtonElement).click());
      expect(rows()[0].getAttribute('aria-pressed')).toBe('true');
      expect(lane.querySelector('[data-testid=close-card]')?.textContent).toContain('Our AI reminds Grace once.');
      await show({ board: { ...CLOSE_BOARD, newOthers: 1, people: CLOSE_BOARD.people.filter((p) => p.lane !== 'new') } });
      expect(host.querySelector('[data-testid=close-lane-new]')?.textContent).toContain('Nobody new is waiting.');
      expect(host.querySelector('[data-testid=close-new-others]')?.textContent).toContain('1 more signed up and is not in this list');
   });

   it('lower shelves stay quiet: folded cards, and faces that open one small card', async () => {
      await show();
      const arnel = cardOf('Arnel');
      expect(arnel.hasAttribute('data-folded')).toBe(true);
      expect(arnel.textContent).toContain('Our AI has it: tomorrow, 9 AM');
      expect(buttonIn(arnel, 'Show more about Arnel').getAttribute('aria-expanded')).toBe('false');
      // One that needs us is never folded.
      expect(mains(cardOf('Nestor'))[0].textContent).toBe('Look at the payslip');
      const later = host.querySelector('[data-testid=close-lane-later]')!;
      // Twelve faces, and the one further down who needs us, marked in words.
      expect(later.querySelectorAll('.bento-close-face')).toHaveLength(13);
      expect(buttonIn(later, 'Needs you').textContent).toContain('Needs you');
      // Only the faces on screen are asked for: 6 + 3 + 4 + 13.
      expect(getAdminCallFaces.mock.calls.at(-1)?.[0]).toHaveLength(26);
      const ana = buttonIn(later, 'Ana Reyes');
      expect(ana.getAttribute('aria-label')).toBe('Ana Reyes. Signed up, nothing else yet');
      await act(async () => ana.click());
      expect(later.querySelector('[data-testid=close-card] article')?.getAttribute('aria-label')).toBe('Ana Reyes');
      await tap(later, 'Show all 60');
      expect(later.querySelectorAll('.bento-close-face')).toHaveLength(60);
   });

   it('Ask: three ready questions, an answer, and a drafted message that only goes out on its own button', async () => {
      await show();
      const jonast = cardOf('Jonast');
      const askButton = buttonIn(jonast, 'Ask our AI');
      expect(askButton.getAttribute('aria-expanded')).toBe('false');
      await act(async () => askButton.click());
      expect(askButton.getAttribute('aria-expanded')).toBe('true');
      const ask = jonast.querySelector('[data-testid=close-ask]')!;
      expect(ask.getAttribute('aria-label')).toBe('Ask our AI about Jonast');
      expect([...ask.querySelectorAll('.bento-close-q')].map((q) => q.textContent)).toEqual([
         'What is left for Jonast?',
         'Why has Jonast not finished?',
         'Write a short message to Jonast'
      ]);
      const input = ask.querySelector('input')!;
      expect(document.activeElement).toBe(input);
      expect(ask.querySelector(`label[for="${input.id}"]`)?.textContent).toBe('Your question about Jonast');
      expect(ask.querySelector('a')?.getAttribute('href')).toBe('claude://person/c-jonast');
      expect(ask.querySelector('a')?.textContent).toBe('Open Jonast in the Claude app');

      await tap(ask, 'What is left for Jonast?');
      expect(onAsk).toHaveBeenLastCalledWith('c-jonast', [{ who: 'us', text: 'What is left for Jonast?' }]);
      expect(ask.querySelector('[aria-live=polite]')?.textContent).toBe(
         'You asked: What is left for Jonast?Our AI answered: One paper is left.'
      );

      onAsk.mockResolvedValueOnce({ text: 'Here it is.', draft: 'Hi Jonast! Can you send it today?' });
      await type(input, 'Write him a message');
      await tap(ask, 'Ask');
      expect(onAsk.mock.calls.at(-1)?.[1]).toHaveLength(3);
      const draft = ask.querySelector('[data-testid=close-draft]')!;
      expect(draft.textContent).toContain('Hi Jonast! Can you send it today?');
      expect(onSendDraft).not.toHaveBeenCalled();
      onSendDraft.mockResolvedValueOnce({ ok: false, words: 'Messenger is closed for Jonast.' });
      await tap(draft, 'Send this to Jonast');
      expect(draft.querySelector('[role=alert]')?.textContent).toBe('It did not go out. Messenger is closed for Jonast.');
      await tap(draft, 'Send this to Jonast');
      expect(onSendDraft).toHaveBeenLastCalledWith('c-jonast', 'Hi Jonast! Can you send it today?');
      expect(draft.querySelector('[role=status]')?.textContent).toBe('Sent to Jonast.');
      // Still one main button on the card: the chat's own buttons are not it.
      expect(mains(jonast)).toHaveLength(1);

      // One chat at a time.
      await tap(cardOf('Maricel'), 'Ask our AI');
      expect(host.querySelectorAll('[data-testid=close-ask]')).toHaveLength(1);
      expect(cardOf('Maricel').querySelector('[data-testid=close-ask]')).not.toBeNull();
   });

   it('no answer: says so and keeps the question; no Claude link for those without one', async () => {
      onAsk.mockRejectedValueOnce(new Error('down'));
      await show({ openInClaude: () => null });
      const liza = cardOf('Liza');
      await tap(liza, 'Ask our AI');
      const ask = liza.querySelector('[data-testid=close-ask]')!;
      expect(ask.querySelector('a')).toBeNull();
      await tap(ask, 'Why has Liza not finished?');
      expect(ask.querySelector('[role=alert]')?.textContent).toBe('No answer came back. Press "Ask" to try again.');
      expect(ask.querySelector('input')?.value).toBe('Why has Liza not finished?');
      await tap(ask, 'Close the questions');
      expect(liza.querySelector('[data-testid=close-ask]')).toBeNull();
   });

   it('loading, nobody, could not load, and an old list after a failed check', async () => {
      await show({ board: null });
      expect(host.querySelector('h3')?.textContent).toBe('Looking at everyone…');
      expect(host.querySelector('[aria-busy=true]')?.getAttribute('aria-label')).toBe('Loading who is close to a loan');
      expect(buttonIn(host, 'Check now').disabled).toBe(true);

      await show({ board: { ...CLOSE_EMPTY, newOthers: 3 } });
      expect(host.querySelector('h3')?.textContent).toBe('Nobody is on the way to a loan right now.');
      expect(host.querySelector('[data-testid=close-new-others]')?.textContent).toContain(
         '3 signed up since yesterday and are not in this list'
      );
      expect(host.querySelectorAll('[data-testid=close-card]')).toHaveLength(0);

      await show({ board: null, failed: true });
      expect(host.querySelector('h3')?.textContent).toBe('This list did not load.');
      await tap(host, 'Try again');
      expect(onCheckNow).toHaveBeenCalledTimes(1);

      await show({ failed: true });
      expect(host.querySelector('[role=alert]')?.textContent).toContain('The last check did not work. This is the list from before.');
      expect(host.querySelectorAll('[data-testid=close-lane-now] [data-testid=close-card]')).toHaveLength(6);

      await show({ checking: true });
      expect(host.querySelector('[data-testid=close-checked]')?.textContent).toBe('Checking now…');
      expect(buttonIn(host, 'Checking').disabled).toBe(true);
   });

   it('plain words everywhere: no long dash, no jargon', async () => {
      await show();
      await tap(host, 'Show all 60');
      await tap(cardOf('Jonast'), 'Ask our AI');
      const text = host.textContent ?? '';
      expect(text).not.toMatch(/[—–]/);
      expect(text).not.toMatch(/\b(stage|pipeline|blocker|funnel|triage|lane)s?\b/i);
   });
});
