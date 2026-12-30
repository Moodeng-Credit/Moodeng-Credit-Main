/**
 * index.html (script "ask-early") asks our database the first questions of /repay, /dashboard and the admin while the app
 * file is still downloading. The app then asks exactly what it always did, through this fetch, and gets the answer that is
 * already here or on its way.
 *
 * An early answer is only for the very same question by the same signed-in session, as many times as the app asks it
 * while starting, in the first seconds, and never after the app sent anything that can change it. In every other case,
 * and when the early question failed, the app asks the server as before.
 */
type EarlyAsk = { answer: Promise<Response | null>; uses: number };

declare global {
   interface Window {
      __moodengEarly?: { token: string; at: number; asks: Record<string, EarlyAsk>; firstAskAt?: number };
   }
}

/** From the page opening: a slow phone needs up to ~9 s to download the app. */
export const EARLY_FROM_OPEN_MS = 20_000;
/** From the app's own first question: starting takes 1–2 s. */
export const EARLY_FROM_FIRST_ASK_MS = 5_000;
/** An early question still unanswered this long after the app needs it: ask again instead of waiting on. */
export const EARLY_WAIT_MS = 4_000;

/**
 * Sent while the app starts, and none of them changes a loan or what the early answers say. Any other call that is not a
 * plain read drops the early answers. my_agency is left out on purpose: it can move a loan's due date.
 */
const CHANGES_NOTHING_EARLY =
   /\/rest\/v1\/rpc\/(get_\w+|my_(?!agency$)\w+|account_merge_offer|reminder_answer_state|record_milestone_completion|record_signup_\w+|register_push_subscription|set_my_timezone|sync_user_rewards|card_switches|evidence_switches|home_checkin_card|repay_source_card_state|money_goes_asks|rates_announcement|auto_repay_active_loans)$|\/functions\/v1\/(record-session-ip|check-geo|openfort-shield-session)$/;

/** The kept list of Stuck people. Only the team's buttons change it, and it is used before the first one is on screen. */
const ONLY_BUTTONS_CHANGE_IT = /\/rest\/v1\/rpc\/admin_stuck_saved$/;

const inTime = <T>(promise: Promise<T>): Promise<T | null> =>
   Promise.race([promise, new Promise<null>((resolve) => setTimeout(() => resolve(null), EARLY_WAIT_MS))]);

export const fetchWithEarlyAnswers: typeof fetch = async (input, init) => {
   const early = typeof window === 'undefined' ? undefined : window.__moodengEarly;
   // The Supabase client always passes an address; a ready-made Request is not one of the early questions.
   if (!early || (typeof input !== 'string' && !(input instanceof URL))) return fetch(input, init);

   const now = Date.now();
   early.firstAskAt ??= now;
   if (now - early.at > EARLY_FROM_OPEN_MS || now - early.firstAskAt > EARLY_FROM_FIRST_ASK_MS) {
      delete window.__moodengEarly;
      return fetch(input, init);
   }

   const url = String(input);
   const method = (init?.method ?? 'GET').toUpperCase();
   const ask = early.asks[`${method} ${url}`];
   if (ask) {
      if (ask.uses > 0 && new Headers(init?.headers).get('Authorization') === `Bearer ${early.token}`) {
         ask.uses -= 1;
         const answer = await inTime(ask.answer);
         if (answer?.ok) return answer.clone();
      }
   } else if (method !== 'GET' && method !== 'HEAD' && !CHANGES_NOTHING_EARLY.test(url.split('?')[0])) {
      early.asks = Object.fromEntries(Object.entries(early.asks).filter(([question]) => ONLY_BUTTONS_CHANGE_IT.test(question)));
      if (!Object.keys(early.asks).length) delete window.__moodengEarly;
   }
   return fetch(input, init);
};

const OFF_KEY = 'moodeng.askEarlyOff';

/** The team's off switch (telegram_bot_settings ask_early_off, in public.card_switches()): kept on the phone for index.html to read. */
export function rememberAskEarlyOff(raw: unknown): void {
   const off = (raw as { ask_early_off?: unknown } | null)?.ask_early_off === true;
   if (off) delete window.__moodengEarly;
   try {
      if (off) window.localStorage.setItem(OFF_KEY, '1');
      else window.localStorage.removeItem(OFF_KEY);
   } catch {
      // Storage blocked: index.html can't read it either, and then asks nothing early.
   }
}
