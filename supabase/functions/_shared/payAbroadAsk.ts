// Repay from abroad, the borrower's own choice (George, 2027-01-01: "depending on where they live, the second choice is the
// currency of the country that they live in"). Pesos through GCash or PDAX stay the first way. A borrower whose sign-ins are
// in another country is also offered that country's money, when right now somebody on Binance P2P would take it from them:
//
//   offer   "Pay with patacas?" with the payment apps that work today and about how much it is
//   asked   they picked an app and asked; the team is told and sets the payment up (Admin → Repay from abroad)
//
// From there the order takes over (payAbroadOrders.ts). This file is pure: what may be offered, and what a borrower may ask.
//
// An offer is made only from sellers the team may really use: the order fits, the seller has a record, their terms do not
// refuse another person's payment, and their price is not far over the bank's middle rate. A currency with no such seller is
// not offered at all: a choice that leads nowhere is worse than no choice.
import type { Choice } from './payAbroad.ts';
import { pickSeller } from './payAbroadKnown.ts';
import type { Hours } from './payAbroadPlace.ts';

/** A seller whose price takes more than this over the middle rate is not offered to a borrower. */
export const OFFER_MAX_EXTRA = 0.08;
/** An ask the team did not pick up stops counting after this many hours: the borrower may ask again. */
export const ASK_HOURS = 24;

export type OfferApp = { app: string; local: number; extraUsd: number };
export type Offer = { fiat: string; apps: OfferApp[] };

const usable = (c: Choice) => c.rule === 'silent' && c.extraShare <= OFFER_MAX_EXTRA;

/** What a borrower may be offered for this currency: each payment app with its cheapest usable seller. Null = nothing. */
export const offerFrom = (fiat: string, choices: Choice[]): Offer | null => {
   const best = new Map<string, OfferApp>();
   for (const c of choices) {
      if (!usable(c)) continue;
      for (const app of c.apps) {
         const had = best.get(app);
         if (!had || c.local < had.local) best.set(app, { app, local: c.local, extraUsd: c.extraUsd });
      }
   }
   if (!best.size) return null;
   return { fiat, apps: [...best.values()].sort((a, b) => a.local - b.local || a.app.localeCompare(b.app)) };
};

/** The app a borrower asked for, as the offer spells it; null when it is not one of the offered ones. */
export const askedApp = (offer: Offer | null, app: unknown): string | null => {
   if (!offer || typeof app !== 'string') return null;
   return offer.apps.find((a) => a.app === app)?.app ?? null;
};

/**
 * The usable seller for the app they asked for: the cheapest one, or one whose account is on file (`onFile`, by seller
 * name) when they cost next to nothing more (payAbroadKnown.ts). What the team's page puts on top for this person.
 */
export const sellerForAsk = (choices: Choice[], app: string, onFile: ReadonlySet<string> = new Set()): Choice | null =>
   pickSeller(choices.filter(usable), app, onFile);

/** What the borrower's card shows before there is an order. */
export type BeforeCard =
   | { state: 'none' }
   // `money` = the currency by its full name; `hours` = when this way works where that money is used (null = no hours kept).
   | { state: 'offer'; fiat: string; money: string; hours: Hours | null; apps: Array<{ app: string; local: number }> }
   | { state: 'asked'; fiat: string; app: string; local: number | null };

export type AskRow = {
   id: string;
   user_id: string;
   loan_id: string;
   fiat: string;
   app: string;
   created_at: string;
   handled_at: string | null;
};

/** Is this ask still waiting for the team? */
export const askWaits = (ask: Pick<AskRow, 'created_at' | 'handled_at'> | null, now: number): boolean =>
   Boolean(ask && !ask.handled_at && Date.parse(ask.created_at) > now - ASK_HOURS * 3600_000);
