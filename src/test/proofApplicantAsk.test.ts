import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let row: Record<string, unknown> = {};
const rpc = (fn: string) => {
   const answer = Promise.resolve({ data: fn === 'get_proof_request' ? row : null, error: null });
   return Object.assign(answer, { abortSignal: () => answer });
};
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }), isSupabaseBrowserConfigured: () => true }));
const { default: ProofPage } = await import('@/app/proof/page');

// Made-up person.
const ask = {
   first_name: 'Test',
   message: null,
   items: [{ id: 'applicant_ask', kind: 'question', label: 'Who pays you each month?' }],
   stage: 'open',
   ask_again: null,
   answers: {},
   file_counts: {}
};

describe('one question to an applicant, on their own page', () => {
   let root: Root;
   const show = async (more: object) => {
      row = { ...ask, ...more };
      root = createRoot(document.body.appendChild(document.createElement('div')));
      await act(async () =>
         root.render(
            createElement(
               MemoryRouter,
               { initialEntries: ['/proof/tok'] },
               createElement(Routes, null, createElement(Route, { path: '/proof/:token', element: createElement(ProofPage) }))
            )
         )
      );
      await act(async () => new Promise((r) => setTimeout(r, 20)));
      return document.body.textContent ?? '';
   };
   afterEach(async () => {
      await act(async () => root.unmount());
      document.body.innerHTML = '';
   });

   it('says the application waits, and never speaks of a call they did not have', async () => {
      const text = await show({});
      expect(text).toContain('Your application is waiting, not rejected');
      expect(text).toContain('Who pays you each month?');
      expect(text).not.toMatch(/\bcall\b/i);
   });

   it('once decided it is closed, and does not sound like a yes', async () => {
      const text = await show({ stage: 'done' });
      expect(text).toContain('This question is closed');
      expect(text).not.toContain('All set');
      expect(text).not.toContain('checked what you sent');
   });
});
