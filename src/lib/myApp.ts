import { readStep, writeStep } from '@/lib/stepMemory';

// Which outside app is theirs. Borrowers cash out to one app and later repay from one, nearly always the same one, so
// Repay and Cash out offer it first instead of asking again. This file is the only place that decides which app that is.
//
// What we can know: what THIS phone finished last time (kept 180 days, one entry per account), and the app of their
// most recent recorded cash-out (withdrawals.exchange, read through useMoneyHistoryContext). Nothing known = no offer.

/** The apps Repay offers (Repay.tsx fundSources). */
export type RepayApp = 'coinsph' | 'moneybees' | 'gcrypto' | 'pdax' | 'binance' | 'reku' | 'tokocrypto' | 'indodax' | 'pintu';
/** The apps Cash out offers (Withdraw.tsx Provider). */
export type CashoutApp = 'binance' | 'coinsph' | 'gcash' | 'pdax' | 'kraken' | 'coinbase' | 'walt' | 'maya';

export type MyAppFlow = 'repay' | 'cashout';
export type AppOf = { repay: RepayApp; cashout: CashoutApp };
export type MyApps = { repay?: RepayApp; cashout?: CashoutApp };
export type MyAppOffer<F extends MyAppFlow = MyAppFlow> = { app: AppOf[F]; from: 'phone' | 'server' };

/** The name a borrower knows each app by. GCrypto lives inside GCash, so that one is GCash. */
const REPAY_NAMES: Record<RepayApp, string> = {
   coinsph: 'Coins.ph',
   moneybees: 'Moneybees',
   gcrypto: 'GCash',
   pdax: 'PDAX',
   binance: 'Binance',
   reku: 'Reku',
   tokocrypto: 'Tokocrypto',
   indodax: 'Indodax',
   pintu: 'Pintu'
};
const CASHOUT_NAMES: Record<CashoutApp, string> = {
   binance: 'Binance',
   coinsph: 'Coins.ph',
   gcash: 'GCash',
   pdax: 'PDAX',
   kraken: 'Kraken',
   coinbase: 'Coinbase',
   walt: 'Walt',
   maya: 'Maya'
};
export const myAppName = (app: RepayApp | CashoutApp): string => ({ ...REPAY_NAMES, ...CASHOUT_NAMES })[app];
export const usedLastTime = (app: RepayApp | CashoutApp): string => `You used ${myAppName(app)} last time`;

/** The same app in the other flow. Maya, Walt, Kraken, Coinbase and the banks can't be repaid from, so they have none. */
const REPAY_TWIN: Partial<Record<CashoutApp, RepayApp>> = { gcash: 'gcrypto', pdax: 'pdax', binance: 'binance', coinsph: 'coinsph' };
export const repayTwin = (app: CashoutApp | undefined): RepayApp | undefined => (app ? REPAY_TWIN[app] : undefined);
export const cashoutTwin = (app: RepayApp | undefined): CashoutApp | undefined =>
   app ? (Object.keys(REPAY_TWIN) as CashoutApp[]).find((key) => REPAY_TWIN[key] === app) : undefined;

/** The label a cash-out is recorded under (withdrawals.exchange) → the app. "… via Stableyard" (old bank / QR) is none. */
const CASHOUT_LABELS: Record<string, CashoutApp> = {
   GCrypto: 'gcash',
   PDAX: 'pdax',
   'Coins.ph': 'coinsph',
   Binance: 'binance',
   Kraken: 'kraken',
   Coinbase: 'coinbase',
   Maya: 'maya',
   Walt: 'walt'
};
export const cashoutAppFromLabel = (label: string | null | undefined): CashoutApp | undefined => {
   const key = (label ?? '').trim();
   return Object.prototype.hasOwnProperty.call(CASHOUT_LABELS, key) ? CASHOUT_LABELS[key] : undefined;
};

const isKeyOf = <T extends string>(names: Record<T, string>, value: unknown): value is T =>
   typeof value === 'string' && Object.prototype.hasOwnProperty.call(names, value);

// ── This phone's memory ─────────────────────────────────────────────────────────────────────────────────────────────

const KEEP_MS = 180 * 24 * 60 * 60 * 1000;
export const myAppKey = (userId: string) => `moodeng-my-app:${userId}`;

export function readMyApps(userId: string | null | undefined): MyApps {
   if (!userId) return {};
   const saved = readStep<unknown>(myAppKey(userId), KEEP_MS);
   if (!saved || typeof saved !== 'object') return {};
   const { repay, cashout } = saved as Record<string, unknown>;
   return {
      ...(isKeyOf(REPAY_NAMES, repay) ? { repay } : {}),
      ...(isKeyOf(CASHOUT_NAMES, cashout) ? { cashout } : {})
   };
}

/** They got to the end of this app's repay steps, or paid with money from it. */
export function rememberRepayApp(userId: string | null | undefined, app: RepayApp): void {
   if (userId) writeStep<MyApps>(myAppKey(userId), { ...readMyApps(userId), repay: app });
}

/** A cash-out was sent; `label` is what it is recorded under. */
export function rememberCashout(userId: string | null | undefined, label: string): void {
   const cashout = cashoutAppFromLabel(label);
   if (userId && cashout) writeStep<MyApps>(myAppKey(userId), { ...readMyApps(userId), cashout });
}

// ── The decision ────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The app to offer first, or null (= the screen as it always was). This phone first, then the server's last cash-out.
 * One exception keeps "You used X last time" true on Cash out: an app this phone only REPAID from comes after the
 * server's answer, because the server knows their real last cash-out.
 *
 * `offered`: only what this person can pick right now (never a paused app). `maybe`: apps whose switch is still being
 * read. `serverLabel` undefined = still being read. 'wait' = the answer depends on something still being read.
 */
export function decideMyApp<F extends MyAppFlow>(
   flow: F,
   input: { phone: MyApps; serverLabel: string | null | undefined; offered: readonly AppOf[F][]; maybe?: readonly AppOf[F][] }
): MyAppOffer<F> | 'wait' | null {
   const { phone, serverLabel, offered, maybe = [] } = input;
   const last = cashoutAppFromLabel(serverLabel);
   type Candidate = { app: RepayApp | CashoutApp | undefined; from: 'phone' | 'server' };
   const server: Candidate = { app: flow === 'repay' ? repayTwin(last) : last, from: 'server' };
   const candidates: Candidate[] =
      flow === 'repay'
         ? [{ app: phone.repay, from: 'phone' }, { app: repayTwin(phone.cashout), from: 'phone' }, server]
         : [{ app: phone.cashout, from: 'phone' }, server, { app: cashoutTwin(phone.repay), from: 'phone' }];
   for (const candidate of candidates) {
      if (candidate === server && serverLabel === undefined) return 'wait';
      const app = candidate.app as AppOf[F] | undefined;
      if (!app) continue;
      if (offered.includes(app)) return { app, from: candidate.from };
      if (maybe.includes(app)) return 'wait';
   }
   return null;
}

/** Previews only (/repay-preview, /withdraw-preview): ?myapp=gcrypto|pdax|maya|…|none. null = no switch in the address. */
export function previewMyApps(search: string): MyApps | null {
   const value = new URLSearchParams(search).get('myapp');
   if (value === null) return null;
   const repay = isKeyOf(REPAY_NAMES, value) ? value : undefined;
   const cashout = isKeyOf(CASHOUT_NAMES, value) ? value : undefined;
   return { repay: repay ?? repayTwin(cashout), cashout: cashout ?? cashoutTwin(repay) };
}
