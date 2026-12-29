import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import NextStepCard from '@/components/NextStepCard';

import { useNextStepOnScreen } from '@/hooks/useNextStep';

import WaitingCard from '@/app/screen/WaitingCard';
import { loadScreenCoverage } from '@/i18n/coverage';
import { buildPhraseMap, getTranslation } from '@/i18n/phraseTranslation';
import type { InfoNeeded } from '@/lib/infoNeeded';
import { nextStepLocale, nextStepSince, nextStepWords } from '@/lib/nextStepCopy';
import {
   boardStatusCard,
   homeStatusCard,
   isCallStep,
   isNextStepSlow,
   isPrivateNextStepLink,
   NEXT_STEP_KEYS,
   nextStepCard,
   nextStepEventProps,
   nextStepJustSent,
   parseMyNextStep,
   safeNextStepLink,
   waitingScreenCard
} from '@/lib/nextStepModel';
import { NEXT_STEP_SAMPLE_IDS, NEXT_STEP_SAMPLE_NOW, NEXT_STEP_SAMPLES, type NextStepSampleId } from '@/lib/nextStepSamples';

const { capture } = vi.hoisted(() => ({ capture: vi.fn() }));
vi.mock('posthog-js', () => ({ default: { capture } }));

const now = NEXT_STEP_SAMPLE_NOW;
const card = (id: NextStepSampleId) => nextStepCard(NEXT_STEP_SAMPLES[id], { now })!;
const NOTHING: InfoNeeded = { amount: null, token: null, items: [], locked: null, lockedLink: null };

describe('what the server says', () => {
   it('reads a full answer', () => {
      expect(
         parseMyNextStep({
            on: true,
            stage: 'papers',
            whose: 'them',
            step: 'send_papers',
            since: '2026-12-20T03:00:00Z',
            items: [{ label: ' Your latest payslip ', kind: null, hint: '' }, { label: '' }, null],
            amount: '20',
            link: '/proof/abc-123',
            blocker: 'paper_missing'
         })
      ).toMatchObject({
         on: true,
         step: 'send_papers',
         items: [{ label: 'Your latest payslip', kind: null, hint: null }],
         amount: 20,
         link: '/proof/abc-123',
         blocker: 'paper_missing'
      });
   });
   it('off, unknown stage or unknown step = no card; garbage = keep what is on the screen', () => {
      expect(parseMyNextStep({ on: false })).toEqual({ on: false });
      expect(parseMyNextStep({ on: true, stage: 'vip' })).toEqual({ on: false });
      expect(parseMyNextStep({ on: true, stage: 'form', step: 'dance' })).toEqual({ on: false });
      expect(parseMyNextStep(null)).toBeNull();
      expect(parseMyNextStep('hello')).toBeNull();
      expect(parseMyNextStep({})).toBeNull();
   });
   it('what they already sent: only done or being checked, anything else left out', () => {
      const read = parseMyNextStep({
         on: true,
         stage: 'papers',
         step: 'send_papers',
         have: [{ label: 'Payslips for the whole month', state: 'done' }, { label: 'Your electric bill', state: 'checking' }, { label: 'X', state: 'refused' }, { state: 'done' }, null]
      });
      expect(read).toMatchObject({
         have: [
            { label: 'Payslips for the whole month', state: 'done' },
            { label: 'Your electric bill', state: 'checking' }
         ]
      });
      expect(parseMyNextStep({ on: true, stage: 'papers', step: 'send_papers' })).toMatchObject({ have: [] });
   });
   it('a link is one of our pages or our chat, nothing else', () => {
      for (const ok of ['/screen', '/onboarding/connect?step=call', '/request-board?highlight=0b1c-2d', 'messenger'])
         expect(safeNextStepLink(ok)).toBe(ok);
      for (const bad of ['//evil.example', 'https://evil.example', 'javascript:alert(1)', '/a b', '', null, 4])
         expect(safeNextStepLink(bad)).toBeNull();
   });
});

describe('the card', () => {
   it('their turn always has words, a button and somewhere to go; our turn never has a button', () => {
      for (const id of NEXT_STEP_SAMPLE_IDS) {
         const c = card(id);
         for (const language of ['en', 'fil'] as const) {
            const words = nextStepWords(c, language, 'Asia/Manila');
            expect(words.title, id).toBeTruthy();
            if (c.turn === 'you') {
               expect(words.action, id).toBeTruthy();
               expect(c.link, id).toBeTruthy();
            } else {
               expect(words.action, id).toBeUndefined();
               expect(c.link, id).toBeNull();
               expect(words.line, id).toBeTruthy();
            }
         }
      }
   });
   it('every fixed line is translated in all four languages (one whole piece of text each)', async () => {
      const missing = new Set<string>();
      for (const locale of ['fil', 'id', 'th', 'vi'] as const) {
         const map = buildPhraseMap(locale, await loadScreenCoverage(locale));
         // Filipino brings its own words for some lines; the other three get the English and swap it by its exact words.
         const own = locale === 'fil';
         for (const id of NEXT_STEP_SAMPLE_IDS) {
            const { step } = card(id);
            const w = nextStepWords(card(id), own ? 'fil' : 'en', 'Asia/Manila', locale);
            const written = own ? ['call_booked', 'answer', 'answer_again', 'send_papers'] : ['call_booked'];
            const texts = [written.includes(step) ? null : w.title, w.line, w.more, w.action, own ? null : w.turn];
            texts.push(...(card(id).have.length ? ['Done', 'Being checked'] : []));
            for (const text of texts) if (text && !getTranslation(map, text)) missing.add(`${locale}: ${text}`);
         }
      }
      expect([...missing]).toEqual([]);
   }, 60_000);
   it('a date is written in the language of the site', () => {
      expect(nextStepSince(card('team_check'), 'fil', 'Asia/Manila')).toMatch(/^mula /);
      expect(nextStepSince(card('team_check'), 'th', 'Asia/Manila')).toMatch(/^ตั้งแต่ 24/);
      expect(nextStepWords(card('call_booked'), 'en', 'Asia/Manila', 'vi').title).toMatch(/^Cuộc gọi của bạn: /);
      expect(nextStepLocale('en', 'id')).toBe('id');
      expect(nextStepLocale('en', 'xx')).toBe('en');
   });
   it('has a sample for every step', () => {
      // What the card shows: "call_released" is the server's book_call with the reason it knows.
      expect(new Set(NEXT_STEP_SAMPLE_IDS.map((id) => nextStepCard(NEXT_STEP_SAMPLES[id], { now })?.step))).toEqual(new Set(NEXT_STEP_KEYS));
   });
   it('never promises a loan, says how limits grow, or blames a read', () => {
      for (const id of NEXT_STEP_SAMPLE_IDS) {
         const w = nextStepWords(card(id), 'en', 'Asia/Manila');
         const said = [w.title, w.line, w.more, w.action].join(' ');
         expect(said, id).not.toMatch(/limit|grow|you will get|guarantee|approved|couldn.t read|risk|flag|\bhold\b/i);
      }
   });
   it('turned down, then asked again by our team: we have their answer, and not a word about a result', () => {
      const c = card('answers_in');
      const w = nextStepWords(c, 'en', 'Asia/Manila');
      // Nine days with us: still no "longer than usual", no "we will message you", no "our team is looking".
      expect(c.slow).toBe(true);
      expect([w.title, w.line, w.action]).toEqual(['We got your answers.', 'Nothing to do now.', undefined]);
      expect(w.help).toBe(true);
      const open = nextStepWords(card('answer_again'), 'en');
      expect(open.action).toBe('Answer it');
      expect([open.title, open.line, open.more].join(' ')).not.toMatch(/reject|waiting|decide|loan/i);
   });
   it('turned down and not asked again: the closed words, no button, also on the screen after the interview', () => {
      const closed = card('closed_applied');
      expect(nextStepWords(closed, 'en').title).toContain('Thank you for applying');
      expect(closed.link).toBeNull();
      expect(waitingScreenCard(closed, null)).toBe(closed);
   });
   it('turned down with an old loan still being paid off: never "you owe nothing", never "by its due date"', () => {
      for (const id of ['closed_old_loan', 'closed_old_loan_retry'] as const) {
         const w = nextStepWords(card(id), 'en', 'Asia/Manila');
         const said = [w.title, w.line, w.more].join(' ');
         expect(said).toContain('old loan is still to be repaid');
         expect(said).not.toMatch(/owe us|due date|for applying|repaying/i);
         expect(w.action).toBeUndefined();
      }
      const read = parseMyNextStep({ on: true, stage: 'closed', whose: 'nobody', step: 'closed', closed_kind: 'old_loan' });
      expect(read).toMatchObject({ closedKind: 'old_loan' });
      // A kind this version does not know: words that are true for everyone.
      const later = parseMyNextStep({ on: true, stage: 'closed', whose: 'nobody', step: 'closed', closed_kind: 'something_new' });
      expect(nextStepWords(nextStepCard(later)!, 'en').title).not.toMatch(/applying|repaying/i);
   });
   it('a call that passed over a day ago: a new time, and not a word about missing it', () => {
      const c = card('call_again');
      const w = nextStepWords(c, 'en');
      expect([c.turn, w.title, w.action]).toEqual(['you', 'The time of your call has passed', 'Pick a new time']);
      expect([w.title, w.line].join(' ')).not.toMatch(/miss|join/i);
   });
   it('a time they did not confirm was given back: the card says so, and offers a new one', () => {
      const c = card('call_released');
      const w = nextStepWords(c, 'en');
      expect([c.step, c.turn, c.link]).toEqual(['call_released', 'you', '/onboarding/connect']);
      expect([w.title, w.action]).toEqual(['Your call time was not confirmed', 'Pick a new time']);
      // Never booked, or cancelled by our team: the plain words.
      expect(card('book_call').step).toBe('book_call');
      expect(nextStepCard({ ...NEXT_STEP_SAMPLES.book_call, blocker: 'call_not_booked' }, { now })?.step).toBe('book_call');
   });
   it('the request board: every step before the gate, only the call after it', () => {
      for (const id of ['connect', 'reading', 'book_call', 'closed_applied'] as const) expect(boardStatusCard(card(id), true)?.step).toBe(card(id).step);
      expect(boardStatusCard(null, true)).toBeNull();
      // Through the gate: the board keeps its own cards, except while the call still comes first.
      for (const id of ['book_call', 'call_released', 'call_booked', 'call_done'] as const) expect(boardStatusCard(card(id), false)).not.toBeNull();
      // An amount from a form they never sent changes nothing: the call still comes first.
      expect(boardStatusCard({ ...card('book_call'), amount: 15 }, false)?.step).toBe('book_call');
      for (const id of ['request', 'reading', 'send_papers', 'team_check', 'on_board'] as const) expect(boardStatusCard(card(id), false)).toBeNull();
      expect([isCallStep(card('call_released')), isCallStep(card('request')), isCallStep(null)]).toEqual([true, false, false]);
   });
   it('booking a call never names a step: the page asks what is missing first', () => {
      for (const step of ['book_call', 'rebook_call', 'call_again'] as const)
         expect(nextStepCard({ ...NEXT_STEP_SAMPLES[step], link: null }, { now })?.link).toBe('/onboarding/connect');
   });
   it('they told us they can’t get a paper: our turn, nothing listed, no button', () => {
      for (const id of ['cannot_get', 'cannot_get_request'] as const) {
         const c = card(id);
         expect([c.turn, c.items, c.link]).toEqual(['us', [], null]);
         expect(nextStepWords(c, 'en').line).toBe('Our team will tell you what to do.');
      }
   });
   it('their ID check is with Didit: nothing sends them to the form', () => {
      for (const id of ['request', 'request_ended', 'finish_request'] as const) {
         expect(nextStepCard(NEXT_STEP_SAMPLES[id], { now, idWithDidit: true }), id).toBeNull();
         expect(nextStepCard(NEXT_STEP_SAMPLES[id], { now, idWithDidit: false }), id).not.toBeNull();
      }
      expect(nextStepCard(NEXT_STEP_SAMPLES.send_papers, { now, idWithDidit: true })?.step).toBe('send_papers');
   });
   it('keeps every thing we wait for, so the count of the rest is true', () => {
      const read = parseMyNextStep({
         on: true,
         stage: 'asked',
         whose: 'them',
         step: 'answer',
         link: '/proof/abc',
         items: Array.from({ length: 12 }, (_, i) => ({ label: `Paper ${i + 1}` }))
      });
      expect(read?.on && read.items).toHaveLength(12);
   });
   it('a request that ran out after 7 days has ended: not sent, not held, not on the board', () => {
      const w = nextStepWords(card('request_ended'), 'en');
      expect([w.title, w.line].join(' ')).not.toMatch(/moo-lenders|checking|did not send|team/i);
      expect(nextStepCard(NEXT_STEP_SAMPLES.request_ended, { verified: true, canRequest: false })).toBeNull();
   });
   it('nothing to say: funded, off, not read yet', () => {
      expect(nextStepCard({ ...NEXT_STEP_SAMPLES.reading, stage: 'active', step: null })).toBeNull();
      expect(nextStepCard({ on: false })).toBeNull();
      expect(nextStepCard(undefined)).toBeNull();
   });
   it('a verified person asks for a loan on the dial; an unsent request keeps its card while a request would be taken', () => {
      expect(nextStepCard(NEXT_STEP_SAMPLES.request, { verified: true, canRequest: true })).toBeNull();
      expect(nextStepCard(NEXT_STEP_SAMPLES.finish_request, { verified: true, canRequest: true })?.step).toBe('finish_request');
      expect(nextStepCard(NEXT_STEP_SAMPLES.finish_request, { verified: true, canRequest: false })).toBeNull();
   });
   it('had a loan before: the button says "Reloan now", in every language, and nothing says "open the form"', async () => {
      const had = (id: NextStepSampleId) => nextStepWords(nextStepCard(NEXT_STEP_SAMPLES[id], { now, again: true })!, 'en');
      expect(had('finish_request').action).toBe('Reloan now');
      expect(had('finish_request').line).toBeUndefined();
      expect(had('finish_request_papers')).toMatchObject({ action: 'Reloan now', line: 'Have these ready. Then send your request.' });
      // A first loan is not a reloan.
      expect(nextStepWords(card('finish_request'), 'en').action).toBe('Open the form');
      for (const locale of ['fil', 'id', 'th', 'vi'] as const) {
         const map = buildPhraseMap(locale, await loadScreenCoverage(locale));
         for (const text of ['Reloan now', 'Have these ready. Then send your request.']) expect(getTranslation(map, text), `${locale}: ${text}`).toBeTruthy();
      }
   }, 60_000);
   it('everything sent and nobody has read it yet: our turn, no button to a form that would stop them', () => {
      const c = nextStepCard({ ...NEXT_STEP_SAMPLES.finish_request, have: [{ label: 'Your electric bill', state: 'checking' }] }, { now, again: true, papersUnread: true })!;
      expect([c.step, c.turn, c.link]).toEqual(['papers_check', 'us', null]);
      expect(c.have).toHaveLength(1);
      expect(nextStepWords(c, 'en').title).toBe('We are checking your papers');
      expect(nextStepWords(c, 'en').action).toBeUndefined();
      // A paper still missing is theirs to send, whatever we have not read.
      expect(nextStepCard(NEXT_STEP_SAMPLES.finish_request_papers, { now, papersUnread: true })?.step).toBe('finish_request');
      // It only changes an unsent request.
      expect(nextStepCard(NEXT_STEP_SAMPLES.book_call, { now, papersUnread: true })?.step).toBe('book_call');
   });
   it('names the papers an unsent request still needs', () => {
      const c = card('finish_request_papers');
      expect(c.items).toHaveLength(2);
      expect(nextStepWords(c, 'en').line).toContain('Have these ready');
   });
   it('a call: booked, on now, and over without a word about joining', () => {
      expect(nextStepWords(card('call_booked'), 'en', 'Asia/Manila').title).toBe('Your call is on Sun, Dec 27, 2:00 PM');
      expect(nextStepWords(card('call_now'), 'en').action).toBe('Join the call');
      const late = nextStepCard(NEXT_STEP_SAMPLES.call_now, { now: now + 60 * 60 * 1000 })!;
      expect(late.step).toBe('call_over');
      expect(nextStepWords(late, 'en').title).not.toMatch(/thanks|joining/i);
   });
   it('says how long only as measured, and stops once their wait has passed it', () => {
      expect(nextStepWords(card('reading'), 'en').line).toContain('usually within a day');
      expect(nextStepWords(card('reading_no_time'), 'en').line).not.toMatch(/within|usually/);
      expect(nextStepWords(card('reading_slow'), 'en').line).toContain('longer than usual');
      expect(nextStepWords(card('team_check_slow'), 'en').line).toContain('Sorry for the wait');
      expect(isNextStepSlow(null, 1, now)).toBe(false);
      expect(isNextStepSlow(new Date(now - 47 * 3_600_000).toISOString(), 1, now)).toBe(false);
      expect(isNextStepSlow(new Date(now - 49 * 3_600_000).toISOString(), 1, now)).toBe(true);
   });
   it('"since" only while it is with us', () => {
      expect(nextStepSince(card('team_check'), 'en', 'Asia/Manila')).toBe('since Dec 24');
      expect(nextStepSince({ ...card('book_call'), since: '2026-12-20T03:00:00Z' }, 'en')).toBeNull();
   });
   it('our own check, with no person on it, is not called "our team"', () => {
      expect(nextStepWords({ ...card('team_check'), whose: 'system' }, 'en').title).toBe('We are checking your request');
      expect(nextStepWords(card('team_check'), 'en').title).toBe('Our team is checking your request');
   });
   it('PostHog gets no name, no amount, no paper', () => {
      expect(Object.keys(nextStepEventProps(card('send_papers'), 'home')).sort()).toEqual(
         ['blocker', 'items', 'slow', 'stage', 'step', 'turn', 'where', 'whose'].sort()
      );
      expect(nextStepEventProps(card('send_papers'), 'home').items).toBe(2);
   });
});

describe('home shows one status card', () => {
   it('"Your request" wins when it is on the screen', () => {
      expect(homeStatusCard(card('team_check'), 'shows')).toBe('request');
      expect(homeStatusCard(null, 'none')).toBeNull();
      expect(homeStatusCard(card('team_check'), 'none')).toBe('next');
   });
   it('nothing about a request flashes before we know', () => {
      expect(homeStatusCard(card('on_board'), undefined)).toBeNull();
      expect(homeStatusCard({ ...card('rebook_call'), link: '/request-board?highlight=x' }, undefined)).toBeNull();
      expect(homeStatusCard(card('reading'), undefined)).toBe('next');
   });
   it('an unsent request they put away stays away', () => {
      expect(homeStatusCard(card('finish_request'), 'put_away')).toBeNull();
      expect(homeStatusCard(card('send_papers_plain'), 'put_away')).toBeNull();
      expect(homeStatusCard(card('papers_check'), 'put_away')).toBeNull();
      expect(homeStatusCard(card('send_papers'), 'put_away')).toBe('next');
      expect(homeStatusCard(card('cannot_get_request'), 'put_away')).toBeNull();
      expect(homeStatusCard(card('cannot_get'), 'put_away')).toBe('next');
   });
});

describe('the screen after the interview', () => {
   const ask: InfoNeeded = { ...NOTHING, token: 'tok', items: [{ label: 'Who pays you each month?', hint: null, kind: 'question' }] };
   it('an open ask is their turn whatever the server says', () => {
      expect(waitingScreenCard(card('reading'), ask)).toMatchObject({ step: 'answer', turn: 'you', link: '/proof/tok' });
      expect(waitingScreenCard(null, ask).step).toBe('answer');
   });
   it('unless they told us they can’t get it: then it is our turn', () => {
      expect(waitingScreenCard(card('cannot_get'), ask)).toMatchObject({ step: 'cannot_get', turn: 'us' });
   });
   it('no card: with us, nothing to do', () => {
      expect(waitingScreenCard(null, null)).toEqual(nextStepJustSent());
      expect(waitingScreenCard(card('book_call'), null).step).toBe('book_call');
   });
});

describe('on the screen', () => {
   let host: HTMLDivElement;
   let root: Root;
   const render = (el: Parameters<Root['render']>[0]) => act(async () => root.render(el));
   beforeEach(() => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      host = document.createElement('div');
      document.body.appendChild(host);
      root = createRoot(host);
      capture.mockReset();
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
   });
   it('one button, one event shown, one event on tap', async () => {
      await render(createElement(NextStepCard, { card: card('send_papers'), language: 'en' }));
      expect(host.querySelectorAll('.ns-btn')).toHaveLength(1);
      expect(host.textContent).toContain('Your latest payslip');
      await render(createElement(NextStepCard, { card: card('send_papers'), language: 'en', className: 'again' }));
      expect(capture.mock.calls.map((c) => c[0])).toEqual(['next_step_shown']);
      const assign = vi.fn();
      vi.stubGlobal('location', { ...window.location, assign });
      act(() => host.querySelector<HTMLButtonElement>('.ns-btn')!.click());
      vi.unstubAllGlobals();
      expect(assign).toHaveBeenCalledExactlyOnceWith('/proof/sample');
      expect(capture.mock.calls.map((c) => c[0])).toEqual(['next_step_shown', 'next_step_tap']);
   });
   it('a private address is never in the page (Clarity records every link); a plain page stays a link', async () => {
      for (const link of ['/proof/made-up', '/send/made-up', '/screen-interview/made-up']) {
         expect(isPrivateNextStepLink(link)).toBe(true);
         await render(createElement(NextStepCard, { card: { ...card('send_papers'), link }, language: 'en' }));
         expect(host.querySelector('.ns-btn')?.tagName).toBe('BUTTON');
         expect(host.innerHTML).not.toContain('made-up');
      }
      for (const id of NEXT_STEP_SAMPLE_IDS) {
         const { link } = card(id);
         if (!link || link === 'messenger' || link.startsWith('/proof/')) continue;
         expect(isPrivateNextStepLink(link), link).toBe(false);
      }
      await render(createElement(NextStepCard, { card: card('send_papers_have'), language: 'en' }));
      // One list: what we wait for first, then what is here or being checked, by a word and not only a colour.
      expect(host.querySelectorAll('ul')).toHaveLength(1);
      expect([...host.querySelectorAll('li')].map((l) => l.textContent)).toEqual([
         'Your GCash history, from Nov 25 to today',
         'Payslips for the whole monthDone',
         'Your electric billBeing checked'
      ]);
      expect(host.querySelector('.rs-title')?.textContent).toBe(nextStepWords(card('send_papers_one'), 'en').title);
      await render(createElement(NextStepCard, { card: card('book_call'), language: 'en' }));
      expect(host.querySelector('.ns-btn')?.getAttribute('href')).toBe('/onboarding/connect');
   });
   it('says under each name what exactly to send, and how many more there are', async () => {
      await render(createElement(NextStepCard, { card: card('answer_one_more'), language: 'en' }));
      expect(host.textContent).toContain('One more thing for our team');
      expect(host.querySelector('.ns-hint')?.textContent).toBe('Please send the page with your name on it');
      await render(createElement(NextStepCard, { card: card('answer_many'), language: 'en' }));
      const rows = [...host.querySelectorAll('.rs-names li')].map((li) => li.textContent);
      expect(rows).toHaveLength(4);
      expect(rows[3]).toContain('2 more');
      expect(host.textContent).not.toContain('Help us open your PDF');
   });
   it('while the card is up the "Step 2 of 3" bar steps aside', async () => {
      const Bar = () => createElement('i', null, useNextStepOnScreen() ? 'aside' : 'bar');
      await render(createElement('div', null, createElement(Bar), createElement(NextStepCard, { card: card('reading'), language: 'en' })));
      expect(host.querySelector('i')!.textContent).toBe('aside');
      await render(createElement('div', null, createElement(Bar)));
      expect(host.querySelector('i')!.textContent).toBe('bar');
   });
   it('waiting: the card’s words, one gold button to answer, and a way to reach us', async () => {
      const show = (id: NextStepSampleId | null, info = NOTHING) =>
         render(
            createElement(WaitingCard, {
               key: id ?? 'off',
               className: '',
               language: 'en',
               preview: info,
               previewNext: id ? NEXT_STEP_SAMPLES[id] : { on: false }
            })
         );
      await show('reading_no_time', NOTHING);
      expect(host.textContent).toContain('Our team is looking at them');
      expect(host.querySelector('.rs-help')).toBeTruthy();
      expect(host.querySelectorAll('.ns-btn')).toHaveLength(0);
      await show('answer_question', {
         ...NOTHING,
         token: 'tok',
         items: [{ label: 'Who pays you each month?', hint: null, kind: 'question' }]
      });
      expect(host.textContent).toContain('We have a question for you');
      expect(host.querySelectorAll('.ns-btn')).toHaveLength(1);
      await show('cannot_get', {
         ...NOTHING,
         token: 'tok',
         items: [{ label: 'Your latest payslip', hint: null }]
      });
      expect(host.textContent).toContain('Our team will tell you what to do.');
      expect(host.textContent).not.toContain('Your latest payslip');
      expect(host.querySelectorAll('.ns-btn')).toHaveLength(0);
      // Papers are missing and no link is open yet: named here too, and the button opens one.
      await show('answer_papers', NOTHING);
      expect(host.textContent).toContain('We need 2 things from you');
      expect(host.textContent).not.toMatch(/nothing to do/i);
      expect([...host.querySelectorAll('.rs-names li')].map((li) => li.querySelector('span')?.firstChild?.textContent)).toEqual([
         'Payslips for the whole month',
         'The bill',
         'One month of GCash or bank history'
      ]);
      expect(host.querySelector('.ns-btn')?.getAttribute('href')).toBe('/papers');
      await show('answer_chat', NOTHING);
      expect(host.textContent).toContain('Open Messenger');
      capture.mockReset();
      await show(null, NOTHING);
      expect(host.textContent).toContain('We got your answers');
      expect(capture).not.toHaveBeenCalled();
   });
});
