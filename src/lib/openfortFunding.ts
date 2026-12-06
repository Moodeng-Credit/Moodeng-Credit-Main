// Pure helpers for the Admin → Test lab "Openfort deposit (test)" card (src/app/admin/OpenfortFundingTest.tsx).
// Openfort funding gives a one-off deposit address on another network; money sent there is converted and
// lands as USDC on Base in the target wallet. No React and no network here, so it can be unit tested.

export type FundingRouteKey = 'ethereum' | 'polygon' | 'arbitrum' | 'bnb' | 'base';

export type FundingRoute = {
   key: FundingRouteKey;
   label: string;
   chain: string; // CAIP-2, e.g. eip155:1
   token: string; // USDC contract on that chain
   decimals: number; // USDC decimals on that chain
   nativeSymbol: string; // coin the network gas fee is paid in
};

export const FUNDING_ROUTES: FundingRoute[] = [
   {
      key: 'ethereum',
      label: 'Ethereum',
      chain: 'eip155:1',
      token: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
      decimals: 6,
      nativeSymbol: 'ETH'
   },
   {
      key: 'polygon',
      label: 'Polygon',
      chain: 'eip155:137',
      token: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
      decimals: 6,
      nativeSymbol: 'POL'
   },
   {
      key: 'arbitrum',
      label: 'Arbitrum',
      chain: 'eip155:42161',
      token: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
      decimals: 6,
      nativeSymbol: 'ETH'
   },
   { key: 'bnb', label: 'BNB', chain: 'eip155:56', token: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', decimals: 18, nativeSymbol: 'BNB' },
   {
      key: 'base',
      label: 'Base',
      chain: 'eip155:8453',
      token: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      decimals: 6,
      nativeSymbol: 'ETH'
   }
];

// Where the money ends up: USDC on Base.
export const FUNDING_TARGET = { chain: 'eip155:8453', currency: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' } as const;

export const findRoute = (key: string): FundingRoute | undefined => FUNDING_ROUTES.find((route) => route.key === key);

export type FundingFee = { kind: string; amount: string; currency: string };

export type FundingStatus = 'requires_payment_method' | 'waiting_payment' | 'processing' | 'succeeded' | 'bounced' | 'expired';

// "1", "1.5", "0.75" → base units as a string, without floating point. null for anything else
// (empty, negative, letters, more decimals than the token has, zero).
export function toBaseUnits(amount: string, decimals: number): string | null {
   const trimmed = amount.trim();
   const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed);
   if (!match) return null;
   const whole = match[1];
   const fraction = match[2] ?? '';
   if (fraction.length > decimals) return null;
   const units = BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, '0') || '0');
   if (units <= 0n) return null;
   return units.toString();
}

// Base units → decimal string, rounded half up to `maxFraction` places, trailing zeros trimmed.
export function fromBaseUnits(units: string, decimals: number, maxFraction = 4): string {
   if (!/^\d+$/.test(units)) return '0';
   let value = BigInt(units);
   let places = decimals;
   if (decimals > maxFraction) {
      const divisor = 10n ** BigInt(decimals - maxFraction);
      value = (value + divisor / 2n) / divisor;
      places = maxFraction;
   }
   const scale = 10n ** BigInt(places);
   const whole = value / scale;
   const fraction = places ? (value % scale).toString().padStart(places, '0').replace(/0+$/, '') : '';
   return fraction ? `${whole}.${fraction}` : whole.toString();
}

// Small coin amounts (gas): keep 3 significant digits, cut (not rounded), e.g. 25656283312000 wei → "0.0000256".
function smallAmount(units: string, decimals: number): string {
   if (!/^\d+$/.test(units) || BigInt(units) === 0n) return '0';
   const padded = units.padStart(decimals + 1, '0');
   const whole = padded.slice(0, padded.length - decimals);
   const fraction = padded.slice(-decimals);
   if (BigInt(whole) > 0n) return fromBaseUnits(units, decimals, 4);
   const firstDigit = fraction.search(/[1-9]/);
   const kept = fraction.slice(0, firstDigit + 3).replace(/0+$/, '');
   return `0.${kept}`;
}

// takenUsd: every fee charged in USDC (relayer gas, relayer service, app fee) in the source token's decimals.
// arrivesUsd: amount minus those fees, never below 0. gasLine: the network gas fee in the source chain's coin.
// Dollar figures round half up to 4 places (fromBaseUnits).
export function feeSummary(
   fees: FundingFee[] | null | undefined,
   tokenDecimals: number,
   amountUnits: string,
   nativeSymbol?: string
): { takenUsd: string; arrivesUsd: string; gasLine: string | null } {
   const list = fees ?? [];
   let taken = 0n;
   for (const fee of list) {
      if (fee.currency?.toUpperCase() === 'USDC' && /^\d+$/.test(fee.amount)) taken += BigInt(fee.amount);
   }
   const amount = /^\d+$/.test(amountUnits) ? BigInt(amountUnits) : 0n;
   const arrives = amount > taken ? amount - taken : 0n;
   const gas = list.find((fee) => fee.kind === 'gas' && /^\d+$/.test(fee.amount));
   return {
      takenUsd: fromBaseUnits(taken.toString(), tokenDecimals),
      arrivesUsd: fromBaseUnits(arrives.toString(), tokenDecimals),
      gasLine: gas ? `${smallAmount(gas.amount, 18)} ${nativeSymbol ?? gas.currency}` : null
   };
}

export type StatusTone = 'wait' | 'done' | 'bad';

export function statusText(status: string): { label: string; tone: StatusTone } {
   switch (status) {
      case 'requires_payment_method':
         return { label: 'Setting up', tone: 'wait' };
      case 'waiting_payment':
         return { label: 'Waiting for your money', tone: 'wait' };
      case 'processing':
         return { label: 'Converting to USDC on Base', tone: 'wait' };
      case 'succeeded':
         return { label: 'In your wallet', tone: 'done' };
      case 'bounced':
         return { label: 'Sent back to the sender', tone: 'bad' };
      case 'expired':
         return { label: 'Expired, nothing arrived', tone: 'bad' };
      default:
         return { label: status, tone: 'wait' };
   }
}

export const newExternalId = (userId: string, routeKey: string, now: number) => `testlab-${userId}-${routeKey}-${now}`;
