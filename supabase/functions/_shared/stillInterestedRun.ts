// Asks "are you still interested?" on Messenger and takes the answer. Words and timing: stillInterested.ts. Who may be
// asked: public.still_interested_rows (migration 20261228140000).
//
//   runStillInterested      person-update { "still_interested": true }, every 10 minutes in the daytime there. `dry: true`
//                           sends and saves nothing; with `ids` (users) it shows the words for those people, or why not.
//   askOne                  one person, for the 2nd sign-up reminder, so nobody gets both.
//   answerStillInterested   what we say back, and the post to the team after a no.
// The other two come from loan-access and sendpulse-events, by stillInterestedCall.ts: those functions stay small.
//
// Quiet while a person of the team is in the chat (2 hours; a message by hand: 20 hours, in the database), and for accounts
// that are settled. Somebody who still owes a paper is never told "nothing to do now". Nothing here changes an application:
// a no goes to the team, who decide.
//
// Switch: telegram_bot_settings.still_interested = 'on'. Anything else = off: nobody is asked, a tap on an old button is
// still answered.
import { adminUserUrl } from './adminCards.ts';
import { postDiscord } from './discord.ts';
import { SITE_URL } from './loanAccess.ts';
import { teamStepIn } from './messengerIncomeDocReply.ts';
import { noPapersToday } from './noPapersToday.ts';
import { CONTINUE_PATH } from './personUpdate.ts';
import { lookAt, owedPapers, updateWords } from './personUpdateSend.ts';
import { TEAM_QUIET_MS } from './preScreenLoop.ts';
import { sayOnce, unsay } from './sayOnce.ts';
import { sendMessengerMessage } from './sendpulse.ts';
import { isSettled } from './settledAccount.ts';
import { firstNameFor } from './signupNoPapers.ts';
import { type Answer, asksAt, askText, buttonsFor, noText, ONCE_MIN, teamText, timeToAsk, yesText } from './stillInterested.ts';
import { stillInterestedOn } from './stillInterestedCall.ts';
import { sendTelegramMessage } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
const HOUR = 3600_000;
const SAY = 'still_interested';
const TOLD_MS = 12 * HOUR;
/** Something of ours went out just now: not on top of it. */
const OUT_QUIET_MS = HOUR;
/** Trying again ten minutes later does not help. */
const REFUSED = new Set(['send_failed', 'unsubscribed']);
type Row = {
   user_id: string;
   contact_id: string;
   last_wrote: string;
   last_out: string | null;
   asked: number;
   last_step: string | null;
   told_at: string | null;
   skip: string | null;
};
export type AskResult = { user_id: string; asked: boolean; why?: string; step?: string; text?: string };

export const deps = {
   send: sendMessengerMessage,
   teamStepIn,
   telegram: sendTelegramMessage,
   discord: postDiscord
};
export type Deps = typeof deps;

const rowsFor = async (svc: Svc, ids: string[] | null): Promise<Row[]> => {
   const { data, error } = await svc.rpc('still_interested_rows', { p_users: ids });
   if (error) throw new Error(error.message);
   return (data ?? []) as Row[];
};

const askRow = async (svc: Svc, row: Row, now: number, dry: boolean, out: Deps): Promise<AskResult> => {
   const no = (why: string, more: Partial<AskResult> = {}): AskResult => ({ user_id: row.user_id, asked: false, why, ...more });
   if (row.skip && !dry) return no(row.skip);
   const l = await lookAt(svc, row.user_id);
   const words = l ? updateWords(l, now) : null;
   if (!l || !words) return no('nothing_to_say');
   if (!asksAt(words.step)) return no('step', { step: words.step });

   // Only the question, when they know where they stand (told by us less than half a day ago, or asked before about the same
   // step), or when "nothing to do now" would be wrong because a paper is still missing.
   const short =
      owedPapers(l, words.step).length > 0 || row.last_step === words.step || (!!row.told_at && now - Date.parse(row.told_at) < TOLD_MS);
   const next = words.button
      ? { title: words.button.title, url: `${SITE_URL}${words.button.path}`, hint: words.button.path === CONTINUE_PATH }
      : null;
   const text = askText({ lang: words.lang, first: firstNameFor(l.person.name), status: words.text, next, short });
   if (dry) return no(row.skip ?? (timeToAsk(Date.parse(row.last_wrote), now) ? 'would_ask' : 'not_the_time'), { step: words.step, text });

   if (await isSettled(svc, row.user_id)) return no('settled');
   if (await out.teamStepIn(svc, row.contact_id, new Date(now - TEAM_QUIET_MS).toISOString())) return no('team');
   if (!(await sayOnce(svc, row.contact_id, SAY, ONCE_MIN))) return no('asked_lately');
   // Written down first: their tap can come back within a second.
   const { data: saved, error } = await svc
      .from('still_interested')
      .insert({
         user_id: row.user_id,
         contact_id: row.contact_id,
         step: words.step,
         chat_closes_at: new Date(Date.parse(row.last_wrote) + 24 * HOUR).toISOString()
      })
      .select('id')
      .maybeSingle();
   if (error || !saved) {
      console.error('[still interested] not saved, not sent', error?.message);
      await unsay(svc, row.contact_id, SAY);
      return no('not_saved');
   }
   const sent = await out.send(row.contact_id, { text, quickReplies: buttonsFor(words.lang), label: 'still_interested' });
   if (!sent.ok) {
      await svc
         .from('still_interested')
         .delete()
         .eq('id', (saved as { id: string }).id);
      // Facebook refused it (they blocked the Page or closed their account), and both ways of sending were tried: "said"
      // stays, so the next runs leave them alone for ONCE_MIN. Anything else was on our side: the next run tries again.
      if (!REFUSED.has(sent.reason)) await unsay(svc, row.contact_id, SAY);
      return no(sent.reason);
   }
   return { user_id: row.user_id, asked: true, step: words.step };
};

/** One person, now. Never throws. */
export const askOne = async (svc: Svc, userId: string, now = Date.now(), out: Deps = deps): Promise<AskResult> => {
   const no = (why: string): AskResult => ({ user_id: userId, asked: false, why });
   try {
      if (!(await stillInterestedOn(svc))) return no('off');
      const [row] = await rowsFor(svc, [userId]);
      const r = row ? await askRow(svc, row, now, false, out) : no('no_chat');
      if (!r.asked) console.log(`[still interested] ${userId.slice(0, 8)} not asked: ${r.why}`);
      return r;
   } catch (err) {
      console.error('[still interested] ask failed', err instanceof Error ? err.message : err);
      return no('error');
   }
};

export const runStillInterested = async (
   svc: Svc,
   o: { dry?: boolean; ids?: unknown } = {},
   now = Date.now(),
   out: Deps = deps
): Promise<Record<string, unknown>> => {
   try {
      const dry = o.dry === true;
      const ids = dry && Array.isArray(o.ids) ? o.ids.filter((i): i is string => typeof i === 'string').slice(0, 20) : null;
      if (!dry && !(await stillInterestedOn(svc))) return { ok: true, skipped: 'off' };
      const rows = await rowsFor(svc, ids);
      const due = ids
         ? rows
         : rows.filter((r) => timeToAsk(Date.parse(r.last_wrote), now) && !(r.last_out && now - Date.parse(r.last_out) < OUT_QUIET_MS));
      const noPapers = await noPapersToday(
         svc,
         due.map((r) => r.user_id),
         now
      );
      const results: AskResult[] = [];
      const chats = new Set<string>();
      for (const row of due) {
         // Two unfinished accounts on one chat: the newest only.
         if (chats.has(row.contact_id)) continue;
         chats.add(row.contact_id);
         if (noPapers.has(row.user_id) && !ids) continue;
         try {
            results.push(await askRow(svc, row, now, dry, out));
         } catch (err) {
            console.error('[still interested] one failed', row.user_id.slice(0, 8), err instanceof Error ? err.message : err);
            results.push({ user_id: row.user_id, asked: false, why: 'error' });
         }
      }
      return { ok: true, ...(dry ? { dry } : {}), open: rows.length, asked: results.filter((r) => r.asked).length, results };
   } catch (err) {
      console.error('[still interested] run failed', err instanceof Error ? err.message : err);
      return { ok: false, error: err instanceof Error ? err.message : 'failed' };
   }
};

type Asked = { id: string; user_id: string; contact_id: string; step: string; asked_at: string };

const tellTeam = async (svc: Svc, asked: Asked, out: Deps): Promise<void> => {
   const [{ data: user }, { data: chat }] = await Promise.all([
      svc.from('users').select('username, display_name').eq('id', asked.user_id).maybeSingle(),
      svc.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle()
   ]);
   const u = user as { username: string | null; display_name: string | null } | null;
   const name = `${u?.display_name || u?.username || 'Somebody'}${u?.username ? ` (@${u.username})` : ''}`;
   const url = adminUserUrl(asked.user_id, u?.username ?? null);
   const text = teamText(name, asked.step);
   const to = (chat as { value?: string } | null)?.value;
   if (to)
      await out
         .telegram(to, text, { inlineKeyboard: [[{ text: '👤 Open in admin', url }]] })
         .catch((err: unknown) => console.error('[still interested] team post failed', err instanceof Error ? err.message : err));
   await out.discord({ content: `${text}\n<${url}>` }, { prefer: ['DISCORD_KYC_WEBHOOK_URL'] }).catch(() => undefined);
};

/** Their answer is saved (stillInterestedCall.ts): the team hears a first no, and they get a word back. Never throws. */
export const answerStillInterested = async (
   svc: Svc,
   askedId: string,
   answer: Answer,
   firstNo: boolean,
   now = Date.now(),
   out: Deps = deps
): Promise<{ ok: boolean }> => {
   try {
      const { data } = await svc.from('still_interested').select('id, user_id, contact_id, step, asked_at').eq('id', askedId).maybeSingle();
      const asked = data as Asked | null;
      if (!asked) return { ok: false };
      const contactId = asked.contact_id;
      if (firstNo && (await sayOnce(svc, contactId, `${SAY}_team`, 10))) await tellTeam(svc, asked, out);

      // A person of the team is talking with them: saved, and no words from us in between.
      const since = new Date(Math.max(Date.parse(asked.asked_at), now - TEAM_QUIET_MS)).toISOString();
      if (await out.teamStepIn(svc, contactId, since)) return { ok: true };
      if (!(await sayOnce(svc, contactId, `${SAY}_${answer}`, 10))) return { ok: true };
      const l = await lookAt(svc, asked.user_id).catch(() => null);
      const words = l ? updateWords(l, now) : null;
      const lang = words?.lang ?? (l?.person.locale === 'fil' ? 'fil' : 'en');
      if (answer === 'no') {
         await out.send(contactId, { text: noText(lang), answers: true });
         return { ok: true };
      }
      // "Nothing to do now" is not true while they still owe a paper.
      const next = l && words && !owedPapers(l, words.step).length ? words : null;
      await out.send(contactId, {
         text: yesText(lang, next?.short ?? null),
         answers: true,
         ...(next?.button
            ? { card: { title: next.title, button: { title: next.button.title, url: `${SITE_URL}${next.button.path}` } } }
            : {})
      });
      return { ok: true };
   } catch (err) {
      console.error('[still interested] answer failed', err instanceof Error ? err.message : err);
      return { ok: false };
   }
};
