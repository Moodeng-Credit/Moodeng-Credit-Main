import { type CashOutBody, type CashOutReply, type PayoutOutcome, PESO_CASHOUT_COST_SHARE } from '@/lib/pesoCashOut';

// /withdraw-preview?to=bank&sim=<name>: every screen of the cash-out to a bank without a server, for pictures. All made up.
//
// A scene opens right on its screen; its buttons go on from there like the real ones.

export const PREVIEW_PHONE = '09000000000';
const NUMBER = '001234567890';
export const PREVIEW_NAME = 'JUANA SAMPLE CRUZ';

const BANK_NAMES = [
   'GOTYME BANK',
   'BDO',
   'BPI',
   'MARIBANK',
   'UNIONDIGITAL BANK',
   'METROBANK',
   'LANDBANK /OFBANK',
   'SECURITY BANK',
   'RCBC/DISKARTECH',
   'PNB',
   'UNION BANK',
   'CHINABANK'
];
export const PREVIEW_BANKS = BANK_NAMES.map((name, i) => ({ code: `PREVIEW_${i}`, name }));

export type Scene = {
   step:
      | 'ways'
      | 'tip'
      | 'type'
      | 'phone'
      | 'readback'
      | 'amount'
      | 'quote'
      | 'tracking'
      | 'came_back'
      | 'still_open'
      | 'on_hold'
      | 'another_id';
   accountNumber?: string;
   fromQr?: boolean;
   proven?: boolean;
   amount?: string;
   /** What this price needs, in USDC (the preview wallet holds ?bal=, 50 by default). */
   needs?: number;
   qrFailed?: boolean;
   /** The market rate did not come back with the price: no cost line. */
   noRate?: boolean;
   refunded?: boolean;
   acceptedIds?: string[];
   arrived?: boolean;
};

export const SCENES: Record<string, Scene> = {
   ways: { step: 'ways' },
   'qr-fail': { step: 'ways', qrFailed: true },
   'qr-read': { step: 'readback', fromQr: true },
   tip: { step: 'tip' },
   type: { step: 'type', accountNumber: '' },
   'own-phone': { step: 'type', accountNumber: PREVIEW_PHONE },
   card: { step: 'type', accountNumber: '4111111111111111' },
   phone: { step: 'phone', accountNumber: '09000000001' },
   check: { step: 'readback' },
   amount: { step: 'amount' },
   proven: { step: 'amount', proven: true },
   price: { step: 'quote', amount: '1000' },
   'price-no-rate': { step: 'quote', amount: '1000', noRate: true },
   short: { step: 'quote', amount: '3000', needs: 52.9 },
   'too-small': { step: 'quote', amount: '100', needs: 5000 },
   tracking: { step: 'tracking', amount: '1000' },
   sent: { step: 'tracking', amount: '1000', arrived: true },
   'came-back': { step: 'came_back', refunded: true },
   'coming-back': { step: 'came_back', refunded: false },
   'still-open': { step: 'still_open' },
   'on-hold': { step: 'on_hold' },
   'other-id': { step: 'another_id', acceptedIds: ['passport', 'national ID', "driver's license"] },
   'id-missing': { step: 'another_id' }
};
export const SCENE_NUMBER = NUMBER;
export const SCENE_REASON = 'Beneficiary account not found';

const simName = () => new URLSearchParams(window.location.search).get('sim') ?? '';
export const previewScene = (): Scene | null => (Object.prototype.hasOwnProperty.call(SCENES, simName()) ? SCENES[simName()] : null);

/** The made-up market rate of the previews. */
const MARKET = 58.5;
/** Priced about like the real ones: the market rate and the usual cost on top. */
export const previewPrice = (pesos: number, scene: Scene | null = null): CashOutReply => {
   const required = (scene?.needs ?? (pesos / MARKET) * (1 + PESO_CASHOUT_COST_SHARE)).toFixed(6);
   return {
      ok: true,
      marketRate: scene?.noRate ? null : MARKET,
      result: {
         payment: { id: 'payment_preview', status: 'requires_action' },
         nextAction: {
            type: 'transaction',
            expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
            depositInstructions: {
               address: '0x9f2e000000000000000000000000000000c41a',
               chainId: 8453,
               tokenAddress: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
               decimals: 6,
               amount: required
            }
         }
      }
   };
};

const READY: CashOutReply = { ok: true, emailVerified: true, kycApproved: true, ownPhones: [PREVIEW_PHONE], verifiedName: PREVIEW_NAME };
// What a send ends as: ?sim=end-failed, end-refunded, end-hold; anything else arrives.
const ENDS: Record<string, PayoutOutcome> = { 'end-failed': 'failed', 'end-refunded': 'refunded', 'end-hold': 'on_hold' };
let reviewSince = 0;

export const previewReply = async (body: CashOutBody): Promise<CashOutReply> => {
   await new Promise((r) => setTimeout(r, 600));
   const sim = simName();
   switch (body.cashOut) {
      case 'setup':
         // ?sim=slow holds the setup for 28s (the waiting card), paused = the switch is off, email / verify = the one-time
         // setup at that step, reused = an ID under review that is approved 8s later.
         if (sim === 'slow') await new Promise((r) => setTimeout(r, 28_000));
         if (sim === 'paused') return { ok: false, code: 'cash_out_off', error: 'Cash-out is paused right now.' };
         if (sim === 'no-wallet') return { ok: false, code: 'no_wallet' };
         if (sim === 'email') return { ok: true, emailVerified: false, kycApproved: false, kycStatus: 'not_started' };
         if (sim === 'verify') return { ok: true, emailVerified: true, kycApproved: false, kycStatus: 'not_started' };
         if (sim === 'reused') {
            reviewSince ||= Date.now();
            if (Date.now() - reviewSince < 8000) return { ok: true, emailVerified: true, kycApproved: false, kycStatus: 'requires_review' };
         }
         return READY;
      case 'bank_list':
         return { ok: true, banks: PREVIEW_BANKS };
      case 'qr_read':
         return {
            ok: true,
            account: {
               bankCode: PREVIEW_BANKS[1].code,
               bankName: PREVIEW_BANKS[1].name,
               accountNumber: NUMBER,
               accountName: PREVIEW_NAME,
               inBankList: true
            }
         };
      case 'bank_create':
         // ?sim=compliance shows Stableyard's one-time form after the first "Continue" on the amount.
         if (sim === 'compliance')
            return {
               ok: true,
               result: {
                  payment: { id: 'payment_preview', status: 'requires_action' },
                  nextAction: { type: 'complete_compliance', url: 'https://example.com' }
               }
            };
         return previewPrice(Number(body.amount));
      case 'get':
         return { ok: true, outcome: ENDS[sim] ?? 'succeeded', reason: ENDS[sim] ? SCENE_REASON : null };
      case 'kyc_start':
         return { ok: true, sessionId: 'kyc_preview', verificationUrl: 'https://example.com' };
      case 'kyc_status':
         return { ok: true, sessionId: 'kyc_preview', kycStatus: 'in_progress' };
      default:
         return { ok: true, challengeId: 'account_email_preview' };
   }
};
