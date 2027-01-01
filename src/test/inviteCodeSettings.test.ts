// The invite code lives in Account settings (George, 2027-01-01). A made-up server with the real rule: one inviter, before the first request.
import { act, createElement as h } from 'react';

import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { Provider } from 'react-redux';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import InviteCodeCard from '@/components/invite/InviteCodeCard';

import { type InviteRow, useInviteRow } from '@/hooks/useFriendReferrals';
import { takeInviteCode, typedTeamCode } from '@/lib/friendReferrals';

const db = vi.hoisted(() => ({
   invited: false,
   loans: [] as object[],
   down: false,
   friend: 'joined' as string,
   team: { data: null, error: { message: 'Referral code incorrect. If you have issues, contact support.' } } as { data: unknown; error: { message: string } | null },
   calls: [] as string[],
   indo: false
}));
vi.mock('@/views/indonesia/idFlow', () => ({ useIdTrackStatus: () => ({ isIndo: db.indo, isLoading: false }) }));
vi.mock('@/store/slices/authSlice', () => ({ fetchUser: () => ({ type: 'x', unwrap: async () => undefined }) }));
vi.mock('@/lib/supabase/client', () => ({
   isSupabaseBrowserConfigured: () => true,
   getSupabaseBrowserClient: () => ({
      auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) },
      from: () => ({ select: () => ({ eq: () => ({ limit: async () => (db.down ? { data: null, error: new Error('down') } : { data: db.loans, error: null }) }) }) }),
      rpc: (fn: string, args?: Record<string, string>) => {
         db.calls.push(`${fn} ${args ? Object.values(args).join() : ''}`.trim());
         const answer =
            fn === 'get_my_rewards'
               ? { data: db.down ? null : { wasReferred: db.invited }, error: db.down ? new Error('down') : null }
               : fn === 'redeem_friend_invite'
                 ? { data: db.friend, error: null }
                 : db.team;
         return Object.assign(Promise.resolve(answer), { single: async () => answer });
      }
   })
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const settle = (ms = 30) => act(async () => void (await new Promise((done) => setTimeout(done, ms))));
const show = async (el: ReturnType<typeof h>, user: object = {}) => {
   const store = configureStore({ reducer: { auth: () => ({ user: { id: 'u1', userRole: 'borrower', ...user } }) } });
   const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
   await act(async () => root.render(h(Provider, { store } as never, h(QueryClientProvider, { client }, el))));
   await settle();
};
beforeEach(() => {
   Object.assign(db, { invited: false, loans: [], down: false, friend: 'joined', calls: [], indo: false });
   db.team = { data: null, error: { message: 'Referral code incorrect. If you have issues, contact support.' } };
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
});

describe('the row', () => {
   const Row = () => h('i', null, String(useInviteRow()));
   const row = async (user?: object) => {
      await show(h(Row), user);
      return host.textContent;
   };
   it('asks only while the server would still take a code', async () => {
      expect(await row()).toBe('ask');
      db.loans = [{ id: 'l1' }];
      expect(await row({ id: 'u2' })).toBe('null');
   });
   it('somebody invited them, by a team code or a friend’s: says so', async () => {
      expect(await row({ hasReferral: true })).toBe('invited');
      expect(db.calls).toEqual([]);
      db.invited = true;
      expect(await row({ id: 'u2' })).toBe('invited');
   });
   it('no row: lenders, turned down, the Indonesia track, and when we could not ask', async () => {
      expect(await row({ userRole: 'lender' })).toBe('null');
      expect(await row({ loanAccessStatus: 'rejected' })).toBe('null');
      db.indo = true;
      expect(await row()).toBe('null');
      db.indo = false;
      db.down = true;
      expect(await row({ id: 'u3' })).toBe('null');
   });
});

describe('a typed code', () => {
   it('a friend’s code first, else a code of the team, with the refusals of before', async () => {
      expect(await takeInviteCode(' abcdef12345 ')).toEqual({ taken: 'friend', code: 'ABCDEF12345' });
      db.friend = 'already_referred';
      expect(await takeInviteCode('ABCDEF12345')).toEqual({ taken: 'already' });
      db.friend = 'self_referral';
      expect(await takeInviteCode('ABCDEF12345')).toEqual({ refused: "That's your own code. Share it with a friend instead." });
      db.friend = 'not_a_new_account';
      expect(await takeInviteCode('ABCDEF12345')).toEqual({ refused: "Friend codes are for new accounts that haven't borrowed yet." });
      db.friend = 'invalid_code';
      expect(await takeInviteCode('ABCDEF12345')).toEqual({ refused: 'Referral code incorrect. If you have issues, contact support.' });
      db.team = { data: { code: 'IRISH', already_redeemed: false }, error: null };
      expect(await takeInviteCode('irish')).toEqual({ taken: 'team', code: 'IRISH' });
      db.team = { data: null, error: { message: 'Your account already has a friend who invited you.' } };
      expect(await takeInviteCode('IRISH')).toEqual({ taken: 'already' });
      db.team = { data: null, error: { message: 'Failed to fetch' } };
      expect(await takeInviteCode('IRISH')).toEqual({ refused: "We couldn't check that code. Please try again." });
   });
});

describe('a team code goes along with the first request', () => {
   it('kept for this account only; a friend’s code is not', async () => {
      localStorage.clear();
      await takeInviteCode('ABCDEF12345', 'u1');
      expect(typedTeamCode('u1')).toBeNull();
      db.team = { data: { id: 'c1', code: 'IRISH', boost_amount: 0, already_redeemed: false }, error: null };
      await takeInviteCode('IRISH', 'u1');
      expect(typedTeamCode('u1')).toEqual({ id: 'c1', code: 'IRISH', boostAmount: 0 });
      expect(typedTeamCode('u2')).toBeNull();
   });
});

describe('the card', () => {
   const onBack = vi.fn();
   const card = (row: InviteRow) => show(h(InviteCodeCard, { row, onBack }));
   const box = () => host.querySelector<HTMLInputElement>('[data-testid="invite-code-box"]');
   const tap = (t: string) => act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent === t)?.click());
   const type = (v: string) =>
      act(async () => {
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(box(), v);
         box()?.dispatchEvent(new Event('input', { bubbles: true }));
      });
   it('refused: says why, keeps the code, and Back is there; then a good one is taken', async () => {
      db.friend = 'self_referral';
      await card('ask');
      await tap('Apply code');
      expect(host.textContent).toContain('Type the code first.');
      await type('abcdef12345');
      await tap('Apply code');
      await settle();
      expect(host.querySelector('[role=alert]')?.textContent).toContain("That's your own code.");
      expect(box()?.value).toBe('ABCDEF12345');
      db.friend = 'joined';
      await tap('Apply code');
      await settle();
      expect(host.textContent).toContain('Friend code ABCDEF12345 added. You both earn rewards when you repay.');
      expect(box()).toBeNull();
      await tap('Done');
      expect(onBack).toHaveBeenCalled();
   });
   it('an old link, when no code can be added: plain words, no box', async () => {
      await card('invited');
      expect(host.textContent).toContain('Someone invited you already.');
      await card(null);
      expect(host.textContent).toContain("haven't borrowed yet");
      expect(box()).toBeNull();
   });
});
