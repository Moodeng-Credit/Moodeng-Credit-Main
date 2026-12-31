// Gambling in a borrower's history → turned down automatically.
//   2026-12-13, Emma + George: "Reject automatically. Don't get fooled by her profession." (proof of income, new people)
//   2026-12-13 later, George: "do it for all future ones, if someone wants a new loan or new users": pre-screening
//   histories too (preScreeningAsk.gamblingNotFit), and people we already approved or lent to.
//
//   Not approved yet, no funded loan → the real reject (rejectUser: message, call cancelled, cards stamped,
//                                      Discord line), reason 'gambling'. They are told the application is closed,
//                                      not why. /reopen undoes it.
//   Approved, or has a funded loan   → no new loans (loanAccess.stopNewLoans): loan access goes to rejected, so a
//                                      new request is refused. Their open loan is not touched; they are told it
//                                      stays the same and to repay it. /reopen then /approve undoes it.
//   Already rejected / blocked       → nothing (the card says so already).
//   Let back in by the team          → never automatic again (/reopen or ✅ Approve after all stamp
//                                      linked_account_alerts.team_cleared_at, as for call strikes and linked
//                                      accounts): otherwise the same file would reject them again at once.
//
//   Paid us back before           → never stopped by itself (George 2027-01-01: "Yes, a person decides"): the request waits
//                                    off the board, they are asked who it was for, and a person decides, whatever the amount.
//
//   Under ₱1,000 in all, or the    → nobody is turned down (George 2026-12-22: "it should warn us... a loan hold instead
//   amount could not be read         of an outright rejection"). The team is told, no automatic yes, and a loan request
//                                    of theirs waits off the board until a person decides (betSize.ts;
//                                    migration 20261223100000_small_betting_hold).
//
//   A person accepted their       → nobody is turned down by itself (George 2026-12-23). Over ₱500 of NEW betting: their
//   betting before                   request waits, and the app asks them to show that people sent them the money for it;
//                                    once a person says ok to that, they sign a promise with their name. A little: a
//                                    person looks. (migration 20261223150000_betting_business_proof)
//
//   Under ₱1,000, nobody accepted → the app asks who made the payments, the AI reads the answer (betExplain.ts), and they
//   it before (George 2026-12-23)    sign: no more than 5% of their take-home pay a month. After that only new betting
//                                    counts: over their limit = that request is turned down, inside it = fine, gone from
//                                    a newer history = a person decides. (migration 20261223190000_betting_explain_contract)
//
//   They told us at sign-up that   → nobody is turned down by itself (George 2026-12-26: "discover gambling but also offer
//   they work as an agent for a      credit for it, because it's kinda gray"), but only when their history does show other
//   betting site                     people's money going through. A person decides; a request waits off the board. Betting
//                                    with nothing coming in for players is their own betting: the rules above.
//                                    (gamingAnswer.ts; setting betting_agents: on | off = turned down as before)
//
//   ₱1,000 or more, nobody        → turned down as at the top, unless they look like an agent of a betting site (George
//   accepted it before               2026-12-27, later that day: "reject people who are gambling unless it looks like they are a
//                                    gambling agent"). agentLook.ts says who looks like one: a lot of money in from people, and
//                                    nothing back from the sites or most of it from one person. They, and people whose
//                                    payments can't be read well enough to tell, are held and asked as below; whoever says
//                                    they are an agent then shows their agent page and receipts (bettingGoalRun.ts).
//                                    Setting request_decline.gambling_unless_agent: true | anything else = the next rule.
//
//   The same, that switch off      → nobody is turned down before they were asked (George 2026-12-27: "design a better way").
//                                    Held as a little betting is: no automatic yes, a request waits off the board. Two short
//                                    questions go out on Messenger, once: were the payments for them, for other people or both,
//                                    and what do they add for each ₱50 (public.bet_ask_start, bettingGoal.ts "held"). Then a
//                                    person decides. Setting request_decline.gambling_ask_first: true | anything else = the
//                                    automatic no at the top. (migration 20261227080000_betting_ask_first)
//
// Where it runs: a proof of income (incomeDocs.ts), a pre-screening history (preScreeningAsk.gamblingNotFit) and the
// 30-day money history asked before a loan request (statementCard.statementGamblingNames), and a history sent on a proof
// link (proofBets.ts, 2026-12-22).
// Only a find made now counts: nobody already in is looked at again by this rule.
// Setting income_doc_gambling_reject (both places): reject (default) | observe (say what it would do) | off.
import { type AgentLook, agentLookFor } from './agentLook.ts';
import { askFirst, BETS_SETTING_KEY, type BetSize, betWords, biggestBet, hiddenWords, isSmallBetting, smallBetNote, smallBetsUnder, unlessAgent } from './betSize.ts';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { REJECT_LABEL } from './callStrikes.ts';
import { agentSaidIn } from './freetimeGambling.ts';
import { agentMoneyShows, moneySeen } from './gamingAnswer.ts';
import { rejectUser, stopNewLoans } from './loanAccess.ts';

export const GAMBLING_REJECT_KEY = 'income_doc_gambling_reject';
export const BETTING_AGENTS_KEY = 'betting_agents';
/** income_documents.decided_by for a send declined by this rule. */
export const GAMBLING_DECIDED_BY = 'auto (gambling)';

export type GamblingRejectMode = 'reject' | 'observe' | 'off';
/** The setting's value: anything but observe / off is reject (the default). Pure. */
export const gamblingRejectMode = (value: string | null | undefined): GamblingRejectMode => {
   const v = (value ?? '').trim().toLowerCase();
   return v === 'observe' || v === 'off' ? v : 'reject';
};

export type GamblingRejectUser = {
   username?: string | null;
   loan_access_status?: string | null;
   account_status?: string | null;
   loan_requests_blocked?: boolean | null;
   blocked_for_good_at?: string | null;
};
export type GamblingRejectPlan = 'none' | 'keep' | 'hold' | 'observe' | 'reject' | 'stop';
/**
 * What to do with someone whose history has gambling lines. Pure.
 * none: switched off, or they are rejected / blocked already. keep: the team let them back in, the team decides.
 * hold: a little betting, the team decides. reject: a new person. stop: approved or has a funded loan, so no new loans (their open loan is not touched).
 */
export const gamblingRejectPlan = (
   mode: GamblingRejectMode,
   user: GamblingRejectUser | null | undefined,
   fundedLoans: number,
   reopened = false,
   small = false
): GamblingRejectPlan => {
   if (mode === 'off' || !user) return 'none';
   if (
      user.loan_access_status === 'rejected' ||
      (user.account_status ?? 'active') !== 'active' ||
      user.loan_requests_blocked === true ||
      user.blocked_for_good_at
   )
      return 'none';
   if (reopened) return 'keep';
   if (small) return 'hold';
   if (mode === 'observe') return 'observe';
   return user.loan_access_status === 'approved' || fundedLoans > 0 ? 'stop' : 'reject';
};

/** Where the lines were found, for the team's line. */
export type GamblingWhere = 'proof of income' | 'pre-screening history' | 'money history' | 'proof link history';
export type GamblingRejectResult = {
   done: 'rejected' | 'stopped' | 'observed' | 'kept' | 'held' | 'asked';
   line: string;
   /** An open request of theirs waits for it: the team's link opens that request. */
   request?: boolean;
};
/** A loan they paid back to us. */
export const isRepaid = (l: { repayment_status?: string | null; refunded_at?: string | null }): boolean => l.repayment_status === 'Paid' && !l.refunded_at;
/**
 * Where the team sees all of it (George 2027-01-01: "send us a link to the notifications on the dashboard, so we can see all the
 * info when this happens"): their request on Admin → Requests, else the evidence on their own page. Pure.
 */
export const bettingUrl = (userId: string, request: boolean): string =>
   request ? `https://moodeng.app/admin/requests?user=${userId}` : `https://moodeng.app/admin/user/${userId}#evidence-card`;
/** What public.betting_proof_ask answers. null = the rule for people whose betting we accepted before is not about them. */
export type BetGate = {
   stage: 'proof' | 'promise' | 'small' | 'none' | 'explain' | 'contract' | 'over' | 'within' | 'hidden';
   php: number;
   open?: number | null;
   over: number;
   /** The most betting in a month they signed for, in pesos. */
   limit?: number | null;
   /** Betting an older history shows and a newer one of the same app does not, by day. */
   hidden?: Array<{ d: string; php: number }> | null;
   /** Taken off the board and asked just now. */
   asked?: boolean;
   request?: { amount?: number | string | null } | null;
};
const pesoWords = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;
/** The team's line for new betting of someone whose betting a person accepted before. Pure. */
export const betGateLine = (g: BetGate, where: GamblingWhere): string => {
   if (g.stage === 'proof') {
      const next = g.asked
         ? `Their $${Number(g.request?.amount ?? 0)} request is off the board. We asked them to show that people sent them the money for it.`
         : g.request
           ? `Their $${Number(g.request.amount ?? 0)} request already waits. They are asked to show that people sent them the money for it before it goes up.`
           : 'When they ask for a loan, the app first asks them to show that people sent them the money for it.';
      return `🎰 New betting in their ${where}: ${pesoWords(g.php)}, over the ${pesoWords(g.over)} line. We accepted their betting before, so nobody is turned down. ${next}`;
   }
   const amount = Number(g.request?.amount ?? 0);
   if (g.stage === 'explain' || g.stage === 'contract') {
      const what =
         g.stage === 'explain'
            ? 'the app asks who made the payments, and then they sign: no more than 5% of their take-home pay a month.'
            : 'they sign: no more than 5% of their take-home pay a month.';
      return `⚠️ Betting in their ${where}: ${betWords({ php: Number(g.php) || 0, open: Number(g.open) || 0 })}. Under ${pesoWords(g.over)}, so nobody is turned down. ${
         g.asked ? `Their $${amount} request is off the board: ` : g.request ? `Before their $${amount} request goes up, ` : 'When they ask for a loan, '
      }${what}`;
   }
   if (g.stage === 'over')
      return `🎰 Betting in their ${where}: ${pesoWords(g.php)} in a month. They signed for no more than ${pesoWords(Number(g.limit) || 0)}. ${
         g.asked ? `Their $${amount} request was turned down.` : g.request ? `Their $${amount} request is turned down when the rest of it is in.` : 'Their next request will be turned down.'
      }`;
   if (g.stage === 'within') return `ℹ️ Betting in their ${where}: ${pesoWords(g.php)} in a month, inside the ${pesoWords(Number(g.limit) || 0)} they signed for. Nothing to do.`;
   return `ℹ️ Betting in their ${where}, but nothing new: these are bets from before we accepted it.`;
};
/** Did this result turn them down (a new person rejected, or a borrower stopped from new loans)? Pure. */
export const closedForGambling = (r: GamblingRejectResult | null | undefined): boolean => r?.done === 'rejected' || r?.done === 'stopped';
/** The team's line for each outcome. Pure. */
export const gamblingRejectLine = (
   done: GamblingRejectResult['done'],
   user: GamblingRejectUser | null | undefined,
   userId: string,
   fundedLoans = 0,
   where: GamblingWhere = 'proof of income',
   owing = false
): string => {
   const handle = user?.username ? `@${user.username}` : userId;
   if (done === 'rejected')
      return `🤖 Rejected automatically: gambling in their ${where}. They were told their application is closed (not why).\nWrong? /reopen ${handle}`;
   if (done === 'stopped')
      return `🤖 No new loans, automatically: gambling in their ${where}, and they ${fundedLoans > 0 ? 'already have a funded loan' : 'were already approved'}. They were told we can't offer a new loan (not why)${owing ? ', and to repay the loan they have' : ''}. Their open loan is not touched.\nWrong? /reopen ${handle} then /approve ${handle}`;
   if (done === 'observed') return `👀 Gambling in their ${where}: would be turned down automatically (observe only, nothing done).`;
   return `⚠️ Gambling in their ${where}, but they were let back in by the team: NOT turned down automatically. You decide.`;
};

/** The team's line for a little betting. `request`: their open request was taken off the board. Pure. */
export const smallBettingLine = (
   bet: BetSize | null,
   where: GamblingWhere,
   under: number,
   loan: { borrower: boolean; request?: { amount?: number | string | null } | null }
): string => {
   const next = loan.request
      ? `Their $${Number(loan.request.amount ?? 0)} request waits off the board: Admin → Requests → Approve, or remove it.`
      : loan.borrower
        ? 'Their next loan request will wait for you too.'
        : 'No automatic ✅.';
   return `⚠️ Betting in their ${where}: ${betWords(bet)}. ${smallBetNote(under)} ${next}`;
};

/** What public.bet_ask_start answers: asking = the two questions go out · closed = they go out when they write again ·
 *  asked = asked before, never twice · no = no chat to ask in. */
export type AskStarted = 'asking' | 'closed' | 'asked' | 'no';
const STARTED: Record<AskStarted, string> = {
   asking: 'We ask on Messenger if it was for them or for other people, and post what they say.',
   closed: 'Messenger is closed for us now (24 hours without a word from them): we ask when they write again, or use “Ask them”.',
   asked: 'They were asked about it before: the answers are in that post.',
   no: 'We have no Messenger chat with them to ask in: use “Ask them”.'
};
/**
 * The team's line for a lot of betting of somebody who paid us back before: never stopped by itself, a person decides (George
 * 2027-01-01: the same month counted ₱691 sent as screenshots and over ₱1,000 sent as one PDF, so a good borrower's next loan hung
 * on how they sent it). Pure.
 */
export const repaidHeldLine = (
   bet: BetSize | null,
   where: GamblingWhere,
   repaid: number,
   started: AskStarted,
   request?: { amount?: number | string | null } | null
): string =>
   `🎰 Betting in their ${where}: ${betWords(bet)}. They paid us back ${repaid === 1 ? 'once' : `${repaid} times`} before, so nothing is stopped by itself. ${
      request ? `Their $${Number(request.amount ?? 0)} request waits off the board.` : 'Their next request waits for you.'
   } ${STARTED[started]} You decide.`;

/** The team's line for a lot of betting that is asked about before anybody says no. Pure. */
export const askFirstLine = (bet: BetSize | null, where: GamblingWhere, started: AskStarted, request?: { amount?: number | string | null } | null): string =>
   `🎰 Betting in their ${where}: ${betWords(bet)}. Nobody is turned down before we asked. ${
      request ? `Their $${Number(request.amount ?? 0)} request waits off the board. ` : ''
   }${STARTED[started]} You decide: OK only if their own pay covers the loan and the betting is small next to that pay.`;

/** The team's line for a lot of betting of somebody who looks like an agent, or where we can't tell. Pure. */
export const agentLookLine = (
   bet: BetSize | null,
   where: GamblingWhere,
   look: AgentLook,
   started: AskStarted,
   request?: { amount?: number | string | null } | null
): string =>
   `🎰 Betting in their ${where}: ${betWords(bet)}. ${
      look.look === 'agent' ? `May be an agent of a betting site: ${look.why}.` : `Player or agent? We can't tell: ${look.why}.`
   } So nobody is turned down yet. ${request ? `Their $${Number(request.amount ?? 0)} request waits off the board. ` : ''}${
      STARTED[started]
   } You decide. Their own betting: reject. An agent: OK only if their agent page and receipts show it and their own pay covers the loan. First loan $15.`;
/** Added to the line of a no: why they do not count as an agent. Pure. */
export const notAgentLine = (look: AgentLook): string => `Not an agent, as far as we can see: ${look.why}.`;

/** The team's line for an agent whose history shows betting sites. Pure. */
export const agentHeldLine = (bet: BetSize | null, where: GamblingWhere, request?: { amount?: number | string | null } | null): string =>
   `🎰 Betting in their ${where}: ${betWords(bet)}. They told us at sign-up about work with other people's money (an agent, or cash in and out), and it does go through their account, so nobody is turned down. ${
      request ? `Their $${Number(request.amount ?? 0)} request waits off the board. ` : ''
   }You decide: OK only if they don't bet themselves and their own pay covers the loan without this money. Keep the first loan to $15.`;

/** They say they are an agent for a betting site, and the history they sent shows other people's money going through. Pure. */
export const statedAgentShows = (row: { answers?: unknown; intake_reads?: unknown }): boolean =>
   !!agentSaidIn(row.answers as Parameters<typeof agentSaidIn>[0], true) && agentMoneyShows(moneySeen(row.intake_reads));

/** Did they say so when they signed up, and does the history they sent then show it? Unread = no: the usual rule. */
const toldUsAgent = async (svc: SupabaseClient, userId: string): Promise<boolean> => {
   const { data, error } = await svc
      .from('pre_screenings')
      .select('answers, intake_reads')
      .eq('user_id', userId)
      .not('sent_at', 'is', null)
      .order('sent_at', { ascending: false })
      .limit(1)
      .maybeSingle();
   if (error) console.error('gambling: sign-up answers not read', userId, error.message);
   const row = data as { answers?: Parameters<typeof agentSaidIn>[0]; intake_reads?: unknown } | null;
   return !!row && statedAgentShows(row);
};

/** The setting (reject unless it says observe or off). Unread → reject is NOT assumed: throws. */
export const loadGamblingRejectMode = async (svc: SupabaseClient): Promise<GamblingRejectMode> => {
   const { data, error } = await svc.from('telegram_bot_settings').select('value').eq('key', GAMBLING_REJECT_KEY).maybeSingle();
   if (error) throw new Error(error.message);
   return gamblingRejectMode((data as { value?: string | null } | null)?.value);
};

/**
 * Runs the rule for one borrower. Null when nothing was done and there is nothing to say. Never throws: a
 * failed reject leaves the send waiting for the team, as before.
 */
export const rejectForGambling = async (
   svc: SupabaseClient,
   userId: string,
   user: GamblingRejectUser | null | undefined,
   where: GamblingWhere = 'proof of income',
   bet: BetSize | null = null
): Promise<GamblingRejectResult | null> => {
   const r = await runRule(svc, userId, user, where, bet);
   return r && r.done !== 'observed' ? { ...r, line: `${r.line}\n👀 See all of it: ${bettingUrl(userId, !!r.request)}` } : r;
};
const runRule = async (
   svc: SupabaseClient,
   userId: string,
   user: GamblingRejectUser | null | undefined,
   where: GamblingWhere,
   bet: BetSize | null
): Promise<GamblingRejectResult | null> => {
   try {
      const [{ data: settings, error: settingsError }, { data: mark, error: markError }, { data: loans, error: loansError }, saved] = await Promise.all([
         svc.from('telegram_bot_settings').select('key, value').in('key', [GAMBLING_REJECT_KEY, BETS_SETTING_KEY, BETTING_AGENTS_KEY]),
         svc.from('linked_account_alerts').select('team_cleared_at').eq('user_id', userId).maybeSingle(),
         svc.from('loans').select('repayment_status, refunded_at').eq('borrower_user_id', userId).not('funded_at', 'is', null),
         // What their other papers show: ₱80 here and ₱3,000 on another paper is not a little.
         svc.rpc('betting_size', { p_user: userId })
      ]);
      if (settingsError) throw new Error(settingsError.message);
      // Loans or the reopen mark unread: don't guess that there are none.
      if (loansError) throw new Error(loansError.message);
      if (markError) throw new Error(markError.message);
      const funded = loans?.length ?? 0;
      const repaid = (loans ?? []).filter(isRepaid).length;
      const reopened = !!(mark as { team_cleared_at?: string | null } | null)?.team_cleared_at;
      const valueOf = (key: string) => ((settings ?? []) as Array<{ key: string; value: string | null }>).find((r) => r.key === key)?.value;
      const under = smallBetsUnder(valueOf(BETS_SETTING_KEY));
      if (saved.error) console.warn('gambling: their other papers not read', userId, saved.error.message);
      const all = saved.data as { php?: number | null; open?: number | null } | null;
      const size = biggestBet([bet, all && (all.php != null || all.open) ? { php: Number(all.php) || 0, open: Number(all.open) || 0 } : null]);
      const plan = gamblingRejectPlan(gamblingRejectMode(valueOf(GAMBLING_REJECT_KEY)), user, funded, reopened, isSmallBetting(size, under));
      if (plan === 'none') return null;
      // Their betting was accepted by a person before: they are asked, never turned down by itself.
      const { data: gateData, error: gateError } = plan === 'observe' ? { data: null, error: null } : await svc.rpc('betting_proof_ask', { p_user: userId, p_bet: bet });
      if (gateError) console.error('gambling: accepted before or not, not read', userId, gateError.message);
      const gate = (gateData ?? null) as BetGate | null;
      if (gate?.stage === 'proof') return { done: 'asked', line: betGateLine(gate, where), request: !!gate.request };
      // No automatic ✅ for a new person, as with any little betting: the question and the agreement come with their request.
      if (gate?.stage === 'explain' || gate?.stage === 'contract') return { done: 'held', line: betGateLine(gate, where), request: !!gate.request };
      if (gate?.stage === 'over') return { done: 'asked', line: betGateLine(gate, where) };
      if (gate?.stage === 'hidden') {
         const { data: held, error: holdError } = await svc.rpc('hold_request_for_bets', { p_user: userId, p_facts: { bet_php: gate.php, bet_hidden: gate.hidden } });
         if (holdError) console.error('gambling: request not held', userId, holdError.message);
         return {
            done: 'held',
            line: `🚨 May be hiding betting: ${hiddenWords(gate.hidden ?? [])} is in an older history of theirs and not in the new one. ${
               held ? 'Their request is off the board. ' : ''
            }Please compare the two. Hidden for real: close the account for good on their page.`,
            request: !!held
         };
      }
      if (gate && gate.stage !== 'small') return { done: 'kept', line: betGateLine(gate, where) };
      if (gate) {
         // A little, or not read: only what is new is said, and a person looks.
         const fresh = { php: Number(gate.php) || 0, open: Number(gate.open) || 0 };
         const { data: held, error: holdError } = await svc.rpc('hold_request_for_bets', { p_user: userId, p_facts: { bet_php: fresh.php, bet_open: fresh.open } });
         if (holdError) console.error('gambling: request not held', userId, holdError.message);
         return { done: 'held', line: smallBettingLine(fresh, where, under, { borrower: true, request: held as { amount?: number } | null }), request: !!held };
      }
      if (plan === 'keep') return { done: 'kept', line: gamblingRejectLine('kept', user, userId, funded, where) };
      if (plan === 'hold') {
         const borrower = user?.loan_access_status === 'approved' || funded > 0;
         const { data: held, error: holdError } = await svc.rpc('hold_request_for_bets', { p_user: userId, p_facts: { bet_php: size?.php ?? null, bet_open: size?.open ?? null } });
         if (holdError) console.error('gambling: request not held', userId, holdError.message);
         return { done: 'held', line: smallBettingLine(size, where, under, { borrower, request: held as { amount?: number } | null }), request: !!held };
      }
      if ((plan === 'reject' || plan === 'stop') && valueOf(BETTING_AGENTS_KEY) === 'on' && (await toldUsAgent(svc, userId))) {
         const { data: held, error: holdError } = await svc.rpc('hold_request_for_bets', { p_user: userId, p_facts: { bet_php: size?.php ?? null, bet_open: size?.open ?? null } });
         if (holdError) console.error('gambling: request not held', userId, holdError.message);
         return { done: 'held', line: agentHeldLine(size, where, held as { amount?: number } | null), request: !!held };
      }
      const look = (plan === 'reject' || plan === 'stop') && unlessAgent(valueOf(BETS_SETTING_KEY)) ? await agentLookFor(svc, userId) : null;
      const plays = look?.look === 'plays';
      // Paid us back before: a person decides, also when the money says they play.
      const goodPayer = plan === 'stop' && repaid > 0;
      if ((plan === 'reject' || plan === 'stop') && (goodPayer || (!plays && (look || askFirst(valueOf(BETS_SETTING_KEY)))))) {
         const { data: held, error: holdError } = await svc.rpc('hold_request_for_bets', { p_user: userId, p_facts: { bet_php: size?.php ?? null, bet_open: size?.open ?? null } });
         if (holdError) console.error('gambling: request not held', userId, holdError.message);
         // Not asked is never a no: the team is told to ask.
         const { data: started, error: askError } = await svc.rpc('bet_ask_start', { p_user: userId });
         if (askError) console.error('gambling: questions not started', userId, askError.message);
         const how = typeof started === 'string' && started in STARTED ? (started as AskStarted) : 'no';
         const request = held as { amount?: number } | null;
         const line = goodPayer
            ? `${repaidHeldLine(size, where, repaid, how, request)}${look ? `\n${plays ? notAgentLine(look) : look.look === 'agent' ? `May be an agent of a betting site: ${look.why}.` : `Player or agent? We can't tell: ${look.why}.`}` : ''}`
            : look
              ? agentLookLine(size, where, look, how, request)
              : askFirstLine(size, where, how, request);
         return { done: 'held', line, request: !!request };
      }
      const noWith = (line: string) => (look ? `${line}\n${betWords(size)}. ${notAgentLine(look)}` : line);
      if (plan === 'observe') return { done: 'observed', line: gamblingRejectLine('observed', user, userId, funded, where) };
      if (plan === 'stop') {
         // Their request comes off the board first, so nobody funds it in between.
         const { error: offError } = await svc.rpc('hold_request_for_bets', { p_user: userId, p_facts: { bet_php: size?.php ?? null, bet_open: size?.open ?? null } });
         if (offError) console.error('gambling: request not taken off the board', userId, offError.message);
         const stopped = await stopNewLoans(svc, userId, REJECT_LABEL.gambling, 'gambling');
         if (!stopped.ok) {
            console.log('gambling: stop new loans skipped for', userId, stopped.summary);
            return null;
         }
         return { done: 'stopped', line: noWith(gamblingRejectLine('stopped', user, userId, funded, where, stopped.owing)) };
      }
      const result = await rejectUser(svc, userId, REJECT_LABEL.gambling, { strikeReason: 'gambling' });
      if (!result.ok) {
         console.log('income doc gambling: auto reject skipped for', userId, result.summary);
         return null;
      }
      return { done: 'rejected', line: noWith(gamblingRejectLine('rejected', user, userId, funded, where)) };
   } catch (err) {
      console.error('income doc gambling: auto reject failed', userId, err instanceof Error ? err.message : err);
      return null;
   }
};
