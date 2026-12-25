import { describe, expect, it } from 'vitest';

import type { FraudAlert } from '@/app/admin/adminSupabase';
import { alertLoanIds, alertPeople, describeAlert, groupAlerts, isStrongAlert } from '@/app/admin/fraudAlertModel';

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const alert = (signal_type: string, details: Record<string, unknown>, subject_key = 'x'): FraudAlert => ({
   id: 'a',
   signal_type,
   subject_key,
   details,
   review_status: 'open',
   reviewed_at: null,
   reviewed_note: null,
   created_at: '2026-01-01T00:00:00Z'
});
const loans = new Map([[id(9), { borrower: { userId: id(1), name: 'testana' }, lender: { userId: id(2), name: 'testben' } }]]);
const names = (a: FraudAlert) => alertPeople(a, loans).map((p) => p.name);

describe('fraud alert people', () => {
   it('names the person, both sides, and every account in a group once', () => {
      expect(names(alert('datacenter_ip', { user_id: id(1), username: 'testana' }))).toEqual(['testana']);
      expect(
         names(
            alert('cross_role_shared_ip', {
               borrower_user_id: id(1),
               borrower_username: 'testana',
               lender_user_id: id(2),
               lender_username: 'testben'
            })
         )
      ).toEqual(['testana', 'testben']);
      const accounts = [
         { user_id: id(1), username: 'testana' },
         { user_id: id(1), username: 'testana' },
         { user_id: id(3), username: null }
      ];
      expect(names(alert('subnet_cluster', { accounts }))).toEqual(['testana', '00000000']);
   });

   it('uses the alert key for a mule score', () => {
      expect(alertPeople(alert('high_mule_risk', { username: 'testana' }, id(1)), loans)).toEqual([{ userId: id(1), name: 'testana' }]);
   });

   it('looks up the loan, and names the lender only when both sides matter', () => {
      const fast = alert('fast_offramp', { loan_id: id(9) });
      expect(alertLoanIds([fast, fast, alert('datacenter_ip', {})])).toEqual([id(9)]);
      expect(names(fast)).toEqual(['testana']);
      expect(names(alert('counterparty_shared_ip', { loan_id: id(9) }))).toEqual(['testana', 'testben']);
      expect(alertPeople(fast, new Map())).toEqual([]);
   });

   it('says what happened in words', () => {
      expect(describeAlert(alert('high_mule_risk', { score: 85, reasons: ['shares a wallet'] }))).toBe('Score 85 of 100: shares a wallet');
      expect(names(alert('embedded_wallet_grant_stuck', { stuck_count: 3 }))).toEqual([]);
   });
});

describe('one card per kind and set of people', () => {
   const at = (a: FraudAlert, alertId: string, created_at: string): FraudAlert => ({ ...a, id: alertId, created_at });
   const trip = alert('impossible_travel', { user_id: id(1), username: 'testana' });

   it('puts repeats together, newest first, and keeps kinds and people apart', () => {
      const groups = groupAlerts(
         [
            at(trip, 'old', '2026-01-01T00:00:00Z'),
            at(trip, 'new', '2026-01-03T00:00:00Z'),
            at(alert('impossible_travel', { user_id: id(3), username: 'testcara' }), 'other', '2026-01-02T00:00:00Z'),
            at(alert('datacenter_ip', { user_id: id(1), username: 'testana' }), 'kind', '2026-01-01T00:00:00Z')
         ],
         loans
      );
      expect(groups.map((g) => g.alerts.map((a) => a.id))).toEqual([['new', 'old'], ['other'], ['kind']]);
   });

   it('groups the same people in any order, never an ignored one with an open one, never two without people', () => {
      const pair = (a: number, b: number) =>
         alert('subnet_cluster', {
            accounts: [
               { user_id: id(a), username: 'x' },
               { user_id: id(b), username: 'y' }
            ]
         });
      expect(groupAlerts([at(pair(1, 2), 'a', '2026-01-01T00:00:00Z'), at(pair(2, 1), 'b', '2026-01-01T00:00:00Z')], loans)).toHaveLength(
         1
      );
      expect(groupAlerts([trip, { ...trip, id: 'b', review_status: 'ignored' }], loans)).toHaveLength(2);
      const stuck = alert('embedded_wallet_grant_stuck', { stuck_count: 3 });
      expect(groupAlerts([stuck, { ...stuck, id: 'b' }], loans)).toHaveLength(2);
   });

   it('only calls money, wallet, phone and same-loan alerts strong', () => {
      expect(['fast_offramp', 'shared_payout_destination', 'shared_device', 'counterparty_shared_ip'].every(isStrongAlert)).toBe(true);
      expect(
         ['subnet_cluster', 'impossible_travel', 'datacenter_ip', 'cross_role_shared_ip', 'embedded_wallet_grant_stuck'].some(isStrongAlert)
      ).toBe(false);
   });
});
