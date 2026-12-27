// "The AI does this": what our own software already sends or does for a person by itself, and when. A card may only say so
// when it is really due AND can reach them, so this file leaves out whatever is not sure. The rules stay in the files named
// here; their times are imported, so a change there changes the card. What has no line here = nobody reminds them.
import { isDaytimeManila, nudgeDue } from './bookCallNudge.ts';
import type { Auto, AutoFacts, StuckPerson } from './closeBoard.ts';
import type { PathFacts } from './personPath.ts';
import { startNudgeDue } from './prescreenStartNudge.ts';
import { quietDue, type QuietKind, type QuietRow, TEAM_HOLD_MS, THEIR_STEPS } from './quietCheck.ts';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const ms = (iso: string | null | undefined): number | null => {
   const t = Date.parse(iso ?? '');
   return Number.isFinite(t) ? t : null;
};
/** The first daytime run of an hourly timer (at `minute` past) that `due` says yes to, in the next 7 days. Asks the
 *  reminder's own rule for every run, so the card can not disagree with it. null = none, or two runs of the last day should
 *  have sent it and did not: then something else holds it back and we do not promise it. Pure. */
export function nextRun(due: (at: number) => boolean, minute: number, now: number): number | null {
   const yes = (t: number) => isDaytimeManila(t) && due(t);
   let next = Math.floor(now / HOUR) * HOUR + minute * 60_000;
   if (next < now) next += HOUR;
   let missed = 0;
   for (let t = next - DAY; t < next; t += HOUR) if (yes(t)) missed += 1;
   if (missed >= 2) return null;
   for (let t = next; t < now + 7 * DAY; t += HOUR) if (yes(t)) return t;
   return null;
}

/** Up to our yes or no the check on quiet applications (quietCheck.ts) follows up by itself, every 30 minutes. After it: closeWork.ts. */
export const QUIET_STAGES = new Set(['interview_start', 'interview_open', 'asked', 'decision']);
/** What the check on quiet applications does next with them, and when. Runs at :22 and :52 by day. null = nothing. Pure. */
export function nextQuiet(r: QuietRow | null | undefined, now: number): { kind: QuietKind; at: number } | null {
   if (!r) return null;
   // One of the team wrote in the chat: it only waits, so it is not a reason to say "nobody does anything".
   const held = r.skip === 'team_in_chat';
   const row = held ? { ...r, skip: null } : r;
   // The last message to them is theirs, or a later one of ours: never too early.
   const from = held ? Math.max(now, (ms(r.out_at) ?? now) + TEAM_HOLD_MS) : now;
   const half = HOUR / 2;
   // Due at four runs in the last hours and still not sent: something else holds it back, so we do not promise it.
   let missed = 0;
   for (let t = Math.ceil((now - 4 * HOUR - 22 * 60_000) / half) * half + 22 * 60_000; t < now; t += half) if (isDaytimeManila(t) && quietDue(row, t, true).kind) missed += 1;
   if (missed >= 4 && !held) return null;
   for (let t = Math.ceil((from - 22 * 60_000) / half) * half + 22 * 60_000; t < now + 9 * DAY; t += half) {
      if (!isDaytimeManila(t)) continue;
      const due = quietDue(row, t, true);
      if (due.kind) return { kind: due.kind, at: t };
   }
   return null;
}

const when = (iso: string) =>
   new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));

/** What happens by itself for this person next. null = nothing we can promise. Pure. */
export function autoFor(p: StuckPerson, path: PathFacts, a: AutoFacts | null | undefined, first: string, now: number, quiet?: { row: QuietRow | null; step: string | null }): Auto | null {
   if (p.whose === 'us') return null;
   if (p.whose === 'system') return { line: `Our AI is reading what ${first} sent.`, at: null };
   const reach = p.reach ?? {};
   const wrote = ms(path.wrote_at);
   /** Will it arrive? Messenger only lets a timer write for 24 hours after they wrote. */
   const arrives = (at: number, email: boolean) =>
      reach.push === true || (email && reach.email === true) || (reach.messenger === true && wrote !== null && at < wrote + 23 * HOUR);

   if (p.blocker === 'call_booked') {
      const call = ms(path.call_at);
      return call !== null && call > now ? { line: `The AI reminds ${first} of the call on ${when(new Date(call).toISOString())} (Philippine time).`, at: null } : null;
   }
   const next = quiet?.step && THEIR_STEPS.has(quiet.step) ? nextQuiet(quiet.row, now) : null;
   if (next && next.kind !== 'lost' && (next.kind === 'pause' || arrives(next.at, true))) {
      const what =
         p.stage === 'interview_start' ? 'start the interview' : p.stage === 'interview_open' ? 'finish the interview' : p.stage === 'asked' ? 'answer our question' : 'do the next step';
      const line = {
         ask: `The AI reminds ${first} to ${what}.`,
         help: `The AI asks ${first} what stopped them, and if we can help.`,
         call: `The AI offers ${first} a call: most papers are in. On the call we say what is still missing.`,
         warn: `The AI asks ${first} one last time. No answer = a pause, not a no.`,
         pause: `The AI pauses this. ${first} did not answer. It opens again when they come back.`
      }[next.kind];
      return { line, at: new Date(next.at).toISOString() };
   }
   if (!a) return null;
   if (p.stage === 'interview_start' || p.stage === 'interview_open') {
      const u = { id: p.user_id, messenger_verified_at: a.connected_at ?? null, whatsapp_verified_at: null, prescreen_start_nudges: a.start_nudges ?? 0, prescreen_start_nudged_at: a.start_nudged_at ?? null };
      const at = nextRun((t) => startNudgeDue(u, false, t, wrote) !== null, 40, now);
      return at !== null && arrives(at, true) ? { line: `The AI reminds ${first} to ${p.stage === 'interview_start' ? 'start' : 'finish'} the interview.`, at: new Date(at).toISOString() } : null;
   }
   if (p.blocker === 'call_not_booked') {
      const row = { id: '', user_id: p.user_id, team_decided_at: a.good_at ?? null, book_nudges: a.book_nudges ?? 0, book_nudged_at: a.book_nudged_at ?? null };
      const at = nextRun((t) => nudgeDue(row, t) !== null, 20, now);
      return at !== null && arrives(at, false) ? { line: `The AI reminds ${first} to pick a time for the call.`, at: new Date(at).toISOString() } : null;
   }
   // The proof guard (20261215170000): it reminds, calls a last time, then takes the request away.
   const remove = ms(a.guard_remove_at);
   if (p.stage === 'papers' && remove !== null && remove > now)
      return { line: `The AI keeps asking ${first} for the papers. With no papers, it takes the request away on ${when(new Date(remove).toISOString())}.`, at: null };
   return null;
}
