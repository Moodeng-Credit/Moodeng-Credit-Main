// "Ask them" on New applicants → Approve or reject (George, 2026-12-24: "Add Ask them"). Someone who is neither a yes nor
// a no gets one question about what is missing. The admin sees the question first and can change it; nothing goes out
// before Confirm. loan-weekly-digest checks the admin's own sign-in and hands over here (kyc-cross-check
// {"applicant_ask": "draft" | "send", "id": "<pre-screening id>"}).
//
// They answer on their own page (moodeng.app/proof/<token>), not in the Messenger chat: that chat is closed 24 hours
// after they last wrote, and a question there starts the loop that can turn someone down by itself (preScreenLoop.ts).
// Nothing here decides: what they send is posted to the team, and the person stays on the board until someone does.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import {
   ASK_LINK_FIELDS,
   ASK_MIN,
   type AskDraft,
   askedLine,
   askedWhen,
   askItem,
   type AskLink,
   type AskQuestion,
   type AskSent,
   cleanAsk,
   isApplicantAsk,
   kindOf,
   linkAnswer,
   linkAskedAt,
   linkIsOpen,
   linkLabels,
   linkNote
} from './applicantAskWords.ts';
import { sendEmail } from './email.ts';
import { isEmailable } from './messengerStuckAlert.ts';
import { draftPageQuestions, loopActive, type Round } from './preScreeningAsk.ts';
import { ASKED_ON_PAGE } from './preScreenLoop.ts';
import { sendProofRequest } from './proofRequests.ts';

const DAY = 86_400_000;
const OPEN_DAYS = 7;

type Screen = {
   id: string;
   status: string;
   user_id: string | null;
   team_decision: string | null;
   score: number | null;
   asks: Record<string, unknown> | null;
   followup_sent_at: string | null;
};
type Person = {
   id: string;
   username: string | null;
   display_name: string | null;
   email: string | null;
   email_unsubscribed_at: string | null;
   loan_access_status: string | null;
   blocked_for_good_at: string | null;
};
type Link = AskLink & { id: string; created_by: string | null; ai_read: { lines?: string[] } | null };
type Interview = { messenger: { active?: boolean } | null; updated_at: string | null } | null;
export type AskFacts = { screen: Screen | null; person: Person | null; links: Link[]; interview: Interview };

/** Can we ask this person now? null = yes, a new question. Pure. */
export const askState = (f: AskFacts, now: number): { why: string } | { again: Link } | null => {
   const { screen: s, person: p } = f;
   if (!s || !p) return { why: 'Not found any more: reload the list.' };
   if (s.status === 'open') return { why: 'They have not finished their answers yet.' };
   if (s.status === 'sent') return { why: 'Their answers are still being checked. Look again in a few minutes.' };
   if (s.team_decision) return { why: `Already ${s.team_decision === 'good' ? 'approved' : 'turned down'}. Nothing was sent.` };
   if (p.loan_access_status === 'rejected' || p.blocked_for_good_at) return { why: 'Already turned down. Nothing was sent.' };
   if (p.loan_access_status === 'approved') return { why: 'Already approved to borrow. Nothing was sent.' };
   const link = f.links[0];
   if (link && linkIsOpen(link, now)) {
      const at = linkAskedAt(link);
      if (now - Date.parse(at) < DAY) return { why: `They were asked ${askedWhen(at, now)}. Give them a day to answer.` };
      return { again: link };
   }
   if (loopActive(s, now))
      return { why: `The AI asked them on Messenger ${askedWhen(s.followup_sent_at!, now)} and is still on it. Look again after a day.` };
   if (f.interview?.messenger?.active && now - Date.parse(f.interview.updated_at ?? '') < DAY)
      return { why: 'The AI is asking them about their pay on Messenger now. Look again after a day.' };
   return null;
};

const loadFacts = async (svc: SupabaseClient, id: string): Promise<AskFacts> => {
   const { data: screen, error } = await svc
      .from('pre_screenings')
      .select('id, status, user_id, team_decision, score, asks, followup_sent_at')
      .eq('id', id)
      .maybeSingle();
   if (error) throw new Error(`pre_screenings: ${error.message}`);
   const s = (screen as Screen | null) ?? null;
   if (!s?.user_id) return { screen: s, person: null, links: [], interview: null };
   const [person, links, interview] = await Promise.all([
      svc
         .from('users')
         .select('id, username, display_name, email, email_unsubscribed_at, loan_access_status, blocked_for_good_at')
         .eq('id', s.user_id)
         .maybeSingle(),
      svc.from('proof_requests').select(`id, created_by, ai_read, ${ASK_LINK_FIELDS}`).eq('user_id', s.user_id),
      svc.from('intake_interviews').select('messenger, updated_at').eq('pre_screening_id', id).maybeSingle()
   ]);
   const failed = person.error ?? links.error ?? interview.error;
   if (failed) throw new Error(`ask facts: ${failed.message}`);
   return {
      screen: s,
      person: (person.data as Person | null) ?? null,
      links: ((links.data ?? []) as unknown as Link[]).sort((a, b) => Date.parse(linkAskedAt(b)) - Date.parse(linkAskedAt(a))),
      interview: (interview.data as Interview) ?? null
   };
};

const noteOrLabels = (l: Link): string[] => {
   const note = linkNote(l);
   return note ? [note] : linkLabels(l.items);
};
const answeredLinks = (links: Link[]) => links.filter((l) => l.submitted_at);
/**
 * What links asked them before and what they said, for the question writer, which never asks the same twice. One they
 * never answered is left out: what it asked is still the thing to ask. Pure.
 */
export const linkRounds = (links: Link[]): Round[] =>
   [...answeredLinks(links)].reverse().map((l) => {
      const answer = linkAnswer(l);
      return {
         questions: linkLabels(l.items),
         answers: answer ? [answer] : [],
         read: l.ai_read?.lines?.join(' ').slice(0, 600) || null,
         score: null,
         at: l.submitted_at ?? linkAskedAt(l)
      };
   });

/** The question we would ask, for the admin to look over. Saves and sends nothing. */
export async function draftApplicantAsk(svc: SupabaseClient, id: string, now = Date.now(), write = draftPageQuestions): Promise<AskDraft> {
   const facts = await loadFacts(svc, id);
   const state = askState(facts, now);
   if (state && 'why' in state) return { ok: false, why: state.why };
   if (state)
      return {
         ok: true,
         options: [],
         again: {
            asked: askedWhen(linkAskedAt(state.again), now),
            items: noteOrLabels(state.again)
         }
      };
   const before = new Set(answeredLinks(facts.links).flatMap((l) => linkLabels(l.items)));
   const written = await write(svc, id, linkRounds(facts.links));
   const options = written
      .map((q): AskQuestion => {
         const local = q.local ? cleanAsk(q.local) : '';
         return { en: cleanAsk(q.en), local: local && local !== cleanAsk(q.en) ? local : null, kind: kindOf(q.en) };
      })
      .filter((q) => q.en.length >= ASK_MIN && !before.has(q.en));
   const last = facts.links[0];
   const answered = last?.status === 'submitted' && isApplicantAsk(last.items) ? linkAnswer(last) : '';
   return { ok: true, options, again: null, ...(answered ? { answered } : {}) };
}

/**
 * A person of the team asks now, so the automatic questions, the automatic yes and the automatic no stop for them
 * (preScreenLoop.ts askedOnPage). Null when that is saved, else why nothing may go out.
 */
async function handToTeam(svc: SupabaseClient, s: Screen): Promise<string | null> {
   const { data, error } = await svc
      .from('pre_screenings')
      .update({ asks: { ...(s.asks ?? {}), _loop: { ...((s.asks?._loop as object | undefined) ?? {}), stopped: ASKED_ON_PAGE } } })
      .eq('id', s.id)
      .is('team_decision', null)
      .select('id')
      .maybeSingle();
   if (error) {
      console.error('applicant ask: not handed to the team', s.id, error.message);
      return 'That did not save. Try again.';
   }
   return data ? null : 'Someone decided meanwhile. Reload the list.';
}

/** Email, and a text (no link in it: the phone network blocks those) when nothing else reached them. */
async function reachMore(svc: SupabaseClient, p: Person, sent: Awaited<ReturnType<typeof sendProofRequest>>): Promise<string[]> {
   const ways = (sent.sent ?? []).filter((w) => w !== 'push' || (sent.pushed ?? 0) > 0);
   const direct = ways.length > 0;
   if (sent.msg && sent.url && isEmailable(p.email) && !p.email_unsubscribed_at) {
      try {
         await sendEmail(p.email, sent.msg.title, `${sent.msg.body}\n\n${sent.button}: ${sent.url}\n\nMoodeng Credit`);
         ways.push('email');
      } catch (err) {
         console.error('applicant ask: email failed for', p.id, err instanceof Error ? err.message : err);
      }
   }
   if (!direct) {
      const { data, error } = await svc.rpc('prescreen_ask_sms', { p_user: p.id });
      if (error) console.error('applicant ask: text failed for', p.id, error.message);
      if (data === 'sent') ways.push('text');
      if (data === 'unconfirmed') ways.push('text?');
   }
   return ways;
}

/** Confirm: looks again, saves the question and sends it. `ask` null = the link they never answered, once more. */
export async function sendApplicantAsk(
   svc: SupabaseClient,
   id: string,
   ask: AskQuestion | null,
   by: string,
   now = Date.now()
): Promise<AskSent> {
   const facts = await loadFacts(svc, id);
   const state = askState(facts, now);
   if (state && 'why' in state) return { ok: false, why: state.why };
   const person = facts.person!;
   if (state) {
      // The board showed them a new question, but a link went out meanwhile (or the other way round): look again first.
      if (ask)
         return {
            ok: false,
            why: `They were asked ${askedWhen(linkAskedAt(state.again), now)} and have not answered. Go back: their card now shows that question.`
         };
      const taken = await handToTeam(svc, facts.screen!);
      if (taken) return { ok: false, why: taken };
      const until = new Date(Math.max(Date.parse(state.again.expires_at), now + OPEN_DAYS * DAY)).toISOString();
      await svc.from('proof_requests').update({ expires_at: until }).eq('id', state.again.id);
      const ways = await reachMore(svc, person, await sendProofRequest(svc, state.again.id, true));
      await svc.from('proof_requests').update({ sent_via: ways }).eq('id', state.again.id);
      return { ok: true, ways, text: askedLine(ways, true) };
   }
   if (!ask) return { ok: false, why: 'They answered meanwhile. Reload the list.' };
   const taken = await handToTeam(svc, facts.screen!);
   if (taken) return { ok: false, why: taken };
   // An answer the team saw on the board is settled by asking on; a link of another kind nobody looked at stays (next_to).
   const old = facts.links.filter((l) => isApplicantAsk(l.items) && l.status !== 'reviewed').map((l) => l.id);
   if (old.length)
      await svc
         .from('proof_requests')
         .update({ status: 'reviewed', reviewed_at: new Date(now).toISOString(), reviewed_by: by })
         .in('id', old);
   const unseen = facts.links.find((l) => !old.includes(l.id));
   const linkId = crypto.randomUUID();
   const { error } = await svc.from('proof_requests').insert({
      id: linkId,
      user_id: person.id,
      items: [askItem(ask)],
      status: 'open',
      created_by: by,
      expires_at: new Date(now + OPEN_DAYS * DAY).toISOString(),
      ...(unseen?.status === 'submitted' ? { next_to: unseen.id } : {})
   });
   if (error) {
      console.error('applicant ask: not saved for', person.id, error.message);
      return { ok: false, why: 'That did not save. Try again.' };
   }
   const ways = await reachMore(svc, person, await sendProofRequest(svc, linkId));
   await svc.from('proof_requests').update({ sent_via: ways }).eq('id', linkId);
   return { ok: true, ways, text: askedLine(ways) };
}
