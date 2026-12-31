// A good paper held only by a look of ours that got no answer gets its automatic yes back (2026-12-31). Until then the later look took the
// mark away and the paper waited for a person, though nothing about it was open.
//
// The first read keeps on the row that the paper would have approved itself (CheckSection.held_yes): everything it looked at was fine, and only
// "not checked" of ours stopped it. When the last of those marks is gone (lateLooks.ts, or the late betting look: latePaperPhotos.ts), the paper
// is decided here by the same rule (incomeDocs.yesRule) with the switches of now, once, and they get the same message.
//
// What can have changed since is asked again:
//   a person decided, or it was refused     nothing
//   they were turned down or blocked        nothing
//   they ask for more money than then       a person: the paper was judged for less
//   the same or less, sent or not           the yes; the message says itself whether the request still has to be sent
//   another paper is being read, or missing it waits, and is asked again by the next sweep (missing: a person)
//   night in Manila                         it waits for the morning
// Never a no, and nothing is said when there is no yes.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { loadBorrowerPapers, missingFor, restateSends } from './borrowerPapers.ts';
import { incomeDocLinkRows } from './incomeDocCards.ts';
import { gamblingHeld } from './incomeDocPhotos.ts';
import {
   type AiDirection,
   canAskUnlessUnread,
   type CheckSection,
   type Extracted,
   type Flag,
   judgedAsk,
   LEAN_LEND_SWITCH,
   notifyIncomeDecision,
   parseAiAutoRule,
   parseSteps,
   stepFor,
   yesRule
} from './incomeDocs.ts';
import { notLooked } from './notLooked.ts';
import { PAPER_CHECKS_SWITCH } from './paperChecks.ts';
import { borrowerDaytime } from './preScreeningAsk.ts';
import { sendTelegramMessage } from './telegram.ts';

const DAY = 86_400_000;
/** A yes that could not be given in this time is for a person. */
const DAYS = 5;
type Row = {
   id: string;
   user_id: string;
   status: string;
   decision: string | null;
   verdict: string | null;
   doc_type: string;
   created_at: string;
   flags: Flag[] | null;
   checks: CheckSection[] | null;
   score: number | null;
   ai_note: string | null;
   doc_checks: { hold?: string[] } | null;
   extracted: Extracted | null;
   requested_amount: number | null;
   requested_repay: number | null;
};
const FIELDS = 'id, user_id, status, decision, verdict, doc_type, created_at, flags, checks, score, ai_note, doc_checks, extracted, requested_amount, requested_repay';

export const heldYesOf = (r: { checks: CheckSection[] | null }): CheckSection['held_yes'] | null => (r.checks ?? []).find((c) => c.held_yes)?.held_yes ?? null;
/** "LEAN LEND (lend, maybe): …", as the row keeps the opinion; the newest one, also after their answers. Pure. */
export const opinionIn = (note: string | null): { direction: AiDirection['direction'] | null; votes: string[] | null } => {
   const m = /^(LEAN LEND|LEND|MAYBE|LEAN DECLINE|DECLINE) \(([^)]*)\)/.exec(note ?? '');
   const votes = (m?.[2] ?? '').split(',').map((v) => v.trim()).filter((v) => ['lend', 'maybe', 'decline'].includes(v));
   return { direction: (m?.[1] as AiDirection['direction'] | undefined) ?? null, votes: votes.length ? votes : null };
};
/** More than it was judged for? An amount where there was none counts as more. Pure. */
export const asksMore = (now: number | null, then: number | null): boolean => now !== null && (then === null || now > then);

export type YesAgain = { ok: boolean; yes: boolean; why: string; by?: string };
/** `wait` = asked again by the next sweep; `no` = this paper is a person's now. */
const wait = (why: string): YesAgain & { again: true } => ({ ok: true, yes: false, why, again: true });
const no = (why: string): YesAgain => ({ ok: true, yes: false, why });

const decide = async (svc: SupabaseClient, r: Row, now: number): Promise<YesAgain & { again?: true }> => {
   const held = heldYesOf(r);
   if (!held) return no('nothing was held');
   if (r.status !== 'done' || r.decision || r.verdict === 'resend') return no('decided meanwhile');
   const flags = r.flags ?? [];
   if (notLooked(flags) || gamblingHeld(flags)) return wait('a look is still open');
   if (flags.some((f) => f.severity === 'red')) return no('something was found');
   if (now - Date.parse(r.created_at) > DAYS * DAY) return no('too long ago');
   const [user, loans, settings, papers] = await Promise.all([
      svc.from('users').select('loan_access_status, account_status, loan_requests_blocked, blocked_for_good_at').eq('id', r.user_id).maybeSingle(),
      svc
         .from('loans')
         .select('id, loan_amount, total_repayment_amount, due_date, loan_status, created_at, funded_at, on_hold_reason')
         .eq('borrower_user_id', r.user_id)
         .eq('repayment_status', 'Unpaid')
         .order('created_at', { ascending: false })
         .limit(20),
      svc.from('telegram_bot_settings').select('key, value').in('key', ['income_doc_tiers', 'income_doc_ai_auto', LEAN_LEND_SWITCH, PAPER_CHECKS_SWITCH]),
      loadBorrowerPapers(svc, r.user_id)
   ]);
   if (user.error || loans.error || settings.error || !papers) return wait('our database gave no answer');
   if (!canAskUnlessUnread(user.data as Parameters<typeof canAskUnlessUnread>[0], null)) return no('they can’t ask for a loan');
   const set = (key: string) => ((settings.data ?? []) as Array<{ key: string; value: string | null }>).find((s) => s.key === key)?.value;
   if (r.doc_checks?.hold?.length && String(set(PAPER_CHECKS_SWITCH) ?? '').trim().toLowerCase() === 'on') return no('a paper check holds it');
   if (missingFor(papers, r.id).length) return no('another paper is missing');
   if (papers.reading.length) return wait('another paper is being read');
   const { amount } = judgedAsk(r, loans.data as Parameters<typeof judgedAsk>[1], now);
   if (asksMore(amount, held.amount)) return no('they ask for more than it was judged for');
   let steps: ReturnType<typeof parseSteps> = [];
   try {
      steps = parseSteps(JSON.parse(set('income_doc_tiers') ?? '[]'));
   } catch {
      steps = [];
   }
   const rule = yesRule({
      flags,
      docType: r.doc_type as Extracted['doc_type'],
      step: stepFor(amount, steps),
      aiRule: parseAiAutoRule(set('income_doc_ai_auto')),
      leanSwitch: set(LEAN_LEND_SWITCH),
      ...opinionIn(r.ai_note),
      score: r.score,
      askedAmount: amount
   });
   if (!rule) return no('the rule gives no yes now');
   if (!borrowerDaytime(now)) return wait('night: in the morning');
   return { ok: true, yes: true, why: 'nothing else held it', by: rule.by };
};

/** One paper whose looks are all answered. `dry` = say what it would do. */
export async function yesAgain(svc: SupabaseClient, id: string, o: { dry?: boolean; now?: number; tell?: typeof notifyIncomeDecision } = {}): Promise<YesAgain> {
   const now = o.now ?? Date.now();
   const { data } = await svc.from('income_documents').select(FIELDS).eq('id', id).maybeSingle();
   const r = data as Row | null;
   if (!r) return { ok: false, yes: false, why: 'not found' };
   const { again, ...said } = await decide(svc, r, now);
   if (o.dry || again) return said;
   const checks = (r.checks ?? []).map(({ held_yes: _held, ...c }) => c);
   if (!said.yes) {
      // Not asked again: from here it is a person's, as any other paper that waits.
      if (heldYesOf(r) && !r.decision) await svc.from('income_documents').update({ checks }).eq('id', id).is('decision', null);
      return said;
   }
   const { data: won } = await svc
      .from('income_documents')
      .update({ decision: 'approved', decided_at: new Date(now).toISOString(), decided_by: said.by, checks })
      .eq('id', id)
      .is('decision', null)
      .contains('checks', JSON.stringify([{ held_yes: { at: heldYesOf(r)!.at } }]))
      .select('id');
   if (!won?.length) return no('decided meanwhile');
   await restateSends(svc, r.user_id);
   await (o.tell ?? notifyIncomeDecision)(svc, id).catch((err) => console.error('yes again: not told', id, err instanceof Error ? err.message : err));
   const [{ data: chat }, { data: user }] = await Promise.all([
      svc.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle(),
      svc.from('users').select('username, display_name').eq('id', r.user_id).maybeSingle()
   ]);
   const u = user as { display_name?: string | null; username?: string | null } | null;
   const to = (chat as { value?: string } | null)?.value;
   if (to)
      await sendTelegramMessage(
         to,
         `✅ ${u?.display_name ?? u?.username ?? 'Someone'}: proof of income approved automatically (${said.by!.replace(/^auto \(|\)$/g, '')}). One of our checks had no answer before; it has now, and it is clean. They were told.`,
         { inlineKeyboard: incomeDocLinkRows(id, r.user_id) }
      ).catch((err) => console.error('yes again: post failed', id, err instanceof Error ? err.message : err));
   return said;
}

/** Papers whose looks all have their answer and whose yes is still to be given. Never throws. */
export const yesWaiting = async (svc: SupabaseClient, now: number): Promise<Array<{ id: string; tries: number }>> => {
   if (!borrowerDaytime(now)) return [];
   const { data, error } = await svc
      .from('income_documents')
      .select('id, flags')
      .eq('status', 'done')
      .is('decision', null)
      .gte('created_at', new Date(now - (DAYS + 1) * DAY).toISOString())
      .contains('checks', JSON.stringify([{ held_yes: {} }]))
      .limit(50);
   if (error) console.warn('yes again: not asked', error.message);
   return ((data ?? []) as Array<{ id: string; flags: Flag[] | null }>).filter((r) => !notLooked(r.flags) && !gamblingHeld(r.flags)).map((r) => ({ id: r.id, tries: 0 }));
};
