import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JourneyNudge } from '@/components/onboarding/JourneyNudge';

import { NEXT_STEP_SAMPLES } from '@/lib/nextStepSamples';

// The bar above the bottom menu says the same next step as the card on home, and nothing to a closed account.
const { capture, go, answer, place } = vi.hoisted(() => ({
   capture: vi.fn(),
   go: vi.fn(),
   answer: { current: null as unknown },
   place: { current: '/account' }
}));
vi.mock('posthog-js', () => ({ default: { capture } }));
vi.mock('react-redux', () => ({
   useDispatch: () => vi.fn(),
   useSelector: (pick: (s: unknown) => unknown) =>
      pick({ auth: { user: { id: 'made-up', userRole: 'borrower', loanAccessStatus: 'none' } } })
}));
vi.mock('react-router-dom', () => ({
   useLocation: () => ({ pathname: place.current, search: '?x=1', state: null }),
   useNavigate: () => vi.fn()
}));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/hooks/usePreKycGate', () => ({ PRE_KYC_CONNECT_PATH: '/onboarding/connect' }));
vi.mock('@/hooks/useVerificationJourney', () => ({
   useVerificationJourney: () => ({ isLoading: false, onboarding: true, step: 3, stage: 'book_call', cta: 'Book your call', body: '', go })
}));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({}) }));
vi.mock('@/store/slices/authSlice', () => ({ fetchUser: vi.fn() }));
vi.mock('@/lib/nextStepApi', () => ({ fetchMyNextStep: async () => answer.current }));

let box: HTMLDivElement;
let root: Root;
const show = async () => {
   await act(async () => root.render(createElement(JourneyNudge, { bottomNavVisible: true })));
   return box.textContent ?? '';
};
beforeEach(() => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   window.sessionStorage.clear();
   place.current = '/account';
   capture.mockClear();
   go.mockClear();
   box = document.body.appendChild(document.createElement('div'));
   root = createRoot(box);
});
afterEach(async () => {
   await act(async () => root.unmount());
   box.remove();
});

describe('the next-step bar', () => {
   it('at the booking stage: the card’s own words, not "Step 3 of 3"', async () => {
      answer.current = NEXT_STEP_SAMPLES.book_call;
      const text = await show();
      expect(text).toContain('Pick a time for your call');
      expect(text).not.toMatch(/Step \d of 3/);
      expect(capture).toHaveBeenCalledWith('next_step_shown', expect.objectContaining({ step: 'book_call', where: 'bar' }));
   });
   it('a closed account: no bar at all', async () => {
      answer.current = NEXT_STEP_SAMPLES.closed_applied;
      expect(await show()).toBe('');
      expect(capture).not.toHaveBeenCalled();
   });
   it('with our team: says so, and a tap opens the screen that says where they are', async () => {
      answer.current = NEXT_STEP_SAMPLES.reading;
      expect(await show()).toContain('Our team is looking at them');
      await act(async () => box.querySelector<HTMLButtonElement>('button[title="Drag to move"]')!.click());
      expect(go).toHaveBeenCalledTimes(1);
      expect(capture).toHaveBeenCalledWith('next_step_tap', expect.objectContaining({ step: 'reading', where: 'bar' }));
   });
   it('card switched off, or could not be read: the older words, as before', async () => {
      for (const nothing of [{ on: false }, null]) {
         answer.current = nothing;
         const text = await show();
         expect(text).toContain('Step 3 of 3 to your first loan');
         expect(text).toContain('Book your call');
      }
   });
   it('not on the request board or Repay: their own card says it', async () => {
      answer.current = NEXT_STEP_SAMPLES.book_call;
      for (const page of ['/request-board', '/repay']) {
         place.current = page;
         expect(await show()).toBe('');
      }
   });
});
