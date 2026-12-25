// The step names above the pre-screening and "Book your call" screens (StepTrail), with the real page translation.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LocalizationProvider, useLocalization } from '@/i18n/LocalizationProvider';
import type { LocaleCode } from '@/i18n/translations';
import { StepTrail } from '@/views/dashboard/components/connectKit';

const SCREEN = ['You', 'Watch', 'Answer', 'Job', 'Income', 'Health', 'Done'];
const CALL = ['Messenger', 'About you', 'Your goal', 'Book call'];
let root: Root | null = null;
let setLocale: (l: LocaleCode) => void = () => undefined;
const Page = ({ steps }: { steps: string[] }) => {
   setLocale = useLocalization().setLocale as typeof setLocale;
   return h(StepTrail, { steps, current: 2 });
};
const names = () => [...document.querySelectorAll('li > span:last-child')].map((s) => s.textContent);
const open = async (steps: string[]) => {
   const box = document.body.appendChild(document.createElement('div'));
   root = createRoot(box);
   await act(async () => root!.render(h(MemoryRouter, null, h(LocalizationProvider, null, h(Page, { steps })))));
};
const speak = (l: LocaleCode) => act(async () => setLocale(l));

afterEach(async () => {
   await act(async () => root?.unmount());
   document.body.innerHTML = '';
   window.localStorage.clear();
});

describe('step names', () => {
   it('Taglish: short names, not the start of a sentence ("Sagutin ang")', async () => {
      await open(SCREEN);
      await speak('fil');
      // The "Book your call" names are still translated, so the page translation really ran.
      await act(async () => root!.render(h(MemoryRouter, null, h(LocalizationProvider, null, h(Page, { steps: CALL })))));
      await speak('fil');
      await vi.waitFor(() => expect(names()).toContain('Tungkol sa iyo'), { timeout: 5000 });
      await act(async () => root!.render(h(MemoryRouter, null, h(LocalizationProvider, null, h(Page, { steps: SCREEN })))));
      await act(async () => new Promise((r) => setTimeout(r, 50)));
      expect(names()).toEqual(SCREEN);
   });

   it('Bahasa keeps its own words, and changing to Taglish does not leave them behind', async () => {
      await open(SCREEN);
      await speak('id');
      await vi.waitFor(() => expect(names()).toContain('Jawab'), { timeout: 5000 });
      // Short ones for the narrow steps: "Penghasilan" and "Kesehatan" printed over each other.
      expect(names()).toEqual(['Kamu', 'Tonton', 'Jawab', 'Kerja', 'Gaji', 'Sehat', 'Selesai']);
      await speak('fil');
      await act(async () => new Promise((r) => setTimeout(r, 50)));
      expect(names()).toEqual(SCREEN);
   });
});
