import { useState } from 'react';

import { useSearchParams } from 'react-router-dom';

import ReachStep, { type ReachPreview as Preview } from '@/components/aboutYou/ReachStep';

import { ReachBlockView } from '@/app/admin/user/ReachBlock';

const OPEN = ['number', 'code', 'send_failed', 'taken', 'smart', 'line', 'deal'] as const;
const DAY = 86_400_000;

/**
 * Dev only: the "How do we reach you?" card, no account and no calls. ?open=number|code|send_failed|taken|smart|line|deal opens a
 * screen, &lang=fil for Filipino, &phone=1 for someone who signed up by phone, &promise=1 = the deal's 4th line (the
 * "Call today" page is on). ?view=team = the team's Reach block.
 * Made-up numbers.
 */
export default function ReachPreview() {
   const [params] = useSearchParams();
   const [done, setDone] = useState(false);
   if (params.get('view') === 'team') {
      const now = Date.now();
      return (
         <div className="min-h-screen space-y-4 bg-[#12071f] p-4">
            <ReachBlockView
               data={{
                  on: true,
                  reach: {
                     prefer: 'whatsapp',
                     awake: 'night',
                     phone: '+639170000000',
                     phone_verified: true,
                     phone_taken: false,
                     network: null,
                     deal_at: '2026-12-20T03:00:00Z'
                  },
                  reach_at: '2026-12-20T03:00:00Z',
                  messenger_verified_at: '2026-11-01T00:00:00Z',
                  messenger_last_seen: new Date(now - 9 * DAY).toISOString(),
                  whatsapp_verified_at: '2026-11-01T00:00:00Z',
                  sign_in_phone: false
               }}
               now={now}
            />
            <ReachBlockView
               data={{
                  on: true,
                  reach: null,
                  reach_at: null,
                  messenger_verified_at: '2026-11-01T00:00:00Z',
                  messenger_last_seen: new Date(now - 3 * 3_600_000).toISOString(),
                  whatsapp_verified_at: null,
                  sign_in_phone: false
               }}
               now={now}
            />
            <ReachBlockView
               data={{
                  on: true,
                  reach: {
                     prefer: 'call',
                     awake: 'day',
                     phone: '+639180000000',
                     phone_verified: false,
                     phone_taken: false,
                     network: 'smart',
                     deal_at: '2026-12-19T03:00:00Z'
                  },
                  reach_at: '2026-12-19T03:00:00Z',
                  messenger_verified_at: null,
                  messenger_last_seen: null,
                  whatsapp_verified_at: null,
                  sign_in_phone: false
               }}
               now={now}
            />
            <ReachBlockView
               data={{
                  on: true,
                  reach: {
                     prefer: 'messenger',
                     awake: 'night',
                     phone: '+639170000000',
                     phone_verified: false,
                     phone_taken: true,
                     network: null,
                     deal_at: '2026-12-18T03:00:00Z'
                  },
                  reach_at: '2026-12-18T03:00:00Z',
                  messenger_verified_at: '2026-11-01T00:00:00Z',
                  messenger_last_seen: new Date(now - 30 * 3_600_000).toISOString(),
                  whatsapp_verified_at: null,
                  sign_in_phone: false,
                  // ?wrong=1: a caller on the "Call today" page marked this number wrong.
                  phone_wrong_at: params.get('wrong') === '1' ? '2026-12-20T07:00:00Z' : null
               }}
               now={now}
               onNumberRight={() => undefined}
            />
         </div>
      );
   }
   if (done) return <p className="p-8 text-center text-lg font-bold">Done: the loan form opens here.</p>;
   const open = (OPEN as readonly string[]).includes(params.get('open') ?? '') ? (params.get('open') as Preview['open']) : undefined;
   return (
      <ReachStep
         // ?new=1: the card back after a caller marked the number wrong (the number screen only).
         numberOnly={params.get('new') === '1'}
         onDone={() => setDone(true)}
         onSkip={() => setDone(true)}
         preview={{
            state: {
               show: true,
               messenger: true,
               whatsapp: true,
               phone: params.get('phone') === '1' ? '+639170000000' : null,
               callPromise: params.get('promise') === '1'
            },
            lang: params.get('lang') === 'fil' ? 'fil' : 'en',
            open
         }}
      />
   );
}
