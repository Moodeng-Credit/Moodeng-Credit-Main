// Papers go through the website, never the chat (George, 2026-12-16: "i want it to stop being sent to messenger…
// it must be via the website"). Every bot message that asks for a paper carries the borrower's own link to
// moodeng.app/send/<token> (migration 20261216190000_send_links): no sign-in, works in any browser, only adds files.
// No link (switch website_uploads off, a lender, someone we turned down, the lookup failed) → callers keep their old "send it here" words, so
// nobody is ever asked for a paper without a place to put it.
// What they still send in the chat is read as before (messengerPhotoIntake.ts): nothing anyone sends is lost.

// deno-lint-ignore no-explicit-any
type Svc = any;
type Lang = 'en' | 'fil' | 'id';

const SITE = 'https://moodeng.app';
const TOKEN_RE = /^[0-9a-f]{24}$/;

/** The borrower's link, or null. Never throws. */
export async function sendLinkFor(svc: Svc, userId: string | null | undefined): Promise<string | null> {
   if (!userId) return null;
   try {
      const { data, error } = await svc.rpc('send_link_for_user', { p_user: userId });
      if (error) console.error('send link: lookup failed', error.message);
      return !error && typeof data === 'string' && TOKEN_RE.test(data) ? `${SITE}/send/${data}` : null;
   } catch (err) {
      console.error('send link: lookup failed', err instanceof Error ? err.message : err);
      return null;
   }
}

/** The line under "Got it ✅" for a paper sent in the chat: where the next one goes. Pure. */
export const nextTimeLine = (lang: Lang, url: string) =>
   ({
      en: `Next time, add your papers here, not in this chat 👉 ${url}`,
      // FIL: native check
      fil: `Sa susunod, dito mo i-add ang papers mo, hindi sa chat 👉 ${url}`,
      // ID: native check
      id: `Lain kali, tambahkan dokumenmu di sini, bukan di chat 👉 ${url}`
   })[lang];
