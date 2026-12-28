// Sends a proof link that asks for a screenshot of one "Web Pay" payment, once (George, 2026-12-28: can't you just send them a
// Messenger message about it). What it asks for and who gets it: webPayAsk.ts.
//
//   kyc-cross-check { "web_pay_ask": true }   the job web-pay-ask-30min. `dry: true` = who would be asked now, with the exact
//                                             words; saves and sends nothing, and works with the switch off and at night.
//
// The database makes the link and has it sent like every proof link (proofRequests.ts sendProofRequest: push, Messenger,
// Telegram). It also makes sure nobody is asked twice (public.start_web_pay_proof, migration 20261228170000).
// 8:00 to 21:00 in Manila, never while a person of the team is in the chat (2 hours), 5 people a run.
//
// Not under ₱1,000 on such days together, and not to somebody with a loan request or another link waiting. The link never puts
// a request on hold and never removes one (the same migration): nothing here works as a no.
// Switch: telegram_bot_settings.web_pay_ask = 'on'. Anything else, or no row = off.
import { GAMBLING_FLAG } from './incomeDocs.ts';
import { teamStepIn } from './messengerIncomeDocReply.ts';
import { TEAM_QUIET_MS } from './preScreenLoop.ts';
import { sendMessage, WEB_PAY_CHECK } from './proofRequests.ts';
import {
   type DocRow,
   hasNamedBets,
   type ScanRow,
   type UserRow,
   WEB_ASK_DAYS,
   type WebPayAsk,
   webPayPapers,
   whoToAsk
} from './webPayAsk.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
const DAY = 86_400_000;
export const WEB_PAY_ASK = 'web_pay_ask';
const ASKED_DAYS = 60;
const NAMED_DAYS = 30;
/** An older loan request is expired. */
const REQUEST_DAYS = 7;
export const MAX_ASKED = 5;

export const deps = { now: () => Date.now(), teamStepIn };
export type Deps = typeof deps;

/** A read that fails stops the run: nobody is asked on half of what we know. */
const rows = async <T>(what: string, q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> => {
   const { data, error } = await q;
   if (error) throw new Error(`${what}: ${error.message}`);
   return (data ?? []) as T[];
};
const isDaytime = (now: number) => {
   const hour = new Date(now + 8 * 3_600_000).getUTCHours();
   return hour >= 8 && hour < 21;
};

type LinkRow = { user_id: string; status: string; created_by: string | null; created_at: string; expires_at: string };
type Found = { asks: WebPayAsk[]; waiting: number; small: number };

const load = async (svc: Svc, now: number): Promise<Found> => {
   const ago = (days: number) => new Date(now - days * DAY).toISOString();
   const [docs, scans] = await Promise.all([
      rows<DocRow>(
         'papers',
         svc
            .from('income_documents')
            .select('user_id, status, decision, created_at, flags, transactions:extracted->transactions')
            .eq('status', 'done')
            .gt('created_at', ago(WEB_ASK_DAYS))
            .contains('flags', JSON.stringify([{ code: 'gambling_maybe' }]))
            .order('created_at', { ascending: false })
            .limit(200)
      ),
      rows<ScanRow>(
         'reads',
         svc
            .from('document_scans')
            .select('user_id, origin, created_at, web_pays:facts->web_pays')
            .gt('created_at', ago(WEB_ASK_DAYS))
            .not('facts->web_pays', 'is', null)
            .order('created_at', { ascending: false })
            .limit(200)
      )
   ]);
   const papers = webPayPapers(docs, scans, now);
   const ids = [...papers.keys()];
   if (!ids.length) return { asks: [], waiting: 0, small: 0 };
   const [users, bets, whose, links, loans] = await Promise.all([
      rows<UserRow>(
         'users',
         svc
            .from('users')
            .select('id, is_test, market, account_status, loan_access_status, blocked_for_good_at, ghosted_at, messenger_psid')
            .in('id', ids)
      ),
      rows<{ user_id: string; flags: unknown }>(
         'betting',
         svc
            .from('income_documents')
            .select('user_id, flags')
            .in('user_id', ids)
            .gt('created_at', ago(NAMED_DAYS))
            .contains('flags', JSON.stringify([{ code: GAMBLING_FLAG }]))
      ),
      rows<{ user_id: string }>('bet_whose', svc.from('bet_whose').select('user_id').in('user_id', ids)),
      rows<LinkRow>(
         'links',
         svc
            .from('proof_requests')
            .select('user_id, status, created_by, created_at, expires_at')
            .in('user_id', ids)
            .gt('created_at', ago(ASKED_DAYS))
      ),
      rows<{ borrower_user_id: string }>(
         'requests',
         svc
            .from('loans')
            .select('borrower_user_id')
            .in('borrower_user_id', ids)
            .eq('loan_status', 'Requested')
            .is('funded_at', null)
            .gt('created_at', ago(REQUEST_DAYS))
      )
   ]);
   const never = new Set([
      ...bets.filter((b) => hasNamedBets(b.flags)).map((b) => b.user_id),
      ...whose.map((w) => w.user_id),
      ...links.filter((l) => l.created_by === WEB_PAY_CHECK).map((l) => l.user_id)
   ]);
   const busy = new Set([
      ...links.filter((l) => l.status === 'submitted' || (l.status === 'open' && Date.parse(l.expires_at) > now)).map((l) => l.user_id),
      ...loans.map((l) => l.borrower_user_id)
   ]);
   const { asks: all, small } = whoToAsk(papers, users, never);
   const asks = all.filter((a) => !busy.has(a.user_id));
   return { asks, waiting: all.length - asks.length, small };
};

/** Never throws. `waiting` = left out because a request or another link of theirs is waiting, `small` = under ₱1,000 in all. */
export const webPayAskRun = async (svc: Svc, opts: { dry?: boolean } = {}, out: Deps = deps): Promise<Record<string, unknown>> => {
   try {
      const dry = opts.dry === true;
      const now = out.now();
      const { data, error } = await svc.from('telegram_bot_settings').select('value').eq('key', WEB_PAY_ASK).maybeSingle();
      if (error) throw new Error(`switch: ${error.message}`);
      const on = (data as { value?: string } | null)?.value === 'on';
      if (!on && !dry) return { off: true };
      if (!isDaytime(now) && !dry) return { night: true };

      const since = new Date(now - TEAM_QUIET_MS).toISOString();
      const { asks, waiting, small } = await load(svc, now);
      const would: Array<Record<string, unknown>> = [];
      let [asked, held, failed] = [0, 0, 0];
      for (const a of asks) {
         if (asked >= MAX_ASKED) break;
         const user = a.user_id.slice(0, 8);
         try {
            if (a.contact_id && (await out.teamStepIn(svc, a.contact_id, since))) {
               held++;
               continue;
            }
            if (dry) {
               would.push({ user, run: a.run, item: a.item, message: sendMessage([a.item], null, WEB_PAY_CHECK) });
               asked++;
               continue;
            }
            // Null = the database said no: asked meanwhile, or something about them changed.
            const { data: link, error: failure } = await svc.rpc('start_web_pay_proof', { p_user: a.user_id, p_items: [a.item] });
            if (failure) throw new Error(failure.message);
            if (link) asked++;
            console.log(JSON.stringify({ event: 'web_pay_asked', user, day: a.run.d, n: a.run.n, link: link ?? null }));
         } catch (err) {
            failed++;
            console.error('[web pay ask] one failed', user, err instanceof Error ? err.message : err);
         }
      }
      return dry
         ? { ok: true, dry, switch: on ? 'on' : 'off', night: !isDaytime(now), held, waiting, small, failed, would }
         : { ok: true, asked, held, waiting, small, failed };
   } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      console.error('[web pay ask] run failed', why);
      return { ok: false, error: why };
   }
};
