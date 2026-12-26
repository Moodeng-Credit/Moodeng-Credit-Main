// Runs the goal of bettingGoal.ts: every betting question about an applicant answered, asked on Messenger until it is.
//
// messenger-stuck-alerts { "betting_goal": true }, its own job every 5 minutes, only when public.betting_goal_due() has
// somebody. `dry: true` with `ids` (pre-screenings) saves, sends and posts nothing and gives back what it would do.
//
// Nobody is approved or turned down here. The automatic follow-up loop (preScreeningAsk.ts) goes first: while it is on
// somebody, they are not in betting_goal_due.
//
// Switch: telegram_bot_settings.betting_goal_since = the time to start from; no row = off (in SQL).
import { adminUserUrl } from './adminCards.ts';
import { askedWords, type Picked, UNSURE_WORDS } from './agentProof.ts';
import { agentPicks, type AgentPicks, askAgent } from './agentProofAsk.ts';
import { isApplicantAsk } from './applicantAskWords.ts';
import {
   askText,
   CHECK_PROMPT,
   checkInput,
   type Ended,
   flagsAfter,
   foundIn,
   type Goal,
   goalAsks,
   goalList,
   keepChecked,
   LABEL,
   type Lang,
   type Line,
   linkAnswerText,
   linkParts,
   listed,
   type Matter,
   matterOf,
   type Move,
   nextMove,
   NO_ANSWER_MS,
   openGoals,
   type Part,
   READ_PROMPT,
   readInput,
   type Same,
   settleGoals,
   teamPost
} from './bettingGoal.ts';
import { askTwice, readChat } from './chatAnswers.ts';
import { postDiscord } from './discord.ts';
import { isAgentOpen, moneySeen } from './gamingAnswer.ts';
import type { PageMessage } from './metaConversation.ts';
import { daytimeBetween } from './preScreenLoop.ts';
import { sendMessengerMessage } from './sendpulse.ts';
import { sendTelegramMessage } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MAX_CHAT = 60;
const MAX_TRIES = 6;
const SORT_URL = 'https://moodeng.app/admin/new-applicants?view=sort';

type Due = { pre_screening_id: string; user_id: string; contact_id: string | null; last_wrote: string | null; news_at: string | null };
type Screen = {
   id: string;
   name: string | null;
   user_id: string;
   team_decision: string | null;
   grade: { answers?: unknown } | null;
   asks: Record<string, unknown> | null;
   followup_questions: Array<{ en?: string }> | null;
   followup_answers: Array<{ text?: string; at: string }> | null;
   followup_sent_at: string | null;
   auto_check: { flags?: unknown } | null;
   intake_reads: unknown;
};
type Link = {
   id: string;
   items: Array<{ id: string; kind: string; label: string }>;
   answers: Record<string, { text?: string }> | null;
   status: string;
   created_at: string;
   sent_at: string | null;
   submitted_at: string | null;
   expires_at: string;
   submit_count: number;
   ai_ask: { at?: string; list?: Array<{ id: string; en: string }>; answers?: Array<{ id: string; a: string; at: string }> } | null;
   ai_read: { lines?: string[] } | null;
};
type User = {
   username: string | null;
   display_name: string | null;
   preferred_locale: string | null;
   market: string | null;
   loan_access_status: string | null;
   blocked_for_good_at: string | null;
   ghosted_at: string | null;
   messenger_psid: string | null;
};
export type Saved = {
   pre_screening_id: string;
   user_id: string;
   link_id: string | null;
   matter: Matter | 'none';
   goals: Goal[];
   state: 'open' | 'asked' | 'done' | 'person';
   rounds: number;
   questions: number;
   asked_at: string | null;
   read_to: string | null;
   tries: number;
   retry_at: string | null;
   ended_at: string | null;
   told_at: string | null;
   updated_at: string;
};

const SIGNUP_ASKED: Record<string, string> = {
   freetime: 'What do you do in your free time?',
   freetime_money: 'Do you earn anything from that, or from online games or entertainment?',
   gaming: 'Do you play games, bet, or work as an agent for a betting site?'
};
type Rounds = Array<{ questions?: string[]; answers?: string[]; at?: string }>;
const roundsOf = (s: Screen): Rounds => (Array.isArray(s.asks?._followups) ? (s.asks!._followups as Rounds) : []);
const linkAt = (l: Link) => l.sent_at ?? l.created_at;

/** Everything both sides said about them, from every place, oldest first. Pure. */
export const talkOf = (s: Screen, links: Link[], chat: PageMessage[], gradedAt: string): Line[] => {
   const out: Array<Omit<Line, 'n'>> = [];
   const put = (who: Line['who'], where: string, at: string | null | undefined, text: string | null | undefined) => {
      if (text?.trim()) out.push({ who, where, at: at ?? gradedAt, text: text.trim().slice(0, 1500) });
   };
   for (const a of (Array.isArray(s.grade?.answers) ? s.grade!.answers : []) as Array<{ q?: string; transcript?: string; text?: string }>) {
      if (!a?.q || !SIGNUP_ASKED[a.q]) continue;
      put('us', 'sign-up', gradedAt, SIGNUP_ASKED[a.q]);
      put('them', 'sign-up', gradedAt, a.transcript ?? a.text);
   }
   const inChat = new Set(chat.map((m) => (m.text ?? '').trim()));
   for (const r of roundsOf(s)) {
      put('us', 'follow-up', r.at, (r.questions ?? []).join(' / '));
      for (const a of r.answers ?? []) if (!inChat.has(a.trim())) put('them', 'follow-up', r.at, a);
   }
   for (const l of links) {
      put('us', 'their page', linkAt(l), l.items.map((i) => i.label).join(' / '));
      for (const i of l.items) put('them', 'their page', l.submitted_at, l.answers?.[i.id]?.text);
      for (const q of l.ai_ask?.list ?? []) {
         const a = l.ai_ask?.answers?.find((x) => x.id === q.id);
         if (!a) continue;
         put('us', 'their page', l.ai_ask?.at, q.en);
         put('them', 'their page', a.at, a.a);
      }
   }
   for (const m of chat) put(m.fromPerson ? 'them' : 'us', 'Messenger', m.at, m.text);
   return out
      .map((l, i) => ({ l, i }))
      .sort((a, b) => (Date.parse(a.l.at) || 0) - (Date.parse(b.l.at) || 0) || a.i - b.i)
      .map(({ l }, i) => ({ n: i + 1, ...l }));
};

/** The last thing anybody here asked them in the chat. Pure. */
const lastAsked = (chat: PageMessage[]): number | null => {
   const at = chat.filter((m) => !m.fromPerson && m.text?.includes('?')).map((m) => Date.parse(m.at));
   return at.length ? Math.max(...at) : null;
};
/** A person typing in the Page inbox on their phone: Meta marks it "mobile", what our code sends is "web". Pure. */
const teamTyped = (chat: PageMessage[]): number | null => {
   const at = chat.filter((m) => !m.fromPerson && m.source === 'mobile').map((m) => Date.parse(m.at));
   return at.length ? Math.max(...at) : null;
};

export type GoalDeps = {
   read: (svc: Svc, contactId: string) => Promise<PageMessage[] | null>;
   ai: (feature: string, system: string, user: string) => Promise<unknown>;
   send: (contactId: string, text: string) => Promise<{ ok: boolean; reason?: string }>;
   post: (svc: Svc, text: string, userId: string, username: string | null) => Promise<void>;
   /** An agent who said it all shows it with receipts (agentProof.ts): which payments, and the link. */
   picks: (svc: Svc, userId: string) => Promise<AgentPicks>;
   askProof: (svc: Svc, userId: string, picked: Picked) => Promise<boolean>;
};
const real: GoalDeps = {
   read: readChat,
   ai: (feature, system, user) => askTwice(feature, system, user),
   send: (contactId, text) => sendMessengerMessage(contactId, { text }) as Promise<{ ok: boolean; reason?: string }>,
   picks: agentPicks,
   askProof: askAgent,
   post: async (svc, text, userId, username) => {
      const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle();
      const url = adminUserUrl(userId, username);
      if (data?.value)
         await sendTelegramMessage(data.value, text.slice(0, 3900), {
            inlineKeyboard: [
               [
                  { text: '✅ Approve or reject', url: SORT_URL },
                  { text: '👤 Open in admin', url }
               ]
            ]
         }).catch((err) => console.error('[betting goal] team post failed', err instanceof Error ? err.message : err));
      const [title, ...rest] = text.split('\n');
      await postDiscord(
         { embeds: [{ title: title.slice(0, 250), description: `${rest.join('\n').slice(0, 3800)}\n${url}`, color: 0x6b55f7 }] },
         { prefer: ['DISCORD_KYC_WEBHOOK_URL'] }
      ).catch(() => undefined);
   }
};

const SCREEN_FIELDS =
   'id, name, user_id, team_decision, grade, asks, followup_questions, followup_answers, followup_sent_at, auto_check, intake_reads, graded_at';
const LINK_FIELDS = 'id, items, answers, status, created_at, sent_at, submitted_at, expires_at, submit_count, ai_ask, ai_read';
const USER_FIELDS = 'username, display_name, preferred_locale, market, loan_access_status, blocked_for_good_at, ghosted_at, messenger_psid';

const one = async (q: PromiseLike<{ data: unknown; error: { message: string } | null }>) => {
   const { data, error } = await q;
   if (error) throw new Error(error.message);
   return data;
};
const load = async (svc: Svc, due: Due, now: number) => {
   const [screen, links, user, saved] = await Promise.all([
      one(svc.from('pre_screenings').select(SCREEN_FIELDS).eq('id', due.pre_screening_id).maybeSingle()),
      one(
         svc
            .from('proof_requests')
            .select(LINK_FIELDS)
            .eq('user_id', due.user_id)
            .gt('created_at', new Date(now - 30 * DAY).toISOString())
            .order('created_at', { ascending: true })
      ),
      one(svc.from('users').select(USER_FIELDS).eq('id', due.user_id).maybeSingle()),
      one(svc.from('betting_goals').select('*').eq('pre_screening_id', due.pre_screening_id).maybeSingle())
   ]);
   return {
      screen: screen as (Screen & { graded_at: string }) | null,
      links: (links ?? []) as Link[],
      user: user as User | null,
      saved: saved as Saved | null
   };
};
/** Somebody said yes or no, or the account is closed: nothing is asked any more. Pure. */
const settled = (s: Screen | null, u: User | null) =>
   !s ||
   !u ||
   !!s.team_decision ||
   u.loan_access_status === 'approved' ||
   u.loan_access_status === 'rejected' ||
   !!u.blocked_for_good_at ||
   !!u.ghosted_at;

const langOf = (u: User): Lang =>
   u.preferred_locale === 'en' ? 'en' : u.market === 'ID' ? 'id' : u.preferred_locale === 'fil' ? 'fil' : 'en';
const iso = (t: number) => new Date(t).toISOString();
const isDaytime = (t: number) => daytimeBetween(t, t + 1) > 0;
/** The next time it is day for them. */
const morning = (now: number): number => {
   let t = now;
   while (!isDaytime(t)) t += HOUR / 4;
   return t;
};

export type GoalRun = {
   who: string;
   matter: Matter | 'none';
   goals: Goal[];
   move: Move['do'] | 'nothing';
   until?: string;
   why?: string;
   text?: string;
   post?: string;
   closesLink?: boolean;
   flags?: string[];
   talk?: Line[];
   proof?: Picked;
};

/** One person. dry = nothing saved, sent or posted. Throws when the chat or the AI can't be read. */
export const runOne = async (svc: Svc, due: Due, o: { now: number; dry?: boolean }, deps: GoalDeps): Promise<GoalRun> => {
   const { now } = o;
   const { screen: s, links, user: u, saved: before } = await load(svc, due, now);
   const who = u?.display_name?.trim() || (u?.username ? `@${u.username}` : due.user_id.slice(0, 8));
   if (!s || !u || settled(s, u)) return { who, matter: 'none', goals: [], move: 'nothing', why: 'already decided' };

   // The link with the team's questions, also when a newer link asks for their papers (papersRule.ts).
   const link = links.filter((l) => l.status === 'open' && Date.parse(l.expires_at) > now && isApplicantAsk(l.items)).at(-1) ?? null;
   const parts: Part[] = link ? linkParts(link.items[0].label) : [];
   // The team asked something new since: what we know stays, the asking starts again.
   const saved: Saved | null =
      before && link && before.link_id !== link.id ? { ...before, state: 'open', rounds: 0, asked_at: null, told_at: null } : before;
   const flags = (Array.isArray(s.auto_check?.flags) ? s.auto_check!.flags : []).filter((f): f is string => typeof f === 'string');
   const asked = [
      ...links.flatMap((l) => l.items.map((i) => i.label)),
      ...(s.followup_sent_at ? (s.followup_questions ?? []).map((q) => q.en ?? '') : []),
      ...roundsOf(s).flatMap((r) => r.questions ?? [])
   ].filter(Boolean);
   let matter = matterOf({ answers: s.grade?.answers as never, flags, asked, linkOpen: !!link });
   // Known to work for a betting site from an earlier read: that does not go away.
   if (saved?.matter === 'agent') matter = 'agent';

   // An agent who has not said it all is asked by the automatic follow-up first (heldAsk.ts): never the same question twice.
   const loop = s.asks?._loop as { stopped?: string | null } | undefined;
   if (!s.followup_sent_at && !loop?.stopped && flags.some(isAgentOpen) && now - Date.parse(s.graded_at) < DAY) {
      if (!o.dry)
         await one(
            svc.from('betting_goals').upsert({
               pre_screening_id: s.id,
               user_id: due.user_id,
               matter: 'agent',
               state: 'open',
               tries: 1,
               retry_at: iso(now + HOUR),
               updated_at: iso(now)
            })
         );
      return { who, matter: 'agent', goals: [], move: 'nothing', why: 'the follow-up asks first' };
   }

   const base = { pre_screening_id: s.id, user_id: due.user_id, link_id: link?.id ?? saved?.link_id ?? null };
   const readTo =
      [saved?.read_to, due.news_at]
         .filter((x): x is string => !!x)
         .sort((a, b) => Date.parse(a) - Date.parse(b))
         .at(-1) ?? iso(now);
   if (!matter) {
      if (!o.dry)
         await one(
            svc.from('betting_goals').upsert({
               ...base,
               matter: 'none',
               goals: [],
               state: 'done',
               read_to: readTo,
               tries: 0,
               retry_at: null,
               updated_at: iso(now)
            })
         );
      return { who, matter: 'none', goals: [], move: 'nothing', why: 'nothing about betting' };
   }

   // Parts belong to one link: a newer link has its own.
   const known = (before?.goals ?? []).filter((g) => g.state !== 'open' && (g.key in LABEL || before?.link_id === link?.id));
   const contact = due.contact_id ?? u.messenger_psid;
   const chat = contact ? await deps.read(svc, contact) : [];
   if (!chat) throw new Error('chat not readable');
   const recent = chat
      .filter((m) => m.text?.trim() && Date.parse(m.at) > now - 14 * DAY)
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
      .slice(-MAX_CHAT);
   const lines = talkOf(s, links, recent, s.graded_at);

   // Read only when there is something new: a list that waits for the morning is not read twice.
   const fresh = !saved?.read_to || saved.tries > 0 || (!!due.news_at && Date.parse(due.news_at) > Date.parse(saved.read_to));
   let goals = goalList(matter, parts, known);
   const first = goals;
   let covered: Same = new Map();
   let found: Goal[] = [];
   if (openGoals(goals).length) {
      // A part that only repeats our points is told again on every read, so it is never asked twice.
      if (fresh || parts.length) {
         const files = links.flatMap((l) => l.ai_read?.lines ?? []);
         const raw = await deps.ai('betting_goal', READ_PROMPT, readInput(matter, goals, parts, lines, files));
         const got = foundIn(raw, goals, lines);
         covered = got.covered;
         if (got.agent && matter !== 'agent') {
            matter = 'agent';
            goals = goalList(matter, parts, known);
         }
         if (got.goals.length)
            found = keepChecked(got.goals, await deps.ai('betting_goal_check', CHECK_PROMPT, checkInput(got.goals, parts, lines)));
      }
      goals = settleGoals(matter, parts, known, found, covered);
      // New points that this read opened (they turn out to be an agent, or say they bet): their words may hold them already.
      const fresher = openGoals(goals).filter((g) => !first.some((b) => b.key === g.key));
      if (found.length && fresher.length) {
         const again = foundIn(await deps.ai('betting_goal', READ_PROMPT, readInput(matter, goals, [], lines, [])), goals, lines);
         const kept = again.goals.length
            ? keepChecked(again.goals, await deps.ai('betting_goal_check', CHECK_PROMPT, checkInput(again.goals, parts, lines)))
            : [];
         goals = settleGoals(
            matter,
            parts,
            goals.filter((g) => g.state !== 'open'),
            kept,
            covered
         );
      }
   }

   const theirs = recent.filter((m) => m.fromPerson).map((m) => Date.parse(m.at));
   const lastWrote = Math.max(0, ...theirs, due.last_wrote ? Date.parse(due.last_wrote) : 0) || null;
   const askedAt = saved?.state === 'asked' && saved.asked_at ? Date.parse(saved.asked_at) : null;
   const progress = goals.some((g) => g.state !== 'open' && !(saved?.goals ?? []).some((b) => b.key === g.key && b.state !== 'open'));
   const asks = goalAsks(matter, goals, parts, covered, u.market);
   const move = nextMove({
      goals,
      nothingToAsk: !asks.length,
      rounds: saved?.rounds ?? 0,
      now,
      lastWrote,
      teamTypedAt: teamTyped(recent),
      daytime: isDaytime,
      waitingSince: askedAt && (!lastWrote || lastWrote <= askedAt) && !progress ? askedAt : null,
      putOffAt: progress ? null : lastAsked(recent.filter((m) => !lastWrote || Date.parse(m.at) <= lastWrote))
   });

   const papersOpen = !!link && parts.some((p) => p.paper);
   const rounds = saved?.rounds ?? 0;
   const row = {
      ...base,
      matter,
      goals: listed(goals, covered),
      rounds,
      questions: saved?.questions ?? 0,
      asked_at: saved?.asked_at ?? null,
      read_to: readTo,
      tries: 0,
      retry_at: null as string | null,
      ended_at: null as string | null,
      told_at: saved?.told_at ?? null
   };
   // Saved only when nobody else changed it since we read it: two runs at once can never ask twice.
   let mark = saved?.updated_at ?? null;
   const take = async (change: Partial<Saved>): Promise<boolean> => {
      const next = { ...row, ...change, updated_at: new Date().toISOString() };
      const q = mark
         ? svc.from('betting_goals').update(next).eq('pre_screening_id', s.id).eq('updated_at', mark)
         : svc.from('betting_goals').upsert(next, { onConflict: 'pre_screening_id', ignoreDuplicates: true });
      const rows = ((await one(q.select('updated_at'))) ?? []) as Array<{ updated_at: string }>;
      if (!rows.length) return false;
      mark = rows[0].updated_at;
      return true;
   };
   const result: GoalRun = { who, matter, goals, move: move.do };

   // No betting in it: their chat answers may settle the link, but this job only ever asks about betting.
   if (matter === 'link' && move.do !== 'done') {
      if (!o.dry) await take({ state: 'open' });
      return { ...result, move: 'nothing', why: 'the link is not answered yet', ...(o.dry ? { talk: lines } : {}) };
   }

   if (move.do === 'wait') {
      const state = askedAt && !progress && (!lastWrote || lastWrote <= askedAt) ? 'asked' : 'open';
      if (!o.dry && !(await take({ state, retry_at: iso(move.until) }))) return { ...result, move: 'nothing', why: 'another run has it' };
      return {
         ...result,
         until: iso(move.until),
         ...(o.dry ? { talk: lines, text: askText(s.name ?? u.display_name, asks, langOf(u), asked.length > 0) } : {})
      };
   }

   if (move.do === 'ask') {
      const text = askText(s.name ?? u.display_name, asks, langOf(u), rounds > 0 || asked.length > 0);
      if (o.dry) return { ...result, text, talk: lines };
      // Taken first, sent after.
      if (
         !(await take({
            state: 'asked',
            rounds: rounds + 1,
            questions: asks.length,
            asked_at: iso(now),
            retry_at: iso(now + NO_ANSWER_MS)
         }))
      )
         return { ...result, move: 'nothing', why: 'another run has it' };
      const again = (await one(svc.from('pre_screenings').select('team_decision').eq('id', s.id).maybeSingle())) as {
         team_decision: string | null;
      } | null;
      if (!again || again.team_decision) return { ...result, move: 'nothing', why: 'already decided' };
      const sent = contact
         ? await deps.send(contact, text).catch(() => ({ ok: false, reason: 'error' }))
         : { ok: false, reason: 'no_contact' };
      if (sent.ok) return { ...result, text };
      console.error('[betting goal] not sent:', sent.reason ?? 'unknown');
      return await end({ how: 'person', why: 'closed' }, rounds);
   }
   return await end(move.do === 'done' ? { how: 'done' } : { how: 'person', why: move.why }, rounds);

   /** The list is settled, or we stop asking: the link, the flag and one post. */
   async function end(ended: Ended, asksSent: number): Promise<GoalRun> {
      const closes = ended.how === 'done' && !!link && !papersOpen;
      // An agent with casino money in their history: next they show whose it was. If that can't be looked up, a person decides as before.
      const look: AgentPicks | null =
         matter === 'agent' && ended.how === 'done'
            ? await deps.picks(svc, due.user_id).catch((err) => {
                 console.error('[betting goal] agent proof not looked up:', err instanceof Error ? err.message : err);
                 return null;
              })
            : null;
      const picked = look?.picked ?? null;
      if (picked && !isDaytime(now)) {
         const until = morning(now);
         if (!o.dry && !(await take({ state: 'open', rounds: asksSent, retry_at: iso(until) })))
            return { ...result, move: 'nothing', why: 'another run has it' };
         return {
            ...result,
            move: 'wait',
            until: iso(until),
            why: 'the receipts are asked in the morning',
            ...(o.dry ? { talk: lines, proof: picked } : {})
         };
      }
      const newFlags = flagsAfter(flags, matter as Matter, goals, moneySeen(s!.intake_reads));
      const postWith = (proof: Picked | null) =>
         teamPost({
            who,
            matter: matter as Matter,
            goals: listed(goals, covered),
            ended,
            rounds: asksSent,
            papersOpen,
            proof: proof && askedWords(proof),
            note: look?.unsure ? UNSURE_WORDS : null
         });
      const why = ended.how === 'person' ? ended.why : undefined;
      if (o.dry)
         return {
            ...result,
            why,
            post: postWith(picked),
            closesLink: closes,
            flags: newFlags,
            talk: lines,
            ...(picked ? { proof: picked } : {})
         };
      if (!(await take({ state: ended.how === 'done' ? 'done' : 'person', rounds: asksSent, ended_at: iso(now) })))
         return { ...result, move: 'nothing', why: 'another run has it' };
      if (closes) {
         const answer = { ...(link!.answers ?? {}), [link!.items[0].id]: { text: linkAnswerText(goals) } };
         const lastSaid = goals.map((g) => Date.parse(g.at ?? '')).filter((t) => t > Date.parse(linkAt(link!)));
         await one(
            svc
               .from('proof_requests')
               .update({
                  answers: answer,
                  status: 'submitted',
                  submitted_at: iso(lastSaid.length ? Math.max(...lastSaid) : now),
                  submit_count: link!.submit_count + 1
               })
               .eq('id', link!.id)
               .eq('status', 'open')
         );
      }
      if (s!.auto_check && JSON.stringify(newFlags) !== JSON.stringify(flags))
         await one(
            svc
               .from('pre_screenings')
               .update({ auto_check: { ...s!.auto_check, flags: newFlags } })
               .eq('id', s!.id)
               .is('team_decision', null)
         );
      // After the old link is closed, so this one is their newest. Not sent = the team decides without it.
      const wentOut =
         !!picked &&
         (await deps.askProof(svc, due.user_id, picked).catch((err) => {
            console.error('[betting goal] agent proof not asked:', err instanceof Error ? err.message : err);
            return false;
         }));
      const post = postWith(wentOut ? picked : null);
      // One post when it is settled; when we stop, one post, and one more only if they said something new since.
      if (ended.how === 'done' || !saved?.told_at || progress) {
         await deps.post(svc, post, due.user_id, u!.username);
         await take({ state: ended.how === 'done' ? 'done' : 'person', rounds: asksSent, ended_at: iso(now), told_at: iso(now) });
      }
      return { ...result, move: ended.how, why, post, closesLink: closes, flags: newFlags };
   }
};

export type GoalOptions = { dry?: boolean; ids?: string[]; limit?: number; now?: number };
/** One run, one person after the other. Never throws for one person. */
export const runBettingGoal = async (svc: Svc, o: GoalOptions = {}, deps: GoalDeps = real) => {
   const now = o.now ?? Date.now();
   if (o.dry && !o.ids?.length) return { ok: false, reason: 'dry needs ids' };
   const { data, error } = o.dry
      ? await svc.rpc('betting_goal_look', { p_ids: o.ids!.slice(0, 8) })
      : await svc.rpc('betting_goal_due', { p_limit: o.limit ?? 5 });
   if (error) return { ok: false, reason: error.message };
   const people: Array<Partial<GoalRun> & { id: string; failed?: string }> = [];
   for (const due of (data ?? []) as Due[]) {
      try {
         people.push({ id: due.pre_screening_id, ...(await runOne(svc, due, { now, dry: o.dry }, deps)) });
      } catch (err) {
         const why = (err instanceof Error ? err.message : String(err)).slice(0, 160);
         // Never their words in a log.
         console.error('[betting goal] not read:', why);
         people.push({ id: due.pre_screening_id, failed: why });
         if (!o.dry)
            await svc.rpc('betting_goal_failed', {
               p_id: due.pre_screening_id,
               p_user: due.user_id,
               p_news: due.news_at,
               p_max: MAX_TRIES
            });
      }
   }
   // The log says how many, never who or what.
   return o.dry ? { ok: true, people } : { ok: true, looked: people.length, moves: people.map((p) => p.move ?? 'failed') };
};
