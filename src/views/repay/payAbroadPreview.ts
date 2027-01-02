import type { Card } from '@/lib/payAbroadCard';

// /repay-preview?cash=offer | night | ready | pay | late: the cash card with made-up numbers, no server. For looking at it.
const apps = [
   { app: 'GCash', local: 3555.05 },
   { app: 'Bank Transfer', local: 3561.4 },
   { app: 'Maya', local: 3568.2 }
];
const hours = (open: boolean) => ({ open, from: 9, to: 21, time: 'Philippine' });
const order = { id: 'preview-order', fiat: 'PHP', local: 3555.05, apps: ['GCash'] };

export const previewCash = (search: string): Card | undefined => {
   const scenes: Record<string, () => Card> = {
      offer: () => ({ state: 'offer', fiat: 'PHP', money: 'Philippine pesos (₱)', hours: hours(true), apps }),
      night: () => ({ state: 'offer', fiat: 'PHP', money: 'Philippine pesos (₱)', hours: hours(false), apps }),
      ready: () => ({ state: 'ready_check', ...order, minutes: 15, hours: hours(true) }),
      pay: () => ({
         state: 'pay',
         ...order,
         name: 'JUANA SAMPLE',
         number: '0900 000 0000',
         note: '',
         payBy: new Date(Date.now() + 12 * 60_000).toISOString(),
         secondsLeft: 12 * 60,
         cost: { loanUsd: 50, lenderFeeUsd: 5, sellerUsd: 0.16, sendFeeUsd: 0, keptUsd: 0.1, paysUsd: 55.26 }
      }),
      late: () => ({ state: 'time_up', id: 'preview-order' })
   };
   return scenes[new URLSearchParams(search).get('cash') ?? '']?.();
};
