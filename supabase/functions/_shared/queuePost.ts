// The queue on Telegram, every 6 hours (George, 2026-12-28: "whose currently in the queue in the last 48 hours, how many
// items missing, etc. and put them into like a relevant telegram chat"). Sent by close-people, which reads everybody at
// 6 AM, 12 PM, 6 PM and 12 AM Bangkok for the cards on Home anyway: the database is not asked twice.
//
// Everybody once (George, 2026-12-30: "too difficult to understand"): who needs the team, longest wait first, then who has
// to do something themselves, then only counts. The same people as Admin → Stuck people (stuckList.ts): our move = its whole
// list, their move = who stopped in the last 48 hours. How many things are missing = its red buttons (stuckItems.ts). Nobody is messaged and nothing is decided. Never in the post: a person's own
// words, a warning, health. The 09:10 post (stuckPeople.ts) keeps the long story of the last 7 days.
//
// The whole list comes once a day, at 6 AM. At 12 PM, 6 PM and 12 AM it only comes when "your move" is not what the last
// list said (somebody new, somebody done), and then says that first (2027-01-01: four times a day the same people).
//
// With telegram_bot_settings.queue_ready_part = 'on' a third part names who is ready and has no loan yet (queueReady.ts). Those people
// stand there and in no other part, and it never makes one of the later posts go out by itself.
//
// Switch: telegram_bot_settings.queue_post. Chat: queue_post_chat_id, else the pre-screening group, where the 09:10 post is.
import { adminProfileUrl } from './adminProfile.ts';
import { onBoard, type StuckPerson } from './closeBoard.ts';
import { type PathFacts, personPath } from './personPath.ts';
import { readReadyFacts, readyIds, readyPart, type ReadyFacts } from './queueReady.ts';
import { type Gaps, missingOf, type OpenItem, openItems } from './stuckItems.ts';
import { looksLikeNo, onList, quietAtBottom, warningsOf } from './stuckList.ts';
import { short } from './teamCard.ts';
import { sendTelegramMessage, type TelegramInlineKeyboard } from './telegram.ts';
import { cutRich, type RichPart, type RichText, richText } from './teamText.ts';

const HOUR = 3_600_000;
export const QUEUE_HOURS = 48;
const EVERY_MS = 6 * HOUR;
const STUCK_URL = 'https://moodeng.app/admin/stuck';
// A phone shows about this much before it is work to read.
const OURS_MAX = 8;
const THEIRS_MAX = 6;
const BUTTONS_MAX = 3;
const TEXT_MAX = 3600;
// Room kept for the "Kept quiet" line, which is added last.
const KEPT_ROOM = 160;

/** path = their dots, when the list brought them along: pathBy only has who gets a card. */
export type QueuePerson = StuckPerson & { gaps?: Gaps | null; path?: PathFacts | null };

const noHandle = (text: string) => text.replace(/@/g, '');
const nameOf = (p: QueuePerson) => short(noHandle(p.name?.trim() || p.username?.trim() || 'No name'), 32);
const at = (p: QueuePerson) => {
   const t = Date.parse(p.since ?? '');
   return Number.isFinite(t) ? t : 0;
};
/** " · 4 h", " · 5 days"; no day known = nothing. */
const waited = (p: QueuePerson, now: number) => {
   if (!at(p)) return '';
   const h = Math.max(0, now - at(p)) / HOUR;
   if (h < 1) return ' · under an hour';
   return h < 48 ? ` · ${Math.round(h)} h` : ` · ${Math.floor(h / 24)} days`;
};
const lower = (s: string) => (/^(GCash|GScore|Messenger|Maya|ID)\b/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
const when = (now: number) => {
   const said = (options: Intl.DateTimeFormatOptions, locale: string) =>
      new Date(now).toLocaleString(locale, { timeZone: 'Asia/Bangkok', ...options }).replace(',', '');
   return `${said({ weekday: 'short', day: 'numeric', month: 'short' }, 'en-GB')}, ${said({ hour: 'numeric', minute: '2-digit' }, 'en-US')}`;
};

const EARLY_INTERVIEW = ['interview_start', 'interview_open'];
const EARLY_STAGES = [...EARLY_INTERVIEW, 'contact', 'signup'];

/** What the team has to do, by what the person waits on (the blockers of person_stage). */
const TO_DO: Record<string, string> = {
   answer_not_read: 'read their answer',
   call_no_outcome: 'say how the call went',
   call_done_no_decision: 'yes or no after the call',
   paper_cannot_get: 'they can’t get a paper, help them'
};
/** The same for a step that is no paper (the keys of openItems). */
const STEP_TO_DO: Record<string, string> = {
   yes: 'yes or no',
   call: 'say how the call went',
   request: 'check their held request',
   funded: 'fund the loan',
   interview: 'look at their interview'
};
const PAPER_TO_DO: Record<string, string> = {
   papers_payslips: 'payslips',
   payslip: 'payslips',
   papers_history: 'GCash or bank history',
   history: 'GCash or bank history',
   bills: 'papers'
};
/** "look at the payslips and the electric bill": a few plain words. `us` = what of theirs waits for our look. */
const toDo = (p: QueuePerson, us: readonly OpenItem[], callDone: boolean): string => {
   const known = TO_DO[p.blocker ?? ''];
   if (known) return known;
   if (p.whose === 'us') {
      if (p.stage === 'decision') return callDone ? 'yes or no after the call' : 'yes or no';
      if (p.stage === 'board') return 'fund the loan';
   }
   const papers = us.filter((i) => !STEP_TO_DO[i.key]).map((i) => {
      const name = PAPER_TO_DO[i.key] ?? lower(i.name);
      // "the bill this loan is for", "where their pay arrives": the name already starts with its own word.
      return /^(the|a|an|their|where|what|how|one|two)\s/i.test(name) ? name : `the ${name}`;
   });
   if (papers.length) {
      return short(`look at ${papers.slice(0, 2).join(' and ')}${papers.length > 2 ? `, +${papers.length - 2} more` : ''}`, 90);
   }
   if (p.whose === 'us' && p.stage === 'team_check') return 'check their held request';
   return (us[0] && STEP_TO_DO[us[0].key]) || 'open their page';
};

/** " · 2 warnings" on who looks like a no: how many, never which. */
const warned = (p: QueuePerson) => (looksLikeNo(p) ? ` · ${warningsOf(p).length} warnings` : '');

/** missing = how many people we wait on, past the interview. mine = everybody in "your move", also who did not fit. */
export type QueuePost = RichText & { keyboard: TelegramInlineKeyboard; people: number; ours: number; missing: number; mine: string[] };

/** Who came into "your move" since the last list, and who left it. */
export type QueueChange = { fresh: string[]; done: string[] };
/** before = the ids of the last list. null = the same people: nothing to tell. Pure. */
export const oursChange = (before: readonly string[], now: readonly string[]): QueueChange | null => {
   const fresh = now.filter((id) => !before.includes(id));
   const done = before.filter((id) => !now.includes(id));
   return fresh.length || done.length ? { fresh, done } : null;
};
const CHANGE_NAMES = 6;
/** "\n🆕 New: Ana Reyes, Ben Cruz", "\n✅ Done: Cara Lim"; a name we can't find is only counted. Pure. */
export const changeLines = (change: QueueChange, name: (id: string) => string | null | undefined): string =>
   ([['🆕 New', change.fresh], ['✅ Done', change.done]] as const)
      .filter(([, ids]) => ids.length)
      .map(([head, ids]) => {
         const names = ids.map(name).filter((n): n is string => Boolean(n)).slice(0, CHANGE_NAMES);
         const left = ids.length - names.length;
         return `\n${head}: ${[...names, left ? (names.length ? `+${left} more` : String(left)) : ''].filter(Boolean).join(', ')}`;
      })
      .join('');

/** The post. null = nobody got stuck in the last 48 hours and nobody waits for us (and, with `facts`, nobody is ready). Pure. */
export function queuePost(all: readonly QueuePerson[], pathBy: ReadonlyMap<string, PathFacts>, now: number, changed = '', facts: readonly ReadyFacts[] = []): QueuePost | null {
   const recent = (p: QueuePerson) => at(p) > 0 && now - at(p) <= QUEUE_HOURS * HOUR;
   const cardOf = (p: QueuePerson) => {
      const facts = pathBy.get(p.user_id) ?? p.path;
      const items = openItems(p.gaps, facts ? personPath(facts, now) : null);
      return { p, us: items.filter((i) => i.who === 'us'), missing: missingOf(items).length, callDone: facts?.call_outcome === 'attended' };
   };
   const cards = all
      // Who looks like a no gets no card on Home, but still waits for our yes or no: never missing here.
      .filter((p) => (onBoard(p, now) && (p.whose === 'us' || recent(p))) || (p.whose === 'us' && looksLikeNo(p) && onList(p, now)))
      .map(cardOf);
   type Card = (typeof cards)[number];
   // No day known = at the end.
   const longest = (a: Card, b: Card) => (at(a.p) || now) - (at(b.p) || now);

   // Ours, also when it is their move but something of theirs waits for our look. Everybody else is in one group only.
   const mine = (c: Card) => c.p.whose === 'us' || c.us.length > 0;
   // Something of theirs waits for our look: that is our move, and they stay there. The money for a request on the board is not that.
   const held = new Set(cards.filter((c) => (c.p.stage === 'board' ? c.us.some((i) => i.key !== 'funded') : mine(c))).map((c) => c.p.user_id));
   const ready = facts.length ? readyPart(all.filter((p) => !held.has(p.user_id)), facts, now) : null;
   if (!cards.length && !ready) return null;
   const there = (p: QueuePerson) => ready?.ids.has(p.user_id) ?? false;
   const waiting = cards.filter(mine).sort(longest);
   // A request on the board for over a day is said in the ready part. It stays in `mine`: it has not been done.
   const ours = waiting.filter((c) => !there(c.p));
   const rest = cards.filter((c) => !mine(c) && !there(c.p));
   const theirs = rest.filter((c) => c.p.whose === 'them');
   // The fewest left first: one more thing and they are through.
   const past = theirs.filter((c) => !EARLY_STAGES.includes(c.p.stage)).sort((a, b) => a.missing - b.missing || longest(a, b));
   // Their move for longer than that: on Stuck people, not by name here. Without this line nobody knew they were there.
   const older = all.filter(
      (p) => p.whose === 'them' && at(p) > 0 && !recent(p) && onBoard(p, now) && !EARLY_STAGES.includes(p.stage) && !there(p) && !mine(cardOf(p))
   ).length;
   const early = (stages: readonly string[]) => theirs.filter((c) => stages.includes(c.p.stage)).length;
   const quiet = all.filter((p) => recent(p) && !looksLikeNo(p) && quietAtBottom(p, now) && !there(p)).length;
   const system = rest.filter((c) => c.p.whose === 'system').length;
   const booked = rest.filter((c) => c.p.whose !== 'them' && c.p.whose !== 'system' && c.p.stage === 'call').length;
   const other = rest.length - theirs.length - system - booked;
   const notStarted = early(EARLY_STAGES) + quiet;

   const name = (p: QueuePerson): RichPart => ({ text: nameOf(p), url: adminProfileUrl(p.user_id) });
   const more = (n: number, max: number) => (n > max ? `\n+${n - max} more` : '');
   const nothing = [
      [early(EARLY_INTERVIEW), 'in the interview'],
      [early(['contact']), 'no Messenger'],
      [early(['signup']), 'first questions'],
      [quiet, 'quiet for a day'],
      [booked, booked === 1 ? 'call booked' : 'calls booked'],
      [system, 'our system is working on it'],
      [other, 'nothing due now']
   ].filter(([n]) => n);
   const parts: RichPart[] = [
      { text: '🚦 The queue', bold: true },
      ` · ${when(now)}\n${[
         `${ours.length} ${ours.length === 1 ? 'needs' : 'need'} you`,
         past.length ? `${past.length} ${past.length === 1 ? 'waits' : 'wait'} on them` : '',
         notStarted ? `${notStarted} not started` : ''
      ]
         .filter(Boolean)
         .join(' · ')}${changed}`
   ];
   if (ours.length) {
      parts.push('\n\n', { text: '👉 Your move, oldest first', bold: true });
      ours.slice(0, OURS_MAX).forEach((c, i) => parts.push(`\n${i + 1}. `, name(c.p), `${waited(c.p, now)} · ${toDo(c.p, c.us, c.callDone)}${warned(c.p)}`));
      parts.push(more(ours.length, OURS_MAX));
   }
   if (past.length || older) {
      parts.push('\n\n', { text: '⏳ Their move', bold: true }, ' (the app reminds them)');
      for (const c of past.slice(0, THEIRS_MAX)) {
         parts.push('\n• ', name(c.p), `${waited(c.p, now)} · ${c.missing ? `${c.missing} missing` : 'waiting for their answer'}`);
      }
      parts.push(more(past.length, THEIRS_MAX));
      if (older) parts.push(`\n${older}${past.length ? ' more' : ''} ${older === 1 ? 'waits' : 'wait'} on them for over 2 days: Admin → Stuck people`);
   }
   if (ready) parts.push(...ready.parts);
   if (nothing.length) parts.push(`\n\n💤 Nothing to do: ${nothing.map(([n, words]) => `${n} ${words}`).join(' · ')}`);

   const buttons = ours.slice(0, BUTTONS_MAX).map(({ p }, i) => ({ text: `${i + 1}. ${short(nameOf(p), 24)}`, url: adminProfileUrl(p.user_id) }));
   return {
      ...cutRich(richText(parts), TEXT_MAX - KEPT_ROOM),
      keyboard: [[{ text: 'See what is missing', url: STUCK_URL }], ...(buttons.length ? [buttons] : [])],
      people: cards.length,
      ours: ours.length,
      missing: past.length,
      mine: waiting.map((c) => c.p.user_id)
   };
}

/** "🔕 Kept quiet since the last list: 14 posts (9 reminders sent, 5 ID check steps)"; '' = none. Pure. */
export function keptQuietLine(rows: ReadonlyArray<{ label?: string | null; n?: number | string | null }>): string {
   const by = new Map<string, number>();
   for (const r of rows) {
      const n = Number(r.n);
      const label = short(r.label, 40) || 'other posts';
      if (n > 0) by.set(label, (by.get(label) ?? 0) + n);
   }
   const groups = [...by].sort((a, b) => b[1] - a[1]);
   const sum = (list: typeof groups) => list.reduce((all, [, n]) => all + n, 0);
   const total = sum(groups);
   if (!total) return '';
   const others = sum(groups.slice(2));
   const named = groups.slice(0, 2).map(([label, n]) => `${n} ${label}`);
   return `🔕 Kept quiet since the last list: ${total} ${total === 1 ? 'post' : 'posts'} (${[...named, others ? `+${others} other` : ''].filter(Boolean).join(', ')})`;
}
/** The post with that line under it. Pure. */
export const withKeptQuiet = (post: QueuePost, line: string): QueuePost =>
   line ? { ...post, text: `${post.text}${post.text.includes('\n💤 ') ? '\n' : '\n\n'}${line}` } : post;

/** What the bot kept to itself since the last list (`since`; not known = the last queue slot) until this slot. '' when it can't be read (no table yet). Never throws. */
// deno-lint-ignore no-explicit-any
export async function readKeptQuiet(svc: any, now = Date.now(), since?: string | null): Promise<string> {
   try {
      const slot = queueSlot(now);
      const { data, error } = await svc
         .from('team_post_counts')
         .select('label, n')
         .eq('level', 'held')
         // The Discord copy of a held post is counted too ('discord:KYC'): one post, not two.
         .not('chat_id', 'like', 'discord:%')
         .gte('hour', since && since < slot ? since : new Date(Date.parse(slot) - EVERY_MS).toISOString())
         .lt('hour', slot);
      if (error) throw new Error(error.message);
      return keptQuietLine(data ?? []);
   } catch (err) {
      console.warn('queue post: kept-quiet counts not read', err instanceof Error ? err.message : err);
      return '';
   }
}

/** 6 AM, 12 PM, 6 PM and 12 AM in Bangkok, as in the cron: which of them this moment belongs to. Pure. */
export const queueSlot = (now: number): string => new Date(Math.floor((now + HOUR) / EVERY_MS) * EVERY_MS - HOUR).toISOString();

/** The list of 6 AM in Bangkok: everybody, whatever changed. Pure. */
export const isFullSlot = (slot: string): boolean => new Date(slot).getUTCHours() === 23;

type LastList = { at: string; ids: string[] };
/** The last list that went out: when, and who was in "your move" (ids only). null = not known: send everything. Pure. */
export const readLastList = (value: string): LastList | null => {
   try {
      const v = JSON.parse(value) as Partial<LastList> | null;
      return typeof v?.at === 'string' && Number.isFinite(Date.parse(v.at)) && Array.isArray(v.ids) ? { at: v.at, ids: v.ids.map(String) } : null;
   } catch {
      return null;
   }
};

/** Names for the change lines. Somebody who is done may be off the list altogether. Never throws. */
// deno-lint-ignore no-explicit-any
const namesOf = async (svc: any, ids: string[], all: readonly QueuePerson[]): Promise<Map<string, string>> => {
   const known = new Map(all.filter((p) => ids.includes(p.user_id)).map((p) => [p.user_id, nameOf(p)]));
   const unknown = ids.filter((id) => !known.has(id));
   if (!unknown.length) return known;
   try {
      const { data } = await svc.from('users').select('id, display_name, username').in('id', unknown.slice(0, 50));
      for (const u of (data ?? []) as Array<{ id: string; display_name: string | null; username: string | null }>) {
         known.set(u.id, nameOf({ user_id: u.id, name: u.display_name, username: u.username } as QueuePerson));
      }
   } catch (err) {
      console.warn('queue post: names not read', err instanceof Error ? err.message : err);
   }
   return known;
};

const KEYS = ['queue_post', 'queue_post_chat_id', 'stuck_post_chat_id', 'prescreen_chat_id', 'queue_post_last', 'queue_post_ours', 'queue_ready_part'];
/**
 * Sends it, once per slot: everybody at 6 AM, at the other three only when "your move" changed since the last list.
 * Never throws: the cards on Home are made after it.
 */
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
      const save = async (key: string, value: string) => {
         const { error: failed } = await svc.from('telegram_bot_settings').upsert({ key, value }, { onConflict: 'key' });
         if (failed) throw new Error(failed.message);
      };
      if (setting('queue_post').toLowerCase() !== 'on') return 'switched off';
      const slot = queueSlot(now);
      if (setting('queue_post_last') >= slot) return 'already sent';
      const full = isFullSlot(slot);
      const facts = setting('queue_ready_part').toLowerCase() === 'on' ? await readReadyFacts(svc, readyIds(all)) : [];
      const plain = queuePost(all, pathBy, now, '', facts);
      // Somebody who is ready is no reason for a later post.
      if (!plain || (!full && facts.length && !queuePost(all, pathBy, now))) return 'nobody in the queue';
      const chat = setting('queue_post_chat_id') || setting('stuck_post_chat_id') || setting('prescreen_chat_id');
      if (!chat) return 'no chat set';
      const last = readLastList(setting('queue_post_ours'));
      const change = last && !full ? oursChange(last.ids, plain.mine) : null;
      if (last && !full && !change) {
         await save('queue_post_last', slot);
         return 'nothing changed';
      }
      let found = plain;
      if (change) {
         const names = await namesOf(svc, [...change.fresh, ...change.done], all);
         found = queuePost(all, pathBy, now, changeLines(change, (id) => names.get(id)), facts) ?? plain;
      }
      const post = withKeptQuiet(found, await readKeptQuiet(svc, now, last?.at));
      // Saved first: a run that comes twice never posts twice.
      await save('queue_post_last', slot);
      await send(chat, post.text, { inlineKeyboard: post.keyboard, entities: post.entities });
      // Only what the team really got counts as told: after a failed send the next list still says who is new.
      await save('queue_post_ours', JSON.stringify({ at: slot, ids: post.mine }));
      return 'sent';
   } catch (err) {
      console.error('queue post failed', err instanceof Error ? err.message : err);
      return 'failed';
   }
}
