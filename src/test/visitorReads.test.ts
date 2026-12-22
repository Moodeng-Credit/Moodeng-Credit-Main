import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getLoanNotePageData } from '@/lib/loanNotes/api';
import { addVisitorBoard, getVisitorKind, VISITOR_BORROWER_NAME, visitorKindOf, whyProfileUnavailable } from '@/lib/visitor';

// What the made-up database answers. Everyone here is invented.
const db = vi.hoisted(() => ({
   sessionUser: null as null | { id: string; is_anonymous?: boolean },
   loanRow: null as null | Record<string, unknown>,
   card: [] as Array<Record<string, unknown>>,
   profile: null as null | Record<string, unknown>,
   asked: [] as string[]
}));

vi.mock('@/lib/web3/loanManager', () => ({ getLoanManagerService: () => ({ isMock: true }) }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      auth: { getSession: () => Promise.resolve({ data: { session: db.sessionUser ? { user: db.sessionUser } : null } }) },
      rpc: (name: string) => {
         db.asked.push(`rpc:${name}`);
         return Promise.resolve({ data: name === 'visitor_loan_card' ? db.card : null, error: null });
      },
      from: (table: string) => {
         db.asked.push(`table:${table}`);
         const answer = { data: table === 'loans' ? db.loanRow : db.profile, error: null };
         const list = { data: [] as unknown[], error: null };
         const chain: Record<string, unknown> = {
            select: () => chain,
            eq: () => chain,
            maybeSingle: () => Promise.resolve(answer),
            then: (resolve: (value: typeof list) => unknown) => Promise.resolve(list).then(resolve)
         };
         return chain;
      }
   })
}));

const CARD = {
   id: 'loan-1',
   reason: 'rent before payday',
   loan_amount: 37,
   total_repayment_amount: 40.7,
   repaid_amount: 0,
   due_date: '2027-01-06T16:00:00Z',
   loan_status: 'Requested',
   is_sellable: false,
   // The server leaves these empty for a visitor.
   borrower_user_id: null,
   borrower_wallet: null,
   tracking_id: null,
   onchain_loan_id: null,
   listing_price: null,
   loan_note_owner_wallet: null
};

beforeEach(() => {
   db.sessionUser = null;
   db.loanRow = null;
   db.card = [];
   db.profile = null;
   db.asked = [];
});

describe('who counts as a visitor', () => {
   it('signed out, a guest session, a person with an account', () => {
      expect(visitorKindOf(null)).toBe('signed-out');
      expect(visitorKindOf(undefined)).toBe('signed-out');
      expect(visitorKindOf({ is_anonymous: true })).toBe('guest');
      expect(visitorKindOf({ is_anonymous: false })).toBeNull();
      expect(visitorKindOf({})).toBeNull();
   });

   it('reads it from the session', async () => {
      expect(await getVisitorKind()).toBe('signed-out');
      db.sessionUser = { id: 'u-guest', is_anonymous: true };
      expect(await getVisitorKind()).toBe('guest');
      db.sessionUser = { id: 'u-sam', is_anonymous: false };
      expect(await getVisitorKind()).toBeNull();
   });

   it('a profile that will not load: a visitor is asked to sign in, a person with an account is told it was not found', async () => {
      expect(await whyProfileUnavailable()).toBe('signed-out');
      db.sessionUser = { id: 'u-guest', is_anonymous: true };
      expect(await whyProfileUnavailable()).toBe('guest');
      db.sessionUser = { id: 'u-sam' };
      expect(await whyProfileUnavailable()).toBe('missing');
   });
});

describe("a visitor's list of loans", () => {
   const own = { id: 'own-1', createdAt: '2026-12-10T00:00:00Z', borrowerUser: 'u-guest' };
   const boardOld = { id: 'b-1', createdAt: '2026-12-01T00:00:00Z', borrowerUser: '' };
   const boardNew = { id: 'b-2', createdAt: '2026-12-20T00:00:00Z', borrowerUser: '' };

   it('signed out: the board as the server gave it, newest first', () => {
      expect(addVisitorBoard([], [boardOld, boardNew]).map((loan) => loan.id)).toEqual(['b-2', 'b-1']);
   });

   it('a guest keeps their own loans, with the board around them', () => {
      expect(addVisitorBoard([own], [boardOld, boardNew]).map((loan) => loan.id)).toEqual(['b-2', 'own-1', 'b-1']);
   });

   it('a loan the table already gave is kept whole, not replaced by its card without the borrower', () => {
      const sameAsCard = { id: 'own-1', createdAt: own.createdAt, borrowerUser: '' };
      const merged = addVisitorBoard([own], [sameAsCard]);
      expect(merged).toHaveLength(1);
      expect(merged[0].borrowerUser).toBe('u-guest');
   });
});

describe('the loan page for a visitor', () => {
   it('the table gives nothing, the card does: no name, no username, no wallet', async () => {
      db.card = [CARD];
      const page = await getLoanNotePageData('loan-1', {});
      expect(db.asked).toEqual(['table:loans', 'rpc:visitor_loan_card']);
      expect(page).not.toBeNull();
      expect(page?.borrowerDisplayName).toBe(VISITOR_BORROWER_NAME);
      expect(page?.borrowerUsername).toBe('');
      expect(page?.borrowerWalletShort).toBeNull();
      expect(page?.onchainLoanId).toBeNull();
      expect(page?.loanPurpose).toBe('rent before payday');
      expect(page?.principal).toBe(37);
      expect(page?.totalOwed).toBe(40.7);
      expect(page?.repaymentStats).toEqual({ loansFunded: 0, loansRepaid: 0, repaymentRatePct: null });
      expect(page?.isLoggedIn).toBe(false);
      expect(JSON.stringify(page)).not.toMatch(/0x|Ana|anareyes/);
   });

   it('neither gives anything: not found', async () => {
      expect(await getLoanNotePageData('loan-9', {})).toBeNull();
      expect(db.asked).toEqual(['table:loans', 'rpc:visitor_loan_card']);
   });

   it('a person with an account still gets the name and the wallet, and the card is not asked for', async () => {
      db.sessionUser = { id: 'u-sam' };
      db.loanRow = {
         ...CARD,
         borrower_user_id: 'u-ana',
         borrower_wallet: '0xAAA0000000000000000000000000000000000001',
         tracking_id: 'TRK-1'
      };
      db.profile = { username: 'anareyes', display_name: 'Ana Reyes', cs: null, is_world_id: 'INACTIVE' };
      const page = await getLoanNotePageData('loan-1', { userId: 'u-sam' });
      expect(db.asked).not.toContain('rpc:visitor_loan_card');
      expect(page?.borrowerDisplayName).toBe('Ana Reyes');
      expect(page?.borrowerUsername).toBe('anareyes');
      expect(page?.borrowerWalletShort).toBe('0xAAA0…0001');
   });
});
