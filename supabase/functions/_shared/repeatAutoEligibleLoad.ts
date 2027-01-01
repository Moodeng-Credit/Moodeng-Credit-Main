// Loads what repeatAutoEligible() needs for one request and returns the team-card line (2026-11-29):
//   "🤖 Would auto-approve: …"     (switch repeat_autofund = observe | on, borrowers with a funded loan before)
// and saves the verdict in repeat_autofund_verdicts (not on a dry run). Both switches off (or missing)
// → one settings read, no lines, nothing written. 'on' is not implemented: it behaves as observe and
// logs so. Never throws; any failure → no lines, so the card goes out exactly as before.
//
// The card never waits for the "Why now?" answer. The borrower's answer is usually saved a moment AFTER
// the card went out; save_loan_request_context then calls loan-request-telegram-notification again with
// action 'why_now' (migration 20261129210000), which runs whyNowFollowUp() below: the answer goes out as a
// REPLY under the team card (its id is kept in loan_request_cards when the card is sent with the switch
// on) and the stored verdict is worked out again with the answer. The card itself never carries the answer,
// so each answer reaches the team exactly once. The save usually lands while the card is still being built,
// so the follow-up waits a few seconds for the card's id before falling back to a standalone line, and
// only then works out the verdict (so the card's own verdict, saved before its id, can't overwrite it).
import { loadCountedLinks } from './linkedRead.ts';
import type { CapStatus } from './loanCap.ts';
import { chatOf } from './teamPostMoves.ts';
import { statementForRequest } from './statementTeam.ts';
import {
   autoApproveLine,
   type EligLoan,
   isWhyNowCategory,
   lastRepaidLoan,
   parseAutoFundMode,
   repeatAutoEligible,
   type WhyNowCategory,
   whyNowLine
} from './repeatAutoEligible.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

type Ctx = {
   loan_id: string;
   category: string;
   note: string | null;
   photo_path: string | null;
   quick_question?: string | null;
   quick_answer?: string | null;
};
type RequestLoan = { id: string; borrower_user_id: string | null; loan_amount: number | string | null; created_at?: string | null };
export type Switches = { mode: ReturnType<typeof parseAutoFundMode>; whyNow: boolean };

/** why_now_card: 'on' (the first version, no quick question) | 'recent' | 'always'; anything else = off. */
export const parseWhyNowMode = (value: unknown): 'off' | 'on' | 'recent' | 'always' => {
   const v = String(value ?? '')
      .trim()
      .toLowerCase();
   return v === 'on' || v === 'recent' || v === 'always' ? v : 'off';
};

export const readSwitches = async (svc: Svc): Promise<Switches> => {
   const { data } = await svc.from('telegram_bot_settings').select('key, value').in('key', ['repeat_autofund', 'why_now_card']);
   const byKey = new Map<string, string>(((data ?? []) as Array<{ key: string; value: string }>).map((r) => [r.key, r.value]));
   return {
      mode: parseAutoFundMode(byKey.get('repeat_autofund')),
      whyNow: parseWhyNowMode(byKey.get('why_now_card')) !== 'off'
   };
};

export type ObserveDeps = { linkedBad?: (svc: Svc, userId: string) => Promise<number | null> };

const defaultLinkedBad = async (svc: Svc, userId: string): Promise<number | null> => {
   try {
      return (await loadCountedLinks(svc, userId)).filter((a) => a.bad).length;
   } catch (err) {
      console.error('repeat-autofund: linked lookup failed', err instanceof Error ? err.message : err);
      return null;
   }
};

const loadLoans = async (svc: Svc, uid: string): Promise<EligLoan[]> => {
   const { data, error } = await svc
      .from('loans')
      // The whole row (as the other loan loaders): due_moved_days ("Move my due date") is read when the column exists,
      // and a deploy before its migration still works (missing = 0 days).
      .select('*')
      .eq('borrower_user_id', uid);
   if (error) throw new Error(error.message);
   return (data ?? []) as EligLoan[];
};

// Why-now answers (all of theirs: the streak rule reads earlier requests too). '*' so a copy deployed
// before migration 20261130120500 (quick_question / quick_answer) still reads the answers.
const loadContexts = async (svc: Svc, uid: string): Promise<Ctx[]> => {
   const { data } = await svc
      .from('loan_request_context')
      .select('*')
      .eq('user_id', uid)
      .order('created_at', { ascending: false })
      .limit(20);
   return (data ?? []) as Ctx[];
};

/**
 * The would-auto-approve verdict for a repeat request, saved (unless dry). Null for a first-time borrower
 * (no funded loan before this one): no line, nothing saved.
 */
const verdictLine = async (
   svc: Svc,
   loan: RequestLoan & { borrower_user_id: string },
   cap: CapStatus | null,
   loans: EligLoan[],
   contexts: Ctx[],
   opts: { dry?: boolean; now: number } & ObserveDeps
): Promise<string | null> => {
   const uid = loan.borrower_user_id;
   if (!loans.some((l) => l.id !== loan.id && l.funded_at && !l.is_test)) return null;
   const last = lastRepaidLoan(loans.filter((l) => l.id !== loan.id));
   const [{ data: read, error: readError }, { data: flags, error: flagsError }, linkedBad, { data: source }] = await Promise.all([
      last ? svc.from('repay_next_loan_reads').select('verdict').eq('loan_id', last.id).maybeSingle() : Promise.resolve({ data: null }),
      svc.from('loan_timing_flags').select('created_at').eq('user_id', uid).order('created_at', { ascending: false }).limit(20),
      (opts.linkedBad ?? defaultLinkedBad)(svc, uid),
      // The early-repay source answer for the last repaid loan (none, or the table not there yet = nothing).
      last
         ? Promise.resolve(svc.from('repay_sources').select('loan_id, source').eq('loan_id', last.id).maybeSingle()).catch(() => ({ data: null }))
         : Promise.resolve({ data: null })
   ]);
   const src = source as { loan_id?: string; source?: string } | null;
   // Statement step: switch off / not asked → null, the verdict is exactly as before (a dry run links nothing).
   const stmt = await statementForRequest(svc, uid, opts.dry ? null : loan.id);
   const context: Record<string, WhyNowCategory | undefined> = {};
   for (const c of contexts) if (isWhyNowCategory(c.category)) context[c.loan_id] = c.category;

   const result = repeatAutoEligible({
      now: opts.now,
      request: { id: loan.id, loan_amount: loan.loan_amount, created_at: loan.created_at ?? null },
      loans,
      cap: cap ? { capped: cap.capped, soft: cap.soft, over: cap.over, cap: cap.cap } : null,
      linkedBad,
      lastRead: (read as { verdict: string | null } | null) ?? null,
      timingFlagsAt: ((flags ?? []) as Array<{ created_at: string }>).map((f) => f.created_at),
      failed: { read: Boolean(readError), flags: Boolean(flagsError) },
      context,
      repaySources: src?.loan_id && src.source ? { [src.loan_id]: src.source } : {},
      statement: stmt.elig
   });
   if (!opts.dry) {
      const { error: saveError } = await svc.from('repeat_autofund_verdicts').upsert({
         loan_id: loan.id,
         user_id: uid,
         mode: 'observe',
         eligible: result.eligible,
         reasons: result.reasons,
         created_at: new Date(opts.now).toISOString()
      });
      if (saveError) console.error('repeat-autofund: verdict not saved', saveError.message);
   }
   return autoApproveLine(result);
};

export async function repeatRequestLines(
   svc: Svc,
   loan: RequestLoan,
   cap: CapStatus | null,
   opts: { dry?: boolean; now?: number; switches?: Switches } & ObserveDeps = {}
): Promise<string[]> {
   try {
      if (!loan.borrower_user_id) return [];
      // The "Why now?" answer is never on the card: whyNowFollowUp posts it once, as a reply.
      const { mode } = opts.switches ?? (await readSwitches(svc));
      if (mode === 'off') return [];
      const uid = loan.borrower_user_id;
      const now = opts.now ?? Date.now();
      const loans = await loadLoans(svc, uid);
      const contexts = await loadContexts(svc, uid);
      const lines: string[] = [];
      if (mode === 'on') console.log('repeat-autofund: "on" is not implemented yet, behaving as observe');
      const line = await verdictLine(svc, { ...loan, borrower_user_id: uid }, cap, loans, contexts, { dry: opts.dry, now, linkedBad: opts.linkedBad });
      if (line) lines.push(line);
      return lines;
   } catch (err) {
      console.error('repeat-autofund: skipped', loan.id, err instanceof Error ? err.message : err);
      return [];
   }
}

/** Keeps the team card's Telegram message id for this request: replies go under it, and it is edited when its hold ends (requestCard.ts). Never throws. */
export const rememberRequestCard = async (svc: Svc, loanId: string, chatId: string | number, sent: unknown) => {
   const messageId = (sent as { message_id?: unknown } | null)?.message_id;
   if (typeof messageId !== 'number') return false;
   try {
      const { error } = await svc
         .from('loan_request_cards')
         .upsert({ loan_id: loanId, chat_id: chatOf(sent, chatId), message_id: messageId, created_at: new Date().toISOString() });
      if (error) console.error('why-now: card id not saved', error.message);
      return !error;
   } catch (err) {
      console.error('why-now: card id not saved', err instanceof Error ? err.message : err);
      return false;
   }
};

export type WhyNowFollowUpDeps = {
   /** Posts one Telegram line; replyTo = the card's message id. */
   send: (chatId: string, text: string, replyTo?: number) => Promise<unknown>;
   cap: (loanId: string) => Promise<CapStatus | null>;
   now?: number;
   sleep?: (ms: number) => Promise<void>;
} & ObserveDeps;

// How long the follow-up waits for the card's id (the card call is usually still running).
const CARD_WAIT_MS = 6000;
const CARD_POLL_MS = 750;

export type WhyNowFollowUp = { posted: 'reply' | 'standalone' | null; reason?: string; lines?: string[] };

/**
 * action 'why_now': the borrower just saved their answer. Switch off → nothing (no read past the
 * settings, no message, no write). Otherwise: "🕒 Why now: …" as a reply under the request's team card
 * (a standalone line naming the request when the card's id is unknown), plus, when repeat_autofund is
 * observe / on, the verdict worked out again with the answer (saved over the card-time one).
 */
export async function whyNowFollowUp(svc: Svc, loanId: string, deps: WhyNowFollowUpDeps): Promise<WhyNowFollowUp> {
   try {
      const switches = await readSwitches(svc);
      if (!switches.whyNow) return { posted: null, reason: 'switch off' };
      const { data: loan } = await svc
         .from('loans')
         .select('id, tracking_id, loan_amount, created_at, borrower_user_id, loan_status')
         .eq('id', loanId)
         .maybeSingle();
      const row = loan as (RequestLoan & { tracking_id?: string | null; loan_status?: string | null }) | null;
      if (!row?.borrower_user_id) return { posted: null, reason: 'no request' };
      const uid = row.borrower_user_id;
      const contexts = await loadContexts(svc, uid);
      const mine = contexts.find((c) => c.loan_id === row.id);
      if (!mine) return { posted: null, reason: 'no answer' };

      const readCard = async () => {
         const { data } = await svc.from('loan_request_cards').select('chat_id, message_id').eq('loan_id', row.id).maybeSingle();
         const c = data as { chat_id?: string | null; message_id?: number | null } | null;
         return c?.chat_id && typeof c.message_id === 'number' ? { chat_id: c.chat_id, message_id: c.message_id } : null;
      };
      const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
      let known = await readCard();
      for (let waited = 0; !known && waited < CARD_WAIT_MS; waited += CARD_POLL_MS) {
         await sleep(CARD_POLL_MS);
         known = await readCard();
      }

      const lines = [whyNowLine(mine)];
      if (switches.mode !== 'off') {
         const now = deps.now ?? Date.now();
         const loans = await loadLoans(svc, uid);
         const line = await verdictLine(svc, { ...row, borrower_user_id: uid }, await deps.cap(row.id).catch(() => null), loans, contexts, {
            now,
            linkedBad: deps.linkedBad
         });
         if (line) lines.push(line.replace('🤖 Would auto-approve:', '🤖 Would auto-approve (with the answer):'));
      }

      if (known) {
         await deps.send(known.chat_id, lines.join('\n'), known.message_id);
         return { posted: 'reply', lines };
      }
      const { data: chat } = await svc.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle();
      const chatId = (chat as { value?: string | null } | null)?.value;
      if (!chatId) return { posted: null, reason: 'no team chat', lines };
      const name = row.tracking_id ? `request ${row.tracking_id}` : `request ${row.id}`;
      const head = `${lines[0].replace('🕒 Why now:', `🕒 Why now (${name}, $${row.loan_amount ?? '?'}):`)}`;
      await deps.send(chatId, [head, ...lines.slice(1)].join('\n'));
      return { posted: 'standalone', lines };
   } catch (err) {
      console.error('why-now: follow-up skipped', loanId, err instanceof Error ? err.message : err);
      return { posted: null, reason: 'error' };
   }
}
