import { describe, expect, it } from 'vitest';

import { feeSummary, fromBaseUnits, FUNDING_ROUTES, newExternalId, statusText, toBaseUnits } from '@/lib/openfortFunding';

describe('toBaseUnits', () => {
   it('converts plain decimals without floating point', () => {
      expect(toBaseUnits('1', 6)).toBe('1000000');
      expect(toBaseUnits('1', 18)).toBe('1000000000000000000');
      expect(toBaseUnits('0.75', 6)).toBe('750000');
      expect(toBaseUnits('1.5', 6)).toBe('1500000');
   });

   it('rejects anything that is not a positive amount the token can hold', () => {
      for (const bad of ['', '0', '-1', 'abc', '1.2345678']) expect(toBaseUnits(bad, 6)).toBeNull();
   });
});

describe('fromBaseUnits', () => {
   it('trims trailing zeros and rounds half up to 4 places', () => {
      expect(fromBaseUnits('1500000', 6)).toBe('1.5');
      expect(fromBaseUnits('1000000', 6)).toBe('1');
      expect(fromBaseUnits('9999960', 6)).toBe('10');
   });
});

describe('feeSummary', () => {
   // Dollar figures are rounded half up to 4 decimal places, then trailing zeros are trimmed.
   // The gas line keeps 3 significant digits, cut (not rounded).
   it('Ethereum sample (6 decimals)', () => {
      const fees = [
         { kind: 'gas', amount: '25656283312000', currency: 'ETH' },
         { kind: 'relayerGas', amount: '346515', currency: 'USDC' },
         { kind: 'relayerService', amount: '21005', currency: 'USDC' }
      ];
      const summary = feeSummary(fees, 6, '10000000', 'ETH');
      expect(summary.takenUsd).toBe('0.3675'); // 0.36752
      expect(summary.arrivesUsd).toBe('9.6325'); // 9.63248
      expect(summary.gasLine?.startsWith('0.0000256')).toBe(true);
      expect(summary.gasLine).toBe('0.0000256 ETH');
   });

   it('BNB sample (18 decimals)', () => {
      const fees = [
         { kind: 'relayerGas', amount: '4029804942445072', currency: 'USDC' },
         { kind: 'relayerService', amount: '30005001250312578', currency: 'USDC' }
      ];
      const summary = feeSummary(fees, 18, '10000000000000000000', 'BNB');
      expect(summary.takenUsd).toBe('0.034'); // 0.03403480…
      expect(summary.arrivesUsd).toBe('9.966'); // 9.96596519…
      expect(summary.gasLine).toBeNull();
   });

   it('never lets the amount that arrives go below 0', () => {
      const summary = feeSummary([{ kind: 'relayerService', amount: '2000000', currency: 'USDC' }], 6, '1000000');
      expect(summary.arrivesUsd).toBe('0');
   });

   it('every route has a native coin for the gas line', () => {
      expect(FUNDING_ROUTES.map((route) => route.nativeSymbol)).toEqual(['ETH', 'POL', 'ETH', 'BNB', 'ETH']);
   });
});

describe('statusText', () => {
   it.each([
      ['requires_payment_method', 'Setting up', 'wait'],
      ['waiting_payment', 'Waiting for your money', 'wait'],
      ['processing', 'Converting to USDC on Base', 'wait'],
      ['succeeded', 'In your wallet', 'done'],
      ['bounced', 'Sent back to the sender', 'bad'],
      ['expired', 'Expired, nothing arrived', 'bad'],
      ['something_new', 'something_new', 'wait']
   ])('%s', (status, label, tone) => {
      expect(statusText(status)).toEqual({ label, tone });
   });
});

describe('newExternalId', () => {
   it('is unique per attempt', () => {
      const a = newExternalId('user-1', 'ethereum', 1000);
      const b = newExternalId('user-1', 'ethereum', 1001);
      expect(a).toBe('testlab-user-1-ethereum-1000');
      expect(a).not.toBe(b);
   });
});
