// Someone is sick (George, 2026-12-15): the answers a borrower taps when their loan reason mentions illness, as one
// line for the team. Same lists and the same level rule as the app's src/lib/sickReason.ts and the checks in migration
// 20261215120000_loan_sick_answers.sql (src/test/sickReason.test.ts compares the two copies). Pure.

export type SickAnswers = {
   what_happened?: string | null;
   who: string | null;
   severity: string | null;
   more_costs: string | null;
   payer: string | null;
};
export type SickLevel = 'low' | 'some' | 'high';

// "What happened?", asked when the reason only says "emergency" (app: WHAT_HAPPENED in src/lib/sickReason.ts).
export const SICK_WHAT_HAPPENED: Record<string, string> = {
   sick: 'someone is sick or hurt',
   accident: 'an accident, or something broke',
   death: 'a death in the family',
   income: 'lost work or pay is late',
   bill: "a bill that can't wait",
   just_in_case: 'nothing yet, it is just in case',
   other: 'something else'
};

export const SICK_WHO: Record<string, string> = {
   me: 'the borrower',
   child: 'their child',
   parent: 'their parent',
   partner: 'their partner',
   other: 'another relative or friend',
   nobody: 'nobody'
};
export const SICK_SEVERITY: Record<string, string> = {
   better: 'getting better',
   treated: 'still being treated',
   hospital: 'in the hospital now',
   long_term: 'a long-term illness',
   rather_not: 'would rather not say how serious'
};
export const SICK_COSTS: Record<string, string> = {
   none: 'no more costs',
   under_2k: 'more costs under ₱2,000',
   '2k_10k': 'more costs ₱2,000 to ₱10,000',
   over_10k: 'more costs over ₱10,000',
   not_sure: 'not sure about more costs'
};
export const SICK_PAYER: Record<string, string> = {
   family: 'family is helping',
   insurance: 'insurance or PhilHealth is helping',
   charity: 'government or charity is helping',
   no_one: 'no one else is paying'
};

/**
 * What matters is the cost still to come (George, 2026-11-21): a bill that is over is fine, an illness that keeps
 * costing is not. high = big costs ahead, a long-term illness that keeps costing ₱2,000+, or ₱2,000+ with no one else paying.
 */
export const sickLevel = (a: SickAnswers): SickLevel => {
   if (a.who === 'nobody') return 'low';
   const c = a.more_costs;
   if (c === 'over_10k') return 'high';
   if (c === 'none') return a.severity === 'better' || a.severity === 'treated' ? 'low' : 'some';
   if (a.severity === 'long_term' && c !== 'under_2k') return 'high';
   if (a.payer === 'no_one' && (c === '2k_10k' || (c === 'not_sure' && a.severity === 'hospital'))) return 'high';
   return 'some';
};

export const SICK_LEVEL_LABEL: Record<SickLevel, string> = {
   low: '🟢 Little or no cost left',
   some: '🟡 Some cost still ahead',
   high: '🔴 Big cost still ahead'
};

/** "🩺 Someone is sick: their parent, in the hospital now · more costs over ₱10,000 · no one else is paying". Pure. */
const sickOnlyLine = (a: SickAnswers): string => {
   if (a.who === 'nobody') return '🩺 Their reason mentions illness, but they answered that no one is sick.';
   const bits = [
      `${SICK_WHO[a.who ?? ''] ?? a.who}, ${SICK_SEVERITY[a.severity ?? ''] ?? '?'}`,
      SICK_COSTS[a.more_costs ?? ''] ?? '?',
      SICK_PAYER[a.payer ?? ''] ?? '?'
   ];
   return `🩺 Someone is sick: ${bits.join(' · ')}\n${SICK_LEVEL_LABEL[sickLevel(a)]}`;
};

export const sickLine = (a: SickAnswers): string => {
   const happened = a.what_happened
      ? `🆘 Their reason only says "emergency". What happened: ${SICK_WHAT_HAPPENED[a.what_happened] ?? a.what_happened}`
      : null;
   if (happened && !a.who) return happened;
   const line = sickOnlyLine(a);
   return happened ? `${happened}\n${line}` : line;
};

// deno-lint-ignore no-explicit-any
type Svc = any;
export type SickFollowUpDeps = {
   send: (chatId: string, text: string, replyTo?: number) => Promise<unknown>;
   sleep?: (ms: number) => Promise<void>;
};
const CARD_WAIT_MS = 6000;
const CARD_POLL_MS = 750;

/**
 * action 'sick_answers': the answers as a reply under the request's team card (waits a few seconds for the card's
 * id, then posts a line naming the request instead). Never throws: the request itself is already in.
 */
export async function sickFollowUp(
   svc: Svc,
   loanId: string,
   deps: SickFollowUpDeps
): Promise<{ posted: 'reply' | 'standalone' | null; reason?: string }> {
   try {
      const { data: answers } = await svc
         .from('loan_sick_answers')
         .select('what_happened, who, severity, more_costs, payer')
         .eq('loan_id', loanId)
         .maybeSingle();
      if (!answers) return { posted: null, reason: 'no answers' };
      const line = sickLine(answers as SickAnswers);
      const readCard = async () => {
         const { data } = await svc.from('loan_request_cards').select('chat_id, message_id').eq('loan_id', loanId).maybeSingle();
         const c = data as { chat_id?: string | null; message_id?: number | null } | null;
         return c?.chat_id && typeof c.message_id === 'number' ? { chat: c.chat_id, message: c.message_id } : null;
      };
      const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
      let card = await readCard();
      for (let waited = 0; !card && waited < CARD_WAIT_MS; waited += CARD_POLL_MS) {
         await sleep(CARD_POLL_MS);
         card = await readCard();
      }
      if (card) {
         await deps.send(card.chat, line, card.message);
         return { posted: 'reply' };
      }
      const [{ data: loan }, { data: chat }] = await Promise.all([
         svc.from('loans').select('tracking_id, loan_amount').eq('id', loanId).maybeSingle(),
         svc.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle()
      ]);
      const chatId = (chat as { value?: string | null } | null)?.value;
      if (!chatId) return { posted: null, reason: 'no team chat' };
      const l = loan as { tracking_id?: string | null; loan_amount?: number | string | null } | null;
      await deps.send(chatId, `Request ${l?.tracking_id ?? loanId}, $${l?.loan_amount ?? '?'}\n${line}`);
      return { posted: 'standalone' };
   } catch (err) {
      console.error('sick-answers: follow-up skipped', loanId, err instanceof Error ? err.message : err);
      return { posted: null, reason: 'error' };
   }
}
