import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { alchemyUsdcDeposits, verifyAlchemySignature } from '../../supabase/functions/_shared/alchemyPush';

const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const WALLET = '0x00000000000000000000000000000000000000a1';

const payload = {
   webhookId: 'wh_test',
   type: 'ADDRESS_ACTIVITY',
   event: {
      network: 'BASE_MAINNET',
      activity: [
         {
            fromAddress: '0xabc',
            toAddress: WALLET,
            value: 16.9603,
            hash: '0xh1',
            asset: 'USDC',
            rawContract: { address: USDC.toLowerCase() }
         },
         { fromAddress: '0xabc', toAddress: WALLET, value: 0.001, hash: '0xh2', asset: 'ETH', rawContract: { address: null } },
         {
            fromAddress: '0xabc',
            toAddress: WALLET,
            value: 5,
            hash: '0xh3',
            asset: 'FAKE',
            rawContract: { address: '0x00000000000000000000000000000000000000ff' }
         }
      ]
   }
};

describe('alchemy push', () => {
   it('keeps only real USDC transfers', () => {
      expect(alchemyUsdcDeposits(payload, USDC)).toEqual([{ to: WALLET, from: '0xabc', amount: 16.9603, hash: '0xh1' }]);
      expect(alchemyUsdcDeposits({ ...payload, type: 'MINED_TRANSACTION' }, USDC)).toEqual([]);
      expect(alchemyUsdcDeposits(null, USDC)).toEqual([]);
   });

   it('checks the HMAC signature of the raw body', async () => {
      const raw = JSON.stringify(payload);
      const sig = createHmac('sha256', 'whsec_test').update(raw).digest('hex');
      expect(await verifyAlchemySignature(raw, sig, 'whsec_test')).toBe(true);
      expect(await verifyAlchemySignature(raw, sig.toUpperCase(), 'whsec_test')).toBe(true);
      expect(await verifyAlchemySignature(raw + ' ', sig, 'whsec_test')).toBe(false);
      expect(await verifyAlchemySignature(raw, sig, 'other_key')).toBe(false);
      expect(await verifyAlchemySignature(raw, 'short', 'whsec_test')).toBe(false);
   });
});
