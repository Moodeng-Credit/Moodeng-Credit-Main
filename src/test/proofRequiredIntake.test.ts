// Proof required × the income questions (IntakeFlow, the statement step stubbed): no path finishes without
// proof. The proof card's skip becomes "Can’t add a file here?" (the step's send-page card, checked by the
// server); a proof that can't be read is not taken; a refused send (needProof) asks only for the proof, firm;
// proof that came through the send page answers the proof card. Switch off: the proof card's skip as today.
import { act, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import IntakeCard, { type EvidenceParts } from '@/app/screen/intake/IntakeCard';
import IntakeFlow from '@/app/screen/intake/IntakeFlow';
import type { IntakeAnswers, IntakeReads } from '@/lib/intake/cards';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.setConfig({ testTimeout: 20_000 });

const T = 'a'.repeat(32);
const step = vi.hoisted(() => ({ result: null as unknown, props: [] as Array<Record<string, unknown>> }));
vi.mock('@/components/statement/StatementStep', () => ({
   default: (p: Record<string, unknown> & { onDone: (r: unknown) => void }) => {
      step.props.push(p);
      return h('button', { 'data-testid': 'stub-statement', onClick: () => p.onDone(step.result) }, 'statement');
   }
}));
vi.mock('@/app/screen/intake/InterviewFlow', () => ({ default: () => h('div', { 'data-testid': 'stub-interview' }, 'interview') }));
const files = vi.hoisted(() => ({ saveIntakeCard: vi.fn(), uploadIntakeFiles: vi.fn(), readIntakeCard: vi.fn() }));
vi.mock('@/lib/intake/api', () => ({ ...files, READ_TIMEOUT_MS: 20_000 }));
vi.mock('@/lib/analytics/prescreenSteps', () => ({ trackPrescreenStep: vi.fn() }));
const STRICT = {
   required: true,
   stale: true,
   last_at: null,
   reason: 'never',
   source_hint: null,
   min_days: 28,
   refresh_days: 30,
   open_id: null,
   test: false,
   proof_required: true
};
const gate = vi.hoisted(() => ({ state: null as unknown, proof: 'none' as string | null }));
vi.mock('@/lib/statement/api', () => ({
   fetchStatementState: vi.fn(async () => gate.state),
   fetchProofStatus: vi.fn(async () => gate.proof)
}));

let container: HTMLDivElement;
let root: Root;
const mount = async (el: ReactElement) => act(async () => root.render(el));
const settle = async (ms = 80) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const byText = (t: string) =>
   Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === t) as HTMLElement | undefined;
const click = async (el: HTMLElement | null | undefined) => {
   if (!el) throw new Error(`nothing to click in: ${container.textContent}`);
   await act(async () => el.click());
   await settle();
};
beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   window.scrollTo = (() => undefined) as typeof window.scrollTo;
   step.props = [];
   step.result = null;
   gate.state = STRICT;
   gate.proof = 'none';
   files.uploadIntakeFiles.mockImplementation(async (_t: string, card: string, f: File[]) =>
      f.map((x, i) => ({ path: `${T}/intake-${card}-${i}.png`, name: x.name, mime: x.type, size: 1 }))
   );
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   vi.clearAllMocks();
});
const UP_TO_PROOF = {
   work: 'job',
   payday: 'd1530',
   wait: 'days',
   worktime: { type: 'full', days: 6 },
   band: 'u10',
   side: { has: 'no' }
} as unknown as IntakeAnswers;
const flow = (more: Record<string, unknown> = {}, answers: IntakeAnswers = UP_TO_PROOF) =>
   h(IntakeFlow, {
      token: T,
      boot: { answers, reads: {} },
      locale: 'en',
      interview: true,
      onFinish: vi.fn(),
      onExitBack: vi.fn(),
      ...more
   });

describe('proof required at the income cards', () => {
   it('the statement step at the proof card may hand over to the payslip card ("I\'ll send a payslip instead")', async () => {
      await mount(flow());
      await settle();
      expect(step.props.at(-1)?.payslipExit).toBe(true);
   });

   it('then the proof card: no skip — "Can’t add a file here?" opens the step\'s send-page card; the meter is shown', async () => {
      step.result = { status: 'no_statement', statementId: 's', paths: [], intakeRead: null };
      await mount(flow());
      await settle();
      await click(container.querySelector('[data-testid=stub-statement]') as HTMLElement);
      await settle(450); // the card's input lock (350 ms) and the meter's own chunk
      expect(container.textContent).toContain('Show your payslips');
      expect(container.textContent).toContain('Your GCash history also counts as proof.');
      expect(container.querySelector('[data-testid=chances-meter]')?.getAttribute('data-zone')).toBe('low');
      expect(byText('Can’t add a file right now?')).toBeUndefined();
      const before = step.props.length;
      await click(byText('Can’t add a file here?'));
      expect(files.saveIntakeCard).not.toHaveBeenCalledWith(T, 'proof', { files: [], skipped: true });
      expect(step.props.length).toBeGreaterThan(before);
      expect(step.props.at(-1)?.startView).toBe('browser');
      // Readable proof came through the send page: the proof card is answered as sent there, the cards go on.
      step.result = { status: 'proof_in', statementId: 's', paths: [], intakeRead: null };
      await click(container.querySelector('[data-testid=stub-statement]') as HTMLElement);
      expect(files.saveIntakeCard).toHaveBeenCalledWith(T, 'proof', { files: [], skipped: true });
      expect(container.textContent).not.toContain('Show your payslips');
   });

   it("proof already in another way (a reload): the proof card is not forced — its skip is today's again", async () => {
      gate.proof = 'readable';
      step.result = { status: 'no_statement', statementId: 's', paths: [], intakeRead: null };
      await mount(flow());
      await settle();
      await click(container.querySelector('[data-testid=stub-statement]') as HTMLElement);
      await settle(450);
      expect(byText('Can’t add a file right now?')).toBeTruthy();
      expect(container.querySelector('[data-testid=chances-meter]')?.getAttribute('data-zone')).toBe('ok');
   });

   it('a history sent but not read (reader off), then a reload: the history step is not shown again', async () => {
      gate.state = { ...STRICT, open_id: 's', history_in: true };
      gate.proof = 'readable';
      await mount(flow());
      await settle(450);
      expect(container.querySelector('[data-testid=stub-statement]')).toBeNull();
      expect(files.saveIntakeCard).toHaveBeenCalledWith(T, 'gcash', { files: [], skipped: true });
      expect(files.saveIntakeCard).toHaveBeenCalledWith(T, 'proof', { files: [], skipped: true });
   });

   it('a statement not due any more (after "payslip instead"): still no skip on the proof card', async () => {
      gate.state = { ...STRICT, stale: false, last_at: '2026-12-01T01:00:00Z' };
      await mount(flow());
      await settle(450);
      expect(step.props.length).toBe(0);
      expect(container.textContent).toContain('Show your payslips');
      expect(byText('Can’t add a file here?')).toBeTruthy();
      expect(byText('Can’t add a file right now?')).toBeUndefined();
   });

   it('a proof read that failed (a timeout) is not their fault: the file is kept', async () => {
      gate.state = { ...STRICT, stale: false, last_at: '2026-12-01T01:00:00Z' };
      files.readIntakeCard.mockResolvedValueOnce({
         path: '',
         status: 'failed',
         readable: false,
         doc_type: null,
         monthly_php: null,
         period_days: null,
         currency: null,
         warnings: []
      });
      await mount(flow());
      await settle(450);
      const input = container.querySelector('input[type=file]') as HTMLInputElement;
      await act(async () => {
         Object.defineProperty(input, 'files', { value: [new File(['x'], 'slip.png', { type: 'image/png' })], configurable: true });
         input.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await settle(150);
      expect(files.saveIntakeCard).not.toHaveBeenCalledWith(T, 'proof', null);
      expect(container.textContent).not.toContain('I can’t use this as proof');
   });

   it('a payslip for one cut-off: the card says which half came and asks for the other half by its dates; adding it sends both', async () => {
      const ONE = {
         path: `${T}/intake-proof-0.png`,
         status: 'read',
         readable: true,
         doc_type: 'payslip',
         monthly_php: 9_700,
         period_days: 15,
         currency: 'PHP',
         warnings: [],
         pay_halves: { got: ['Nov 1–15'], full: false, need: 'Nov 16–30' }
      };
      const pick = async (name: string) => {
         const input = container.querySelector('input[type=file]') as HTMLInputElement;
         await act(async () => {
            Object.defineProperty(input, 'files', { value: [new File(['x'], name, { type: 'image/png' })], configurable: true });
            input.dispatchEvent(new Event('change', { bubbles: true }));
         });
         await settle(120);
      };
      step.result = { status: 'no_statement', statementId: 's', paths: [], intakeRead: null };
      files.readIntakeCard
         .mockResolvedValueOnce(ONE)
         .mockResolvedValueOnce({ ...ONE, monthly_php: 19_400, period_days: 30, pay_halves: { got: ['Nov 1–15', 'Nov 16–30'], full: true } });
      await mount(flow());
      await settle();
      await click(container.querySelector('[data-testid=stub-statement]') as HTMLElement);
      await settle(450);
      await pick('nov1-15.png');
      expect(container.textContent).toContain('Got your payslip: Nov 1–15 ✓');
      expect(container.querySelector('[data-testid=proof-gap]')?.textContent).toBe('That’s half a month. Now send the other half: Nov 16–30');
      expect(byText('Next')).toBeUndefined();
      // "Add Nov 16–30 payslip": the picker adds to the first one; both are read together and saved on the card.
      await click(byText('Add Nov 16–30 payslip'));
      await pick('nov16-30.png');
      expect(files.readIntakeCard).toHaveBeenLastCalledWith(T, 'proof', [
         expect.objectContaining({ name: 'nov1-15.png' }),
         expect.objectContaining({ name: 'nov16-30.png' })
      ]);
      expect(files.saveIntakeCard).toHaveBeenLastCalledWith(T, 'proof', {
         files: [expect.objectContaining({ name: 'nov1-15.png' }), expect.objectContaining({ name: 'nov16-30.png' })]
      });
      // A whole month: both halves named, nothing asked, Next.
      expect(container.textContent).toContain('Got a whole month: Nov 1–15 + Nov 16–30 ✓');
      expect(container.querySelector('[data-testid=proof-gap]')).toBeNull();
      expect(byText('Next')).toBeDefined();
   });

   it('a payslip for one cut-off: "I don’t have it" keeps the one payslip and goes on', async () => {
      step.result = { status: 'no_statement', statementId: 's', paths: [], intakeRead: null };
      files.readIntakeCard.mockResolvedValueOnce({
         path: `${T}/intake-proof-0.png`,
         status: 'read',
         readable: true,
         doc_type: 'payslip',
         monthly_php: 9_700,
         period_days: 15,
         currency: 'PHP',
         warnings: [],
         pay_halves: { got: ['Nov 1–15'], full: false, need: 'Nov 16–30' }
      });
      await mount(flow());
      await settle();
      await click(container.querySelector('[data-testid=stub-statement]') as HTMLElement);
      await settle(450);
      const input = container.querySelector('input[type=file]') as HTMLInputElement;
      await act(async () => {
         Object.defineProperty(input, 'files', { value: [new File(['x'], 'nov1-15.png', { type: 'image/png' })], configurable: true });
         input.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await settle(120);
      await click(byText('I don’t have it'));
      await settle(450);
      expect(files.readIntakeCard).toHaveBeenCalledTimes(1);
      expect(container.textContent).not.toContain('Show your payslips');
      expect(container.querySelector('[data-testid=proof-gap]')).toBeNull();
   });

   it("a proof the reader can't use is not taken: the card stays and says so", async () => {
      step.result = { status: 'no_statement', statementId: 's', paths: [], intakeRead: null };
      files.readIntakeCard.mockResolvedValueOnce({
         path: `${T}/intake-proof-0.png`,
         status: 'unreadable',
         readable: false,
         doc_type: 'other',
         monthly_php: null,
         period_days: null,
         currency: null,
         warnings: []
      });
      await mount(flow());
      await settle();
      await click(container.querySelector('[data-testid=stub-statement]') as HTMLElement);
      const input = container.querySelector('input[type=file]') as HTMLInputElement;
      await act(async () => {
         Object.defineProperty(input, 'files', { value: [new File(['x'], 'selfie.png', { type: 'image/png' })], configurable: true });
         input.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await settle(120);
      expect(container.textContent).toContain('I can’t use this as proof. Add a clearer one, or a different paper.');
      expect(files.saveIntakeCard).toHaveBeenCalledWith(T, 'proof', null);
      expect(byText('Next')).toBeUndefined();
      expect(container.textContent).toContain('Show your payslips');
   });

   it('a refused send (needProof): only the proof ask, firm (3 misses); proof in → finish again', async () => {
      const onFinish = vi.fn();
      const all = { ...UP_TO_PROOF, proof: { files: [], skipped: true } } as unknown as IntakeAnswers;
      await mount(flow({ needProof: true, onFinish }, all));
      await settle();
      expect(step.props.at(-1)?.startMisses).toBe(3);
      expect(onFinish).not.toHaveBeenCalled();
      step.result = { status: 'proof_in', statementId: 's', paths: [], intakeRead: null };
      await click(container.querySelector('[data-testid=stub-statement]') as HTMLElement);
      expect(onFinish).toHaveBeenCalledTimes(1);
   });
});

describe('switch off (proof_required false): the proof card as today', () => {
   it('"Can’t add a file right now?" skips; no meter', async () => {
      gate.state = { ...STRICT, required: false, stale: false, proof_required: false };
      await mount(flow());
      await settle();
      expect(step.props.length).toBe(0);
      expect(container.querySelector('[data-testid=chances-meter]')).toBeNull();
      expect(container.textContent).not.toContain('Your GCash history also counts as proof.');
      await settle(450);
      await click(byText('Can’t add a file right now?'));
      expect(files.saveIntakeCard).toHaveBeenCalledWith(T, 'proof', { files: [], skipped: true });
   });
   it("statement on, proof_required off: the step, then the proof card's skip as today", async () => {
      gate.state = { ...STRICT, proof_required: false };
      step.result = { status: 'no_statement', statementId: 's', paths: [], intakeRead: null };
      await mount(flow());
      await settle();
      await click(container.querySelector('[data-testid=stub-statement]') as HTMLElement);
      await settle(450);
      expect(container.querySelector('[data-testid=chances-meter]')).toBeNull();
      await click(byText('Can’t add a file right now?'));
      expect(files.saveIntakeCard).toHaveBeenCalledWith(T, 'proof', { files: [], skipped: true });
   });
});

// George 2026-12-17: three payslips were on the card, one more upload timed out, the card showed only the skip link, and
// the skip replaced the payslips with "no file".
describe('papers already sent stay', () => {
   const pick = async (name: string) => {
      const input = container.querySelector('input[type=file]') as HTMLInputElement;
      await act(async () => {
         Object.defineProperty(input, 'files', { value: [new File(['x'], name, { type: 'image/png' })], configurable: true });
         input.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await settle(150);
   };
   const GOOD = { path: `${T}/intake-proof-0.png`, status: 'read', readable: true, doc_type: 'gcash_history', monthly_php: 18_000, period_days: 30, currency: 'PHP', warnings: [] };
   it('one more upload that fails: the card says so, keeps the good file, shows no skip link, and Next goes on with it', async () => {
      gate.state = { ...STRICT, required: false, stale: false, proof_required: false };
      files.readIntakeCard.mockResolvedValue(GOOD);
      await mount(flow());
      await settle(450);
      await pick('slip.png');
      expect(container.textContent).toContain('Got it ✓');
      files.uploadIntakeFiles.mockResolvedValueOnce(null);
      await pick('again.png');
      expect(container.textContent).toContain('Couldn’t send. Check your connection and try again.');
      expect(container.textContent).toContain('What you sent before is still here ✓');
      expect(byText('Can’t add a file right now?')).toBeUndefined();
      await click(byText('Next'));
      expect(files.saveIntakeCard).toHaveBeenLastCalledWith(T, 'proof', { files: [expect.objectContaining({ name: 'slip.png' })] });
      expect(files.saveIntakeCard).not.toHaveBeenCalledWith(T, 'proof', { files: [], skipped: true });
   });
   it('a locked bill: asks for a screenshot or photo of it, never its password; the locked file is not kept as the bill', async () => {
      gate.state = { ...STRICT, required: false, stale: false, proof_required: false };
      const answers = { ...UP_TO_PROOF, proof: { files: [{ path: `${T}/intake-proof-0.png`, name: 'slip.png', mime: 'image/png', size: 1 }] } } as unknown as IntakeAnswers;
      const reads = { proof: { ...GOOD, doc_type: 'payslip', monthly_php: 8_000 } } as unknown as IntakeReads;
      const upToBill = { ...answers, rent: { mode: 'pay', amount: 2000 }, bills: { none: false, amount: 1000 }, late: { v: 'no', amount: null }, debts: { has: 'no', who: [], monthly: null, late: null } } as unknown as IntakeAnswers;
      await mount(flow({ boot: { answers: upToBill, reads } }));
      await settle(450);
      for (let i = 0; i < 12 && !container.textContent?.includes('Add your bill'); i++) {
         const next = byText('Next') ?? byText('Skip');
         if (!next || (next as HTMLButtonElement).disabled) break;
         await click(next);
         await settle(400);
      }
      expect(container.textContent).toContain('Add your bill');
      files.readIntakeCard.mockResolvedValue({ path: `${T}/intake-bill-0.png`, status: 'unreadable', readable: false, doc_type: null, monthly_php: null, period_days: null, currency: null, warnings: ['file-1.pdf is a password-protected PDF'] });
      await pick('bill.png');
      expect(container.textContent).toContain('This file is locked, so I can’t open it. Add a screenshot or photo of it instead.');
      expect(container.textContent).not.toMatch(/password/i);
      expect(container.textContent).not.toContain('Got it ✓');
      expect(files.saveIntakeCard).toHaveBeenLastCalledWith(T, 'bill', null);
      expect(byText('Add your bill')).toBeTruthy();
   });
   it('a first upload that fails: nothing to keep, so the skip link is there as before', async () => {
      gate.state = { ...STRICT, required: false, stale: false, proof_required: false };
      files.uploadIntakeFiles.mockResolvedValueOnce(null);
      await mount(flow());
      await settle(450);
      await pick('slip.png');
      expect(container.textContent).not.toContain('What you sent before is still here');
      await click(byText('Can’t add a file right now?'));
      expect(files.saveIntakeCard).toHaveBeenCalledWith(T, 'proof', { files: [], skipped: true });
   });
   it('"no history" at the statement step keeps a history already on the card', async () => {
      const gcash = { files: [{ path: `${T}/intake-gcash-0.png`, name: 'h.png', mime: 'image/png', size: 1 }] };
      step.result = { status: 'no_statement', statementId: 's', paths: [], intakeRead: null };
      await mount(flow({}, { ...UP_TO_PROOF, gcash } as unknown as IntakeAnswers));
      await settle();
      await click(container.querySelector('[data-testid=stub-statement]') as HTMLElement);
      expect(files.saveIntakeCard).toHaveBeenCalledWith(T, 'gcash', gcash);
      expect(files.saveIntakeCard).not.toHaveBeenCalledWith(T, 'gcash', { files: [], skipped: true });
   });
   // The read-then-ask steps on (evidence_signup): "Here is what I see", and the half-month payslip.
   const proofCard = (evidence: EvidenceParts, more: Record<string, unknown> = {}) =>
      h(IntakeCard, {
         answers: { ...UP_TO_PROOF, proof: { files: [{ path: `${T}/intake-proof-0.png`, name: 'slip.png', mime: 'image/png', size: 1 }] } },
         card: 'proof',
         evidence,
         lang: 'en',
         onAddMore: vi.fn(),
         onCommit: vi.fn(),
         onSkipUpload: vi.fn(),
         onUpload: vi.fn(),
         uploadError: 'Couldn’t send.',
         uploadState: 'error',
         ...more
      } as unknown as Parameters<typeof IntakeCard>[0]);
   const seen = { facts: { kind: 'payslip', from: null, to: null, moneyIn: null, pay: 18_000 }, onOk: vi.fn(), onWrong: vi.fn(() => true) };
   const exact = { steps: [], bullets: [], button: 'Send the screenshots', link: 'Another app', onLink: vi.fn() } as unknown as EvidenceParts['exact'];
   it('"This is wrong", then the new one fails to send: the error and the earlier file, not "is this right?" again, and no try is used', async () => {
      await mount(proofCard({ exact, seen, half: true } as EvidenceParts));
      expect(container.textContent).toContain('Couldn’t send.');
      expect(container.textContent).toContain('What you sent before is still here ✓');
      expect(byText('Next')).toBeDefined();
      expect(byText('Send a different one')).toBeDefined();
      expect(container.querySelector('[data-testid=evidence-seen]')).toBeNull();
      await click(byText('Send a different one'));
      expect(seen.onWrong).not.toHaveBeenCalled();
      // The same card without the error still asks.
      await mount(proofCard({ exact, seen, half: true } as EvidenceParts, { uploadState: 'done', uploadError: null }));
      expect(container.querySelector('[data-testid=evidence-seen]')).not.toBeNull();
   });
   it('half a month, then the other half fails to send: the error, and it still asks for the other half', async () => {
      await mount(proofCard({ exact, seen, half: true } as EvidenceParts, { payHalves: { got: ['Nov 1–15'], full: false, need: 'Nov 16–30' } }));
      expect(container.textContent).toContain('Couldn’t send.');
      expect(container.querySelector('[data-testid=proof-gap]')?.textContent).toContain('Nov 16–30');
      expect(byText('Send the other half')).toBeDefined();
      expect(byText('Can’t add a file right now?')).toBeUndefined();
   });
});
