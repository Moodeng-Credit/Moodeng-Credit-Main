import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Toast from '@/components/ToastSystem/Toast';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
   container = document.body.appendChild(document.createElement('div'));
   root = createRoot(container);
});
afterEach(() => {
   act(() => root.unmount());
   container.remove();
});

describe('Toast', () => {
   for (const [toastType, role] of [
      ['error', 'alert'],
      ['warning', 'alert'],
      ['success', 'status'],
      ['info', 'status']
   ] as const) {
      it(`${toastType} is read out as ${role}, and its action is a real button`, async () => {
         const onAction = vi.fn();
         await act(async () =>
            root.render(
               createElement(Toast, {
                  id: 1,
                  toastType,
                  title: 'Title',
                  message: 'Message',
                  buttonText: 'Open chat',
                  buttonAction: 'open_support_chat',
                  autoClose: false,
                  onClose: vi.fn(),
                  onAction
               })
            )
         );
         expect(container.firstElementChild?.getAttribute('role')).toBe(role);
         const action = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Open chat');
         await act(async () => action?.click());
         expect(onAction).toHaveBeenCalledWith('open_support_chat', {});
      });
   }
});
