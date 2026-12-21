import { act, createElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useEvidenceSwitches, useEvidenceSwitchesLoader } from '@/hooks/useEvidenceSwitches';

import {
   EVIDENCE_SWITCHES_OFF,
   getEvidenceSwitches,
   parseEvidenceSwitches,
   readCachedEvidenceSwitches,
   setEvidenceSwitches
} from '@/lib/evidenceSwitches';

// Runtime evidence switches (20261207100000_evidence_switches_and_record): four switches read once per person, off
// by default and on any error (including the function not being there yet). Made-up ids.

const rpc = vi.fn();
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({ rpc: (...args: unknown[]) => rpc(...args) }),
   isSupabaseBrowserConfigured: () => true
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
   setEvidenceSwitches(EVIDENCE_SWITCHES_OFF);
   rpc.mockReset();
   window.localStorage.clear();
   container = document.createElement('div');
   document.body.appendChild(container);
});
afterEach(() => {
   act(() => root?.unmount());
   root = null;
   container.remove();
   setEvidenceSwitches(EVIDENCE_SWITCHES_OFF);
});

const ALL_ON = { evidence_signup: true, evidence_business: true, evidence_apps_recording: true, evidence_dashboard: true };

describe('the server answer', () => {
   it('only a literal true turns a switch on', () => {
      expect(parseEvidenceSwitches(null)).toEqual(EVIDENCE_SWITCHES_OFF);
      expect(parseEvidenceSwitches('on')).toEqual(EVIDENCE_SWITCHES_OFF);
      expect(parseEvidenceSwitches([true])).toEqual(EVIDENCE_SWITCHES_OFF);
      expect(
         parseEvidenceSwitches({ evidence_signup: 'true', evidence_business: 1, evidence_apps_recording: 'on', evidence_dashboard: {} })
      ).toEqual(EVIDENCE_SWITCHES_OFF);
      expect(parseEvidenceSwitches({ evidence_signup: true })).toEqual({
         signup: true,
         business: false,
         appsRecording: false,
         dashboard: false
      });
      expect(parseEvidenceSwitches({ evidence_dashboard: true, cards_v2: true })).toEqual({
         signup: false,
         business: false,
         appsRecording: false,
         dashboard: true
      });
      expect(parseEvidenceSwitches(ALL_ON)).toEqual({ signup: true, business: true, appsRecording: true, dashboard: true });
   });
   it('all off is the one frozen default', () => {
      expect(Object.isFrozen(EVIDENCE_SWITCHES_OFF)).toBe(true);
      expect(parseEvidenceSwitches({ evidence_signup: false })).toBe(EVIDENCE_SWITCHES_OFF);
   });
});

function Reader() {
   const s = useEvidenceSwitches();
   return createElement('span', null, [s.signup, s.business, s.appsRecording, s.dashboard].map((x) => (x ? '1' : '0')).join(''));
}

describe('the reader', () => {
   it('off by default, follows the store, and back off', async () => {
      await act(async () => {
         root = createRoot(container);
         root.render(createElement(Reader));
      });
      expect(container.textContent).toBe('0000');
      act(() => setEvidenceSwitches({ signup: false, business: true, appsRecording: false, dashboard: true }));
      expect(container.textContent).toBe('0101');
      act(() => setEvidenceSwitches(EVIDENCE_SWITCHES_OFF));
      expect(container.textContent).toBe('0000');
   });
});

function Loader({ userId }: { userId: string | null }) {
   useEvidenceSwitchesLoader(userId);
   return null;
}

describe('the loader (App.tsx)', () => {
   const mount = async (client: QueryClient, userId: string | null) => {
      await act(async () => {
         root ??= createRoot(container);
         root.render(createElement(QueryClientProvider, { client }, createElement(Loader, { userId })));
      });
      // let the query settle (its notify runs on a timer)
      for (let i = 0; i < 3; i += 1) {
         await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
         });
      }
   };

   it('asks evidence_switches once for a signed-in person and fills the store; signing out turns it off', async () => {
      rpc.mockResolvedValue({ data: { ...ALL_ON, evidence_business: false }, error: null });
      const client = new QueryClient();
      await mount(client, 'user-a');
      expect(rpc).toHaveBeenCalledTimes(1);
      expect(rpc).toHaveBeenCalledWith('evidence_switches');
      expect(getEvidenceSwitches()).toEqual({ signup: true, business: false, appsRecording: true, dashboard: true });
      expect(readCachedEvidenceSwitches('user-a')).toEqual({ signup: true, business: false, appsRecording: true, dashboard: true });
      await mount(client, null);
      expect(getEvidenceSwitches()).toEqual(EVIDENCE_SWITCHES_OFF);
   });
   it('the function not there yet (migration not applied) is off, quietly', async () => {
      const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const warnLog = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.evidence_switches' } });
      await mount(new QueryClient(), 'user-b');
      expect(getEvidenceSwitches()).toEqual(EVIDENCE_SWITCHES_OFF);
      expect(readCachedEvidenceSwitches('user-b')).toEqual(EVIDENCE_SWITCHES_OFF);
      expect(errorLog).not.toHaveBeenCalled();
      expect(warnLog).not.toHaveBeenCalled();
      errorLog.mockRestore();
      warnLog.mockRestore();
   });
   it('a thrown request is off', async () => {
      rpc.mockRejectedValue(new Error('network down'));
      await mount(new QueryClient(), 'user-b');
      expect(getEvidenceSwitches()).toEqual(EVIDENCE_SWITCHES_OFF);
   });
   it('nobody signed in: no request, off', async () => {
      await mount(new QueryClient(), null);
      expect(rpc).not.toHaveBeenCalled();
      expect(getEvidenceSwitches()).toEqual(EVIDENCE_SWITCHES_OFF);
   });
   it('another person signing in does not keep the first person’s answer', async () => {
      rpc.mockResolvedValueOnce({ data: ALL_ON, error: null });
      rpc.mockResolvedValueOnce({ data: { evidence_signup: false }, error: null });
      const client = new QueryClient();
      await mount(client, 'user-a');
      expect(getEvidenceSwitches().signup).toBe(true);
      await mount(client, 'user-c');
      expect(getEvidenceSwitches()).toEqual(EVIDENCE_SWITCHES_OFF);
   });
   it('a broken cache is off', () => {
      window.localStorage.setItem('moodeng.evidenceSwitches.user-d', '{not json');
      expect(readCachedEvidenceSwitches('user-d')).toEqual(EVIDENCE_SWITCHES_OFF);
   });
});
