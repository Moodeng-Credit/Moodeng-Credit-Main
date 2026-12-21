import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AdminLiveProvider, HIDDEN_RELEASE_MS, useAdminLive, useAdminLiveReload } from '@/app/admin/useAdminLive';

// A background admin tab used to hold its 8 live subscriptions for as long as it stayed open. It now
// lets go after ten minutes hidden and picks up again, with one reload, when looked at.
type Handler = (payload: { new: Record<string, unknown>; old: Record<string, unknown> }) => void;
interface FakeChannel {
   topic: string;
   handlers: Map<string, Handler>;
   status: ((status: string) => void) | null;
   on: (type: string, filter: { table: string }, handler: Handler) => FakeChannel;
   subscribe: (cb: (status: string) => void) => FakeChannel;
}
const opened: FakeChannel[] = [];
const removed: FakeChannel[] = [];

vi.mock('@/lib/supabase/client', () => ({
   isSupabaseBrowserConfigured: () => true,
   getSupabaseBrowserClient: () => ({
      channel: (topic: string) => {
         const channel: FakeChannel = {
            topic,
            handlers: new Map(),
            status: null,
            on: (_type, filter, handler) => {
               channel.handlers.set(filter.table, handler);
               return channel;
            },
            subscribe: (cb) => {
               channel.status = cb;
               return channel;
            }
         };
         opened.push(channel);
         return channel;
      },
      removeChannel: async (channel: FakeChannel) => {
         removed.push(channel);
         // The real client reports CLOSED on a channel it was asked to remove.
         channel.status?.('CLOSED');
         return 'ok';
      }
   })
}));

vi.mock('@/app/admin/adminLiveData', () => ({ getUsername: async () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let visibility: DocumentVisibilityState = 'visible';
const setVisibility = (state: DocumentVisibilityState) => {
   visibility = state;
   document.dispatchEvent(new Event('visibilitychange'));
};

describe('admin live: background tabs let go of realtime', () => {
   let root: Root;
   const reload = vi.fn();
   let connected = false;

   function Probe() {
      useAdminLiveReload(['loans'], reload);
      connected = useAdminLive()?.connected ?? false;
      return null;
   }

   beforeEach(() => {
      vi.useFakeTimers();
      vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
      visibility = 'visible';
      opened.length = 0;
      removed.length = 0;
      reload.mockClear();
      root = createRoot(document.createElement('div'));
      act(() => root.render(createElement(AdminLiveProvider, null, createElement(Probe))));
      act(() => opened[0].status?.('SUBSCRIBED'));
   });

   afterEach(() => {
      act(() => root.unmount());
      vi.useRealTimers();
      vi.restoreAllMocks();
   });

   it('keeps the channel through a short tab switch', () => {
      act(() => setVisibility('hidden'));
      act(() => vi.advanceTimersByTime(HIDDEN_RELEASE_MS - 1));
      act(() => setVisibility('visible'));
      act(() => vi.advanceTimersByTime(HIDDEN_RELEASE_MS * 2));
      expect(removed).toHaveLength(0);
      expect(opened).toHaveLength(1);
      expect(connected).toBe(true);
      expect(reload).not.toHaveBeenCalled();
   });

   it('lets go after staying hidden, without starting the fallback polling', () => {
      act(() => setVisibility('hidden'));
      act(() => vi.advanceTimersByTime(HIDDEN_RELEASE_MS));
      expect(removed).toEqual([opened[0]]);
      expect(connected).toBe(false);
      // Hours in the background: no reloads, no new channel.
      act(() => vi.advanceTimersByTime(3 * 60 * 60_000));
      expect(reload).not.toHaveBeenCalled();
      expect(opened).toHaveLength(1);
   });

   it('reconnects on a new topic and reloads exactly once when the admin comes back', () => {
      act(() => setVisibility('hidden'));
      act(() => vi.advanceTimersByTime(HIDDEN_RELEASE_MS + 60_000));
      act(() => setVisibility('visible'));
      expect(opened).toHaveLength(2);
      expect(opened[1].topic).not.toBe(opened[0].topic);
      expect([...opened[1].handlers.keys()].sort()).toEqual([...opened[0].handlers.keys()].sort());
      expect(reload).not.toHaveBeenCalled();

      // The one reload runs the moment the channel is live, so nothing after it can be missed.
      act(() => opened[1].status?.('SUBSCRIBED'));
      expect(connected).toBe(true);
      expect(reload).toHaveBeenCalledTimes(1);
      act(() => vi.advanceTimersByTime(60 * 60_000));
      expect(reload).toHaveBeenCalledTimes(1);
   });

   it('does not reload on return when the channel was never released', () => {
      act(() => setVisibility('hidden'));
      act(() => vi.advanceTimersByTime(HIDDEN_RELEASE_MS - 1000));
      act(() => setVisibility('visible'));
      act(() => vi.advanceTimersByTime(60_000));
      expect(reload).not.toHaveBeenCalled();
   });

   it('reloads once and falls back to polling when the reconnect fails', () => {
      act(() => setVisibility('hidden'));
      act(() => vi.advanceTimersByTime(HIDDEN_RELEASE_MS));
      act(() => setVisibility('visible'));
      act(() => opened[1].status?.('CHANNEL_ERROR'));
      expect(reload).toHaveBeenCalledTimes(1);
      expect(connected).toBe(false);
      act(() => vi.advanceTimersByTime(30_000 + 5000));
      expect(reload).toHaveBeenCalledTimes(2);
   });

   it('a late status from the released channel changes nothing', () => {
      act(() => setVisibility('hidden'));
      act(() => vi.advanceTimersByTime(HIDDEN_RELEASE_MS));
      act(() => opened[0].status?.('SUBSCRIBED'));
      expect(connected).toBe(false);
      act(() => opened[0].status?.('TIMED_OUT'));
      act(() => vi.advanceTimersByTime(60 * 60_000));
      expect(reload).not.toHaveBeenCalled();
   });

   it('removes its channel when the page is left', () => {
      act(() => root.unmount());
      expect(removed).toEqual([opened[0]]);
      root = createRoot(document.createElement('div'));
      act(() => root.render(createElement(Probe)));
   });
});
