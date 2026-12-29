// The queue on Telegram, every 6 hours (George, 2026-12-28: "whose currently in the queue in the last 48 hours, how many
// items missing, etc. and put them into like a relevant telegram chat"). Sent by close-people, which reads everybody at
// 6 AM, 12 PM, 6 PM and 12 AM Bangkok for the cards on Home anyway: the database is not asked twice.
//
// The same people as Admin → Stuck people (stuckList.ts), only those who stopped in the last 48 hours, and the same things
// missing as its red buttons (stuckItems.ts). Nobody is messaged and nothing is decided. Never in the post: a person's own
// words, a warning, health. The 09:10 post (stuckPeople.ts) keeps the long story of the last 7 days.
//
// Switch: telegram_bot_settings.queue_post. Chat: queue_post_chat_id, else the pre-screening group, where the 09:10 post is.
import { adminProfileUrl } from './adminProfile.ts';
import { onBoard, type StuckPerson } from './closeBoard.ts';
import { type PathFacts, personPath } from './personPath.ts';
import { type Gaps, missingOf, openItems } from './stuckItems.ts';
import { looksLikeNo, quietAtBottom, waitsForYesNo } from './stuckList.ts';
import { short } from './teamCard.ts';
import { sendTelegramMessage, type TelegramInlineKeyboard } from './telegram.ts';

const HOUR = 3_600_000;
export const QUEUE_HOURS = 48;
const EVERY_MS = 6 * HOUR;
const STUCK_URL = 'https://moodeng.app/admin/stuck';
// A phone shows about this much before it is work to read.
const OURS_MAX = 8;
const THEIRS_MAX = 12;
const NAMES_MAX = 6;
const TEXT_MAX = 3600;

export type QueuePerson = StuckPerson & { gaps?: Gaps | null };

const noHandle = (text: string) => text.replace(/@/g, '');
const nameOf = (p: QueuePerson) => short(noHandle(p.name?.trim() || p.username?.trim() || 'No name'), 32);
const at = (p: QueuePerson) => {
   const t = Date.parse(p.since ?? '');
   return Number.isFinite(t) ? t : 0;
};
const ago = (p: QueuePerson, now: number) => {
   const h = Math.max(0, now - at(p)) / HOUR;
   if (h < 1) return 'under an hour';
   return h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} days`;
};
/** "11 days": whole days. No day known = the same as today. */
const days = (p: QueuePerson, now: number) => {
   const d = Math.floor(Math.max(0, now - (at(p) || now)) / (24 * HOUR));
   return d < 1 ? 'under a day' : d === 1 ? '1 day' : `${d} days`;
};
const lower = (s: string) => (/^(GCash|GScore|Messenger|Maya|ID)\b/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
const when = (now: number) =>
   new Date(now).toLocaleString('en-US', { timeZone: 'Asia/Bangkok', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Before the interview is sent everybody misses the same one thing: names behind it, not a line each. */
const EARLY: ReadonlyArray<[stages: string[], words: string]> = [
   [['interview_start', 'interview_open'], '🎥 Stopped in the interview'],
   [['contact'], '💬 Messenger not connected'],
   [['signup'], '📝 First questions not finished']
];
const EARLY_STAGES = EARLY.flatMap(([stages]) => stages);

export type QueuePost = { text: string; keyboard: TelegramInlineKeyboard; people: number; ours: number; missing: number };

/** The post. null = nobody got stuck in the last 48 hours and nobody waits for us or for our yes or no. Pure. */
export function queuePost(all: readonly QueuePerson[], pathBy: ReadonlyMap<string, PathFacts>, now: number): QueuePost | null {
   const listed = all.filter((p) => onBoard(p, now));
   const recent = (p: QueuePerson) => at(p) > 0 && now - at(p) <= QUEUE_HOURS * HOUR;
   const people = listed.filter(recent);
   const quiet = all.filter((p) => recent(p) && !looksLikeNo(p) && quietAtBottom(p, now)).length;
   const itemsOf = (p: QueuePerson) => {
      const facts = pathBy.get(p.user_id);
      return openItems(p.gaps, facts ? personPath(facts, now) : null);
   };
   const longest = (a: QueuePerson, b: QueuePerson) => at(a) - at(b);

   const ours = people.filter((p) => p.whose === 'us').sort(longest);
   const older = listed.filter((p) => p.whose === 'us' && !recent(p)).sort(longest);
   // Everybody we owe a yes or no, also who looks like a no: that one needs our no.
   const undecided = all.filter(waitsForYesNo).sort((a, b) => (at(a) || now) - (at(b) || now));
   if (!people.length && !older.length && !undecided.length) return null;
   const theirs = people.filter((p) => p.whose === 'them');
   const past = theirs
      .filter((p) => !EARLY_STAGES.includes(p.stage))
      .map((p) => ({ p, missing: missingOf(itemsOf(p)) }))
      // The fewest left first: one more thing and they are through.
      .sort((a, b) => a.missing.length - b.missing.length || longest(a.p, b.p));
   const system = people.filter((p) => p.whose === 'system');
   const booked = people.filter((p) => !['us', 'them', 'system'].includes(p.whose));

   const list = (p: QueuePerson, who: 'them' | 'us') =>
      itemsOf(p)
         .filter((i) => i.who === who)
         .map((i) => lower(i.name) + (who === 'them' && i.why && i.dot !== 'call' ? ` (${i.why})` : ''));
   // Their move, and still something of theirs waits for our look: it must not hide behind what they owe us.
   const toLookAt = people.filter((p) => p.whose !== 'us' && list(p, 'us').length > 0).sort(longest);
   const names = (group: readonly QueuePerson[], max = NAMES_MAX) => {
      const shown = [...group].sort((a, b) => at(b) - at(a)).slice(0, max);
      return shown.map((p) => `${nameOf(p)} (${ago(p, now)})`).join(', ') + (group.length > max ? `, +${group.length - max} more` : '');
   };
   const count = (n: number) => (n === 1 ? '1 thing missing' : `${n} things missing`);

   const build = (max: number) => {
      const oursShown = ours.slice(0, Math.min(OURS_MAX, max));
      const pastShown = past.slice(0, max);
      return [
         `🚦 The queue, last ${QUEUE_HOURS} hours (${when(now)})\n${[
            `${people.length} ${people.length === 1 ? 'person' : 'people'}`,
            `${ours.length} ${ours.length === 1 ? 'needs' : 'need'} you`,
            `${theirs.length} still ${theirs.length === 1 ? 'has' : 'have'} something to do`
         ].join(' · ')}`,
         ours.length
            ? [
                 `👉 Need you (${ours.length})`,
                 ...oursShown.map((p, i) => {
                    const us = list(p, 'us');
                    const them = list(p, 'them');
                    return [
                       `${i + 1}. ${nameOf(p)}, ${ago(p, now)}: ${us.join(', ') || 'open them to see why'}`,
                       them.length ? `   🔴 ${count(them.length)}: ${them.join(', ')}` : ''
                    ]
                       .filter(Boolean)
                       .join('\n');
                 }),
                 ours.length > oursShown.length ? `+${ours.length - oursShown.length} more` : ''
              ]
                 .filter(Boolean)
                 .join('\n')
            : '',
         toLookAt.length
            ? `👀 Nobody has looked yet (${toLookAt.length}): ${toLookAt
                 .slice(0, NAMES_MAX)
                 .map((p) => `${nameOf(p)} (${list(p, 'us').join(', ')})`)
                 .join(', ')}${toLookAt.length > NAMES_MAX ? `, +${toLookAt.length - NAMES_MAX} more` : ''}`
            : '',
         undecided.length ? `⚖️ Graded, no yes or no yet: ${undecided.length} (oldest ${days(undecided[0], now)})` : '',
         older.length ? `⏰ Need you for longer than ${QUEUE_HOURS} hours (${older.length}): ${names(older)}` : '',
         past.length
            ? [
                 `🔴 Past the interview, something is missing (${past.length})`,
                 ...pastShown.map(({ p, missing }) => {
                    const them = list(p, 'them');
                    return `• ${nameOf(p)}, ${ago(p, now)}: ${missing.length ? `${count(missing.length)}: ${them.join(', ')}` : 'waiting for their answer'}`;
                 }),
                 past.length > pastShown.length ? `+${past.length - pastShown.length} more` : ''
              ]
                 .filter(Boolean)
                 .join('\n')
            : '',
         ...EARLY.map(([stages, words]) => {
            const here = theirs.filter((p) => stages.includes(p.stage));
            return here.length ? `${words} (${here.length}): ${names(here)}` : '';
         }),
         booked.length ? `📅 Nothing to do now, for example a booked call (${booked.length}): ${names(booked)}` : '',
         system.length ? `⚙️ Our system is working on it (${system.length}): ${names(system)}` : '',
         quiet ? `💤 ${quiet} more did not answer us for a day, so they are not counted here.` : ''
      ]
         .filter(Boolean)
         .join('\n\n');
   };
   let max = THEIRS_MAX;
   let text = build(max);
   while (text.length > TEXT_MAX && max > 1) text = build(--max);

   const buttons = ours.slice(0, 4).map((p, i) => ({ text: `${i + 1}. ${short(nameOf(p), 24)}`, url: adminProfileUrl(p.user_id) }));
   return {
      text: text.slice(0, 4000),
      keyboard: [[{ text: 'See what is missing', url: STUCK_URL }], ...buttons.flatMap((_, i) => (i % 2 ? [] : [buttons.slice(i, i + 2)]))],
      people: people.length,
      ours: ours.length,
      missing: theirs.length
   };
}

/** 6 AM, 12 PM, 6 PM and 12 AM in Bangkok, as in the cron: which of them this moment belongs to. Pure. */
export const queueSlot = (now: number): string => new Date(Math.floor((now + HOUR) / EVERY_MS) * EVERY_MS - HOUR).toISOString();

const KEYS = ['queue_post', 'queue_post_chat_id', 'stuck_post_chat_id', 'prescreen_chat_id', 'queue_post_last'];
/** Sends it, once per slot. Never throws: the cards on Home are made after it. */
export async function postQueue(
   // deno-lint-ignore no-explicit-any
   svc: any,
   all: readonly QueuePerson[],
   pathBy: ReadonlyMap<string, PathFacts>,
   now = Date.now(),
   send: typeof sendTelegramMessage = sendTelegramMessage
): Promise<string> {
   try {
      const { data, error } = await svc.from('telegram_bot_settings').select('key, value').in('key', KEYS);
      if (error) throw new Error(error.message);
      const setting = (key: string) =>
         ((data ?? []) as Array<{ key: string; value: string | null }>).find((r) => r.key === key)?.value?.trim() ?? '';
      if (setting('queue_post').toLowerCase() !== 'on') return 'switched off';
      const slot = queueSlot(now);
      if (setting('queue_post_last') >= slot) return 'already sent';
      const post = queuePost(all, pathBy, now);
      if (!post) return 'nobody in the queue';
      const chat = setting('queue_post_chat_id') || setting('stuck_post_chat_id') || setting('prescreen_chat_id');
      if (!chat) return 'no chat set';
      // Saved first: a run that comes twice never posts twice.
      const { error: mark } = await svc
         .from('telegram_bot_settings')
         .upsert({ key: 'queue_post_last', value: slot }, { onConflict: 'key' });
      if (mark) throw new Error(mark.message);
      await send(chat, post.text, { inlineKeyboard: post.keyboard });
      return 'sent';
   } catch (err) {
      console.error('queue post failed', err instanceof Error ? err.message : err);
      return 'failed';
   }
}
