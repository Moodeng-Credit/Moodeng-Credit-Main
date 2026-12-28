import { useSyncExternalStore } from 'react';

// How many income papers wait for Claude's next batch. The Income papers read counts them (papersToDecide), Home shows
// one quiet line: they are not work for a person, so they are not in the count above it.

let waiting = 0;
const listeners = new Set<() => void>();

export const setWaitingForClaude = (next: number): void => {
   if (next === waiting) return;
   waiting = next;
   listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
   listeners.add(listener);
   return () => listeners.delete(listener);
};
export const getWaitingForClaude = (): number => waiting;
export const useWaitingForClaude = (): number => useSyncExternalStore(subscribe, getWaitingForClaude, getWaitingForClaude);

/** The quiet line on Home. null = nothing waits. Pure. */
export const waitingForClaudeLine = (count: number): string | null =>
   count > 0 ? `${count} ${count === 1 ? 'paper waits' : 'papers wait'} for Claude’s next batch. Nothing to do.` : null;
