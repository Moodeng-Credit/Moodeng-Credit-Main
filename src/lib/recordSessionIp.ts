import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Throttle so the common auth chokepoint (which runs on every profile refresh)
// doesn't spam the edge function. One record per session per ~10 minutes is
// plenty for "borrower & lender from the same place" detection.
const THROTTLE_MS = 10 * 60 * 1000;
const STORAGE_KEY = 'md_session_ip_recorded';
let lastRecorded = { at: 0, userId: '' };

// The throttle used to live only in memory, so every page load (each one a fresh copy of the app)
// called the edge function again: one call, and its database writes, per page view. The last time is
// now also kept in this tab's sessionStorage. It is kept per account: a different account signing in
// on the same tab is always recorded straight away, which is the case the fraud check is for.
const readStored = (userId: string): number => {
   try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (!raw) return 0;
      const split = raw.lastIndexOf('|');
      const at = Number(raw.slice(split + 1));
      return raw.slice(0, split) === userId && Number.isFinite(at) ? at : 0;
   } catch {
      return 0;
   }
};

/**
 * Fire-and-forget: asks the backend to log a salted hash of this session's IP
 * (used only for out-of-band fraud detection — never the raw IP, never blocking).
 * Safe to call from any authenticated context; it never throws into the caller.
 */
export const recordSessionIp = (userId = ''): void => {
   const now = Date.now();
   const lastAt = lastRecorded.userId === userId && lastRecorded.at ? lastRecorded.at : userId ? readStored(userId) : 0;
   // A clock set back must not silence it: only a recent time in the past counts.
   if (lastAt <= now && now - lastAt < THROTTLE_MS) return;
   lastRecorded = { at: now, userId };
   if (userId) {
      try {
         sessionStorage.setItem(STORAGE_KEY, `${userId}|${now}`);
      } catch {
         // Storage blocked: the in-memory throttle still applies.
      }
   }

   try {
      const supabase = getSupabaseBrowserClient();
      void supabase.functions.invoke('record-session-ip').catch(() => undefined);
   } catch {
      // Never let IP logging affect the auth flow.
   }
};

/** Tests only. */
export const resetSessionIpThrottle = (): void => {
   lastRecorded = { at: 0, userId: '' };
};
