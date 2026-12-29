// "Open PDAX" on Repay: when the app isn't there the phone does nothing, so the page has to say what to do.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OpenAppHelp, useOpenSourceApp } from '@/views/repay/openSourceApp';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PDAX = { id: 'pdax', href: 'https://www.pdax.ph', deepLink: '#pdax-app' };
const NO_APP = { id: 'moneybees', href: 'https://www.moneybees.ph', deepLink: null };

describe('useOpenSourceApp', () => {
   let container: HTMLDivElement;
   let root: Root;
   let api: ReturnType<typeof useOpenSourceApp>;
   const onFailed = vi.fn();
   const onLate = vi.fn();
   const openSpy = vi.fn();
   const Probe = ({ source }: { source: Parameters<typeof useOpenSourceApp>[0] }) => {
      api = useOpenSourceApp(source, onFailed, onLate);
      return h('span', null, api.failed ? 'failed' : 'fine');
   };
   const show = (source: Parameters<typeof useOpenSourceApp>[0]) => act(() => root.render(h(Probe, { source })));
   const setVisibility = (value: string) => Object.defineProperty(document, 'visibilityState', { value, configurable: true });

   beforeEach(() => {
      vi.useFakeTimers();
      onFailed.mockClear();
      onLate.mockClear();
      openSpy.mockClear();
      vi.stubGlobal('open', openSpy);
      setVisibility('visible');
      container = document.createElement('div');
      root = createRoot(container);
   });
   afterEach(() => {
      act(() => root.unmount());
      setVisibility('visible');
      vi.unstubAllGlobals();
      vi.useRealTimers();
   });

   it('says so when the page is still in front, and never opens a page by timer', () => {
      show(PDAX);
      act(() => api.open());
      expect(container.textContent).toBe('fine');
      act(() => void vi.advanceTimersByTime(1_600));
      expect(container.textContent).toBe('failed');
      expect(onFailed).toHaveBeenCalledExactlyOnceWith('pdax');
      expect(openSpy).not.toHaveBeenCalled();
   });

   it('stays quiet when the app opened', () => {
      show(PDAX);
      act(() => api.open());
      act(() => {
         setVisibility('hidden');
         document.dispatchEvent(new Event('visibilitychange'));
         vi.advanceTimersByTime(1_600);
      });
      expect(container.textContent).toBe('fine');
      expect(onFailed).not.toHaveBeenCalled();
   });

   it('takes the note away when a slow app opens after all', () => {
      show(PDAX);
      act(() => api.open());
      act(() => void vi.advanceTimersByTime(1_600));
      act(() => {
         setVisibility('hidden');
         document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(onLate).toHaveBeenCalledExactlyOnceWith('pdax', expect.any(Number));
      expect(container.textContent).toBe('fine');
   });

   it('forgets it on the next card, and for another app', () => {
      show(PDAX);
      act(() => api.open());
      act(() => void vi.advanceTimersByTime(1_600));
      show(NO_APP);
      expect(container.textContent).toBe('fine');
      show(PDAX);
      act(() => api.clear());
      expect(container.textContent).toBe('fine');
   });

   it('a place without an app opens its website straight from the tap', () => {
      show(NO_APP);
      act(() => api.open());
      expect(openSpy).toHaveBeenCalledExactlyOnceWith('https://www.moneybees.ph', '_blank', 'noopener,noreferrer');
      act(() => void vi.advanceTimersByTime(1_600));
      expect(container.textContent).toBe('fine');
   });
});

describe('OpenAppHelp', () => {
   it('gives the website as a real link, or none (GCrypto lives only in the GCash app)', () => {
      const note = 'Open the PDAX app on your phone, then come back here.';
      expect(renderToStaticMarkup(h(OpenAppHelp, { note, website: 'https://www.pdax.ph' }))).toContain('href="https://www.pdax.ph"');
      expect(renderToStaticMarkup(h(OpenAppHelp, { note, website: null }))).not.toContain('<a');
   });
});
