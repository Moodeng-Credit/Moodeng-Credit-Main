// Everything the two sides said about somebody's betting, from every place it can be: the sign-up, the follow-up rounds, the
// links and Messenger. Used by the betting questions (bettingGoalRun.ts) and by "whose betting is it" (betWhoseRun.ts). Pure.
import type { Line } from './bettingGoal.ts';
import { answersMoney } from './gamingAnswer.ts';
import type { PageMessage } from './metaConversation.ts';

export type Screen = {
   id: string;
   name: string | null;
   user_id: string;
   team_decision: string | null;
   grade: { answers?: unknown; flags?: unknown } | null;
   asks: Record<string, unknown> | null;
   followup_questions: Array<{ en?: string }> | null;
   followup_answers: Array<{ text?: string; at: string }> | null;
   followup_sent_at: string | null;
   auto_check: { flags?: unknown; stage?: string; result?: string; runs?: number } | null;
   intake_reads: unknown;
};
export type Link = {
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
const SIGNUP_ASKED: Record<string, string> = {
   freetime: 'What do you do in your free time?',
   freetime_money: 'Do you earn anything from that, or from online games or entertainment?',
   gaming: 'Do you play games, bet, or work as an agent for a betting site?'
};
/** The question about other people's money has the same id since 2026-12-27: their answer shows which of the two they got. */
const MONEY_ASKED = 'Does money for other people pass through your GCash or bank?';
type Rounds = Array<{ questions?: string[]; answers?: string[]; at?: string }>;
export const roundsOf = (s: Screen): Rounds => (Array.isArray(s.asks?._followups) ? (s.asks!._followups as Rounds) : []);
export const linkAt = (l: Link) => l.sent_at ?? l.created_at;

/** "Who uses this account?", tapped when they sent their history (public.bet_whose_load). */
export type AccountSaid = { by: string; at: string | null } | null;
const USED_BY: Record<string, string> = { me: 'Only me', me_and_other: 'Me and someone else', not_mine: 'It is not my account' };

/** Everything both sides said about them, from every place, oldest first. Pure. */
export const talkOf = (s: Screen, links: Link[], chat: PageMessage[], gradedAt: string, account: AccountSaid = null): Line[] => {
   const out: Array<Omit<Line, 'n'>> = [];
   const put = (who: Line['who'], where: string, at: string | null | undefined, text: string | null | undefined) => {
      if (text?.trim()) out.push({ who, where, at: at ?? gradedAt, text: text.trim().slice(0, 1500) });
   };
   for (const a of (Array.isArray(s.grade?.answers) ? s.grade!.answers : []) as Array<{ q?: string; transcript?: string; text?: string }>) {
      if (!a?.q || !SIGNUP_ASKED[a.q]) continue;
      const said = a.transcript ?? a.text;
      put('us', 'sign-up', gradedAt, answersMoney(said) ? MONEY_ASKED : SIGNUP_ASKED[a.q]);
      put('them', 'sign-up', gradedAt, said);
   }
   if (account && USED_BY[account.by]) {
      put('us', 'with their history', account.at, 'Who uses this account?');
      put('them', 'with their history', account.at, USED_BY[account.by]);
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

const OPTION = /^\s*(\d)[.)]\s+(.+?)\s*$/gm;

/**
 * "1" alone says nothing to the team: with the choice it stands for, "1 (Yes, that is right)". Only when the question just
 * before it, in the same place, was a list of choices; a list of questions is left as it is. Pure.
 */
export const withChoices = (talk: Line[]): Line[] =>
   talk.map((l, i) => {
      const picked = l.who === 'them' ? /^\(?(\d)[.)]?$/.exec(l.text.trim())?.[1] : undefined;
      if (!picked) return l;
      const asked = talk.slice(0, i).findLast((x) => x.where === l.where);
      if (asked?.who !== 'us') return l;
      const choices = [...asked.text.matchAll(OPTION)];
      if (choices.length < 2 || choices.some((c) => c[2].endsWith('?'))) return l;
      const choice = choices.find((c) => c[1] === picked)?.[2];
      return choice ? { ...l, text: `${picked} (${choice.slice(0, 160)})` } : l;
   });
