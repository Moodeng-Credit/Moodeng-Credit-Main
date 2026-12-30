// Copies what they answered in the app into their Messenger chat, for them and for the team, who cannot see the app (George,
// 2026-12-28). Words: answerCopy.ts. Whose turn it is and which answers: public.app_answers_due (20261228160000).
//
//   person-update { "app_answers": true }   the timer, every 5 minutes, when somebody is due. `dry: true` sends and saves
//                                           nothing; with `ids` (users) it shows the words for their last 14 days, or why not.
//
// It asks nothing and decides nothing. Quiet while a person of the team is in the chat (2 hours), like every message of ours.
// Switch: telegram_bot_settings.app_answers_since = the time to start from. No row = off.
import { type CopyItem, copyText, isLeftOut } from './answerCopy.ts';
import { hideLongNumbers } from './chatAnswers.ts';
import { langOf, teamStepIn } from './messengerIncomeDocReply.ts';
import { TEAM_QUIET_MS } from './preScreenLoop.ts';
import { sendMessengerMessage } from './sendpulse.ts';
import { firstNameFor } from './signupNoPapers.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
type Due = {
   user_id: string;
   contact_id: string | null;
   name: string | null;
   locale: string | null;
   market: string | null;
   open_count: number;
   open_doc: string | null;
   items: CopyItem[];
   skip: string | null;
};
export type CopyResult = { user_id: string; sent: boolean; answers?: number; why?: string; text?: string };
export const deps = { send: sendMessengerMessage, teamStepIn };
export type Deps = typeof deps;
/** One run stays short: the next one is five minutes away. */
const MAX_PEOPLE = 12;

const copyOne = async (svc: Svc, d: Due, now: number, dry: boolean, out: Deps): Promise<CopyResult> => {
   const no = (why: string): CopyResult => ({ user_id: d.user_id, sent: false, why });
   const c = copyText({
      lang: langOf(d.locale, d.market),
      first: firstNameFor(d.name),
      items: d.items,
      open: d.open_count,
      hide: hideLongNumbers
   });
   if (dry) return { ...no(d.skip ?? 'would_send'), answers: c?.refs.length ?? 0, ...(c ? { text: c.text } : {}) };
   if (!d.contact_id) return no('no_messenger');
   if (await out.teamStepIn(svc, d.contact_id, new Date(now - TEAM_QUIET_MS).toISOString())) return no('team');
   // What is never copied is written down as well, so it is not looked at again every five minutes.
   const refs = [...(c?.refs ?? []), ...d.items.filter(isLeftOut).map((i) => i.ref)];
   if (!refs.length) return no('nothing_to_say');
   // Ours first, then sent: two runs never send the same answer, and one that failed is not sent twice.
   const { data: mine, error } = await svc.rpc('app_answers_claim', { p_user: d.user_id, p_contact: d.contact_id, p_refs: refs });
   if (error || mine !== true) return no(error ? 'not_saved' : 'taken');
   const sent = c ? await out.send(d.contact_id, { text: c.text, label: 'app_answers' }).catch(() => ({ ok: false as const, reason: 'error' })) : null;
   const result = !sent ? 'left out' : sent.ok ? 'sent' : (sent.reason ?? 'send_failed');
   const { error: late } = await svc.from('app_answer_copies').update({ result }).in('ref', refs);
   if (late) console.error('[app answers] result not saved', late.message);
   if (!c || !sent?.ok) return no(result);
   // It named what is still open: the reminder about the same questions (questionsNudge.ts) waits its three hours.
   if (d.open_count > 0 && d.open_doc)
      await svc
         .from('income_documents')
         .update({ questions_tried_at: new Date(now).toISOString() })
         .eq('id', d.open_doc);
   return { user_id: d.user_id, sent: true, answers: c.refs.length };
};

/** Never throws. */
export const runAnswerCopies = async (
   svc: Svc,
   o: { dry?: boolean; ids?: unknown } = {},
   now = Date.now(),
   out: Deps = deps
): Promise<Record<string, unknown>> => {
   try {
      const dry = o.dry === true;
      const ids = dry && Array.isArray(o.ids) ? o.ids.filter((i): i is string => typeof i === 'string').slice(0, 20) : null;
      const { data, error } = await svc.rpc('app_answers_due', { p_users: ids });
      if (error) throw new Error(error.message);
      const results: CopyResult[] = [];
      for (const d of ((data ?? []) as Due[]).slice(0, ids ? 20 : MAX_PEOPLE)) {
         try {
            results.push(await copyOne(svc, d, now, dry, out));
         } catch (err) {
            console.error('[app answers] one failed', d.user_id.slice(0, 8), err instanceof Error ? err.message : err);
            results.push({ user_id: d.user_id, sent: false, why: 'error' });
         }
      }
      return { ok: true, ...(dry ? { dry } : {}), sent: results.filter((r) => r.sent).length, results };
   } catch (err) {
      console.error('[app answers] run failed', err instanceof Error ? err.message : err);
      return { ok: false, error: err instanceof Error ? err.message : 'failed' };
   }
};
