// Her one goal: the thing she saves for. Kept on this phone, per person; the server knows nothing of it.
import { useCallback, useContext, useSyncExternalStore } from 'react';

import { ReactReduxContext } from 'react-redux';

import type { ThingId } from '@/views/pandesal/things';

type Saved = { id: ThingId; /** The purse has hopped for it: once per goal. */ hopped?: boolean };
const key = (user: string) => `moodeng-goal:${user}`;
/** Private mode, a full phone: the goal then lasts as long as the page. */
const kept = new Map<string, string | null>();
const listeners = new Set<() => void>();

const rawOf = (user: string): string | null => {
   if (kept.has(user)) return kept.get(user) ?? null;
   try {
      return window.localStorage.getItem(key(user));
   } catch {
      return null;
   }
};
export const readGoal = (user: string): Saved | null => {
   try {
      const v = JSON.parse(rawOf(user) ?? 'null') as Saved | null;
      return v && typeof v.id === 'string' ? v : null;
   } catch {
      return null;
   }
};
export const saveGoal = (user: string, goal: Saved | null) => {
   const raw = goal ? JSON.stringify(goal) : null;
   try {
      if (raw) window.localStorage.setItem(key(user), raw);
      else window.localStorage.removeItem(key(user));
      kept.delete(user);
   } catch {
      kept.set(user, raw);
   }
   listeners.forEach((f) => f());
};
const subscribe = (f: () => void) => {
   listeners.add(f);
   window.addEventListener('storage', f);
   return () => {
      listeners.delete(f);
      window.removeEventListener('storage', f);
   };
};

/** Who is signed in; the pages without the app's store around them (tests, the picture harness) share one goal. */
const useUserId = (): string => {
   const store = useContext(ReactReduxContext)?.store;
   const state = store?.getState() as { auth?: { user?: { id?: string } | null } } | undefined;
   return state?.auth?.user?.id ?? 'me';
};

export const useGoal = () => {
   const user = useUserId();
   const raw = useSyncExternalStore(
      subscribe,
      () => rawOf(user),
      () => null
   );
   const goal = raw ? readGoal(user) : null;
   const set = useCallback((id: ThingId | null) => saveGoal(user, id ? { id } : null), [user]);
   const hopped = useCallback(() => {
      const g = readGoal(user);
      if (g && !g.hopped) saveGoal(user, { ...g, hopped: true });
   }, [user]);
   return { id: goal?.id ?? null, hopDone: Boolean(goal?.hopped), set, hopped };
};
