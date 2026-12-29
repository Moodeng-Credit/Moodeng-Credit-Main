import type { HomeWorkGroup } from '@/app/admin/home/homeWorkModel';
import { runningBuild } from '@/lib/staleChunkReload';

// The team works with many admin tabs: nearly every person is opened in a new one. Each tab used to read the whole
// worklist for itself, and again on every return to it. On a busy moment the database then stopped questions, also those
// of borrowers (2026-12-29). Now the tabs of one browser tell each other what they read and what was just decided. In
// memory only: nothing is stored on the computer, and nothing leaves the browser.

/** One source as it was read. `at` = when that read was asked, so nothing from before a decision passes for new. */
export interface WorkCopy {
   at: number;
   groups: HomeWorkGroup[];
}

export type TabWord =
   /** "I just opened: what do you have?" */
   | { kind: 'ask' }
   | { kind: 'copies'; copies: WorkCopy[] }
   /** Something of this group was dealt with: what was read before `at` is old. */
   | { kind: 'done'; key: string; at: number }
   /** A button was pressed: the next change can be their own decision. */
   | { kind: 'pressed'; at: number };

export interface TabTalk {
   say: (word: TabWord) => void;
   hear: (listener: (word: TabWord) => void) => void;
}

/**
 * The other tabs of this browser where the same admin is signed in, or null where the browser can't do it: each tab then
 * reads for itself.
 */
export function openTabTalk(adminId: string): TabTalk | null {
   if (typeof BroadcastChannel === 'undefined') return null;
   // Only tabs that run the same version understand each other: another one may write its lists down differently.
   const channel = new BroadcastChannel(`moodeng-admin-work ${adminId} ${runningBuild() ?? 'dev'}`);
   return {
      say: (word) => {
         try {
            channel.postMessage(word);
         } catch (error) {
            // The other tabs read for themselves then: never a reason to fail here.
            console.warn('Home: could not tell the other tabs', error);
         }
      },
      hear: (listener) => {
         channel.onmessage = (event: MessageEvent<TabWord>) => listener(event.data);
      }
   };
}
