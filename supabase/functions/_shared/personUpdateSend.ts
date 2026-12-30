// Looks up, shows and sends the update of personUpdate.ts: person-update, and close-people (closeWork.ts). quietCheckRun.ts
// and stillInterestedRun.ts read the same card and words and never send from here. A person's own press goes out as their reply (`humanAgent`); a timer's never.
// Order: read their card → words → (the team looks at it and presses Send) → written down → sent → which way took it.
import { SITE_URL } from './loanAccess.ts';
import { type PathFacts, personPath } from './personPath.ts';
import { CONTINUE_PATH, type UpdateCard, type UpdateText, updateText, updateWays, waitsWithoutPapers } from './personUpdate.ts';
import { isPlaceholderEmail } from './placeholderEmail.ts';
import { emailHtml, senders as proofSenders } from './proofGuard.ts';
import { firstNameFor } from './signupNoPapers.ts';
import { weekdayProblem } from './weekdayCheck.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export const senders = { messenger: proofSenders.messenger, push: proofSenders.push, email: proofSenders.email };
export type UpdateSenders = typeof senders;

export const MAX_TEXT = 1500;

export type Look = {
   card: UpdateCard | null;
   path: PathFacts | null;
   reach: Record<string, unknown> | null;
   person: { name?: string | null; locale?: string | null; psid?: string | null; email?: string | null };
};
/** id = null: Claude, after the team said yes to its words. */
export type By = { id: string | null; name: string | null };

export const lookAt = async (svc: Svc, userId: string): Promise<Look | null> => {
   const { data, error } = await svc.rpc('person_update_look', { p_user: userId });
   if (error) throw new Error(error.message);
   return (data ?? null) as Look | null;
};

export const updateWords = (l: Look, now: number): UpdateText | null => {
   const done = l.path ? personPath(l.path, now).dots.filter((d) => d.state === 'done').map((d) => d.key) : [];
   return updateText(l.card, done, firstNameFor(l.person.name), l.person.locale);
};

/** The papers they still owe while the message would say "nothing to do now". Names only, for the team. */
export const owedPapers = (l: Look, step: string): string[] =>
   waitsWithoutPapers(step) && !l.path?.papers_pass ? (l.path?.papers ?? []).filter((p) => p.tone === 'theirs').map((p) => p.name ?? 'a paper') : [];

export const emailOf = (l: Look): string | null => {
   const email = l.person.email?.trim() ?? '';
   return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !isPlaceholderEmail(email) ? email : null;
};

/** Facebook lets a timer write for 24 hours after they wrote; we stop a little sooner. */
export const OPEN_MS = 23 * 3600_000;
/** The ways a message may take when nobody wrote it for this one person: a timer, or "Write to everyone". */
export const timerWays = (l: Look, now: number) => {
   const ways = updateWays(l.reach, l.path?.wrote_at, now);
   const wrote = Date.parse(l.path?.wrote_at ?? '');
   const open = ways.messenger && now - wrote < OPEN_MS;
   return { messenger: open, push: ways.push, email: !open && l.reach?.email === true };
};

/** What the button shows before anything goes out. Sends and saves nothing. */
export const draftUpdate = async (svc: Svc, userId: string, now = Date.now()) => {
   const l = await lookAt(svc, userId);
   if (!l) return { ok: false, reason: 'no_person' };
   const words = updateWords(l, now);
   const ways = updateWays(l.reach, l.path?.wrote_at, now);
   const last = l.path?.update ?? null;
   if (!words) return { ok: false, reason: 'nothing_to_say', last };
   const papers = owedPapers(l, words.step);
   if (papers.length) return { ok: false, reason: 'papers_first', papers, last };
   return {
      ok: true,
      step: words.step,
      lang: words.lang,
      text: words.text,
      button: words.button?.title ?? null,
      ways: [ways.messenger ? 'Messenger' : null, ways.push ? 'push' : null, ways.email && emailOf(l) ? 'email' : null].filter(Boolean),
      // Connected, but they have not written for too long: said on the page.
      messenger_closed_hours: l.reach?.messenger === true && !ways.messenger ? ways.hours : null,
      last
   };
};

type Say = Pick<UpdateText, 'lang' | 'title' | 'short' | 'button'> & { /** Our own words, not changed: a notification gets the short ones. */ whole: boolean };
/**
 * One message out, on every way of `plan`; the whole text by email when Messenger did not take it. `humanAgent` = a person
 * wrote or pressed it, so Messenger takes it up to 7 days after they last wrote; never true from a timer. Returns the ways that took it.
 */
export const deliver = async (
   svc: Svc,
   userId: string,
   l: Look,
   words: Say,
   text: string,
   how: { plan: { messenger: boolean; push: boolean }; humanAgent: boolean },
   out: UpdateSenders = senders
): Promise<string[]> => {
   const { plan, humanAgent } = how;
   const email = emailOf(l);
   const url = `${SITE_URL}${words.button?.path ?? CONTINUE_PATH}`;
   const ways: string[] = [];
   const attempt = async (name: string, run: () => Promise<boolean>) => {
      try {
         if (await run()) ways.push(name);
      } catch (err) {
         console.error(`person update: ${name} failed`, err instanceof Error ? err.message : err);
      }
   };
   if (plan.messenger && l.person.psid) {
      await attempt('Messenger', async () => {
         // A person wrote and pressed it, so it goes as their reply: up to 7 days after they last wrote.
         const r = await out.messenger(l.person.psid as string, {
            text,
            humanAgent,
            ...(humanAgent ? { byTeam: true } : { label: 'person_update' }),
            ...(words.button ? { card: { title: words.title, button: { title: words.button.title, url } } } : {})
         });
         return r.ok;
      });
   }
   if (plan.push) {
      // Room for the one thing only; words the team changed go in as they are.
      await attempt('push', async () => {
         const r = await out.push(svc, userId, () => ({ type: 'loan_access_decision', title: words.title, body: words.whole ? words.short : text.slice(0, 300), url, tag: 'person-update' }));
         return r.sent > 0;
      });
   }
   // The whole text by email when Messenger did not take it.
   if (!ways.includes('Messenger') && email && l.reach?.email === true) {
      await attempt('email', async () => {
         const button = words.button?.title ?? (words.lang === 'fil' ? 'Buksan ang Moodeng' : 'Open Moodeng');
         await out.email(email, words.title, `${text}\n\n${button}: ${url}\n\nThe Moodeng Credit team`, emailHtml(words.title, text, url, button));
         return true;
      });
   }
   return ways;
};

/** `text` = what the person of the team saw and may have changed. `step` = the step it was written for. `everyone` = one press for many people: a timer's ways. */
export const sendUpdate = async (svc: Svc, userId: string, input: { step: string; text: string; everyone?: boolean }, by: By, out: UpdateSenders = senders, now = Date.now()) => {
   const text = input.text.trim();
   if (text.length < 10 || text.length > MAX_TEXT) return { ok: false, reason: 'text_length' };
   const wrongDay = weekdayProblem(text);
   if (wrongDay) return { ok: false, reason: 'wrong_day', words: wrongDay };
   const l = await lookAt(svc, userId);
   if (!l) return { ok: false, reason: 'no_person' };
   const words = updateWords(l, now);
   if (!words) return { ok: false, reason: 'nothing_to_say' };
   // They moved on while the window was open: the text on the screen is about a step that is over.
   if (words.step !== input.step) return { ok: false, reason: 'moved_on' };
   const papers = owedPapers(l, words.step);
   if (papers.length) return { ok: false, reason: 'papers_first', papers };
   const plan = input.everyone ? timerWays(l, now) : updateWays(l.reach, l.path?.wrote_at, now);
   const email = emailOf(l);
   if (!plan.messenger && !plan.push && !(plan.email && email)) return { ok: false, reason: 'no_way' };

   // Written down first: two people pressing at once send one message.
   const { data: id, error } = await svc.rpc('person_update_claim', { p_user: userId, p_step: words.step, p_body: text, p_by: by.id, p_by_name: by.name });
   if (error) throw new Error(error.message);
   if (!id) return { ok: false, reason: 'already_told', last: l.path?.update ?? null };

   const ways = await deliver(svc, userId, l, { ...words, whole: text === words.text }, text, { plan, humanAgent: !input.everyone }, out);
   const { error: unsaved } = await svc.rpc('person_update_sent', { p_id: id, p_ways: ways });
   if (unsaved) console.error('person update: ways not saved', unsaved.message);
   return ways.length ? { ok: true, ways } : { ok: false, reason: 'not_delivered' };
};
