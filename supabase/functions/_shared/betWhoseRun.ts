// Runs betWhose.ts: loads what we have about one person, asks the AI, checks the answer and keeps it (public.bet_whose).
//
//   by itself     messenger-stuck-alerts { "bet_whose": true }, its own job every 5 minutes: somebody with betting wrote or
//                 sent something new. Also somebody we said no to
//   in the posts  whoseNow(): the betting post (proofBets.ts), the answer to "who made the payments" (proofRequests.ts) and
//                 the post when every betting question is answered (bettingGoalRun.ts)
//
// Nobody is approved, turned down or written to. `dry: true` with `ids` (users) saves nothing and gives back what it read.
// Switch: telegram_bot_settings.bet_whose_since; no row = off.
import type { HistoryDoc } from './agentProof.ts';
import { type Link, type Screen, talkOf } from './betTalk.ts';
import type { Line } from './bettingGoal.ts';
import {
   betFacts,
   type BetFacts,
   saysNothing,
   settleWhose,
   type Whose,
   WHOSE_PROMPT,
   whoseInput,
   whoseLines,
   whoseNote,
   whoseRows
} from './betWhose.ts';
import { askTwice, readChat } from './chatAnswers.ts';
import { loadAccountHolderName } from './documentScans.ts';
import type { PageMessage } from './metaConversation.ts';
import { whoseName } from './notAddingUp.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
const DAY = 86_400_000;
const CHAT_DAYS = 45;
const MAX_LINES = 90;

type Loaded = {
   on: boolean;
   merchants: string[];
   contact: string | null;
   news_at: string | null;
   before: { whose: Whose | null; seen: string | null } | null;
   docs: Array<HistoryDoc & { type: string | null; holder: string | null }>;
};
export type WhoseDeps = {
   read: (svc: Svc, contactId: string) => Promise<PageMessage[] | null>;
   ai: (feature: string, system: string, user: string) => Promise<unknown>;
   name: (svc: Svc, userId: string) => Promise<string | null>;
};
const real: WhoseDeps = {
   read: readChat,
   ai: (feature, system, user) => askTwice(feature, system, user),
   name: (svc, userId) => loadAccountHolderName(svc, userId)
};
export type WhoseRead = { off?: true; facts?: BetFacts; whose?: Whose | null; talk?: Line[]; same?: boolean };

const one = async (q: PromiseLike<{ data: unknown; error: { message: string } | null }>) => {
   const { data, error } = await q;
   if (error) throw new Error(error.message);
   return data;
};
const NO_SCREEN: Screen = {
   id: '',
   name: null,
   user_id: '',
   team_decision: null,
   grade: null,
   asks: null,
   followup_questions: null,
   followup_answers: null,
   followup_sent_at: null,
   auto_check: null,
   intake_reads: null
};

/** The words they told us about it before stay, also when the chat has moved on. Pure. */
export const withEarlier = (talk: Line[], before: Whose | null | undefined): Line[] => {
   const flat = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
   const gone = (before?.said ?? []).filter((q) => !talk.some((l) => l.who === 'them' && flat(l.text).includes(flat(q.words))));
   return [...gone.map((q) => ({ n: 0, who: 'them' as const, where: q.where, at: q.at, text: q.words })), ...talk].map((l, i) => ({
      ...l,
      n: i + 1
   }));
};

const hash = async (s: string) =>
   [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

/** One person. Throws when something can't be read: half a read is never saved as an answer. */
export const readWhose = async (
   svc: Svc,
   userId: string,
   o: { dry?: boolean; now?: number } = {},
   deps: WhoseDeps = real
): Promise<WhoseRead> => {
   const now = o.now ?? Date.now();
   const got = (await one(svc.rpc('bet_whose_load', { p_user: userId }))) as Loaded | null;
   if (!got || (!got.on && !o.dry)) return { off: true };
   const [screen, links, own, messages] = await Promise.all([
      one(
         svc
            .from('pre_screenings')
            .select(
               'id, name, user_id, team_decision, grade, asks, followup_questions, followup_answers, followup_sent_at, auto_check, intake_reads, graded_at'
            )
            .eq('user_id', userId)
            .not('graded_at', 'is', null)
            .order('graded_at', { ascending: false })
            .limit(1)
            .maybeSingle()
      ),
      one(
         svc
            .from('proof_requests')
            .select('id, items, answers, status, created_at, sent_at, submitted_at, expires_at, submit_count, ai_ask, ai_read')
            .eq('user_id', userId)
            .gt('created_at', new Date(now - 120 * DAY).toISOString())
            .order('created_at', { ascending: true })
      ),
      deps.name(svc, userId),
      got.contact ? deps.read(svc, got.contact) : []
   ]);
   if (!messages) throw new Error('chat not readable');
   const s = screen as (Screen & { graded_at: string }) | null;
   const chat = messages.filter((m) => m.text?.trim() && Date.parse(m.at) > now - CHAT_DAYS * DAY);
   const talk = withEarlier(
      talkOf(s ?? NO_SCREEN, (links ?? []) as Link[], chat, s?.graded_at ?? new Date(now).toISOString()).slice(-MAX_LINES),
      got.before?.whose
   );
   // Betting in a history that carries another person's name is not on this account.
   const docs = got.docs.filter((d) => whoseName(d.holder, d.type, own) !== 'other');
   const facts = betFacts(whoseRows(docs, got.merchants, own ? [own] : []));
   const news = got.news_at ?? new Date(now).toISOString();
   const save = (whose: Whose | null, seen: string, note: string | null) =>
      one(svc.rpc('bet_whose_save', { p_user: userId, p_facts: facts, p_whose: whose, p_seen: seen, p_read_to: news, p_note: note }));

   // Only their words and the facts: a "thank you" of ours is nothing new.
   const seen = await hash(JSON.stringify([facts, talk.filter((l) => l.who === 'them').map((l) => l.text)]));
   if (!o.dry && got.before?.seen === seen && got.before.whose) {
      await save(got.before.whose, seen, null);
      return { facts, whose: got.before.whose, same: true };
   }
   // No betting line with a name in what we can read, and not a word from them: there is nothing to say.
   if (!facts.bets.n && !facts.back.n && !talk.some((l) => l.who === 'them')) {
      if (!o.dry) await save(null, seen, null);
      return { facts, whose: null, talk };
   }
   const whose = settleWhose(await deps.ai('bet_whose', WHOSE_PROMPT, whoseInput(facts, talk)), facts, talk);
   if (!whose) throw new Error('AI gave no usable answer');
   if (!o.dry) await save(whose, seen, whose.said.length ? whoseNote(whose, facts) : null);
   return { facts, whose, talk };
};

/** The lines for a post that goes out now. Empty when it is off, takes too long or fails: a post never waits for this. */
export const whoseNow = async (
   svc: Svc,
   userId: string,
   o: { dry?: boolean; ms?: number } = {},
   deps: WhoseDeps = real
): Promise<string[]> => {
   let timer: ReturnType<typeof setTimeout> | undefined;
   const late = new Promise<null>((done) => (timer = setTimeout(() => done(null), o.ms ?? 70_000)));
   try {
      const r = await Promise.race([readWhose(svc, userId, o, deps), late]);
      return r?.whose && r.facts && !saysNothing(r.whose) ? whoseLines(r.whose, r.facts, true) : [];
   } catch (err) {
      console.error('[bet whose] not in the post:', (err instanceof Error ? err.message : String(err)).slice(0, 160));
      return [];
   } finally {
      clearTimeout(timer);
   }
};

export type WhoseOptions = { dry?: boolean; ids?: string[]; limit?: number };
/** One run, one person after the other. `ids` = these people, due or not. Never throws for one person. */
export const runBetWhose = async (svc: Svc, o: WhoseOptions = {}, deps: WhoseDeps = real) => {
   if (o.dry && !o.ids?.length) return { ok: false, reason: 'dry needs ids' };
   let due: Array<{ user_id: string; news_at: string | null }>;
   if (o.ids?.length) due = o.ids.slice(0, 10).map((user_id) => ({ user_id, news_at: null }));
   else {
      const { data, error } = await svc.rpc('bet_whose_due', { p_limit: o.limit ?? 4 });
      if (error) return { ok: false, reason: error.message };
      due = (data ?? []) as typeof due;
   }
   const people: Array<Record<string, unknown>> = [];
   for (const d of due) {
      try {
         const r = await readWhose(svc, d.user_id, { dry: o.dry }, deps);
         people.push({
            id: d.user_id,
            result: r.off ? 'off' : r.same ? 'same' : (r.whose?.result ?? 'none'),
            ...(o.dry
               ? { facts: r.facts, whose: r.whose, lines: r.whose && r.facts ? whoseLines(r.whose, r.facts) : [], talk: r.talk }
               : {})
         });
      } catch (err) {
         const why = (err instanceof Error ? err.message : String(err)).slice(0, 160);
         // Never their words in a log.
         console.error('[bet whose] not read:', why);
         people.push({ id: d.user_id, failed: why });
         if (!o.dry && d.news_at) await svc.rpc('bet_whose_failed', { p_user: d.user_id, p_news: d.news_at });
      }
   }
   return o.dry ? { ok: true, people } : { ok: true, looked: people.length, results: people.map((p) => p.result ?? 'failed') };
};
