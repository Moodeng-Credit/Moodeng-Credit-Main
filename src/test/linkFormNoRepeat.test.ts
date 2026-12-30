// @vitest-environment jsdom
import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import CallFollowupsPanel from '@/app/admin/CallFollowupsPanel';
import ProofRequestComposer from '@/app/admin/ProofRequestComposer';
import { ALSO_WALLET_LABEL, type OpenProofLink, type ProofItem } from '@/lib/proofRequests';

// The two forms that make a link: no second link for the same papers, a reason for a paper we hold. Made-up people and papers.
const api = vi.hoisted(() => ({
   agentProofPicks: vi.fn(),
   createProofRequest: vi.fn(),
   getCallFollowups: vi.fn(),
   openProofLinks: vi.fn(),
   resendProofRequest: vi.fn()
}));
vi.mock('@/app/admin/adminSupabase', () => api);
const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));
vi.mock('@/app/admin/stillOwes', () => ({ loadStillOwes: () => Promise.resolve(null) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PAY = 'The account your pay goes into';
const NOT_ANSWERED = 'They have not answered the link that asks for this';
const openLink = (items: ProofItem[], id = 'old1'): OpenProofLink => ({
   id,
   token: `made-up-${id}`,
   created_at: '2026-04-07T03:00:00Z',
   expires_at: '2026-04-21T03:00:00Z',
   sent_at: null,
   sent_via: null,
   opened_at: null,
   items
});
const oldHistory: ProofItem = { id: 'wallet', kind: 'proof', label: 'GCash or Maya history' };
const history = (over: Record<string, unknown> = {}) => ({
   data: { papers: [{ id: 'papers_history', label: 'One month of GCash or bank history', done: false, asked: 0, ...over }], asks: [] },
   error: null
});

let root: Root;
let host: HTMLElement;
beforeEach(() => {
   host = document.body.appendChild(document.createElement('div'));
   root = createRoot(host);
   vi.resetAllMocks();
   api.openProofLinks.mockResolvedValue([]);
   api.resendProofRequest.mockResolvedValue(undefined);
   api.createProofRequest.mockResolvedValue({ id: 'r1', token: 'made-up-token', whySaved: true });
   rpc.mockResolvedValue(history());
});
afterEach(async () => {
   await act(async () => root.unmount());
   host.remove();
});
const nothing = () => {};
// The database's own sentence (20261230070000_team_link_no_repeat.sql).
const refusal = (names: string) => new Error(`We already have: ${names}. Say why it is needed again (10 letters or more).`);
const address: ProofItem = { id: 'address', kind: 'proof', label: 'Proof of address' };
const button = (name: string) => {
   const found = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(name));
   if (!found) throw new Error(`no button "${name}"`);
   return found;
};
const press = (name: string) => act(async () => button(name).click());
const type = (field: string, value: string) =>
   act(async () => {
      const input = host.querySelector(field) as HTMLInputElement | HTMLTextAreaElement;
      const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
   });
const WHY = 'textarea[aria-label="Why do you need it again?"]';
const sentItems = () => (api.createProofRequest.mock.calls[0][0].items as ProofItem[]).map((i) => i.id);

describe('the link form', () => {
   const open = () =>
      act(async () => root.render(createElement(ProofRequestComposer, { userId: 'u1', name: 'Ana', firstName: 'Ana', onClose: nothing })));

   it('everything picked is on their link: that link goes again, no second one', async () => {
      api.openProofLinks.mockResolvedValue([openLink([oldHistory])]);
      await open();
      expect(host.textContent).toContain('Asks for: GCash or Maya history');
      await press(PAY);
      expect(host.textContent).toContain(NOT_ANSWERED);
      expect(button('All of this is on their link already').disabled).toBe(true);
      await press('Send the same link again');
      expect(api.resendProofRequest.mock.calls).toEqual([['old1']]);
      expect(host.textContent).toContain('Sent again.');
      expect(api.createProofRequest).not.toHaveBeenCalled();
   });
   it('it did not go: it says so, and can be tried again', async () => {
      api.openProofLinks.mockResolvedValue([openLink([oldHistory])]);
      api.resendProofRequest.mockRejectedValueOnce(new Error('down'));
      await open();
      await press('Send the same link again');
      expect(host.textContent).toContain('That did not send. Try again.');
      await press('Send the same link again');
      expect(host.textContent).toContain('Sent again.');
   });
   it('a repeated row stays off the new link', async () => {
      api.openProofLinks.mockResolvedValue([openLink([oldHistory])]);
      await open();
      await press(PAY);
      await press('Proof of address');
      await press('Make a new link for 1 thing');
      expect(sentItems()).toEqual(['address']);
      expect(api.createProofRequest.mock.calls[0][0].why).toBeNull();
   });
   it('a repeated row asked 3 times does not hold up the other rows', async () => {
      api.openProofLinks.mockResolvedValue([openLink([oldHistory])]);
      rpc.mockResolvedValue(history({ asked: 3 }));
      await open();
      await press(PAY);
      await press('Proof of address');
      await press('Make a new link for 1 thing');
      expect(api.createProofRequest).toHaveBeenCalledTimes(1);
   });
   it('a paper we hold: only with a reason', async () => {
      rpc.mockResolvedValue(history({ done: true }));
      await open();
      expect(host.querySelector(WHY)).toBeNull();
      await press(PAY);
      expect(host.textContent).toContain(`We already have: ${PAY}.`);
      expect(button('Say why you need it again').disabled).toBe(true);
      await type(WHY, '123456789');
      expect(button('Say why you need it again').disabled).toBe(true);
      await type(WHY, ' The file stops too early. ');
      await press('Make the link for 1 thing');
      expect(api.createProofRequest.mock.calls[0][0].why).toBe('The file stops too early.');
      expect(host.textContent).not.toContain('Your reason was not saved');
   });
   const received = { at: '2026-04-08T13:32:00Z', door: 'documents', files: 1, unsure: true };
   it.each([
      ['is being read', { state: 'reading' }, `${PAY}: Sent or answered already. It waits for a look.`],
      ['may have come in', { state: 'missing', received }, `${PAY}: A file came in by the Documents page on 8 Apr at 21:32 and is not read yet. It may be this paper.`],
      ['was asked 3 times', { asked: 3 }, `Asked for 3 times in the last 24 hours: ${PAY}.`]
   ])('a paper that %s: only with a reason, and then one tap', async (_name, over, line) => {
      rpc.mockResolvedValue(history(over));
      await open();
      await press(PAY);
      expect(host.textContent).toContain(`${line}Why do you need it again?`);
      expect(button('Say why you need it again').disabled).toBe(true);
      await type(WHY, 'The file stops too early.');
      await press('Make the link for 1 thing');
      expect(api.createProofRequest.mock.calls.map(([sent]) => sent.why)).toEqual(['The file stops too early.']);
   });
   it('their GCash or Maya as well, asked 3 times: no reason, one more tap as before', async () => {
      rpc.mockResolvedValue(history({ asked: 3 }));
      await open();
      await press(ALSO_WALLET_LABEL);
      expect(host.querySelector(WHY)).toBeNull();
      await press('Make the link for 1 thing');
      expect(api.createProofRequest).not.toHaveBeenCalled();
      await press('Send anyway');
      expect(api.createProofRequest).toHaveBeenCalledTimes(1);
   });
   it('we could not read the list, the database says it came in: the box opens with its words', async () => {
      rpc.mockRejectedValue(new Error('down'));
      api.createProofRequest.mockRejectedValueOnce(
         new Error(`Already with us and not looked at yet, or a file that may be it is not read yet: ${PAY}. Say why it is asked for again (10 letters or more).`)
      );
      await open();
      await press(PAY);
      await press('Make the link for 1 thing');
      expect(host.textContent).toContain(`Already with us and not looked at yet, or a file that may be it is not read yet: ${PAY}.Why do you need it again?`);
      expect(host.textContent).not.toContain('10 letters or more');
   });
   it('the database does not take the reason yet: it says so', async () => {
      rpc.mockResolvedValue(history({ done: true }));
      api.createProofRequest.mockResolvedValue({ id: 'r1', token: 'made-up-token', whySaved: false });
      await open();
      await press(PAY);
      await type(WHY, 'The file stops too early.');
      await press('Make the link for 1 thing');
      expect(host.textContent).toContain('Your reason was not saved: the database does not take it yet.');
   });
   it('their GCash or Maya as well: no reason, and never "we have this"', async () => {
      rpc.mockResolvedValue(history({ done: true }));
      await open();
      await press(ALSO_WALLET_LABEL);
      expect(host.querySelector(WHY)).toBeNull();
      expect(host.textContent).not.toContain('We already have');
      expect(button('Make the link for 1 thing').disabled).toBe(false);
   });
   it('an open link that still asks for a paper we hold says so', async () => {
      api.openProofLinks.mockResolvedValue([openLink([oldHistory])]);
      rpc.mockResolvedValue(history({ done: true }));
      await open();
      expect(host.textContent).toContain('We already have: GCash or Maya history. This link still asks for it.');
   });
   it('two questions in one row: a hint', async () => {
      await open();
      await press('Your own question');
      const field = 'input[placeholder="Your question"]';
      await type(field, 'Who is Ben?');
      expect(host.textContent).not.toContain('One question per row');
      await type(field, 'Who is Ben? And why did he pay?');
      expect(host.textContent).toContain('One question per row gets answered best.');
   });
   it('asked 3 times today: one more tap before the link goes again', async () => {
      api.openProofLinks.mockResolvedValue([openLink([oldHistory])]);
      rpc.mockResolvedValue(history({ asked: 3 }));
      await open();
      await press('Send the same link again');
      expect(api.resendProofRequest).not.toHaveBeenCalled();
      expect(host.textContent).toContain('Asked 3 times in the last 24 hours. A chat or a call may work better.');
      await press('Send anyway');
      expect(api.resendProofRequest).toHaveBeenCalledTimes(1);
   });
   it('several links: three of them, the box to copy only once', async () => {
      api.openProofLinks.mockResolvedValue(['a', 'b', 'c', 'd'].map((id) => openLink([oldHistory], id)));
      await open();
      expect(host.textContent).toContain('They already have 4 links that work');
      expect(host.textContent?.match(/Send the same link again/g)).toHaveLength(3);
      expect(host.querySelectorAll('input[aria-label="Their link"]')).toHaveLength(1);
   });
   it('an older link that asks for a chosen row is shown past the third one, and goes again', async () => {
      api.openProofLinks.mockResolvedValue([...['a', 'b', 'c'].map((id) => openLink([address], id)), openLink([oldHistory], 'older')]);
      await open();
      expect(host.textContent?.match(/Send the same link again/g)).toHaveLength(3);
      await press(PAY);
      const again = [...host.querySelectorAll('button')].filter((b) => b.textContent === 'Send the same link again');
      expect(again).toHaveLength(4);
      await act(async () => again[3].click());
      expect(api.resendProofRequest.mock.calls).toEqual([['older']]);
   });
   it('we could not read the list, the database says we hold it: the reason can be typed, and goes along', async () => {
      rpc.mockRejectedValue(new Error('down'));
      api.createProofRequest.mockRejectedValueOnce(refusal(PAY));
      await open();
      await press(PAY);
      await press('Proof of address');
      await press('Make the link for 2 things');
      expect(host.textContent).toContain(`We already have: ${PAY}.Why do you need it again?`);
      expect(host.textContent).not.toContain('10 letters or more');
      expect(button('Say why you need it again').disabled).toBe(true);
      await type(WHY, 'The file stops too early.');
      await press('Make the link for 2 things');
      expect(api.createProofRequest.mock.calls.map(([sent]) => sent.why)).toEqual([null, 'The file stops too early.']);
      expect(host.textContent).toContain('Link made.');
   });
   it('without the paper the database holds, no reason is needed', async () => {
      rpc.mockRejectedValue(new Error('down'));
      api.createProofRequest.mockRejectedValueOnce(refusal(PAY));
      await open();
      await press(PAY);
      await press('Proof of address');
      await press('Make the link for 2 things');
      await press(PAY);
      expect(host.querySelector(WHY)).toBeNull();
      expect(button('Make the link for 1 thing').disabled).toBe(false);
   });
   it('another refusal stays a red line, with no box', async () => {
      api.createProofRequest.mockRejectedValueOnce(new Error('admins only'));
      await open();
      await press(PAY);
      await press('Make the link for 1 thing');
      expect(host.textContent).toContain('admins only');
      expect(host.querySelector(WHY)).toBeNull();
   });
});

describe('the box after a call', () => {
   const suggestion = (id: string, label: string) => ({ ask: true, from: 'always', why: 'Every time', item: { id, kind: 'proof', label } });
   const open = () =>
      act(async () =>
         root.render(
            createElement(CallFollowupsPanel, {
               userId: 'u1',
               name: 'Ana',
               firstName: 'Ana',
               notes: '',
               redFlags: '',
               onBack: nothing,
               onFinish: nothing
            })
         )
      );
   beforeEach(() =>
      api.getCallFollowups.mockResolvedValue({
         ai: true,
         unknownSkips: [],
         suggestions: [suggestion('cf_bank', 'Your GCash or bank statement'), suggestion('cf_gscore', 'Your GScore')]
      })
   );

   it('what their open link asks for can not be ticked', async () => {
      api.openProofLinks.mockResolvedValue([openLink([oldHistory])]);
      await open();
      expect([
         button('Your GCash or bank statement').disabled,
         button('Your GCash or bank statement').getAttribute('aria-pressed')
      ]).toEqual([true, 'false']);
      expect(host.textContent).toContain(NOT_ANSWERED);
      await press('Send the same link again');
      expect(api.resendProofRequest.mock.calls).toEqual([['old1']]);
      await press('Send to them (1)');
      expect(sentItems()).toEqual(['cf_gscore']);
      expect((host.querySelector('textarea') as HTMLTextAreaElement).value).toContain('Thanks for the call');
   });
   it('the link that goes again is the one that asks for the row, not the newest', async () => {
      api.openProofLinks.mockResolvedValue([openLink([address], 'newest'), openLink([oldHistory], 'older')]);
      await open();
      expect(host.textContent).toContain('Asks for: GCash or Maya history');
      expect(host.textContent).not.toContain('Asks for: Proof of address');
      expect(host.textContent?.match(/Send the same link again/g)).toHaveLength(1);
      await press('Send the same link again');
      expect(api.resendProofRequest.mock.calls).toEqual([['older']]);
   });
   it('two links that each ask for a row: both can go again', async () => {
      const gscore: ProofItem = { id: 'cf_gscore', kind: 'proof', label: 'Your GScore' };
      api.openProofLinks.mockResolvedValue([openLink([gscore], 'newest'), openLink([oldHistory], 'older')]);
      await open();
      expect(host.textContent?.match(/Send the same link again/g)).toHaveLength(2);
      expect(host.textContent).toContain('They also have an open link');
   });
   it('no row is on a link: the newest one is shown', async () => {
      api.openProofLinks.mockResolvedValue([openLink([address], 'newest'), openLink([address], 'older')]);
      await open();
      await press('Send the same link again');
      expect(api.resendProofRequest.mock.calls).toEqual([['newest']]);
   });
   it('we could not read the list, the database says we hold it: that row comes off, the rest can go', async () => {
      rpc.mockRejectedValue(new Error('down'));
      api.createProofRequest.mockRejectedValueOnce(refusal('Your GCash or bank statement'));
      await open();
      await press('Send to them (2)');
      expect(button('Your GCash or bank statement').disabled).toBe(true);
      expect(host.textContent).toContain('We already have this. Need it again?');
      await press('Send to them (1)');
      expect((api.createProofRequest.mock.calls[1][0].items as ProofItem[]).map((i) => i.id)).toEqual(['cf_gscore']);
   });
   it('a paper we hold can not be ticked either', async () => {
      rpc.mockResolvedValue(history({ done: true }));
      await open();
      expect(button('Your GCash or bank statement').disabled).toBe(true);
      expect(host.textContent).toContain('We already have this. Need it again? Use “Ask for proof” and say why.');
      expect(button('Send to them (1)').disabled).toBe(false);
   });
   it.each([
      ['waits for a look', { state: 'waiting_team' }, 'Sent or answered already. It waits for a look. Need it again?'],
      ['was asked 3 times', { asked: 3 }, 'Asked for 3 times in the last 24 hours. Need it again?']
   ])('a paper that %s is not ticked, with its own words', async (_name, over, words) => {
      rpc.mockResolvedValue(history(over));
      await open();
      expect(button('Your GCash or bank statement').getAttribute('aria-pressed')).toBe('false');
      expect(button('Your GCash or bank statement').disabled).toBe(true);
      expect(host.textContent).toContain(`${words} Use “Ask for proof” and say why.`);
      expect(button('Send to them (1)').disabled).toBe(false);
   });
   it('nothing goes out before we have looked at their links', async () => {
      api.openProofLinks.mockReturnValue(new Promise(() => {}));
      await open();
      expect(button('Send to them (2)').disabled).toBe(true);
   });
});
