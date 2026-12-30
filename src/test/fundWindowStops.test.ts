import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The Fund window: no way to pay is on screen until everything that must stop the money is settled. Made-up people only.
const api = vi.hoisted(() => ({
   getLoanCapStatus: vi.fn(),
   getLoanFundingLinks: vi.fn(),
   getLoanRiskVerdict: vi.fn(),
   getLoanProofAsk: vi.fn(),
   overrideLoanCap: vi.fn(),
   recordAdminFunding: vi.fn(),
   fundWithoutProof: vi.fn(),
   usdcToBaseUnits: (n: number) => BigInt(Math.round(n * 1e6))
}));
const vault = vi.hoisted(() => ({ drawFromVault: vi.fn(), readVaultStatus: vi.fn() }));
vi.mock('@/lib/loanNotes/api', () => api);
vi.mock('@/lib/borrowerTier/api', () => ({
   getTierPanel: vi.fn().mockRejectedValue(new Error('off')),
   askAiReview: vi.fn(),
   setBorrowerTier: vi.fn()
}));
vi.mock('@/lib/sickReasonApi', () => ({ getLoanSickInfo: vi.fn().mockResolvedValue(null) }));
vi.mock('@/lib/web3/bitrepoVault', () => ({ BITREPO_VAULT_URL: '#', vaultBorrowerId: () => '0x', ...vault }));
vi.mock('@/lib/web3/loanManager', () => ({ ensureUsdcAllowance: vi.fn(), getLoanManagerService: vi.fn() }));
vi.mock('@/views/dashboard/components/IdBoardFund', () => ({ default: () => null }));
vi.mock('@/components/loading/VaultLensLoader', () => ({ VAULT_LENS_MIN_MS: 0, VaultLensLoader: () => null }));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@rainbow-me/rainbowkit', () => ({ useConnectModal: () => ({ openConnectModal: vi.fn() }) }));
vi.mock('@/components/loading/PaymentProgressRing', () => ({ PaymentProgressOverlay: () => null }));
vi.mock('@/config/loanFundingConfig', () => ({ txExplorerUrl: () => '#' }));
vi.mock('wagmi', () => ({ useAccount: () => ({ address: '0x1111111111111111111111111111111111111111' }) }));

const { default: FundingMethodModal } = await import('@/components/funding/FundingMethodModal');
const { EARLY_OK_MS, startFundChecks, takeFundChecks } = await import('@/components/funding/fundChecks');

const verdict = (v: 'go' | 'careful' | 'stop') => ({
   stage: 'pre_fund',
   verdict: v,
   rule_verdict: v,
   at: '2026-12-01T00:00:00Z',
   ai: null,
   checks:
      v === 'go'
         ? []
         : [{ key: 'mule', title: 'Mule & fraud scan', status: v === 'stop' ? 'stop' : 'watch', lines: ['same wallet as another account'] }]
});
const link = { user_id: 'u2', username: 'other.one', name: null, status: 'rejected', via: ['same WhatsApp number'], loans: 1, owed: 5 };
const cap = { cap: 50, inUse: 0, amount: 20, over: false, override: null, soft: false, note: null };

describe('Fund window: what stops the money', () => {
   let box: HTMLElement;
   let root: Root;
   beforeEach(() => {
      window.sessionStorage.clear();
      api.getLoanCapStatus.mockResolvedValue(cap);
      api.getLoanFundingLinks.mockResolvedValue([]);
      api.getLoanRiskVerdict.mockResolvedValue(verdict('go'));
      api.getLoanProofAsk.mockResolvedValue(null);
      vault.readVaultStatus.mockResolvedValue({
         paused: false,
         availableToDraw: 100_000_000n,
         termLimitSeconds: 4000 * 86400,
         canDraw: true
      });
      vault.drawFromVault.mockReset();
      box = document.createElement('div');
      document.body.append(box);
      root = createRoot(box);
   });
   afterEach(() => {
      act(() => root.unmount());
      box.remove();
   });
   const show = async () => {
      const target = {
         loanId: 'loan-1',
         borrowerUserId: 'u1',
         borrowerWallet: '0x2222222222222222222222222222222222222222',
         borrowerName: 'Ana Test',
         principal: 20,
         totalOwed: 22,
         dueDate: '2030-02-01T00:00:00Z'
      };
      await act(async () => root.render(createElement(FundingMethodModal, { target, onClose: vi.fn(), onDirectLend: vi.fn() })));
      await act(async () => undefined);
   };
   const button = (text: string) => [...box.querySelectorAll('button')].find((b) => b.textContent?.includes(text));
   const tap = async (text: string) => {
      const b = button(text);
      if (!b) throw new Error(`no button "${text}" in: ${box.textContent}`);
      await act(async () => b.click());
   };
   const canPay = () => ['Vault Lend', 'Smart Contract Lend', 'Direct Lend'].filter((x) => button(x)).length;
   const TICK = 'I checked the red lines, fund anyway';

   it('lets a clear one through, and a careful one without a tick', async () => {
      await show();
      expect(canPay()).toBe(3);
      api.getLoanRiskVerdict.mockResolvedValue(verdict('careful'));
      act(() => root.unmount());
      root = createRoot(box);
      await show();
      expect(box.textContent).toContain('Be careful');
      expect(canPay()).toBe(3);
   });

   it('a red check needs the tick, and its line is on screen', async () => {
      api.getLoanRiskVerdict.mockResolvedValue(verdict('stop'));
      await show();
      expect(box.textContent).toContain('Same wallet as another account');
      expect(canPay()).toBe(0);
      await tap(TICK);
      expect(canPay()).toBe(3);
   });

   it('another account on the same WhatsApp needs the tick too, whatever the risk check says', async () => {
      api.getLoanFundingLinks.mockResolvedValue([link]);
      await show();
      expect(box.textContent).toContain('@other.one');
      expect(box.textContent).toContain('Stop and check');
      expect(canPay()).toBe(0);
      await tap(TICK);
      expect(canPay()).toBe(3);
   });

   it.each([
      ['the risk check', 'getLoanRiskVerdict'],
      ['the other accounts', 'getLoanFundingLinks'],
      ['the cap', 'getLoanCapStatus']
   ] as const)('waits for %s, and a failure is never a go', async (_, fn) => {
      api[fn].mockReturnValue(new Promise(() => undefined));
      await show();
      expect(canPay()).toBe(0);
      act(() => root.unmount());
      root = createRoot(box);
      api[fn].mockRejectedValue(new Error('down'));
      await show();
      expect(canPay()).toBe(0);
      // The cap is about the amount, not the person.
      if (fn !== 'getLoanCapStatus') expect(box.textContent).not.toContain('Looks good');
      if (fn === 'getLoanFundingLinks') expect(box.textContent).toContain('Not fully checked');
      expect(button('Try again')).toBeTruthy();
   });

   it('info that never came and a loan over the cap still stop it', async () => {
      api.getLoanProofAsk.mockResolvedValue({
         state: 'open',
         labels: ['Payslip'],
         asked_by: 'Emma',
         asked_at: '2026-12-01T00:00:00Z',
         opened_at: null,
         remove_at: null,
         fund_anyway: null
      });
      await show();
      expect(canPay()).toBe(0);
      act(() => root.unmount());
      root = createRoot(box);
      api.getLoanProofAsk.mockResolvedValue(null);
      api.getLoanCapStatus.mockResolvedValue({ ...cap, over: true });
      await show();
      expect(box.textContent).toContain('Over this borrower’s cap');
      expect(canPay()).toBe(0);
   });

   it('coming back from connecting a wallet does not skip the tick', async () => {
      window.sessionStorage.setItem('moodeng:fund-modal-resume', JSON.stringify({ loanId: 'loan-1', method: 'vault', at: Date.now() }));
      api.getLoanRiskVerdict.mockResolvedValue(verdict('stop'));
      await show();
      expect(button('Send 20 USDC')).toBeUndefined();
      expect(box.textContent).toContain('Same wallet as another account');
      await tap(TICK);
      expect(button('Send 20 USDC')).toBeTruthy();
   });

   it('after Vault Lend the check is one line, and what is sent is the loan itself', async () => {
      api.getLoanRiskVerdict.mockResolvedValue(verdict('careful'));
      vault.drawFromVault.mockRejectedValue(new Error('closed'));
      await show();
      await tap('Vault Lend');
      expect(box.textContent).toContain('Be careful, 1 thing to check');
      expect(box.textContent).not.toContain('Same wallet as another account');
      await tap('Send 20 USDC');
      expect(vault.drawFromVault).toHaveBeenCalledTimes(1);
      expect(vault.drawFromVault.mock.calls[0][0]).toMatchObject({
         loanId: 'loan-1',
         recipient: '0x2222222222222222222222222222222222222222',
         amount: 20_000_000n,
         totalDue: 22_000_000n
      });
   });

   it('shows our own checks at once; the AI’s words come after, and can still bring a red line', async () => {
      const own = { ...verdict('careful'), pending: true };
      let finish: (v: unknown) => void = () => undefined;
      api.getLoanRiskVerdict.mockImplementation((_: string, how?: { quick?: boolean }) =>
         how?.quick ? Promise.resolve(own) : new Promise((resolve) => (finish = resolve))
      );
      await show();
      expect(box.textContent).toContain('Be careful');
      expect(canPay()).toBe(3);
      await tap('Everything we checked');
      expect(box.textContent).toContain('The AI is still writing');
      await act(async () => finish({ ...verdict('careful'), ai: { summary: 'Pays on time so far.' } }));
      expect(box.textContent).toContain('Pays on time so far.');
      expect(box.textContent).not.toContain('The AI is still writing');
      // Again, and this time a red one came up in between: it needs its own tick.
      act(() => root.unmount());
      root = createRoot(box);
      await show();
      await act(async () => finish(verdict('stop')));
      expect(canPay()).toBe(0);
      expect(button(TICK)).toBeTruthy();
   });

   it('the AI not answering changes nothing about our own checks', async () => {
      api.getLoanRiskVerdict.mockImplementation((_: string, how?: { quick?: boolean }) =>
         how?.quick ? Promise.resolve({ ...verdict('stop'), pending: true }) : Promise.reject(new Error('down'))
      );
      await show();
      expect(box.textContent).toContain('Same wallet as another account');
      expect(canPay()).toBe(0);
      await tap('Everything we checked');
      expect(box.textContent).not.toContain('The AI is still writing');
   });

   it('checks asked early are used once, only for that loan, and only while they are new', async () => {
      const calls = () => api.getLoanRiskVerdict.mock.calls.length;
      api.getLoanRiskVerdict.mockClear();
      startFundChecks('loan-1', 1000);
      startFundChecks('loan-1', 2000);
      expect(calls()).toBe(1);
      takeFundChecks('loan-1', 3000);
      expect(calls()).toBe(1);
      takeFundChecks('loan-1', 4000);
      expect(calls()).toBe(2);
      startFundChecks('loan-1', 5000);
      takeFundChecks('loan-2', 6000);
      expect(calls()).toBe(4);
      startFundChecks('loan-1', 7000);
      takeFundChecks('loan-1', 7000 + EARLY_OK_MS);
      expect(calls()).toBe(6);
   });

   it('an early check that failed is asked again by the window', async () => {
      api.getLoanCapStatus.mockRejectedValueOnce(new Error('asleep'));
      startFundChecks('loan-1');
      await show();
      expect(canPay()).toBe(3);
   });
});
