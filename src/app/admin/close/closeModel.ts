import type { CloseBoard, ClosePerson } from '../../../../supabase/functions/_shared/closePeople';

// The thinking behind "Who is close to a loan" (close/CloseBox.tsx): which of four things a card shows, the sentence on
// top, and times in the viewer's own words. Pure.

/** ai = being done, nobody has to act. you = one button for us. ask = one press lets the AI do it. none = no way to reach them. */
export type CardKind = 'ai' | 'you' | 'ask' | 'none';
/** What somebody pressed here since the list was worked out: the list itself does not know it yet. */
/** What somebody pressed here, and when: the list may have been worked out before the press and not know it yet. */
export type Local = { at: 'started'; when: string | null; pressed: number } | { at: 'stopped'; pressed: number };
export type Note = { tone: 'good' | 'bad'; words: string };

export const canSend = (p: ClosePerson) => !!p.message && p.message.ways.length > 0;

/** `plan.doer` decides. `follow` only adds "Sent 1 of 3" and the way to stop; a press here counts until the list knows it. */
export function kindOf(p: ClosePerson, local?: Local): CardKind {
   if (local?.at === 'started') return 'ai';
   if (p.plan.doer === 'you') return 'you';
   // Stopped by hand: the plan the list still carries ("the AI reminds …") is over.
   if (p.plan.doer === 'ai' && local?.at !== 'stopped') return 'ai';
   return canSend(p) ? 'ask' : 'none';
}

/** In "Write to everyone": nobody writes to them, and the server says they may get one now. */
export const inAll = (p: ClosePerson, local?: Local) => !local && p.plan.doer === 'them' && canSend(p) && p.message?.all === 'yes';

/** Who is not in "Write to everyone", and why. Together with the ones who are: the whole list. */
export type AllCount = { ai: number; you: number; lately: number; other: number };
export function leftOutOf(people: ClosePerson[], locals: Record<string, Local>): AllCount {
   const out: AllCount = { ai: 0, you: 0, lately: 0, other: 0 };
   for (const p of people) {
      const local = locals[p.userId];
      if (inAll(p, local)) continue;
      const kind = kindOf(p, local);
      if (kind === 'ai' || kind === 'you') out[kind] += 1;
      else if (p.message?.all === 'lately') out.lately += 1;
      else out.other += 1;
   }
   return out;
}
/** "Not in it: our AI is already on 17. 12 heard from us in the last 20 hours." '' = everybody is in it. */
export function leftOutWords(out: AllCount, aiName: string): string {
   const parts = [
      out.ai ? `${aiName} is already on ${out.ai}.` : '',
      out.lately ? `${out.lately} heard from us in the last 20 hours.` : '',
      out.you ? `${out.you} wait${out.you === 1 ? 's' : ''} for you.` : '',
      out.other ? `${out.other} can’t get one from here, their card says why.` : ''
   ].filter(Boolean);
   return parts.length ? `Not in it: ${parts.join(' ')}` : '';
}

/** "It goes to 27 by email or phone notification, and to 1 by Messenger." Most people on the list never opened a chat with us. */
export function goesByWords(people: ClosePerson[]): string {
   const chat = people.filter((p) => p.message?.ways.includes('Messenger')).length;
   const other = people.length - chat;
   if (!chat) return 'It goes by email or phone notification: they have no Messenger chat with us.';
   if (!other) return 'It goes by Messenger, or by email when their chat is closed.';
   return `It goes to ${other} by email or phone notification, and to ${chat} by Messenger.`;
}

/** Said before many phones ring at night. null = it is day in the Philippines (9 AM to 8 PM). */
export function nightWords(now: number): string | null {
   const manila = { timeZone: 'Asia/Manila' } as const;
   const hour = Number(new Date(now).toLocaleTimeString('en-GB', { ...manila, hour: '2-digit' }).slice(0, 2));
   if (hour >= 9 && hour < 20) return null;
   return `It is ${new Date(now).toLocaleTimeString('en-US', { ...manila, hour: 'numeric', minute: '2-digit' })} in the Philippines now. Better after 9 AM.`;
}

/** After a new look, keep only what was pressed after that look was worked out: an older look cannot know it. */
export function keepLocals(locals: Record<string, Local>, readAt: string | undefined): Record<string, Local> {
   const read = readAt ? Date.parse(readAt) : NaN;
   if (Number.isNaN(read)) return {};
   return Object.fromEntries(Object.entries(locals).filter(([, local]) => local.pressed > read));
}

/** The server writes "The AI …": say the name the team knows it by. */
export const aiWords = (line: string, aiName: string) => cap(line.replace(/\b[Tt]he AI\b/g, aiName));

const DAY = 86_400_000;
const dayStart = (t: number) => new Date(t).setHours(0, 0, 0, 0);
const clock = (t: number) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(':00', '');

/** "2 hours ago". Words that are not a time come back as they are. */
export function agoWords(value: string, now: number): string {
   const t = Date.parse(value);
   if (Number.isNaN(t)) return value;
   const min = Math.max(0, Math.round((now - t) / 60_000));
   if (min < 1) return 'just now';
   if (min < 60) return `${min} minute${min === 1 ? '' : 's'} ago`;
   const hours = Math.round(min / 60);
   if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
   const days = Math.round(hours / 24);
   return `${days} day${days === 1 ? '' : 's'} ago`;
}

/** "today, 6 PM", "tomorrow, 9 AM", "Monday, 9 AM", "Jan 3, 9 AM": in the viewer's own time. A time that passed = "2 hours ago". */
/** Still to come. Words instead of a time ("tonight") count as to come. */
export const isAhead = (value: string, now: number): boolean => !(Date.parse(value) < now - 60_000);

export function whenWords(value: string, now: number): string {
   const t = Date.parse(value);
   if (Number.isNaN(t)) return value;
   if (t < now - 60_000) return agoWords(value, now);
   const days = Math.round((dayStart(t) - dayStart(now)) / DAY);
   const day =
      days === 0
         ? 'today'
         : days === 1
           ? 'tomorrow'
           : days < 7
             ? new Date(t).toLocaleDateString('en-US', { weekday: 'long' })
             : new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
   return `${day}, ${clock(t)}`;
}

const ZONE = 'Asia/Bangkok';
const zoneDay = (t: number) => Date.parse(new Date(t).toLocaleDateString('en-CA', { timeZone: ZONE }));
/** When they signed up, on the team's clock (Bangkok): "today, 8:23 AM", "yesterday, 9 PM". */
export function joinedWords(value: string, now: number): string {
   const t = Date.parse(value);
   if (Number.isNaN(t)) return value;
   const days = Math.round((zoneDay(now) - zoneDay(t)) / DAY);
   const day =
      days <= 0
         ? 'today'
         : days === 1
           ? 'yesterday'
           : new Date(t).toLocaleDateString('en-US', { timeZone: ZONE, month: 'short', day: 'numeric' });
   return `${day}, ${new Date(t).toLocaleTimeString('en-US', { timeZone: ZONE, hour: 'numeric', minute: '2-digit' }).replace(':00', '')}`;
}

/** "our AI" at the start of a sentence. */
export const cap = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

export type Counts = { you: number; press: number; ai: number };
export function countsOf(people: ClosePerson[], locals: Record<string, Local>): Counts {
   const counts: Counts = { you: 0, press: 0, ai: 0 };
   for (const p of people) {
      const kind = kindOf(p, locals[p.userId]);
      if (kind === 'you') counts.you += 1;
      else if (kind === 'ai') counts.ai += 1;
      else if (kind === 'ask' && p.lane === 'now') counts.press += 1;
   }
   return counts;
}

/** "3 need you. 2 need one press. Claude is doing 9." */
export function headline(counts: Counts, aiName: string): string {
   const parts = [
      counts.you ? `${counts.you} need${counts.you === 1 ? 's' : ''} you.` : '',
      counts.press ? `${counts.press} need${counts.press === 1 ? 's' : ''} one press.` : '',
      counts.ai ? `${cap(aiName)} is doing ${counts.ai}.` : ''
   ].filter(Boolean);
   return parts.length ? parts.join(' ') : 'Nothing to do right now.';
}

/** "Checked 2 hours ago. Next check: today, 6 PM." */
export function checkedWords(board: CloseBoard, now: number): string {
   const next = Date.parse(board.nextAt);
   const nextWords = !Number.isNaN(next) && next <= now ? 'A new check is due.' : `Next check: ${whenWords(board.nextAt, now)}.`;
   return `Checked ${agoWords(board.readAt, now)}. ${nextWords}`;
}

/** The same four soft colours for the same person every time, so faces without a photo still differ. */
/**
 * "$10 for school" → the amount for the corner and "Loan for school" for the line under their job. In one piece in the
 * corner it pushed the name into a column two letters wide. Pure.
 */
export function wantsParts(wants: string | null): { amount: string | null; what: string | null } {
   const [, amount, what] = /^(\$[\d.,]+)?\s*(.*)$/.exec(wants?.trim() ?? '') ?? [];
   return { amount: amount || null, what: what ? `Loan ${what.charAt(0).toLowerCase()}${what.slice(1)}` : null };
}

export const tintOf = (userId: string) => [...userId].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 4;

export const readyQuestions = (first: string) => [
   `What is left for ${first}?`,
   `Why has ${first} not finished?`,
   `Write a short message to ${first}`
];
