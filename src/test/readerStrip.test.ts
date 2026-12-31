// @vitest-environment jsdom
import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ClaudeLine } from '@/app/admin/claudeReads/claudeReadsApi';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));

const { default: ReaderStrip, lastDayWords, waitingWords } = await import('@/app/admin/claudeReads/ReaderStrip');

// Admin → Claude's answers, the strip on top: who reads the papers people send, and what waits. Made-up people.
const line = (more: Partial<ClaudeLine> = {}): ClaudeLine => ({
   reader: 'gemini',
   questions_waiting: 0,
   oldest_waiting: null,
   last_answer_at: null,
   answered_last_day: 0,
   given_to_gemini_last_day: 0,
   papers_waiting: [],
   ...more
});
const waiting = [
   { id: 'd1', user_id: 'u1', name: 'Ana Cruz', sent_at: '2026-12-28T01:00:00Z' },
   { id: 'd2', user_id: 'u2', name: 'Ben Reyes', sent_at: '2026-12-28T02:00:00Z' }
];

describe('what waits, in words', () => {
   it('counts papers, and says so when only second looks wait', () => {
      expect(waitingWords(line())).toBe('Nothing waits for Claude.');
      expect(waitingWords(line({ papers_waiting: waiting.slice(0, 1), questions_waiting: 3 }))).toBe('1 paper waits for the next batch.');
      expect(waitingWords(line({ papers_waiting: waiting, questions_waiting: 9 }))).toBe('2 papers wait for the next batch.');
      expect(waitingWords(line({ questions_waiting: 1 }))).toBe('No paper waits. 1 second look waits.');
   });
});

describe('who answered in the last day, in words', () => {
   it('names the API and Gemini only when they read something', () => {
      expect(lastDayWords(line())).toBe('');
      expect(lastDayWords(line({ answered_last_day: 9 }))).toBe(' In the last day: 9 answered by Claude.');
      expect(lastDayWords(line({ answered_last_day: 9, answered_by_api_last_day: 4 }))).toBe(
         ' In the last day: 9 answered by Claude (4 by the API because no batch came in time).'
      );
      expect(lastDayWords(line({ given_to_gemini_last_day: 1 }))).toBe(
         ' In the last day: 0 answered by Claude, 1 given to Gemini because Claude could not read them.'
      );
   });
});

describe('the strip', () => {
   let root: Root;
   let box: HTMLDivElement;
   const open = () => act(async () => root.render(createElement(MemoryRouter, null, createElement(ReaderStrip))));
   const button = (name: string) => [...box.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(name));
   const tap = (name: string) => act(async () => button(name)!.click());
   beforeEach(() => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      box = document.body.appendChild(document.createElement('div'));
      root = createRoot(box);
      rpc.mockReset();
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      box.remove();
   });

   it('Gemini reads: says so, and nothing waits', async () => {
      rpc.mockResolvedValue({ data: line(), error: null });
      await open();
      expect(button('Gemini, at once')!.getAttribute('aria-pressed')).toBe('true');
      expect(button('Claude, in batches')!.getAttribute('aria-pressed')).toBe('false');
      expect(box.textContent).toContain('Gemini reads every paper within minutes');
      expect(box.textContent).toContain('Nothing waits for Claude.');
      expect(box.textContent).toContain('Claude has not answered a paper yet.');
   });

   it('Claude reads: names who waits, the hours of the batch, and what Gemini still does', async () => {
      rpc.mockResolvedValue({
         data: line({
            reader: 'claude',
            papers_waiting: waiting,
            questions_waiting: 5,
            oldest_waiting: '2026-12-28T01:00:00Z',
            last_answer_at: '2026-12-27T13:05:00Z',
            answered_last_day: 40,
            given_to_gemini_last_day: 2
         }),
         error: null
      });
      await open();
      expect(button('Claude, in batches')!.getAttribute('aria-pressed')).toBe('true');
      expect(box.textContent).toContain('every 2 hours, 7:00 to 23:00 Philippine time');
      expect(box.textContent).toContain('Gemini still does the videos and the chat');
      expect(box.textContent).toContain('2 papers wait for the next batch.');
      expect(box.textContent).toContain('Ana Cruz');
      expect(box.textContent).toContain('Ben Reyes');
      expect(box.textContent).toContain('In the last day: 40 answered by Claude, 2 given to Gemini because Claude could not read them.');
      expect(box.textContent).toContain('the Claude API reads it, paid from George’s API credits. Gemini reads it only when the API can’t.');
   });

   it('the switch asks first; No changes nothing; Yes saves it and loads again', async () => {
      rpc.mockResolvedValue({ data: line(), error: null });
      await open();
      await tap('Claude, in batches');
      expect(box.textContent).toContain('Switch to Claude? New papers will wait for the next batch.');
      expect(rpc).toHaveBeenCalledTimes(1);
      await tap('No');
      expect(box.textContent).not.toContain('Switch to Claude?');
      expect(rpc).toHaveBeenCalledTimes(1);

      await tap('Claude, in batches');
      rpc.mockImplementation((fn: string) =>
         Promise.resolve({ data: fn === 'admin_claude_line' ? line({ reader: 'claude' }) : 'claude', error: null })
      );
      await tap('Yes, switch');
      expect(rpc.mock.calls.map((c) => c[0])).toEqual(['admin_claude_line', 'admin_set_paper_reader', 'admin_claude_line']);
      expect(rpc.mock.calls[1][1]).toEqual({ p_reader: 'claude' });
      expect(button('Claude, in batches')!.getAttribute('aria-pressed')).toBe('true');
      expect(box.textContent).not.toContain('Switch to Claude?');
   });

   it('tapping the reader that is already on asks nothing', async () => {
      rpc.mockResolvedValue({ data: line({ reader: 'claude' }), error: null });
      await open();
      await tap('Claude, in batches');
      expect(box.textContent).not.toContain('Switch to');
   });

   it('a switch that did not save says so and stays where it was', async () => {
      rpc.mockResolvedValue({ data: line(), error: null });
      await open();
      await tap('Claude, in batches');
      rpc.mockResolvedValue({ data: null, error: { message: 'admins only' } });
      await tap('Yes, switch');
      expect(box.textContent).toContain('That did not work. (admins only)');
      expect(button('Gemini, at once')!.getAttribute('aria-pressed')).toBe('true');
   });

   it('a failed load says so, never "nothing waits"', async () => {
      rpc.mockResolvedValue({ data: null, error: { message: 'no network' } });
      await open();
      expect(box.textContent).toContain('Couldn’t load who reads the papers');
      expect(box.textContent).not.toContain('Nothing waits');
   });
});
