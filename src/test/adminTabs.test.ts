import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { HomeWorkGroup } from '@/app/admin/home/homeWorkModel';
import {
   ASK_TABS_MS,
   createChangedReader,
   createHomeWorkStore,
   DONE_ELSEWHERE_MS,
   type HomeWorkStore,
   OTHERS_GAP_MS,
   OWN_GAP_MS,
   STALE_MS
} from '@/app/admin/home/homeWorkStore';
import type { TabTalk, TabWord } from '@/app/admin/home/tabTalk';

// Admin → the worklist, with more than one tab open (tabTalk.ts). Every tab here is a store of its own; `bus` stands in
// for the browser: what one says, all the others hear, a moment later and as a copy.

const info = (key: string) => ({ key, title: key, seeAllHref: `/admin/${key}` });
const group = (key: string, total: number): HomeWorkGroup => ({ ...info(key), items: [], total, state: 'ready' });

let world: { requests: number; bills: number };
let took: number;
let tabs: Array<{ listener: ((word: TabWord) => void) | null; open: boolean }>;

const bus = (): TabTalk & { close: () => void } => {
   const me: (typeof tabs)[number] = { listener: null, open: true };
   tabs.push(me);
   return {
      say: (word) => {
         const copy = structuredClone(word);
         for (const other of tabs) if (other !== me) setTimeout(() => other.open && other.listener?.(copy), 1);
      },
      hear: (listener) => {
         me.listener = listener;
      },
      close: () => {
         me.open = false;
      }
   };
};

/** A tab: its own store, and how often it asked the database for the requests and the bills. */
function openTab(connect = true) {
   const asked = { requests: 0, bills: 0 };
   const load = (key: 'requests' | 'bills') => async () => {
      asked[key] += 1;
      const total = world[key];
      await new Promise((resolve) => setTimeout(resolve, took));
      if (total < 0) throw new Error('canceling statement due to statement timeout');
      return [group(key, total)];
   };
   const store = createHomeWorkStore([
      { groups: [info('requests')], live: true, load: load('requests') },
      { groups: [info('bills')], live: false, load: load('bills') }
   ]);
   const talk = bus();
   const pressed = vi.fn();
   if (connect) store.connect(talk, pressed);
   return { store, asked, close: talk.close, pressed };
}
const totals = (store: HomeWorkStore) => store.get().map((g) => (g.state === 'ready' ? g.total : g.state));
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const settle = () => wait(ASK_TABS_MS + took + 10);
const look = (state: 'visible' | 'hidden') => vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);

beforeEach(() => {
   vi.useFakeTimers();
   vi.spyOn(console, 'error').mockImplementation(() => undefined);
   world = { requests: 3, bills: 1 };
   took = 800;
   tabs = [];
   look('visible');
});
afterEach(() => {
   vi.useRealTimers();
   vi.restoreAllMocks();
});

describe('several admin tabs, one read', () => {
   it('a new tab starts with what an open one has, and asks the database nothing', async () => {
      const home = openTab();
      void home.store.refresh();
      await settle();
      expect(totals(home.store)).toEqual([3, 1]);
      const person = openTab();
      void person.store.refresh();
      await wait(10);
      expect(totals(person.store)).toEqual([3, 1]);
      await settle();
      expect(person.asked).toEqual({ requests: 0, bills: 0 });
      expect(home.asked).toEqual({ requests: 1, bills: 1 });
   });

   it('a copy that is on screen already is not drawn again', async () => {
      const home = openTab();
      openTab();
      void home.store.refresh();
      await settle();
      const drawn = vi.fn();
      home.store.subscribe(drawn);
      const person = openTab();
      void person.store.refresh();
      await settle();
      expect(totals(person.store)).toEqual([3, 1]);
      expect(drawn).not.toHaveBeenCalled();
   });

   it('the first tab, or one without this, reads for itself', async () => {
      const alone = openTab();
      void alone.store.refresh();
      await settle();
      expect(alone.asked).toEqual({ requests: 1, bills: 1 });
      const old = openTab(false);
      void old.store.refresh();
      await wait(took);
      expect(totals(old.store)).toEqual([3, 1]);
      expect(old.asked).toEqual({ requests: 1, bills: 1 });
   });

   it('coming back to a tab does not read again within a minute, and does after it', async () => {
      const home = openTab();
      void home.store.refresh();
      await settle();
      await wait(STALE_MS - settleMs() - 1_000);
      void home.store.refresh();
      await settle();
      expect(home.asked.requests).toBe(1);
      await wait(1_000);
      void home.store.refresh();
      await settle();
      expect(home.asked.requests).toBe(2);
   });

   it('after a button was pressed in any tab, coming back reads again after 20 seconds', async () => {
      const home = openTab();
      const person = openTab();
      void home.store.refresh();
      await settle();
      person.store.pressed();
      await wait(10);
      expect(home.pressed).toHaveBeenCalledTimes(1);
      void home.store.refresh();
      await settle();
      expect(home.asked.requests).toBe(1);
      await wait(OWN_GAP_MS);
      void home.store.refresh();
      await settle();
      expect(home.asked).toEqual({ requests: 2, bills: 1 });
   });

   it('a copy older than a minute is not handed to a new tab', async () => {
      const home = openTab();
      void home.store.refresh();
      await settle();
      await wait(STALE_MS);
      world.requests = 5;
      const person = openTab();
      void person.store.refresh();
      await settle();
      expect(totals(person.store)[0]).toBe(5);
      // And the first tab learns the new one from it.
      expect(totals(home.store)[0]).toBe(5);
      expect(home.asked.requests).toBe(1);
   });
});

describe('a decision in one tab', () => {
   it('is on screen in every other tab as soon as the one that decided has read it', async () => {
      const home = openTab();
      const person = openTab();
      void home.store.refresh();
      void person.store.refresh();
      await settle();
      const before = home.asked.requests;
      world.requests = 2;
      void person.store.done('requests');
      await settle();
      expect(totals(home.store)[0]).toBe(2);
      await wait(DONE_ELSEWHERE_MS);
      expect(home.asked.requests).toBe(before);
   });

   it('that tab closed right after: the one they come back to reads it itself, however new its own copy is', async () => {
      const home = openTab();
      void home.store.refresh();
      await settle();
      look('hidden');
      const person = openTab();
      void person.store.refresh();
      await settle();
      world.requests = 2;
      void person.store.done('requests');
      person.close();
      tabs[1].open = false;
      await wait(1);
      // Its read ends after it was closed, so nobody hears the answer: drop what it says from now on.
      tabs[0].listener = (
         (listener) => (word: TabWord) =>
            word.kind !== 'copies' && listener?.(word)
      )(tabs[0].listener);
      await wait(DONE_ELSEWHERE_MS + took);
      expect(totals(home.store)[0]).toBe(3);
      expect(home.asked.requests).toBe(1);
      look('visible');
      void home.store.refresh();
      await settle();
      expect(totals(home.store)[0]).toBe(2);
      expect(home.asked).toEqual({ requests: 2, bills: 1 });
   });

   it('two windows side by side: the other one reads it by itself when no answer comes', async () => {
      const home = openTab();
      void home.store.refresh();
      await settle();
      world.requests = 2;
      tabs[0].listener?.({ kind: 'done', key: 'requests', at: Date.now() });
      await wait(DONE_ELSEWHERE_MS + took + 10);
      expect(totals(home.store)[0]).toBe(2);
   });

   it('a read asked before the decision never comes back over it', async () => {
      const home = openTab();
      void home.store.refresh();
      await settle();
      const at = Date.now();
      await wait(100);
      tabs[0].listener?.({ kind: 'done', key: 'requests', at: Date.now() });
      tabs[0].listener?.({ kind: 'copies', copies: [{ at, groups: [group('requests', 9)] }] });
      expect(totals(home.store)[0]).toBe(3);
   });

   it('a slow read here does not replace what another tab read later', async () => {
      took = 6_000;
      const home = openTab();
      void home.store.refresh();
      await wait(ASK_TABS_MS + 1_000);
      tabs[0].listener?.({ kind: 'copies', copies: [{ at: Date.now(), groups: [group('requests', 7)] }] });
      await wait(took);
      expect(totals(home.store)).toEqual([7, 1]);
   });
});

describe('when the database is slow', () => {
   it('a failed read is not shared, and another tab’s good one repairs it', async () => {
      world.requests = -1;
      const home = openTab();
      const person = openTab();
      void home.store.refresh();
      await settle();
      expect(totals(home.store)).toEqual(['failed', 1]);
      world.requests = 4;
      void person.store.refresh();
      await settle();
      expect(person.asked).toEqual({ requests: 1, bills: 0 });
      expect(totals(home.store)).toEqual([4, 1]);
   });
});

describe('a change by somebody else, heard on the live channel', () => {
   const heard = (store: HomeWorkStore) => createChangedReader(() => void store.changed(), store.readSince);

   it('right after the page opened it waits its turn instead of reading everything twice', async () => {
      const home = openTab();
      const reader = heard(home.store);
      void home.store.refresh();
      await wait(ASK_TABS_MS + 300);
      reader.changed();
      await settle();
      expect(home.asked.requests).toBe(1);
      await wait(OTHERS_GAP_MS);
      expect(home.asked.requests).toBe(2);
   });

   it('another tab read it after the change: not read again here', async () => {
      const home = openTab();
      const person = openTab();
      const reader = heard(home.store);
      void home.store.refresh();
      await settle();
      reader.changed();
      await wait(1_000);
      void person.store.changed();
      await settle();
      const before = home.asked.requests;
      await wait(2 * OTHERS_GAP_MS);
      expect(home.asked.requests).toBe(before);
   });

   it('after a quiet time it is read at once', async () => {
      const home = openTab();
      const reader = heard(home.store);
      void home.store.refresh();
      await settle();
      await wait(OTHERS_GAP_MS);
      reader.changed();
      await wait(took + 10);
      expect(home.asked.requests).toBe(2);
   });
});

function settleMs() {
   return ASK_TABS_MS + took + 10;
}
