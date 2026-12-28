import { useSyncExternalStore } from 'react';

import type { AppLinks, LinkAnswer, LinkAnswers } from '@/app/admin/proof/linkMarks';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Reads public.admin_link_marks: what the database says about each sent-in proof link. The rule is in linkMarks.ts.

/** Home looks often and the answer changes slowly, so it is kept this long. */
export const KEEP_MS = 5 * 60_000;
/** An answer that did not come is asked for again sooner, but not on every look. */
const FAILED_KEEP_MS = 60_000;

let kept: { at: number; failed: boolean; answers: Promise<LinkAnswers> } | null = null;

async function readAnswers(): Promise<LinkAnswers> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('admin_link_marks' as never);
      if (error || !Array.isArray(data)) return null;
      return new Map((data as LinkAnswer[]).map((answer) => [answer.id, answer]));
   } catch {
      return null;
   }
}

/**
 * The answers by link id, or null when they could not be read (then every link is the team's). Never throws.
 * `newestSent` = when the newest link in view was sent (ISO): an answer from before that does not know it.
 */
export function loadLinkAnswers(newestSent: string | null = null, now: number = Date.now()): Promise<LinkAnswers> {
   const fresh = kept && now - kept.at < (kept.failed ? FAILED_KEEP_MS : KEEP_MS);
   if (kept && fresh && !(Date.parse(newestSent ?? '') > kept.at)) return kept.answers;
   const entry = { at: now, failed: false, answers: readAnswers() };
   kept = entry;
   void entry.answers.then((answers) => {
      entry.failed = answers === null;
   });
   return entry.answers;
}

/** The next look asks the database again. */
export const forgetLinkAnswers = (): void => {
   kept = null;
};

/** When the newest of these was sent in. Pure. */
export const newestSent = (links: ReadonlyArray<{ submitted_at: string | null }>): string | null =>
   links.reduce<string | null>((newest, { submitted_at: at }) => (at && !(Date.parse(newest ?? '') >= Date.parse(at)) ? at : newest), null);

// What the last read of the proof links left to the app, for the quiet line on Home: from the same read as Home's count.
let appLinks: AppLinks = { total: 0, asks: 0, closes: 0 };
const listeners = new Set<() => void>();
export const setAppLinks = (next: AppLinks): void => {
   appLinks = next;
   listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
   listeners.add(listener);
   return () => listeners.delete(listener);
};
export const getAppLinks = (): AppLinks => appLinks;
export const useAppLinks = (): AppLinks => useSyncExternalStore(subscribe, getAppLinks, getAppLinks);
