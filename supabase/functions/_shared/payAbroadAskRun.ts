// Repay from abroad, the borrower's own choice: the doing. Where they are (their sign-ins), what they owe, who on Binance
// P2P would take their money right now, the ask they make and the post that tells the team. The rules are payAbroadAsk.ts.
//
// Nothing here buys anything: an ask tells the team, and the order then starts by itself with the seller the team's page
// would put on top (payAbroadOrdersRun.ts, startFromAsk). The buying stays a person's, in Binance.
import { borrowerOwes } from './feeDiscountAmount.ts';
import { withFeeDiscounts } from './feeDiscountRows.ts';
import { askedApp, type AskRow, askWaits, type BeforeCard, type Offer, offerFrom } from './payAbroadAsk.ts';
import { hoursFor, moneyName, openNow } from './payAbroadPlace.ts';
import { CURRENCY_OF_COUNTRY, findSellers } from './payAbroadRun.ts';
import { sendTelegramMessage } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

const round2 = (n: number) => Math.round(n * 100) / 100;

type Place = { loanId: string; owedUsd: number; country: string; fiat: string };

/** Their open loan that is due first, and the money of the country their newest real sign-in is in. Null = nothing to offer. */
const placeOf = async (svc: Svc, userId: string, now: number): Promise<Place | null> => {
   const { data: user } = await svc.from('users').select('id, market').eq('id', userId).maybeSingle();
   if (!user || user.market === 'ID') return null;
   const { data: loans } = await svc
      .from('loans')
      .select('id, borrower_user_id, loan_amount, total_repayment_amount, repaid_amount, repayment_status, due_date, is_test')
      .eq('borrower_user_id', userId)
      .eq('loan_status', 'Lent')
      .neq('repayment_status', 'Paid')
      .not('funded_at', 'is', null)
      .is('refunded_at', null)
      .order('due_date', { ascending: true })
      .limit(5);
   const loan = ((await withFeeDiscounts(svc, loans ?? [])) as Array<Record<string, unknown>>).find((l) => l.is_test !== true);
   if (!loan) return null;
   const owedUsd = round2(borrowerOwes(loan as Parameters<typeof borrowerOwes>[0]));
   if (!(owedUsd > 0)) return null;
   const { data: seen } = await svc
      .from('auth_ip_log')
      .select('country_iso')
      .eq('user_id', userId)
      .eq('is_hosting', false)
      .not('country_iso', 'is', null)
      .gt('last_seen_at', new Date(now - 30 * 24 * 3600_000).toISOString())
      .order('last_seen_at', { ascending: false })
      .limit(1);
   const country = String(seen?.[0]?.country_iso ?? '').toUpperCase();
   // For every borrower since 2027-01-02 (the owner: "add this for all users"): people at home in the Philippines are
   // offered pesos, with GCash and the other apps the money changers take. Paying in only: CURRENCY_OF_COUNTRY also
   // feeds the cash-out card and the team's list of people abroad, and neither of those is opened to the Philippines.
   // Switch: telegram_bot_settings pay_abroad_ph = off shuts the peso offer at home again, at once.
   const fiat = country === 'PH' ? ((await getSetting(svc, 'pay_abroad_ph')) === 'off' ? undefined : 'PHP') : CURRENCY_OF_COUNTRY[country];
   return fiat ? { loanId: String(loan.id), owedUsd, country, fiat } : null;
};

const waitingAsk = async (svc: Svc, loanId: string, now: number): Promise<AskRow | null> => {
   const { data } = await svc
      .from('pay_abroad_asks')
      .select('id, user_id, loan_id, fiat, app, local_amount, created_at, handled_at')
      .eq('loan_id', loanId)
      .is('handled_at', null)
      .order('created_at', { ascending: false })
      .limit(1);
   const ask = (data?.[0] as (AskRow & { local_amount?: number | string | null }) | undefined) ?? null;
   return ask && askWaits(ask, now) ? ask : null;
};

const offerFor = async (place: Place): Promise<Offer | null> => {
   const found = await findSellers({ fiat: place.fiat, owedUsd: place.owedUsd });
   return found.ok ? offerFrom(found.fiat, found.choices) : null;
};

/** The card before there is an order: an ask that waits, else an offer when somebody would take their money today. */
export const myChoice = async (svc: Svc, userId: string, now = Date.now()): Promise<BeforeCard> => {
   try {
      const place = await placeOf(svc, userId, now);
      if (!place) return { state: 'none' };
      const ask = (await waitingAsk(svc, place.loanId, now)) as (AskRow & { local_amount?: number | string | null }) | null;
      if (ask) return { state: 'asked', fiat: ask.fiat, app: ask.app, local: ask.local_amount == null ? null : Number(ask.local_amount) };
      const offer = await offerFor(place);
      if (!offer) return { state: 'none' };
      return {
         state: 'offer',
         fiat: offer.fiat,
         money: moneyName(offer.fiat),
         hours: hoursFor(offer.fiat, now),
         apps: offer.apps.map((a) => ({ app: a.app, local: a.local }))
      };
   } catch (err) {
      console.warn('payAbroad choice', err instanceof Error ? err.message : err);
      return { state: 'none' };
   }
};

const getSetting = async (svc: Svc, key: string): Promise<string | null> => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', key).maybeSingle();
   return (data?.value as string | undefined) ?? null;
};

/**
 * Cash only (George, 2027-01-02: "remove pdax and gcrypto, we are doing cash only now", after PDAX locked a borrower out for
 * a day on the evening before the due date). Setting repay_usdc_apps = 'off': the Repay page and the Messenger menu stop
 * offering GCrypto and PDAX to everyone who can pay in their own money. No row, or anything else = as before.
 */
export const cashOnly = async (svc: Svc): Promise<boolean> => {
   try {
      return ((await getSetting(svc, 'repay_usdc_apps')) ?? '').trim().toLowerCase() === 'off';
   } catch {
      return false;
   }
};

const COUNTRY: Record<string, string> = {
   PH: 'the Philippines',
   MO: 'Macau',
   HK: 'Hong Kong',
   AE: 'the Emirates',
   SA: 'Saudi Arabia',
   QA: 'Qatar',
   KW: 'Kuwait',
   JP: 'Japan',
   SG: 'Singapore',
   MY: 'Malaysia',
   TW: 'Taiwan'
};

/** The post for the team when a borrower asks. Its first line is the rule in team_post_rules. Pure. */
export const askPost = (name: string, place: Pick<Place, 'country' | 'fiat' | 'owedUsd'>, app: string, local: number): string =>
   [
      `🌏 Wants to pay from abroad · ${name}`,
      `${name} is in ${COUNTRY[place.country] ?? place.country} and asks to pay $${place.owedUsd.toFixed(2)} in ${place.fiat} with ${app} (about ${place.fiat} ${local.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}).`,
      'Nothing to do yet. Their order starts by itself with the best seller. You get a post when they tap "I\'m ready now": buy only then.'
   ].join('\n');

/** They picked an app and asked. One waiting ask a loan: asking twice changes nothing. */
export const askToPay = async (
   svc: Svc,
   userId: string,
   app: unknown,
   now = Date.now()
): Promise<{ ok: true } | { ok: false; why: 'nothing_to_pay' | 'not_offered' | 'closed' | 'error' }> => {
   const place = await placeOf(svc, userId, now);
   if (!place) return { ok: false, why: 'nothing_to_pay' };
   // Night where that money is used: nobody is there to take it, so nothing is started (payAbroadPlace.ts).
   if (!openNow(place.fiat, now)) return { ok: false, why: 'closed' };
   if (await waitingAsk(svc, place.loanId, now)) return { ok: true };
   // Read again now: the ask is for what is on offer at this moment, not for what the screen showed a while ago.
   const offer = await offerFor(place);
   const picked = askedApp(offer, app);
   const line = offer?.apps.find((a) => a.app === picked);
   if (!picked || !line) return { ok: false, why: 'not_offered' };
   const { error } = await svc
      .from('pay_abroad_asks')
      .insert({ user_id: userId, loan_id: place.loanId, fiat: place.fiat, app: picked, local_amount: line.local });
   // Two taps at once: the second one meets the one-waiting-ask rule. That is an ask too.
   if (error && error.code !== '23505') {
      console.error('payAbroad ask', error.message ?? error);
      return { ok: false, why: 'error' };
   }
   if (!error) {
      try {
         const [chat, { data: who }] = await Promise.all([
            getSetting(svc, 'team_group_chat_id'),
            svc.from('users').select('display_name, username').eq('id', userId).maybeSingle()
         ]);
         if (chat) {
            await sendTelegramMessage(
               chat,
               askPost(String(who?.display_name || who?.username || 'A borrower'), place, picked, line.local),
               {
                  inlineKeyboard: [[{ text: 'Open Repay from abroad', url: 'https://moodeng.app/admin/pay-abroad' }]],
                  aboutUserIds: [userId]
               }
            );
         }
      } catch (err) {
         // The ask is saved and on the team's page either way.
         console.error('payAbroad ask post', err instanceof Error ? err.message : err);
      }
   }
   return { ok: true };
};

/** The asks that wait, by loan, for the team's page. */
export const waitingAsks = async (svc: Svc, loanIds: string[], now = Date.now()): Promise<Map<string, { app: string; at: string }>> => {
   const out = new Map<string, { app: string; at: string }>();
   if (!loanIds.length) return out;
   const { data } = await svc
      .from('pay_abroad_asks')
      .select('loan_id, app, created_at, handled_at')
      .in('loan_id', loanIds)
      .is('handled_at', null)
      .order('created_at', { ascending: false });
   for (const row of (data ?? []) as Array<{ loan_id: string; app: string; created_at: string; handled_at: string | null }>) {
      if (!out.has(row.loan_id) && askWaits(row, now)) out.set(row.loan_id, { app: row.app, at: row.created_at });
   }
   return out;
};

/** The team made an order for this loan: its asks are answered. Never throws. */
export const asksHandled = async (svc: Svc, loanId: string): Promise<void> => {
   try {
      await svc.from('pay_abroad_asks').update({ handled_at: new Date().toISOString() }).eq('loan_id', loanId).is('handled_at', null);
   } catch (err) {
      console.warn('payAbroad asks handled', err instanceof Error ? err.message : err);
   }
};
