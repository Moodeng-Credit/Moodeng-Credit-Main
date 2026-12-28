import { describe, expect, it } from 'vitest';

import {
   AGENT_JOBS,
   asksMoney,
   EMPTY_GAMING,
   EMPTY_PASS,
   gamingAnswerText,
   type GamingPick,
   gamingReady,
   OLD_GAMING_TEXT,
   OWN_BETS,
   PASS_ACCOUNT,
   PASS_CHOICES,
   PASS_JOBS,
   passAnswerText,
   type PassPick,
   pesosOf,
   PLAYER_MONEY,
   toggleGaming,
   togglePass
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
         other: 'selling clothes. ₱2,000',
         pass: null
      });
      for (const [job] of AGENT_JOBS)
         for (const [playerMoney] of PLAYER_MONEY)
            for (const [ownBets] of OWN_BETS) {
               const text = gamingAnswerText({ ...agent, jobs: [job], playerMoney, ownBets });
               const read = tappedGaming(text)?.agent;
               expect(read && agentMissing(read), text).toEqual([]);
            }
      expect(tappedGaming('No')).toEqual({ bets: null, agent: null, other: null, pass: null });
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

describe('the question about other people’s money', () => {
   const pass: PassPick = { ...EMPTY_PASS, picks: ['app'], jobs: ['I load accounts for people'], name: 'Lucky Hippo', earns: '3k', account: 'My own' };

   it('a sign-up that started with the old question keeps its taps', () => {
      expect(asksMoney({ id: 'gaming', text: OLD_GAMING_TEXT })).toBe(false);
      expect(asksMoney({ id: 'gaming', text: 'Does money for other people pass through your GCash or bank?' })).toBe(true);
      expect(asksMoney({ id: 'freetime', text: 'x' })).toBe(false);
   });

   it('"only my own money" stands alone and is an answer; a yes waits for the few questions after it', () => {
      expect(togglePass(pass, 'own')).toEqual({ ...EMPTY_PASS, picks: ['own'] });
      expect(passAnswerText({ ...EMPTY_PASS, picks: ['own'] })).toBe('No, only my own money.');
      expect(passAnswerText(EMPTY_PASS)).toBe('');
      for (const gone of [{ jobs: [] }, { name: ' ' }, { earns: 'a lot' }, { account: null }]) expect(passAnswerText({ ...pass, ...gone })).toBe('');
      // Only an app or site has jobs to tap.
      expect(passAnswerText({ ...pass, picks: ['load'], jobs: [] })).not.toBe('');
   });

   it('says nothing about betting to the person', () => {
      const shown = [...PASS_CHOICES.map((c) => c.label), ...PASS_JOBS.map(([l]) => l), ...PASS_ACCOUNT.map(([l]) => l)].join(' ');
      expect(shown).not.toMatch(/bet|casino|gambl|player|game/i);
   });

   it('the server reads back what was tapped, whatever they tap', () => {
      for (const c of PASS_CHOICES.filter((x) => x.id !== 'own'))
         for (const [job] of PASS_JOBS)
            for (const [account, says] of PASS_ACCOUNT) {
               const text = passAnswerText({ ...pass, picks: [c.id], jobs: [job], account });
               const read = tappedGaming(text)?.pass;
               expect(read, text).toMatchObject({ name: 'Lucky Hippo', earnsPhp: 3000, account: says });
               expect(read!.kinds, text).toHaveLength(1);
               expect(read!.jobs.length, text).toBe(c.id === 'app' ? 1 : 0);
            }
      const all = tappedGaming(passAnswerText({ ...pass, picks: ['load', 'cash', 'app', 'other'], jobs: PASS_JOBS.map(([l]) => l), name: 'x'.repeat(200) }));
      expect(all?.pass?.kinds).toHaveLength(4);
      expect(all?.pass?.jobs).toHaveLength(4);
      expect(tappedGaming('No, only my own money.')).toMatchObject({ bets: null, agent: null, pass: null });
   });

   it('fits the 600 letters an answer may have', () => {
      const long = passAnswerText({ ...pass, picks: ['load', 'cash', 'app', 'other'], jobs: PASS_JOBS.map(([l]) => l), name: 'x'.repeat(200), earns: '9,999,999' });
      expect(long.length).toBeLessThanOrEqual(600);
   });
});
