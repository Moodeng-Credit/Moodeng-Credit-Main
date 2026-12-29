import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ApplicationTrack from '@/components/track/ApplicationTrack';

import {
   readTrackSeen,
   trackAt,
   trackMove,
   trackRunMs,
   type TrackSeen,
   type TrackState,
   trackState,
   writeTrackSeen
} from '@/lib/applicationTrack';
import { type MyNextStep, NEXT_STEP_KEYS, NEXT_STEP_STAGES, nextStepCard, nextStepJustSent } from '@/lib/nextStepModel';
import { NEXT_STEP_SAMPLE_NOW, NEXT_STEP_SAMPLES } from '@/lib/nextStepSamples';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Known = Extract<MyNextStep, { on: true }>;
const NOW = NEXT_STEP_SAMPLE_NOW;
const of = (read: MyNextStep) => trackState(nextStepCard(read, { now: NOW }));
const with_ = (sample: keyof typeof NEXT_STEP_SAMPLES, over: Partial<Known>) => of({ ...(NEXT_STEP_SAMPLES[sample] as Known), ...over });
const short = (t: TrackState | null) => (t ? `${t.stop} ${t.rest}${t.ours ? ' ours' : ''}` : 'none');

describe('where Moodeng is on the race track', () => {
   it.each([
      ['finish_signup', '-1 go'],
      ['connect', '0 go'],
      ['start_interview', '1 go'],
      ['finish_interview', '1 go'],
      ['reading', '2 wait ours'],
      ['reading_no_time', '2 wait ours'],
      ['reading_slow', '2 wait ours'],
      ['answer_question', '2 go'],
      ['answer_papers', '2 go'],
      ['answer_chat', '2 go'],
      ['answers_in', '2 wait ours'],
      ['cannot_get', '2 wait ours'],
      ['cannot_get_request', '4 wait ours'],
      ['book_call', '3 go'],
      ['call_released', '3 go'],
      ['rebook_call', '3 go'],
      ['call_again', '3 go'],
      ['call_booked', '3 wait'],
      ['call_now', '3 go'],
      ['call_over', '3 wait ours'],
      ['call_done', '3 wait ours'],
      ['request', '4 go'],
      ['request_ended', '4 go'],
      ['finish_request', '4 go'],
      ['finish_request_papers', '4 go'],
      ['send_papers', '4 go'],
      ['send_papers_one', '4 go'],
      // Asked again after a no: nothing that looks like a way to a loan.
      ['answer_again', 'none']
   ] as const)('%s: %s', (sample, expected) => {
      expect(short(of(NEXT_STEP_SAMPLES[sample]))).toBe(expected);
   });

   it('is not there when the card has nothing to say, for closed people, and for a request on the board', () => {
      expect(trackState(null)).toBeNull();
      expect(of({ on: false })).toBeNull();
      expect(with_('reading', { step: null })).toBeNull();
      expect(with_('reading', { stage: 'team_check', step: null })).toBeNull();
      expect(with_('reading', { stage: 'closed', step: 'closed' })).toBeNull();
      expect(with_('reading', { stage: 'board', step: 'on_board' })).toBeNull();
      expect(with_('reading', { stage: 'active' })).toBeNull();
   });

   it('is only the way to a first loan: people with a limit do not see it', () => {
      const card = nextStepCard(NEXT_STEP_SAMPLES.send_papers, { now: NOW, verified: true });
      expect(trackState(card, { verified: true })).toBeNull();
      expect(trackState(card)).not.toBeNull();
   });

   it('says nothing when the stage and the step do not fit together', () => {
      expect(with_('connect', { stage: 'call' })).toBeNull();
      expect(with_('answer_question', { stage: 'contact' })).toBeNull();
      expect(with_('reading', { stage: 'papers' })).toBeNull();
      expect(short(with_('book_call', { stage: 'form' }))).toBe('3 go');
      expect(short(with_('answer_question', { stage: 'call' }))).toBe('3 go');
   });

   it('never throws or leaves the road, for every stage with every step', () => {
      for (const stage of NEXT_STEP_STAGES)
         for (const step of NEXT_STEP_KEYS) {
            const track = with_('reading', { stage, step });
            if (track) expect([-1, 0, 1, 2, 3, 4]).toContain(track.stop);
            if (step === 'closed' || step === 'on_board' || step === 'answer_again') expect(track).toBeNull();
         }
   });

   it('does not change because it takes long, and is at our check right after they sent the interview', () => {
      expect(of(NEXT_STEP_SAMPLES.reading_slow)).toEqual(of(NEXT_STEP_SAMPLES.reading));
      expect(short(trackState(nextStepJustSent()))).toBe('2 wait ours');
   });
});

describe('how she gets there', () => {
   const at = (stop: TrackSeen['stop'], rest: TrackSeen['rest'] = 'go'): TrackSeen => ({ stop, rest });

   it('runs only forward, and only from a place this phone has shown', () => {
      expect(trackMove(null, at(2))).toBe('place');
      expect(trackMove(at(1), at(2, 'wait'))).toBe('run');
      expect(trackMove(at(-1), at(0))).toBe('run');
      expect(trackMove(at(3), at(1))).toBe('place');
      expect(trackMove(at(2), at(2, 'wait'))).toBe('place');
   });

   it('takes longer for more stops, never long', () => {
      expect(trackRunMs(0, 1)).toBeLessThan(trackRunMs(0, 2));
      expect(trackRunMs(-1, 4)).toBeLessThanOrEqual(1700);
      expect([trackAt(-1), trackAt(0), trackAt(4)]).toEqual([4, 10, 90]);
   });

   it('remembers one place per person, and ignores a broken one', () => {
      writeTrackSeen('a', at(2, 'wait'));
      expect(readTrackSeen('a')).toEqual(at(2, 'wait'));
      expect(readTrackSeen('b')).toBeNull();
      expect(readTrackSeen(null)).toBeNull();
      for (const bad of ['{', 'null', '{"stop":9}', '{"stop":"2"}']) {
         window.localStorage.setItem('moodeng:track:a', bad);
         expect(readTrackSeen('a')).toBeNull();
      }
   });
});

describe('the picture', () => {
   let box: HTMLDivElement;
   let root: Root;
   const motionOff = (off: boolean) =>
      vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: off, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
   // The sheet is there at once.
   class QuickImage {
      onload: (() => void) | null = null;
      set src(_: string) {
         queueMicrotask(() => this.onload?.());
      }
   }
   const track = () => box.querySelector<HTMLElement>('[data-testid="application-track"]')!;
   const film = () => box.querySelector('[data-film]')!.getAttribute('data-film');
   const show = (state: TrackState, seen?: TrackSeen | null, userId: string | null = null) =>
      act(async () => root.render(h(ApplicationTrack, { state, seen, userId })));
   const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

   beforeEach(() => {
      vi.useFakeTimers();
      vi.stubGlobal('Image', QuickImage);
      motionOff(false);
      window.localStorage.clear();
      box = document.createElement('div');
      root = createRoot(box);
   });
   afterEach(() => {
      act(() => root.unmount());
      vi.useRealTimers();
      vi.unstubAllGlobals();
   });

   it('stands when it is their move, sits when there is nothing to do; the dot moves only while it is with us', () => {
      const html = (state: TrackState) => renderToStaticMarkup(h(ApplicationTrack, { state, seen: null }));
      expect(html({ stop: 1, rest: 'go', ours: false })).toContain('data-film="track-go"');
      const ours = html({ stop: 2, rest: 'wait', ours: true });
      expect(ours).toContain('data-film="track-wait"');
      expect(ours).toContain('at-dot here ours');
      expect(html({ stop: 3, rest: 'wait', ours: false })).not.toContain('ours');
   });

   it('says no number, no percent and has nothing to tap', () => {
      const html = renderToStaticMarkup(h(ApplicationTrack, { state: { stop: 3, rest: 'go', ours: false }, seen: null }));
      expect(html.replace(/<style>.*?<\/style>/gs, '').replace(/<[^>]*>/g, ' ')).not.toMatch(/\d|%/);
      expect(html).not.toMatch(/<(a|button)\b/);
   });

   it('runs once from the place seen last, then halts and rests', async () => {
      await show({ stop: 2, rest: 'wait', ours: true }, { stop: 1, rest: 'go' });
      expect(film()).toBe('track-go');
      await tick(500);
      expect(track().dataset.phase).toBe('run');
      expect(film()).toBe('track-run');
      await tick(1000);
      expect(track().dataset.phase).toBe('stop');
   });

   it('does not run again on the next look', async () => {
      writeTrackSeen('u', { stop: 1, rest: 'go' });
      await show({ stop: 3, rest: 'go', ours: false }, undefined, 'u');
      await tick(100);
      expect(readTrackSeen('u')).toEqual({ stop: 3, rest: 'go' });
      act(() => root.unmount());
      root = createRoot(box);
      await show({ stop: 3, rest: 'go', ours: false }, undefined, 'u');
      await tick(600);
      expect(track().dataset.phase).toBe('rest');
   });

   it('runs too when the answer changes while the screen is open, and is simply there when it goes back', async () => {
      await show({ stop: 0, rest: 'go', ours: false }, null);
      await show({ stop: 1, rest: 'go', ours: false }, null);
      await tick(500);
      expect(track().dataset.phase).toBe('run');
      await show({ stop: 0, rest: 'go', ours: false }, null);
      await tick(3000);
      expect(track().dataset.phase).toBe('rest');
   });

   it('is one still picture at the right place with motion turned off', async () => {
      motionOff(true);
      await show({ stop: 3, rest: 'go', ours: false }, { stop: 1, rest: 'go' });
      await tick(3000);
      expect(track().dataset.phase).toBe('rest');
      expect(box.querySelector('[data-film-state="still"]')).not.toBeNull();
      expect(box.querySelector<HTMLElement>('.at-mover')!.style.transform).toContain('70%');
   });
});
