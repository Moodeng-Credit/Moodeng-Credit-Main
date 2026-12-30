import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { judgedAsk } from './incomeDocs.ts';

const asked = { loan_amount: 60, total_repayment_amount: 66, due_date: '2027-01-20', loan_status: 'Requested' };
const lent = { ...asked, loan_amount: 80, total_repayment_amount: 88, loan_status: 'Lent' };

Deno.test('judgedAsk: with a request still open the larger amount counts, with its due date', () => {
   assertEquals(judgedAsk({ requested_amount: 1, requested_repay: 1 }, [asked]), { amount: 60, repay: 66, due_date: '2027-01-20' });
   assertEquals(judgedAsk({ requested_amount: '80', requested_repay: '88' }, [asked]), { amount: 80, repay: 88, due_date: null });
   // The same loan, sent from its own form: as before.
   assertEquals(judgedAsk({ requested_amount: 60, requested_repay: 66 }, [asked]), { amount: 60, repay: 66, due_date: null });
   assertEquals(judgedAsk({ requested_amount: null, requested_repay: 1 }, [asked]), { amount: 60, repay: 66, due_date: '2027-01-20' });
});

Deno.test('judgedAsk: a funded loan never raises a new ask', () => {
   assertEquals(judgedAsk({ requested_amount: 20, requested_repay: 22 }, [lent]), { amount: 20, repay: 22, due_date: null });
   assertEquals(judgedAsk({ requested_amount: null, requested_repay: null }, [lent]), { amount: 80, repay: 88, due_date: '2027-01-20' });
   assertEquals(judgedAsk({ requested_amount: 20, requested_repay: 22 }, null), { amount: 20, repay: 22, due_date: null });
   assertEquals(judgedAsk({ requested_amount: 60, requested_repay: 1 }, null), { amount: 60, repay: 60, due_date: null });
   assertEquals(judgedAsk({}, null), { amount: null, repay: null, due_date: null });
});

Deno.test('judgedAsk: an expired request is no longer an ask, and the largest open one counts', () => {
   const now = Date.parse('2026-12-25T00:00:00Z');
   const old = { ...asked, loan_amount: 140, total_repayment_amount: 154, due_date: '2026-04-20', created_at: '2026-04-01T00:00:00Z' };
   const open = { ...asked, created_at: '2026-12-20T00:00:00Z' };
   const small = { ...asked, loan_amount: 5, total_repayment_amount: 6, created_at: '2026-12-24T00:00:00Z' };
   assertEquals(judgedAsk({ requested_amount: 20, requested_repay: 22 }, [old], now), { amount: 20, repay: 22, due_date: null });
   assertEquals(judgedAsk({}, [old], now), { amount: 140, repay: 154, due_date: '2026-04-20' });
   assertEquals(judgedAsk({ requested_amount: 5, requested_repay: 6 }, [small, open], now), { amount: 60, repay: 66, due_date: '2027-01-20' });
   assertEquals(judgedAsk({ requested_amount: 20, requested_repay: 22 }, [lent, open], now), { amount: 60, repay: 66, due_date: '2027-01-20' });
});

Deno.test('judgedAsk: a repayment is never below the amount, and never another loan\'s', () => {
   assertEquals(judgedAsk({ requested_amount: 80 }, [asked]), { amount: 80, repay: 80, due_date: null });
   assertEquals(judgedAsk({ requested_amount: 90 }, [{ ...lent, loan_amount: 10, total_repayment_amount: 12 }]), { amount: 90, repay: null, due_date: null });
   assertEquals(judgedAsk({ requested_amount: 20 }, [lent]), { amount: 20, repay: null, due_date: null });
});

Deno.test('judgedAsk: a request turned down, or already funded, is no longer an ask', () => {
   const large = { ...asked, loan_amount: 140, total_repayment_amount: 154 };
   assertEquals(judgedAsk({ requested_amount: 20, requested_repay: 22 }, [{ ...large, on_hold_reason: 'not_sent' }]), { amount: 20, repay: 22, due_date: null });
   assertEquals(judgedAsk({ requested_amount: 20, requested_repay: 22 }, [{ ...large, funded_at: '2026-12-20T00:00:00Z' }]), { amount: 20, repay: 22, due_date: null });
   // Waiting for a call or for a person: still theirs.
   assertEquals(judgedAsk({ requested_amount: 20, requested_repay: 22 }, [{ ...large, on_hold_reason: 'awaiting_call' }]), { amount: 140, repay: 154, due_date: '2027-01-20' });
});
