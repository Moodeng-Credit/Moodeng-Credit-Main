// The light half of "are you still interested?", for the functions that do not carry the whole application code
// (sendpulse-events, loan-access). Their words and next step need that code: person-update has it, so it does the talking
// (stillInterestedRun.ts). Here: who answered what, saved at once, and the call to person-update.
//
//   handleStillInterested   sendpulse-events: their tap, or a short yes / no typed by hand.
//   askStillInterested      loan-access: the 2nd sign-up reminder asks it in place of the reminder (prescreenStartNudge.ts).
import { ANSWER_MS, type Answer, tapAnswer, typedAnswer } from './stillInterested.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
const HOUR = 3600_000;
/** Asked, and then this much later another message of ours: a typed "yes" may be for that one. */
const LAST_WORD_MS = 2 * 60_000;
const TIMEOUT_MS = 25_000;

export type Post = (body: Record<string, unknown>) => Promise<Record<string, unknown> | null>;

/** person-update, as our own server. Null = it did not answer. Never throws. */
const post: Post = async (body) => {
   const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
   try {
      const res = await fetch(`${Deno.env.get('SUPABASE_URL') ?? ''}/functions/v1/person-update`, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, apikey: key },
         body: JSON.stringify({ still_interested: true, ...body }),
         signal: AbortSignal.timeout(TIMEOUT_MS)
      });
      if (res.ok) return (await res.json()) as Record<string, unknown>;
      console.error(`[still interested] person-update answered ${res.status}`);
   } catch (err) {
      console.error('[still interested] person-update did not answer', err instanceof Error ? err.message : err);
   }
   return null;
};

/** Switch telegram_bot_settings.still_interested = 'on'. Anything else = nobody is asked. */
export const stillInterestedOn = async (svc: Svc): Promise<boolean> => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'still_interested').maybeSingle();
   return (
      String((data as { value?: string } | null)?.value ?? '')
         .trim()
         .toLowerCase() === 'on'
   );
};

/** One person, now. False = they were not asked (switch off, the chat is closed, asked before, ...). Never throws. */
export const askStillInterested = async (svc: Svc, userId: string, now = Date.now(), call: Post = post): Promise<boolean> => {
   try {
      if (!(await stillInterestedOn(svc))) return false;
      const r = await call({ ask: userId });
      if (r) return r.asked === true;
      // No answer: it may have gone out all the same. Nobody gets the question and the reminder.
      const { data } = await svc
         .from('still_interested')
         .select('id')
         .eq('user_id', userId)
         .gte('asked_at', new Date(now - 60_000).toISOString())
         .limit(1);
      return Boolean((data as unknown[] | null)?.length);
   } catch (err) {
      console.error('[still interested] ask failed', err instanceof Error ? err.message : err);
      return false;
   }
};

type Asked = { id: string; user_id: string; asked_at: string; answer: Answer | null };

/**
 * Their answer. 'tap' = one of our two buttons, before anything else reads the message. 'typed' = a short yes or no by hand,
 * after everything else, and only while our question is the last thing in the chat. True = answered here. Never throws.
 */
export const handleStillInterested = async (
   svc: Svc,
   contactId: string,
   text: string,
   how: 'tap' | 'typed',
   now = Date.now(),
   call: Post = post
): Promise<boolean> => {
   const answer = how === 'tap' ? tapAnswer(text) : typedAnswer(text);
   if (!answer) return false;
   try {
      const { data } = await svc
         .from('still_interested')
         .select('id, user_id, asked_at, answer')
         .eq('contact_id', contactId)
         .gte('asked_at', new Date(now - ANSWER_MS).toISOString())
         .order('asked_at', { ascending: false })
         .limit(1)
         .maybeSingle();
      const asked = data as Asked | null;
      if (!asked) return false;
      if (how === 'typed') {
         if (asked.answer || now - Date.parse(asked.asked_at) > 24 * HOUR) return false;
         const { data: c } = await svc.from('messenger_contacts').select('last_out_at').eq('contact_id', contactId).maybeSingle();
         const last = Date.parse((c as { last_out_at: string | null } | null)?.last_out_at ?? '');
         // Not known, or something went out after the question: a person reads it.
         if (Number.isNaN(last) || last > Date.parse(asked.asked_at) + LAST_WORD_MS) return false;
      }
      const said = { answered: asked.id, answer, first_no: answer === 'no' && asked.answer !== 'no' };
      const { error } = await svc
         .from('still_interested')
         .update({ answer, answered_at: new Date(now).toISOString() })
         .eq('id', asked.id);
      if (error) console.error('[still interested] answer not saved', error.message);
      console.log(`[still interested] ${asked.user_id.slice(0, 8)} ${how}: ${answer}`);
      // Once more when it did not answer: a no must reach the team, and it says every thing once.
      if (!(await call(said))) await call(said);
      return true;
   } catch (err) {
      console.error('[still interested] answer failed', err instanceof Error ? err.message : err);
      return how === 'tap';
   }
};
