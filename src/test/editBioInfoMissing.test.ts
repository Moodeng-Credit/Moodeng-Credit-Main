// Change Bio Info: Save with an answer missing says which one. It used to be a dead button.
import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { User } from '@/types/authTypes';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({ save: vi.fn((payload: unknown) => ({ type: 'save', payload })) }));
vi.mock('react-redux', async (original) => ({
   ...(await original<typeof import('react-redux')>()),
   useDispatch: () => async (action: unknown) => action
}));
vi.mock('@/store/slices/authSlice', async (original) => ({
   ...(await original<typeof import('@/store/slices/authSlice')>()),
   updateBorrowerContext: Object.assign(h.save, { fulfilled: { match: () => true } })
}));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/hooks/usePaydayDue', () => ({ usePaydayDue: () => null }));

const { default: EditBioInfoModal } = await import('@/views/account/EditBioInfoModal');

let container: HTMLDivElement;
let root: Root;
const scrolled = vi.fn();
const save = async () => {
   const button = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Save bio info');
   expect(button?.disabled).toBe(false);
   await act(async () => button?.click());
};
const open = (user: Partial<User>) =>
   act(async () => root.render(createElement(EditBioInfoModal, { isOpen: true, onClose: vi.fn(), user: user as User })));

beforeEach(() => {
   h.save.mockClear();
   scrolled.mockClear();
   Element.prototype.scrollIntoView = function scrollIntoView() {
      scrolled(this.getAttribute('data-bio-field'));
   };
   container = document.body.appendChild(document.createElement('div'));
   root = createRoot(container);
});
afterEach(() => {
   act(() => root.unmount());
   container.remove();
});

describe('Change Bio Info: Save', () => {
   it('nothing answered: every required question is marked, the first is scrolled to, nothing is saved', async () => {
      await open({ id: 'u1' });
      expect(container.textContent).not.toContain('to continue.');
      await save();
      expect(container.textContent).toContain('Choose one to continue.');
      expect(container.textContent).toContain('Tap your payday.');
      expect(container.textContent).toContain('Pick at least one to continue.');
      expect(scrolled).toHaveBeenCalledWith('incomeSetup');
      expect(h.save).not.toHaveBeenCalled();
   });

   it('one answer missing still refuses, and marks only that one', async () => {
      await open({ id: 'u1', incomeType: 'full-time', paydayDays: [15], gapReasons: [] } as Partial<User>);
      await save();
      expect(scrolled).toHaveBeenCalledWith('cashGaps');
      expect(container.textContent).not.toContain('Choose one to continue.');
      expect(container.textContent).not.toContain('Tap your payday.');
      expect(container.textContent).toContain('Pick at least one to continue.');
      expect(h.save).not.toHaveBeenCalled();
   });

   it('all answered: saves', async () => {
      await open({ id: 'u1', incomeType: 'full-time', paydayDays: [15], gapReasons: ['groceries'] } as Partial<User>);
      await save();
      expect(h.save).toHaveBeenCalledTimes(1);
      expect(container.textContent).not.toContain('to continue.');
   });
});
