import { describe, expect, it } from 'vitest';

import {
   AGENT_JOBS,
   EMPTY_GAMING,
   gamingAnswerText,
   type GamingPick,
   gamingReady,
   OWN_BETS,
   pesosOf,
   PLAYER_MONEY,
   toggleGaming
} from '@/lib/gamingPick';

// eslint-disable-next-line no-restricted-imports -- outside src
import { agentMissing, tappedGaming } from '../../supabase/functions/_shared/gamingAnswer';

const agent: GamingPick = {
   ...EMPTY_GAMING,
   picks: ['agent'],
   jobs: ['I load accounts for players', 'Friends sign up with my link'],
   site: 'Lucky Hippo 88.example',
   earns: '₱3,000',
   playerMoney: 'Through my GCash or bank',
   ownBets: 'No, never'
};

describe('the gaming question', () => {
   it('"None of these" stands alone', () => {
      expect(toggleGaming({ ...EMPTY_GAMING, picks: ['games', 'bets'], betMonth: 'Under ₱500' }, 'none')).toEqual({
         ...EMPTY_GAMING,
         picks: ['none']
      });
      expect(toggleGaming({ ...EMPTY_GAMING, picks: ['none'] }, 'games').picks).toEqual(['games']);
      expect(toggleGaming({ ...EMPTY_GAMING, picks: ['games'] }, 'games').picks).toEqual([]);
   });

   it('waits for the few questions after "bet" and "agent"', () => {
      expect(gamingAnswerText(EMPTY_GAMING)).toBe('');
      expect(gamingAnswerText({ ...EMPTY_GAMING, picks: ['none'] })).toBe('No');
      expect(gamingAnswerText({ ...EMPTY_GAMING, picks: ['games'] })).toBe('I play games for fun.');
      expect(gamingReady({ ...EMPTY_GAMING, picks: ['bets'] })).toBe(false);
      for (const gone of [{ jobs: [] }, { site: ' ' }, { earns: 'a lot' }, { playerMoney: null }, { ownBets: null }])
         expect(gamingAnswerText({ ...agent, ...gone })).toBe('');
      expect(pesosOf('3k')).toBe(3000);
      expect(pesosOf('0')).toBe(0);
   });

   it('the server reads back what was tapped, whatever they tap', () => {
      const all = tappedGaming(
         gamingAnswerText({
            ...agent,
            picks: ['games', 'bets', 'agent', 'other'],
            betMonth: '₱500–1,000',
            other: 'selling clothes. ₱2,000'
         })
      );
      expect(all).toEqual({
         bets: '₱500–1,000',
         agent: {
            jobs: ['friends sign up with my link', 'I load accounts for players'],
            site: 'Lucky Hippo 88.example',
            earnsPhp: 3000,
            money: 'through my GCash or bank',
            ownBets: 'never'
         },
         other: 'selling clothes. ₱2,000'
      });
      for (const [job] of AGENT_JOBS)
         for (const [playerMoney] of PLAYER_MONEY)
            for (const [ownBets] of OWN_BETS) {
               const text = gamingAnswerText({ ...agent, jobs: [job], playerMoney, ownBets });
               const read = tappedGaming(text)?.agent;
               expect(read && agentMissing(read), text).toEqual([]);
            }
      expect(tappedGaming('No')).toEqual({ bets: null, agent: null, other: null });
   });

   it('fits the 600 letters an answer may have', () => {
      const long = gamingAnswerText({
         ...agent,
         picks: ['games', 'bets', 'agent', 'other'],
         betMonth: '₱1,000–5,000',
         jobs: AGENT_JOBS.map(([l]) => l),
         site: 'x'.repeat(80),
         other: 'y'.repeat(300)
      });
      expect(long.length).toBeLessThanOrEqual(600);
      expect(tappedGaming(long)?.agent?.ownBets).toBe('never');
   });
});
