// A database call that still goes out while the page is going away (the phone drops our page when they open GCash).
// The normal client waits for the session first; on the way out there is no time for that, so the token is kept ready.
// Only for small reports nobody waits for: signed out, not configured or refused = nothing happens.
import { getSupabaseBrowserClient, isSupabaseBrowserConfigured, readSupabaseBrowserEnv } from '@/lib/supabase/client';

let token: string | null = null;
let listening = false;

/** Call early on a page that may have something to report when it goes away. Safe to call again. */
export function readyKeepalive(): void {
   if (listening) return;
   try {
      if (!isSupabaseBrowserConfigured()) return;
      getSupabaseBrowserClient().auth.onAuthStateChange((_event: string, session: { access_token?: string } | null) => {
         token = session?.access_token ?? null;
      });
      listening = true;
   } catch {
      // no client here: nothing is reported
   }
}

/** The answer, or null (signed out, refused, or the page is gone). Never throws. */
export async function keepaliveRpc(fn: string, args: Record<string, unknown>): Promise<unknown> {
   if (!token) return null;
   try {
      const { url, key } = readSupabaseBrowserEnv();
      const res = await fetch(`${url.replace(/\/+$/, '')}/rest/v1/rpc/${fn}`, {
         method: 'POST',
         keepalive: true,
         headers: { apikey: key, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
         body: JSON.stringify(args)
      });
      return res.ok ? ((await res.json()) as unknown) : null;
   } catch {
      return null;
   }
}

/** Two reports are at least this far apart: a flicker (a notification pulled down and up) is one. */
const APART_MS = 2000;

/**
 * Calls `report` when the page is hidden or goes away: once per time it is hidden. The function it returns stops listening;
 * with `left` it reports first (they left this screen inside the app).
 */
export function onPageLeft(report: () => void): (left?: boolean) => void {
   let told = false;
   let last = -Infinity;
   const away = () => {
      if (told) return;
      told = true;
      const now = Date.now();
      if (now - last < APART_MS) return;
      last = now;
      report();
   };
   const back = () => void (told = false);
   const seen = () => (document.visibilityState === 'hidden' ? away() : back());
   document.addEventListener('visibilitychange', seen);
   window.addEventListener('pagehide', away);
   window.addEventListener('pageshow', back);
   return (left = false) => {
      if (left) away();
      document.removeEventListener('visibilitychange', seen);
      window.removeEventListener('pagehide', away);
      window.removeEventListener('pageshow', back);
   };
}
