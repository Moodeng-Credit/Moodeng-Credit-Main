// "Who is stuck, and on what" (George 2026-12-25: "every time someone is stuck we dont really know they are stuck and
// stuck on what"). One post a day at 09:10 Bangkok (cron stuck-people-daily) → kyc-cross-check {"stuck_people": "post"}.
// {"dry": true} = return the text, send nothing. The people, their step and the sentence about each come from the
// database (public.admin_stuck_people, migration 20261225219000): nothing is decided or worded again here, so this post
// and Admin → Stuck people always say the same. Nobody is messaged, held, approved or turned down.
//
// The same people as the page (stuckList.ts): stopped in the last 7 days, the newest first, and the ones who look like
// a no named apart in one line. Who has not sent the interview and did not answer us for a day is only counted.
//
// Switch: telegram_bot_settings.stuck_post. The migration sets it 'off': it goes 'on' once Admin → Stuck people is live,
// because the post sends the team there. Chat: stuck_post_chat_id, else the
// pre-screening group. The daily run posts once per Bangkok day (stuck_post_last_day).
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { adminProfileUrl, withProfileButton } from './adminProfile.ts';
import { preScreeningChat } from './preScreeningChat.ts';
import { LIST_DAYS, looksLikeNo, onList, quietAtBottom, warningsOf } from './stuckList.ts';
import { short } from './teamCard.ts';
import { sendTelegramMessage, type TelegramInlineKeyboard } from './telegram.ts';

export const STUCK_URL = 'https://moodeng.app/admin/stuck';
const DAYS = 45;

/** One row of admin_stuck_people: the parts the post uses. */
export type StuckRow = {
   user_id: string;
   username: string | null;
   name: string | null;
   stage: string;
   since: string | null;
   whose: string;
   blocker?: string | null;
   team_line: string | null;
   /** What is missing from them, what waits for us, what nobody asked for yet; and what their chat says (20261227140000). */
   missing?: string | null;
   chat?: string | null;
   /** An open link, and none of the ways our reminders use: a person has to write to them. */
   write_by_hand?: boolean;
   /** Before the interview is sent: when we checked in with them since the last thing they did (20261227191000). */
   check_in_at?: string | null;
   detail?: Record<string, unknown> | null;
};

// The steps in the order a person moves, in the team's words. A step that is not here shows its own name.
const STAGES: Array<[string, string]> = [
   ['signup', 'First questions not finished'],
   ['contact', 'Messenger not connected'],
   ['interview_start', 'Interview never opened'],
   ['interview_open', 'Interview started, not sent'],
   ['asked', 'We asked, no answer yet'],
   ['book_call', 'Have to book a call'],
   ['call', 'Missed their call, or have to book again'],
   ['form', 'Approved, no open request'],
   ['papers', 'Papers missing']
];

/** Our own moves in a few words, for the people who did not fit: "7 yes or no, 1 on the board". */
const OURS: Record<string, string> = {
   decision: 'yes or no',
   call: 'call not marked or decided',
   team_check: 'held request',
   board: 'on the board',
   papers: 'papers to check',
   grading: 'not graded by the AI'
};
/** Where the step alone would say the wrong thing. */
const OURS_EXACTLY: Record<string, string> = {
   answer_not_read: 'answer nobody has looked at',
   paper_cannot_get: 'cannot get a paper',
   team_check_id_payout_in_progress: 'payout to check',
   paper_reading: 'paper our AI is reading'
};
const ourWords = (r: StuckRow) => OURS_EXACTLY[r.blocker ?? ''] ?? OURS[r.stage] ?? r.stage.replace(/_/g, ' ');

/** Part of a step worth its own number: "Have to book a call: 41 (28 did not confirm the last one)". */
const PART: Record<string, [string, string]> = {
   book_call: ['call_slot_released', 'did not confirm the last one'],
   form: ['request_expired', 'their request ran out']
};

// How much of the list fits in one short post; the rest is on the admin page.
const YOURS_MAX = 8;
const SYSTEM_MAX = 3;
const NEWEST = 3;
const LEFT_OUT_MAX = 5;
const BY_HAND = 4;
const LINE_MAX = 180;
const GAP_MAX = 260;
const THEIRS_MAX = 14;
const TEXT_MAX = 3600;

/** "@name" would file the whole post under that one account (telegram.ts), and an email could too. */
const noHandle = (text: string) => text.replace(/@/g, '');
const nameOf = (r: StuckRow) => short(noHandle(r.name?.trim() || r.username?.trim() || 'No name'), 32);
const time = (r: StuckRow) => {
   const at = r.since ? Date.parse(r.since) : NaN;
   return Number.isFinite(at) ? at : Infinity;
};
/** Newest first; no known day = last. */
const newestFirst = (rows: StuckRow[]) => {
   const at = (r: StuckRow) => (time(r) === Infinity ? -Infinity : time(r));
   return [...rows].sort((a, b) => (at(a) === at(b) ? 0 : at(b) - at(a)));
};

const dayWords = (at: number) => new Date(at).toLocaleDateString('en-US', { timeZone: 'Asia/Bangkok', month: 'short', day: 'numeric' });
const howLong = (ms: number) => {
   const hours = Math.max(0, ms) / 3_600_000;
   if (hours < 1) return 'under an hour';
   if (hours < 48) return `${Math.round(hours)} hour${Math.round(hours) === 1 ? '' : 's'}`;
   return `${Math.round(hours / 24)} days`;
};
/** "since Oct 2 (84 days)": the day and how long, never a weekday. No known day = nothing. Pure. */
export const sinceWords = (r: Pick<StuckRow, 'since'>, now: number): string | null => {
   const at = r.since ? Date.parse(r.since) : NaN;
   return Number.isFinite(at) ? `since ${dayWords(at)} (${howLong(now - at)})` : null;
};

const person = (r: StuckRow, now: number, mark: string) => {
   const line = short(noHandle(r.team_line ?? ''), LINE_MAX) || 'Open the person to see why.';
   // Some sentences carry the day themselves ("held since Oct 2 (84 days)"): not twice.
   const since = /\bsince [A-Z][a-z]{2} \d/i.test(line) ? null : sinceWords(r, now);
   return `${mark} ${[nameOf(r), since].filter(Boolean).join(', ')}\n   ${line}${gapLines(r)}`;
};
/** What is missing and what the chat says, each on its own line; nothing when neither is known. */
const gapLines = (r: StuckRow) =>
   [r.missing, r.chat]
      .map((t) => short(noHandle(t ?? ''), GAP_MAX))
      .filter(Boolean)
      .map((t) => `\n   ${t}`)
      .join('');
/** "+9 more: 5 yes or no, 1 held request": what the people who did not fit wait for. */
const more = (rest: StuckRow[]) => {
   if (!rest.length) return [];
   const counts = new Map<string, number>();
   for (const r of rest) counts.set(ourWords(r), (counts.get(ourWords(r)) ?? 0) + 1);
   const what = [...counts].sort((a, b) => b[1] - a[1]).map(([words, n]) => `${n} ${words}`);
   return [`+${rest.length} more in the full list: ${what.join(', ')}`];
};

// Past the interview: what is missing is one or two papers or a call, so each person is named (George, 2026-12-27).
const PAST_INTERVIEW = new Set(['asked', 'book_call', 'call', 'papers', 'form']);
/** The second post: everyone past the interview whose move it is, with what is missing. Null = nobody. Pure. */
export const waitingPost = (all: StuckRow[], now: number): string | null => {
   const rows = newestFirst(all.filter((r) => onList(r, now) && !looksLikeNo(r) && r.whose === 'them' && PAST_INTERVIEW.has(r.stage)));
   if (!rows.length) return null;
   const build = (max: number) =>
      [
         `🧩 Waiting for them, past the interview (${rows.length}): what is missing`,
         ...rows.slice(0, max).map((r, i) => person(r, now, `${i + 1}.`)),
         rows.length > max ? `+${rows.length - max} more in the full list` : ''
      ]
         .filter(Boolean)
         .join('\n\n');
   let max = THEIRS_MAX;
   while (build(max).length > TEXT_MAX && max > 1) max--;
   return build(max).slice(0, 4000);
};

export type StuckPost = { text: string; keyboard: TelegramInlineKeyboard; people: number; yours: number; system: number; theirs: number };

/** The post; null = nobody got stuck in the last 7 days. Pure. */
export const stuckPost = (all: StuckRow[], now: number): StuckPost | null => {
   const recent = all.filter((r) => onList(r, now));
   if (!recent.length) return null;
   const leftOut = newestFirst(recent.filter(looksLikeNo));
   const listed = recent.filter((r) => !looksLikeNo(r));
   const quiet = listed.filter((r) => quietAtBottom(r, now)).length;
   const rows = listed.filter((r) => !quietAtBottom(r, now));
   const of = (whose: string) => newestFirst(rows.filter((r) => r.whose === whose));
   const yours = of('us');
   const system = of('system');
   const theirs = of('them');
   const booked = rows.length - yours.length - system.length - theirs.length;

   const known = new Set(STAGES.map(([key]) => key));
   const stages = [
      ...STAGES,
      ...[...new Set(theirs.map((r) => r.stage))].filter((s) => !known.has(s)).map((s): [string, string] => [s, s.replace(/_/g, ' ')])
   ];
   const waiting = stages.flatMap(([key, words]) => {
      const here = theirs.filter((r) => r.stage === key);
      if (!here.length) return [];
      const newest = here.slice(0, NEWEST).map((r) => {
         const at = time(r);
         return at === Infinity ? nameOf(r) : `${nameOf(r)} (${howLong(now - at)})`;
      });
      const [blocker, partWords] = PART[key] ?? [];
      const part = here.filter((r) => blocker && r.blocker === blocker).length;
      return [`• ${words}: ${here.length}${part ? ` (${part} ${partWords})` : ''}\n   Newest: ${newest.join(', ')}`];
   });

   // They stay counted in their step above; here only the names, so that somebody writes to them.
   const byHand = theirs.filter((r) => r.write_by_hand === true);
   if (byHand.length) {
      const left = byHand.length - BY_HAND;
      waiting.push(
         `✍️ Write by hand, our reminders cannot reach: ${byHand.slice(0, BY_HAND).map(nameOf).join(', ')}${left > 0 ? ` +${left}` : ''}`
      );
   }

   const build = (max: number) => {
      const shown = yours.slice(0, max);
      const text = [
         `🧭 Who got stuck in the last ${LIST_DAYS} days, ${dayWords(now)}\n${[
            `${rows.length} ${rows.length === 1 ? 'person' : 'people'}`,
            `your move ${yours.length}`,
            `their move ${theirs.length}`,
            system.length ? `our system ${system.length}` : '',
            booked ? `call booked ${booked}` : ''
         ]
            .filter(Boolean)
            .join(' · ')}`,
         yours.length
            ? [
                 `👉 Your move (${yours.length}), newest first`,
                 ...shown.map((r, i) => person(r, now, `${i + 1}.`)),
                 ...more(yours.slice(shown.length))
              ].join('\n')
            : '👉 Your move: nobody waits for you.',
         waiting.length ? [`⏳ Waiting for them (${theirs.length})`, ...waiting].join('\n') : '',
         quiet ? `💤 No answer for over a day (${quiet}), before the interview was sent: off the list until they do something` : '',
         system.length
            ? [
                 `⚙️ Our system has to finish (${system.length})`,
                 ...system.slice(0, SYSTEM_MAX).map((r) => person(r, now, '•')),
                 ...more(system.slice(SYSTEM_MAX))
              ].join('\n')
            : '',
         leftOut.length
            ? [
                 `🚫 Look like a no (${leftOut.length}), not on the list. They still need your no in Pre-screenings`,
                 ...leftOut.slice(0, LEFT_OUT_MAX).map((r) => `• ${nameOf(r)}: ${warningsOf(r).join(', ')}`),
                 ...(leftOut.length > LEFT_OUT_MAX ? [`+${leftOut.length - LEFT_OUT_MAX} more`] : [])
              ].join('\n')
            : ''
      ]
         .filter(Boolean)
         .join('\n\n');
      return { text, shown };
   };
   // Names can be long: fewer people rather than a post Telegram refuses.
   let max = YOURS_MAX;
   let made = build(max);
   while (made.text.length > TEXT_MAX && max > 1) made = build(--max);

   const list: TelegramInlineKeyboard = [[{ text: 'Open the full list', url: STUCK_URL }]];
   const buttons = made.shown.map((r, i) => ({ text: `${i + 1}. ${short(nameOf(r), 24)}`, url: adminProfileUrl(r.user_id) }));
   const keyboard =
      made.shown.length === 1
         ? withProfileButton(list, made.shown[0].user_id)
         : [...list, ...buttons.flatMap((_, i) => (i % 2 ? [] : [buttons.slice(i, i + 2)]))];
   return {
      text: made.text.slice(0, 4000),
      keyboard,
      people: rows.length,
      yours: yours.length,
      system: system.length,
      theirs: theirs.length
   };
};

const bangkokDate = (at: number) => new Date(at + 7 * 3_600_000).toISOString().slice(0, 10);

/**
 * The door. dry = the text and nothing sent. daily = the scheduled run: once per Bangkok day.
 * A post by hand (no daily) goes out again, but never while the switch is off.
 */
export async function postStuckPeople(
   svc: SupabaseClient,
   opts: { dry?: boolean; daily?: boolean; now?: number; send?: typeof sendTelegramMessage } = {}
) {
   const now = opts.now ?? Date.now();
   const today = bangkokDate(now);
   const { data: saved, error: savedError } = await svc
      .from('telegram_bot_settings')
      .select('key, value')
      .in('key', ['stuck_post', 'stuck_post_chat_id', 'stuck_post_last_day']);
   // The switch could not be read: a post nobody wanted is worse than a day without one.
   if (savedError && !opts.dry) return { ok: false, error: `settings: ${savedError.message}` };
   const setting = (key: string) =>
      ((saved ?? []) as Array<{ key: string; value: string | null }>).find((r) => r.key === key)?.value?.trim() ?? '';
   if (!opts.dry && setting('stuck_post').toLowerCase() === 'off') return { ok: true, skipped: 'switched off' };
   if (!opts.dry && opts.daily && setting('stuck_post_last_day') >= today) return { ok: true, skipped: 'already sent today' };

   const { data, error } = await svc.rpc('admin_stuck_people', { p_days: DAYS });
   if (error) return { ok: false, error: `admin_stuck_people: ${error.message}` };
   const rows = (Array.isArray(data) ? data : []) as StuckRow[];
   const post = stuckPost(rows, now);
   if (!post) return { ok: true, people: 0, skipped: 'nobody is stuck' };
   const counts = { people: post.people, your_move: post.yours, our_system: post.system, their_move: post.theirs };
   const waiting = waitingPost(rows, now);
   if (opts.dry) return { ok: true, dry: true, ...counts, text: post.text, buttons: post.keyboard, waiting };

   const chat = setting('stuck_post_chat_id') || (await preScreeningChat(svc));
   if (!chat) return { ok: false, error: 'no chat: stuck_post_chat_id / prescreen_chat_id / kyc_alert_chat_id not set' };
   const send = opts.send ?? sendTelegramMessage;
   await send(chat, post.text, { inlineKeyboard: post.keyboard });
   if (opts.daily) {
      const { error: markError } = await svc
         .from('telegram_bot_settings')
         .upsert({ key: 'stuck_post_last_day', value: today }, { onConflict: 'key' });
      if (markError) console.error('stuck people: the day was not saved', markError.message);
   }
   // After the day is saved: a second post that fails never brings the first one back.
   if (waiting) {
      try {
         await send(chat, waiting, { inlineKeyboard: [[{ text: 'Open the full list', url: STUCK_URL }]] });
      } catch (err) {
         console.error('stuck people: the second post did not go out', err instanceof Error ? err.message : err);
      }
   }
   return { ok: true, sent: true, ...counts };
}
