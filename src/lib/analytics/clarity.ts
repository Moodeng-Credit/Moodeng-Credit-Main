// Microsoft Clarity — free, unlimited session replay + heatmaps with automatic
// frustration detection (rage clicks, dead clicks, quick-backs, excessive
// scroll). Runs alongside PostHog: PostHog owns funnels/events, Clarity owns the
// "where are users struggling" view. Loaded lazily and only in production, gated
// on a real project id so a missing/placeholder env var is a silent no-op.

declare global {
   interface Window {
      /** `v` is set by the recorder once it has loaded; until then this is our own waiting list. */
      clarity?: ((...args: unknown[]) => void) & { q?: unknown[]; v?: string };
   }
}

const projectId = import.meta.env.VITE_PUBLIC_CLARITY_ID as string | undefined;

// A Clarity project id is a short alphanumeric slug. Guard against the raw
// dotenvx `encrypted:…` ciphertext leaking through as a truthy-but-invalid id
// (same failure mode we guard PostHog against).
const hasValidProjectId = Boolean(projectId) && !projectId!.startsWith('encrypted:') && /^[a-z0-9]+$/i.test(projectId!);

export const isClarityEnabled = import.meta.env.PROD && hasValidProjectId;

/** The validated Clarity project id, or null if unset/placeholder. */
export const clarityProjectId: string | null = hasValidProjectId ? projectId! : null;

/**
 * Deep links into the Clarity dashboard for this project (recordings, heatmaps,
 * the frustration overview), or null when no project id is configured. Used by
 * the admin UX-health tab to route straight to the friction data.
 */
export function clarityDashboardUrls(): { dashboard: string; recordings: string; heatmaps: string } | null {
   if (!clarityProjectId) return null;
   const base = `https://clarity.microsoft.com/projects/view/${clarityProjectId}`;
   return {
      dashboard: `${base}/dashboard`,
      recordings: `${base}/impressions`,
      heatmaps: `${base}/heatmaps`
   };
}

let started = false;

/** Call once at start-up: events and tags wait in a list until the recorder is there. Loads nothing. */
export function initClarity(): void {
   if (!isClarityEnabled || typeof window === 'undefined') return;
   window.clarity =
      window.clarity ||
      function (...args: unknown[]) {
         (window.clarity!.q = window.clarity!.q || []).push(args);
      };
}

/** Loads the recorder, exactly once. Only trackers.ts calls this: never on a page whose address is a key. */
export function startClarity(): void {
   if (!isClarityEnabled || started || typeof window === 'undefined') return;
   started = true;
   const script = document.createElement('script');
   script.async = true;
   script.src = `https://www.clarity.ms/tag/${projectId}`;
   const first = document.getElementsByTagName('script')[0];
   first?.parentNode?.insertBefore(script, first);
}

/** The address is about to become a key: no recording until the next full page load. */
export function stopClarity(): void {
   if (!started || !window.clarity) return;
   if (window.clarity.v) {
      window.clarity('stop');
      return;
   }
   // Still loading, or in the 250 ms after a page change, when it has stopped itself and starts again on its own (seen on
   // 0.8.60). A "stop" on the waiting list comes after it has noted the address. So it finds nothing to start with, and the
   // browser's "do not track me" sign (Global Privacy Control), which it reads each time it is about to start.
   try {
      Object.defineProperty(navigator, 'globalPrivacyControl', { value: true, configurable: true });
   } catch {
      // A browser that does not let us: the rest still helps while it loads.
   }
   const nothing = () => undefined;
   Object.defineProperty(window, 'clarity', { get: () => nothing, set: nothing, configurable: true });
}

/**
 * Tie the current Clarity session to a user so recordings are searchable by the
 * same id we use in PostHog. Pass no id to clear on logout.
 */
export function identifyClarity(userId?: string): void {
   if (!isClarityEnabled || typeof window === 'undefined' || !window.clarity) {
      return;
   }
   if (userId) {
      window.clarity('identify', userId);
   }
}

// Clarity limits custom tag keys/values; keep well under it so nothing is dropped.
const MAX_CLARITY_TEXT = 255;

const clarityReady = () => isClarityEnabled && typeof window !== 'undefined' && typeof window.clarity === 'function';

/**
 * Marks an onboarding step on this session's recording ("signed_up", "wallet_connected"…), so
 * recordings and heatmaps can be filtered to people who reached (or never reached) a step.
 * No-op when Clarity is off; never throws.
 */
export function clarityEvent(name: string): void {
   if (!clarityReady()) return;
   try {
      window.clarity!('event', name.slice(0, MAX_CLARITY_TEXT));
   } catch {
      // Analytics never blocks the flow.
   }
}

/** Tags this session (e.g. signup_method = "Facebook"), filterable in Clarity. No-op when Clarity is off. */
export function clarityTag(key: string, value: string | null | undefined): void {
   if (!clarityReady() || !value) return;
   try {
      window.clarity!('set', key.slice(0, MAX_CLARITY_TEXT), value.slice(0, MAX_CLARITY_TEXT));
   } catch {
      // Analytics never blocks the flow.
   }
}

type AuthUserLike = {
   email?: string | null;
   is_anonymous?: boolean;
   app_metadata?: { provider?: string } | null;
   user_metadata?: Record<string, unknown> | null;
};

/**
 * How the account was created, with the same labels as app_private.signup_method (the team alerts
 * and Admin → Sign-up sources), so a Clarity filter matches what the alert said.
 */
export function signupMethodLabel(user: AuthUserLike): string {
   const provider = user.app_metadata?.provider;
   const email = user.email ?? '';
   if (user.is_anonymous || (user.user_metadata && 'guest_email' in user.user_metadata)) return 'Email (no code)';
   if (provider === 'google') return 'Google';
   if (provider === 'facebook') return 'Facebook';
   if (provider === 'phone' || email.startsWith('phone_')) return 'Phone code';
   if (email.startsWith('telegram_')) return 'Telegram';
   if (email.startsWith('line_')) return 'LINE';
   if (String(user.user_metadata?.passwordless) === 'true') return 'Email code';
   if (provider === 'email') return 'Email + password';
   return provider ?? 'Unknown';
}
