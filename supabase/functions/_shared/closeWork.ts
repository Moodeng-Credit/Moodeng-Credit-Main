// The work behind "Who is close to a loan" on Admin → Home (function close-people): reads everybody, keeps what it found, and
// follows up with the people the team handed to the AI. The rules of a card: closeBoard.ts. The words: personUpdate.ts, so a
// message never says more than the person's own Home card. What was sent: public.person_updates.
//
// A person of the team starts it per person ("Let the AI do it"): the first message goes out at once, as their reply. Up to our
// yes or no the check on quiet applications (quietCheckRun.ts) goes on from there, by itself. After it, this file does: its
// messages are sent by a timer, so they follow the rules of every automatic message: by day in the Philippines, only while
// Facebook lets us write (24 hours), never while the team is in the chat, never twice, never to a closed account.
import { autoFor, nextQuiet, QUIET_STAGES } from './closeAuto.ts';
import { type CardInput, closeBoard, type Extra, firstOf, type Follow, type Message, nameOf, newFrom, onBoard, type SavedPerson, type StuckPerson } from './closeBoard.ts';
import type { CloseBoard, ClosePerson, ForAll } from './closePeople.ts';
import { teamStepIn } from './messengerIncomeDocReply.ts';
import type { PathFacts } from './personPath.ts';
import { markBoardWaits } from './boardWaits.ts';
import { postQueue, type QueuePost, queuePost } from './queuePost.ts';
import { readReadyFacts, readyIds } from './queueReady.ts';
import { type By, deliver, draftUpdate, lookAt, type Look, OPEN_MS, owedPapers, senders, sendUpdate, timerWays, type UpdateSenders, updateWords } from './personUpdateSend.ts';
import { reminderText } from './personUpdate.ts';
import { withCallOffer } from './quietCall.ts';
import type { QuietRow } from './quietCheck.ts';
import { DAY_MIN, sayOnce, unsay } from './sayOnce.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
export type { By };

const HOUR = 3600_000;
export const EVERY_MS = 6 * HOUR;
/** A look is shown for this long before opening the page makes a new one. */
const LIST_JOIN_DAYS = 45;
const AT_ONCE = 25;
const SIDE_BY_SIDE = 8;
export const MAX_SENDS = 3;
/** Between two messages of the AI to one person. */
export const GAP_MS = 24 * HOUR;
/** Somebody of the team is in the chat: the AI waits this long. */
const TEAM_MS = 2 * HOUR;

/** The next look: 6 AM, 12 PM, 6 PM and 12 AM in Bangkok, as in the cron. Pure. */
export const nextLook = (now: number): string => new Date(Math.floor((now + HOUR) / EVERY_MS) * EVERY_MS + EVERY_MS - HOUR).toISOString();

const MANILA = 8 * HOUR;
const DAY_FROM = 9;
const DAY_TO = 20;
/** Now, or 9 AM in Manila when it is night there. Pure. */
export function byDay(at: number): number {
   const local = new Date(at + MANILA);
   const h = local.getUTCHours();
   if (h >= DAY_FROM && h < DAY_TO) return at;
   const nine = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + (h >= DAY_TO ? 1 : 0), DAY_FROM);
   return nine - MANILA;
}

/** Never two messages closer than this (the same 12 hours as person_update_claim). */
const LEAST_MS = 12 * HOUR;
/**
 * When the next message goes: the last daytime moment before their chat closes, when there is one at least 12 hours after
 * our last message; else a day after it. Pure.
 */
export function nextSend(last: number, wrote: number | null): number {
   if (wrote !== null) {
      const closing = wrote + OPEN_MS - HOUR / 2;
      // Night in Manila by then: 7:30 PM the evening before.
      const morning = byDay(closing);
      const t = morning === closing ? closing : morning - 13.5 * HOUR;
      if (t - last >= LEAST_MS) return t;
   }
   return byDay(last + GAP_MS);
}
const ms = (iso: string | null | undefined): number | null => {
   const t = Date.parse(iso ?? '');
   return Number.isFinite(t) ? t : null;
};

async function inTurn<T, R>(list: readonly T[], size: number, run: (item: T) => Promise<R>): Promise<R[]> {
   const out: R[] = [];
   for (let i = 0; i < list.length; i += size) out.push(...(await Promise.all(list.slice(i, i + size).map(run))));
   return out;
}
const must = <T>(got: { data: T; error: { message: string } | null }): T => {
   if (got.error) throw new Error(got.error.message);
   return got.data;
};

// ── the look at everybody ──

type Saved = { read_at: string; new_others: number; people: SavedPerson[] };
export const lastBoard = async (svc: Svc, planned?: { before: string }): Promise<Saved | null> => {
   let q = svc.from('close_boards').select('read_at, new_others, people').order('read_at', { ascending: false }).limit(1);
   if (planned) q = q.eq('planned', true).lt('read_at', planned.before);
   return must(await q.maybeSingle()) as Saved | null;
};

const shown = (b: Saved, now: number): CloseBoard => ({
   readAt: b.read_at,
   nextAt: nextLook(now),
   newOthers: b.new_others,
   people: b.people.map(({ doneKeys: _keys, facts: _facts, ...p }): ClosePerson => p)
});
/** What the last look found. null = nobody looked yet. */
export const savedBoard = async (svc: Svc, now = Date.now()): Promise<CloseBoard | null> => {
   const b = await lastBoard(svc);
   return b ? shown(b, now) : null;
};

const messageOf = async (svc: Svc, id: string, now: number): Promise<{ step: string; message: Message } | null> => {
   const d = await draftUpdate(svc, id, now).catch(() => null);
   return d && d.ok && d.text && d.step ? { step: d.step, message: { text: d.text, button: d.button ?? null, ways: (d.ways ?? []) as string[], goesOn: true } } : null;
};
const quietOf = async (svc: Svc, ids: string[]): Promise<Map<string, QuietRow>> => {
   if (!ids.length) return new Map();
   const rows = await withCallOffer(svc, (must(await svc.rpc('quiet_rows', { p_users: ids })) ?? []) as QuietRow[]);
   return new Map(rows.map((r) => [r.user_id, r]));
};
/** Up to our yes or no the check on quiet applications follows up, or nobody does: paused, "not now", another question of ours is open. */
const goesOnFor = (stage: string, row: QuietRow | null): boolean =>
   !QUIET_STAGES.has(stage) || (!!row && !row.lost && !row.paused_id && [null, 'team_in_chat', 'signup_reminder'].includes(row.skip));

// ── "Write to everyone" ──
/** public.close_people_heard: when we last wrote, when anybody last wrote in the chat, and whether they wait for our answer or want no loan. */
export type Heard = { heard_at: string | null; talk_at: string | null; stop: boolean };
/** At most one message in 20 hours, whoever of us sent it. */
const HEARD_MS = 20 * HOUR;
/** They are writing with us right now. */
const TALK_MS = 2 * HOUR;
const heardOf = async (svc: Svc, ids: string[]): Promise<Record<string, Heard>> =>
   ids.length ? ((must(await svc.rpc('close_people_heard', { p_users: ids })) as Record<string, Heard> | null) ?? {}) : {};
/** One press for many people keeps to the rules of a timer. `ways` = what is open for that. Not known when we last wrote = not in it. Pure. */
export function forAll(o: { goesOn: boolean; ways: { messenger: boolean; push: boolean; email: boolean }; heard: Heard | undefined }, now: number): ForAll {
   if (!o.heard || o.heard.stop || !o.goesOn) return 'card';
   if (now - (ms(o.heard.heard_at) ?? 0) < HEARD_MS || now - (ms(o.heard.talk_at) ?? 0) < TALK_MS) return 'lately';
   return o.ways.messenger || o.ways.push || o.ways.email ? 'yes' : 'card';
}
/** Asked again right before each message: on the newest list as somebody nobody writes to, still their turn, and not told since. */
export async function forAllNow(svc: Svc, userId: string, l: Look, now: number): Promise<ForAll> {
   const card = (await lastBoard(svc))?.people.find((p) => p.userId === userId);
   const theirs = !!l.path && l.path.whose === 'them' && !['closed', 'active'].includes(l.path.stage ?? '');
   if (!card || !theirs || card.plan.doer !== 'them' || !card.message || card.message.all === 'card') return 'card';
   return forAll({ goesOn: card.message.goesOn, ways: timerWays(l, now), heard: (await heardOf(svc, [userId]))[userId] }, now);
}
export const REFUSED_ALL = { lately: 'heard_lately', card: 'own_card' } as const;

/** Signed up yesterday or today and not on the list. */
const newOthersOf = async (svc: Svc, listed: readonly string[], now: number): Promise<number> => {
   const rows = must(
      await svc.from('users').select('id, user_role').is('is_test', false).gte('created_at', new Date(newFrom(now)).toISOString()).limit(1000)
   ) as Array<{ id: string; user_role: string | null }> | null;
   return (rows ?? []).filter((u) => u.user_role !== 'lender' && u.user_role !== 'affiliate' && !listed.includes(u.id)).length;
};
/** One of ours told them in the last 12 hours: the button would send nothing (person_update_claim). */
const LATELY_MS = 12 * HOUR;

/** One row of the list. path = the facts for their dots, when the list brought them along (public.admin_stuck_page). */
type Listed = StuckPerson & { path?: PathFacts | null };
async function everybody(svc: Svc, now: number): Promise<{ all: Listed[]; people: Listed[] }> {
   const ask = (fn: string) => svc.rpc(fn, { p_days: LIST_JOIN_DAYS });
   const whole = await ask('admin_stuck_page');
   // PGRST202 = a database without it: the list alone, and pathsOf asks for the dots. Any other fault is a fault.
   const all = must(whole.error?.code === 'PGRST202' ? await ask('admin_stuck_people') : whole) as Listed[] | null;
   // Anything but a list is a fault: it must not read as "nobody is close".
   if (!Array.isArray(all)) throw new Error('The database sent no list.');
   return { all, people: all.filter((p) => onBoard(p, now)) };
}
/** The dots of these people: from the list, and asked for whoever came without. */
async function pathsOf(svc: Svc, people: readonly Listed[]): Promise<Map<string, PathFacts>> {
   const here = people.flatMap((p) => (p.path ? [p.path] : []));
   const ids = people.filter((p) => !p.path).map((p) => p.user_id);
   const parts = Array.from({ length: Math.ceil(ids.length / AT_ONCE) }, (_, i) => ids.slice(i * AT_ONCE, (i + 1) * AT_ONCE));
   const paths = await Promise.all(parts.map(async (p) => must(await svc.rpc('admin_people_paths', { p_users: p })) as PathFacts[]));
   return new Map([...here, ...paths.flat()].map((f) => [f.user_id, f]));
}
const switchOn = async (svc: Svc, key: string): Promise<boolean> => {
   try {
      const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', key).maybeSingle();
      return String(data?.value ?? '').trim().toLowerCase() === 'on';
   } catch {
      return false;
   }
};
/** Requests nobody funded for 24 hours: a line on their card (boardWaits.ts). Nobody on the board = nothing is read. Never throws. */
async function boardWaits(svc: Svc, all: readonly Listed[], now: number): Promise<void> {
   const ids = all.filter((p) => p.stage === 'board').map((p) => p.user_id);
   if (!ids.length || !(await switchOn(svc, 'board_card_waits'))) return;
   console.log('board cards:', await markBoardWaits(svc, await readReadyFacts(svc, ids), now));
}
/** The Telegram post about the queue (queuePost.ts), without the cards. Dry = only its text; `ready` = with the ready part, also while that is off. */
export async function queueOnly(svc: Svc, dry: boolean, now = Date.now(), ready = false): Promise<QueuePost | string | null> {
   const { all, people } = await everybody(svc, now);
   const pathBy = await pathsOf(svc, people);
   if (!dry) return await postQueue(svc, all, pathBy, now);
   const facts = ready || (await switchOn(svc, 'queue_ready_part')) ? await readReadyFacts(svc, readyIds(all)) : [];
   return queuePost(all, pathBy, now, '', facts);
}

/** Reads everybody again. `planned` = one of the four a day: what moved is always told since the planned one before. */
export async function lookAtAll(svc: Svc, o: { planned?: boolean; save?: boolean } = {}, now = Date.now()): Promise<CloseBoard> {
   // Before the rest is read: dots and words are the slow part.
   const { all, people } = await everybody(svc, now);
   const ids = people.map((p) => p.user_id);
   const [pathBy, extra, follows, before, quiet, heard] = await Promise.all([
      // The queue goes to Telegram with the same read, before the cards: a card that fails does not take it along.
      pathsOf(svc, people).then(async (found) => {
         if (o.planned && o.save !== false) {
            console.log('queue post:', await postQueue(svc, all, found, now));
            await boardWaits(svc, all, now);
         }
         return found;
      }),
      svc.rpc('close_people_extra', { p_users: ids }).then((r: { data: unknown; error: { message: string } | null }) => must(r) as Record<string, Extra>),
      followsOf(svc, ids),
      // Half an hour of room: a planned look is never compared with itself.
      lastBoard(svc, { before: new Date(now - HOUR / 2).toISOString() }),
      quietOf(svc, people.filter((p) => QUIET_STAGES.has(p.stage)).map((p) => p.user_id)),
      heardOf(svc, ids)
   ]);
   const was = new Map((before?.people ?? []).map((p) => [p.userId, p.doneKeys]));
   const inputs = await inTurn(people.filter((p) => pathBy.has(p.user_id)), SIDE_BY_SIDE, async (person): Promise<CardInput> => {
      const path = pathBy.get(person.user_id) as PathFacts;
      const more = extra?.[person.user_id];
      const row = quiet.get(person.user_id) ?? null;
      const follow = follows.get(person.user_id) ?? null;
      const following = !!follow && !follow.ended_at;
      const words = person.whose === 'us' || following ? null : await messageOf(svc, person.user_id, now);
      const auto = autoFor(person, path, more?.auto, firstOf(nameOf(person)), now, { row, step: words?.step ?? null });
      const told = ms(path.update?.at);
      const goesOn = goesOnFor(person.stage, row);
      const sent = words?.message.ways ?? [];
      const open = sent.includes('Messenger') && now - (ms(path.wrote_at) ?? 0) < OPEN_MS;
      const ways = { messenger: open, push: sent.includes('push'), email: sent.includes('email') || (!open && person.reach?.email === true) };
      return {
         person,
         path,
         extra: more,
         follow,
         auto,
         // With the AI on it, the button only says "now instead of later": not when they heard from us a moment ago.
         message: words && !(auto && told !== null && now - told < LATELY_MS) ? { ...words.message, goesOn, all: forAll({ goesOn, ways, heard: heard[person.user_id] }, now) } : null,
         stopped: row?.paused_id ? 'paused' : row?.lost ? 'lost' : null,
         before: was.get(person.user_id) ?? null
      };
   });
   const cards = closeBoard(inputs, now);
   const saved: Saved = { read_at: new Date(now).toISOString(), new_others: await newOthersOf(svc, cards.map((c) => c.userId), now), people: cards };
   if (o.save !== false) {
      must(await svc.from('close_boards').insert({ ...saved, planned: o.planned === true }));
      // Names and jobs: not kept longer than needed.
      await svc.from('close_boards').delete().lt('read_at', new Date(now - 72 * HOUR).toISOString());
   }
   return shown(saved, now);
}

// ── "Let the AI do it" ──

type FollowRow = Follow & { started_by: string | null; step: string | null; last_sent_at: string | null };
const FOLLOW = 'user_id, started_by, started_by_name, started_at, step, sent, max_sends, last_sent_at, next_at, ended_at, end_reason';
async function followsOf(svc: Svc, ids: string[]): Promise<Map<string, FollowRow>> {
   if (!ids.length) return new Map();
   const rows = must(await svc.from('ai_follow').select(FOLLOW).in('user_id', ids)) as FollowRow[] | null;
   return new Map((rows ?? []).map((r) => [r.user_id, r]));
}
const setFollow = async (svc: Svc, userId: string, set: Record<string, unknown>) =>
   must(await svc.from('ai_follow').update({ ...set, updated_at: new Date().toISOString() }).eq('user_id', userId));

/** Starts it: the first message goes out now, with the words the team saw on the card. */
/** `everyone` = one press for many people: never to somebody who heard from us lately, and by a timer's ways. */
export async function startFollow(svc: Svc, userId: string, text: string, by: By, out: UpdateSenders = senders, now = Date.now(), everyone = false) {
   const l = await lookAt(svc, userId);
   const words = l ? updateWords(l, now) : null;
   if (!l || !words) return { ok: false as const, reason: l ? 'nothing_to_say' : 'no_person' };
   // They did something since the card was made: the words on it are about a step that is over.
   if (words.text !== text.trim()) return { ok: false as const, reason: 'moved_on' };
   if (everyone) {
      const may = await forAllNow(svc, userId, l, now);
      if (may !== 'yes') return { ok: false as const, reason: REFUSED_ALL[may] };
   }
   const sent = await sendUpdate(svc, userId, { step: words.step, text, everyone }, by, out, now);
   // Before our yes or no the check on quiet applications goes on by itself, whoever sent the last one. Not two of them.
   if (QUIET_STAGES.has(l.path?.stage ?? '')) {
      if (!sent.ok) return sent;
      const row = (await quietOf(svc, [userId])).get(userId);
      const next = nextQuiet(row, now);
      return { ok: true as const, ways: 'ways' in sent ? sent.ways : [], at: next ? new Date(next.at).toISOString() : null };
   }
   // Told in the last 12 hours by one of us: nothing goes out twice, and the AI takes over from there.
   if (!sent.ok && sent.reason !== 'already_told') return sent;
   const next = nextSend(now, ms(l.path?.wrote_at));
   must(
      await svc.from('ai_follow').upsert({
         user_id: userId,
         started_by: by.id,
         started_by_name: by.name,
         started_at: new Date(now).toISOString(),
         step: words.step,
         sent: 1,
         max_sends: MAX_SENDS,
         last_sent_at: new Date(now).toISOString(),
         next_at: new Date(next).toISOString(),
         ended_at: null,
         end_reason: null,
         updated_at: new Date(now).toISOString()
      })
   );
   return { ok: true as const, ways: 'ways' in sent ? sent.ways : [], at: new Date(next).toISOString() };
}
export const stopFollow = async (svc: Svc, userId: string, now = Date.now()) => {
   await setFollow(svc, userId, { ended_at: new Date(now).toISOString(), end_reason: 'stopped', next_at: null });
   return { ok: true as const };
};

export type Next = { do: 'end'; reason: 'done' | 'closed' | 'wrote_back' | 'no_answer' } | { do: 'wait'; until: number } | { do: 'send'; count: number };
/** What our chat reader (stuckChats.ts) said about their Messenger chat: up to when it read, and a problem it found. */
export type ChatRead = { read_to: string | null; problem: string | null; problem_at: string | null; answered: boolean | null } | null;
/** What the timer does with one person now. Pure: what they did and what we may send is asked before. */
export function nextFor(
   f: Pick<FollowRow, 'step' | 'sent' | 'max_sends' | 'last_sent_at'>,
   l: Look | null,
   step: string | null,
   chat: ChatRead,
   now: number
): Next {
   if (!l?.path || l.path.stage === 'closed') return { do: 'end', reason: 'closed' };
   if (l.path.stage === 'active') return { do: 'end', reason: 'done' };
   const last = ms(f.last_sent_at) ?? 0;
   const wrote = ms(l.path.wrote_at);
   // They wrote back. "Ok, tomorrow" is no reason to stop; a question or a problem is for a person, the AI does not talk over it.
   if (wrote !== null && wrote > last) {
      const read = ms(chat?.read_to);
      if (read === null || read < wrote) {
         if (now - wrote < 3 * HOUR) return { do: 'wait', until: now + HOUR };
         return { do: 'end', reason: 'wrote_back' };
      }
      if (chat?.problem && chat.problem !== 'none' && !chat.answered) return { do: 'end', reason: 'wrote_back' };
   }
   // Our turn, nothing to tell them, or back at a step the check on quiet applications has: look again later.
   if (!step || QUIET_STAGES.has(l.path.stage ?? '') || l.path.whose === 'us' || l.path.whose === 'system' || owedPapers(l, step).length) return { do: 'wait', until: now + EVERY_MS };
   const count = step === f.step ? f.sent : 0;
   if (count >= f.max_sends) return { do: 'end', reason: 'no_answer' };
   const due = nextSend(last, wrote);
   if (now < due) return { do: 'wait', until: due };
   const day = byDay(now);
   return day > now ? { do: 'wait', until: day } : { do: 'send', count: count + 1 };
}

type RunDeps = { out: UpdateSenders; teamIn: typeof teamStepIn };
/** The timer: everybody whose next message is due. One person failing never stops the others. */
export async function runFollows(svc: Svc, o: { dry?: boolean } = {}, deps: RunDeps = { out: senders, teamIn: teamStepIn }, now = Date.now()) {
   const rows = must(
      await svc.from('ai_follow').select(FOLLOW).is('ended_at', null).lte('next_at', new Date(now).toISOString()).order('next_at').limit(20)
   ) as FollowRow[] | null;
   const did: Array<{ user_id: string; did: string }> = [];
   for (const f of rows ?? []) {
      try {
         did.push({ user_id: f.user_id, did: await followOne(svc, f, o.dry === true, deps, now) });
      } catch (err) {
         console.error('close people: follow failed', err instanceof Error ? err.message : err);
         if (!o.dry) await setFollow(svc, f.user_id, { next_at: new Date(now + HOUR).toISOString() }).catch(() => undefined);
         did.push({ user_id: f.user_id, did: 'failed' });
      }
   }
   return did;
}

async function followOne(svc: Svc, f: FollowRow, dry: boolean, deps: RunDeps, now: number): Promise<string> {
   const l = await lookAt(svc, f.user_id);
   const words = l ? updateWords(l, now) : null;
   const chat = must(await svc.from('stuck_chats').select('read_to, problem, problem_at, answered').eq('user_id', f.user_id).maybeSingle()) as ChatRead;
   const next = nextFor(f, l, words?.step ?? null, chat, now);
   const wait = async (until: number, why: string) => {
      if (!dry) await setFollow(svc, f.user_id, { next_at: new Date(until).toISOString() });
      return why;
   };
   const end = async (reason: string) => {
      if (!dry) await setFollow(svc, f.user_id, { ended_at: new Date(now).toISOString(), end_reason: reason, next_at: null });
      return `ended: ${reason}`;
   };
   if (next.do === 'end') return end(next.reason);
   if (next.do === 'wait') return wait(next.until, 'waits');
   if (!l || !words) return wait(now + EVERY_MS, 'nothing to say');

   const psid = l.person.psid ?? null;
   if (psid && (await deps.teamIn(svc, psid, new Date(now - TEAM_MS).toISOString()))) return wait(now + TEAM_MS, 'the team is in the chat');
   // From a timer: only while Facebook lets everybody write. After that a notification or an email.
   const wrote = ms(l.path?.wrote_at);
   const plan = timerWays(l, now);
   if (!plan.messenger && !plan.push && !plan.email) return end('no_way');
   if (dry) return `would send number ${next.count}`;

   const key = `ai_follow:${words.step}`;
   const contact = psid ?? f.user_id;
   if (!(await sayOnce(svc, contact, key, DAY_MIN - 120))) return wait(now + GAP_MS / 2, 'said already');
   const text = reminderText(words, next.count);
   const id = must(await svc.rpc('person_update_claim', { p_user: f.user_id, p_step: words.step, p_body: text, p_by: f.started_by, p_by_name: 'our AI' }));
   if (!id) return wait(now + GAP_MS / 2, 'told in the last 12 hours');
   const took = await deliver(svc, f.user_id, l, { ...words, whole: true }, text, { plan, humanAgent: false }, deps.out);
   must(await svc.rpc('person_update_sent', { p_id: id, p_ways: took }));
   if (!took.length) {
      await unsay(svc, contact, key);
      return end('no_way');
   }
   await setFollow(svc, f.user_id, {
      step: words.step,
      sent: next.count,
      last_sent_at: new Date(now).toISOString(),
      next_at: new Date(nextSend(now, wrote)).toISOString()
   });
   return `sent number ${next.count}`;
}
