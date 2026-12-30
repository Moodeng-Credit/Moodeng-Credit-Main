import { act, type ComponentProps, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PrimaryButton } from '@/views/dashboard/components/connectKit';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BASE =
   'min-h-[54px] w-full rounded-[16px] px-5 text-[17px] font-bold tracking-[0.01em] transition duration-100 ease-out disabled:cursor-not-allowed ';
const READY = `${BASE}bg-[#6b55f7] text-white shadow-[0_4px_0_#4a35c9] hover:brightness-110 active:translate-y-[4px] active:shadow-none `;
const GREY = `${BASE}bg-[#e8e3ef] text-[#a99fb6] shadow-[0_4px_0_#d6cfe0] dark:bg-[#2a2235] dark:text-[#6f6280] dark:shadow-[0_4px_0_#1c1626] `;

let host: HTMLDivElement;
let root: Root;

const show = (props: ComponentProps<typeof PrimaryButton>) => act(() => root.render(createElement(PrimaryButton, props)));
const button = () => host.querySelector('button') as HTMLButtonElement;

function expectBusyLook() {
   expect(button().getAttribute('aria-busy')).toBe('true');
   expect(button().disabled).toBe(true);
   const classes = button().className.split(/\s+/);
   expect(classes).toEqual(expect.arrayContaining(['pb-busy', 'bg-[#6b55f7]', 'text-white', 'translate-y-[4px]', 'cursor-progress']));
   // Not the grey of `disabled`, no bottom edge, no brightening under the pointer.
   expect(button().className).not.toMatch(/#e8e3ef|#a99fb6|#2a2235|#6f6280|shadow|hover:|cursor-not-allowed/);
}

describe('PrimaryButton busy', () => {
   beforeEach(() => {
      host = document.createElement('div');
      document.body.appendChild(host);
      root = createRoot(host);
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
   });

   it('renders exactly as before when it is not busy', () => {
      show({ children: 'Send' });
      expect(host.innerHTML).toBe(`<button class="${READY}" type="button">Send</button>`);
      show({ busy: false, disabled: true, children: 'Send' });
      expect(button().className).toBe(GREY);
      expect(button().disabled).toBe(true);
      expect(button().hasAttribute('aria-busy')).toBe(false);
   });

   it('stays down and purple while busy, keeps its children and takes no tap', () => {
      const onClick = vi.fn();
      show({ busy: true, className: 'mt-6', onClick, children: createElement('span', { 'aria-label': 'Sending' }) });
      expectBusyLook();
      expect(button().classList.contains('mt-6')).toBe(true);
      expect(button().querySelector('[aria-label="Sending"]')).toBeTruthy();
      button().click();
      expect(onClick).not.toHaveBeenCalled();
   });

   it('looks busy, not grey, when it is busy and disabled', () => {
      show({ busy: true, disabled: true, children: 'Sending…' });
      expectBusyLook();
   });

   it('is the same button before, during and after, so it can rise back', () => {
      show({ children: 'Send' });
      const before = button();
      show({ busy: true, children: 'Send' });
      expect(button()).toBe(before);
      show({ children: 'Send' });
      expect(button()).toBe(before);
      expect(button().className).toBe(READY);
      expect(button().disabled).toBe(false);
   });
});
