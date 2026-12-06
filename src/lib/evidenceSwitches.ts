/**
 * Runtime evidence switches (supabase/migrations/20261207100000_evidence_switches_and_record.sql): telegram_bot_settings
 * `evidence_signup`, `evidence_business`, `evidence_apps_recording` and `evidence_dashboard`, each off | test | on with a
 * `<key>_test_user_ids` list. The server answers public.evidence_switches() for the signed-in person; App.tsx asks once
 * per user (useEvidenceSwitchesLoader) and puts the answer here. Readers use useEvidenceSwitches() (or
 * getEvidenceSwitches()) and re-render through useSyncExternalStore when it lands.
 *
 * Default (and on any error, signed out, or another person signing in): all off = today's screens, unchanged.
 * Nothing reads these yet (later phases do). No Supabase import here, so the readers stay cheap to import and test.
 */

export interface EvidenceSwitches {
   signup: boolean;
   business: boolean;
   appsRecording: boolean;
   dashboard: boolean;
}

export const EVIDENCE_SWITCHES_OFF: EvidenceSwitches = Object.freeze({
   signup: false,
   business: false,
   appsRecording: false,
   dashboard: false
});

const anyOn = (s: EvidenceSwitches) => s.signup || s.business || s.appsRecording || s.dashboard;

/** The server's {evidence_signup, evidence_business, evidence_apps_recording, evidence_dashboard}; anything but a literal true is off. */
export function parseEvidenceSwitches(raw: unknown): EvidenceSwitches {
   if (!raw || typeof raw !== 'object') return EVIDENCE_SWITCHES_OFF;
   const value = raw as {
      evidence_signup?: unknown;
      evidence_business?: unknown;
      evidence_apps_recording?: unknown;
      evidence_dashboard?: unknown;
   };
   const next = {
      signup: value.evidence_signup === true,
      business: value.evidence_business === true,
      appsRecording: value.evidence_apps_recording === true,
      dashboard: value.evidence_dashboard === true
   };
   return anyOn(next) ? next : EVIDENCE_SWITCHES_OFF;
}

let current: EvidenceSwitches = EVIDENCE_SWITCHES_OFF;
const listeners = new Set<() => void>();

export const getEvidenceSwitches = (): EvidenceSwitches => current;

export function setEvidenceSwitches(next: EvidenceSwitches): void {
   if (
      next.signup === current.signup &&
      next.business === current.business &&
      next.appsRecording === current.appsRecording &&
      next.dashboard === current.dashboard
   )
      return;
   current = anyOn(next) ? { ...next } : EVIDENCE_SWITCHES_OFF;
   for (const listener of [...listeners]) listener();
}

export function subscribeEvidenceSwitches(listener: () => void): () => void {
   listeners.add(listener);
   return () => {
      listeners.delete(listener);
   };
}

// The last answer per person, so the next visit starts on the right screens (no swap mid-load). Per-device
// convenience only: the server's answer always wins once it lands. Storage can be missing or throw.
const CACHE_PREFIX = 'moodeng.evidenceSwitches.';

export function readCachedEvidenceSwitches(userId: string): EvidenceSwitches {
   try {
      const raw = window.localStorage.getItem(CACHE_PREFIX + userId);
      return raw ? parseEvidenceSwitches(JSON.parse(raw)) : EVIDENCE_SWITCHES_OFF;
   } catch {
      return EVIDENCE_SWITCHES_OFF;
   }
}

export function writeCachedEvidenceSwitches(userId: string, value: EvidenceSwitches): void {
   try {
      if (anyOn(value)) {
         window.localStorage.setItem(
            CACHE_PREFIX + userId,
            JSON.stringify({
               evidence_signup: value.signup,
               evidence_business: value.business,
               evidence_apps_recording: value.appsRecording,
               evidence_dashboard: value.dashboard
            })
         );
      } else {
         window.localStorage.removeItem(CACHE_PREFIX + userId);
      }
   } catch {
      // ignore: the server's answer is still used for this visit
   }
}
