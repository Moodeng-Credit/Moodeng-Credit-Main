import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   borrowReply,
   borrowStep,
   type BotStage,
   botStage,
   type BotUserRow,
   type LoanState,
   nextStepReply,
   NO_LOANS,
   withBookHere
} from './botNextStep.ts';

const borrower = (over: Partial<BotUserRow> = {}): BotUserRow => ({
   user_role: 'borrower',
   wallet_address: '0x0000000000000000000000000000000000000001',
   messenger_verified_at: '2026-10-01T00:00:00Z',
   income_type: 'employed',
   ...over
});

Deno.test('stage follows the app journey', () => {
   assertEquals(botStage(null, false, 3), 'unlinked');
   assertEquals(botStage(borrower({ is_didit: 'ACTIVE' }), true, 3), 'verified');
   assertEquals(botStage(borrower({ user_role: 'lender' }), false, 3), 'lender');
   assertEquals(botStage(borrower({ wallet_address: null }), true, 3), 'wallet');
   assertEquals(botStage(borrower({ messenger_verified_at: null }), true, 3), 'messenger');
   assertEquals(botStage(borrower({ income_type: null }), true, 3), 'about');
   assertEquals(botStage(borrower(), true, 3), 'book_call');
   assertEquals(botStage(borrower({ loan_access_status: 'pending' }), true, 3), 'call_booked');
   assertEquals(botStage(borrower(), false, 3), 'apply');
   assertEquals(botStage(borrower({ didit_submitted_at: '2026-10-20T00:00:00Z' }), false, 3), 'id_processing');
   assertEquals(botStage(borrower({ didit_id_status: 'In Review' }), false, 3), 'id_review');
   assertEquals(botStage(borrower({ didit_id_status: 'Abandoned' }), false, 3), 'id_unfinished');
   assertEquals(botStage(borrower({ didit_id_status: 'Declined' }), false, 2), 'id_declined');
   assertEquals(botStage(borrower({ didit_id_status: 'Declined' }), false, 0), 'id_no_tries');
   assertEquals(botStage(borrower({ didit_id_status: 'Duplicate' }), false, 3), 'id_duplicate');
});

const STAGES: BotStage[] = [
   'unlinked',
   'lender',
   'wallet',
   'messenger',
   'about',
   'book_call',
   'call_booked',
   'apply',
   'id_processing',
   'id_review',
   'id_unfinished',
   'id_declined',
   'id_no_tries',
   'id_duplicate',
   'verified'
];

Deno.test('every reply fits Messenger limits, in both languages, with language links', () => {
   for (const stage of STAGES) {
      for (const locale of ['en', 'fil'] as const) {
         const r = nextStepReply(stage, locale, 'Maria', 2);
         assert(r.text.length <= 640, `${stage}/${locale} text is ${r.text.length} chars`);
         assert(r.text.startsWith('Hi Maria!'), `${stage}/${locale} greets by name`);
         assert(r.buttons.length <= 3);
         for (const b of r.buttons) {
            assert(b.title.length <= 20, `${stage}/${locale} button "${b.title}" is too long`);
            assert(b.url.includes(`lang=${locale}`), `${stage}/${locale} ${b.url} lacks lang`);
         }
      }
   }
});

Deno.test('no greeting without a name', () => {
   assert(nextStepReply('apply', 'en').text.startsWith('🎉'));
});

const active: LoanState = {
   requested: false,
   active: { owed: 16.5, due: '2026-10-30T00:00:00Z', timeZone: 'Asia/Manila' },
   repaidCount: 1
};

Deno.test('borrow step skips what they have done', () => {
   assertEquals(borrowStep('about', NO_LOANS), 2);
   assertEquals(borrowStep('call_booked', NO_LOANS), 3);
   assertEquals(borrowStep('id_review', NO_LOANS), 4);
   assertEquals(borrowStep('verified', NO_LOANS), 4);
   assertEquals(borrowStep('verified', { ...NO_LOANS, requested: true }), 5);
   assertEquals(borrowStep('verified', active), 6);
   assertEquals(borrowStep('verified', { ...NO_LOANS, repaidCount: 2 }), 7);
});

Deno.test('borrow checklist ticks done steps and points at the current one', () => {
   const r = borrowReply('book_call', NO_LOANS, 'en', 'Maria');
   assert(r.text.startsWith('Hi Maria! '));
   assert(r.text.includes('✅ Sign up') && r.text.includes('👉 3. 15-min video call') && r.text.includes('▫️ 4.'));
   assertEquals(r.buttons[0].title, 'Book your call');
   const repay = borrowReply('verified', active, 'en', 'Maria');
   assert(repay.text.includes('pay back $16.50 by Oct 30'), repay.text);
   assert(repay.buttons[0].url.includes('/repay?lang=en'));
   const fresh = borrowReply('unlinked', NO_LOANS, 'fil', 'Juan');
   assert(fresh.imageUrl?.endsWith('how-to-borrow-fil.png'));
});

Deno.test('every borrow reply fits Messenger limits', () => {
   const states: LoanState[] = [NO_LOANS, { ...NO_LOANS, requested: true }, active, { ...NO_LOANS, repaidCount: 3 }];
   for (const stage of STAGES) {
      for (const loans of states) {
         for (const locale of ['en', 'fil'] as const) {
            const r = borrowReply(stage, loans, locale, 'Maria', 2);
            assert(r.text.length <= 640, `${stage}/${locale} borrow text is ${r.text.length} chars`);
            assert(r.cardTitle.length <= 80);
            for (const b of r.buttons)
               assert(b.title.length <= 20 && b.url.includes(`lang=${locale}`), `${stage}/${locale} ${b.title} ${b.url}`);
         }
      }
   }
});

Deno.test('withBookHere: the BOOK line goes just above "Type menu to go back"', () => {
   const r = withBookHere(nextStepReply('book_call', 'en'), 'en');
   const i = r.text.indexOf('type BOOK'),
      j = r.text.indexOf('Type "menu"');
   assertEquals(i > 0 && j > i, true);
   assertEquals(withBookHere(nextStepReply('book_call', 'fil'), 'fil').text.includes('i-type lang ang BOOK'), true);
});

Deno.test('botStage: a rejected borrower gets no borrower steps', () => {
   const user = { wallet_address: '0xabc', loan_access_status: 'rejected', income_type: 'salaried', messenger_verified_at: 'x' };
   assertEquals(botStage(user, true, 0), 'rejected');
   assertEquals(botStage({ ...user, user_role: 'lender' }, true, 0), 'lender');
   const reply = nextStepReply('rejected', 'en');
   assertEquals(reply.buttons.length, 0);
   assertEquals(borrowReply('rejected', NO_LOANS, 'en').buttons.length, 0);
});
