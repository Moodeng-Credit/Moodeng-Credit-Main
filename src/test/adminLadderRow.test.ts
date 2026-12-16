import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import LadderRow, {
   claimsText,
   claimText,
   type Ladder,
   ladderText,
   monthText,
   passText,
   sureText,
   tierLabel,
   tierOption,
   tierText
} from '@/app/admin/user/LadderRow';
import { LADDER5_FROM, LADDER_GROUP_IDS } from '@/app/admin/ladderTiers';

// The team's description of a borrower's ladder on /admin/user/:id. Team only: tiers, tier names and pesos
// are never shown to borrowers. Made-up people.

vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({ rpc: async () => ({ data: null, error: null }) })
}));

const NEW = '2026-11-20T00:00:00+07:00';
const SEPTEMBER = '2026-09-15T00:00:00+07:00';
const EARLY = '2026-08-15T00:00:00+07:00';
const LATER = LADDER5_FROM + 90 * 86_400_000; // long after the switch: no "loans funded before Dec 8" note
const text = (ladder: Ladder, joined = NEW, now = LATER) => ladderText(ladder, joined, now);

describe('admin ladder row: the tier in plain words, from the one tier table', () => {
   it('names every tier the way the tier table defines it, and never prints a missing number', () => {
      expect(tierText('g1')).toBe('Tier 1 · NO LOAN (under ₱10,000): no loans, no growth, keeps the limit they have');
      expect(tierText('g2')).toBe(
         'Tier 2 · STARTER (₱10,000 to ₱14,000): starts $10, cap $25, at most +$3 in 30 days, step up to +$2, spin up to +$2'
      );
      expect(tierText('g3')).toBe(
         'Tier 3 · CORE (over ₱14,000 to ₱20,000): starts $15, cap $35, at most +$5 in 30 days, step up to +$5, spin up to +$2'
      );
      expect(tierText('g4')).toBe(
         'Tier 4 · GROWTH (over ₱20,000 to ₱25,000): starts $15, cap $60, at most +$10 in 30 days, step up to +$10, spin up to +$5'
      );
      expect(tierText('g5')).toBe(
         'Tier 5 · PRIME (income) (over ₱25,000): starts $15, cap $80, at most +$10 in 30 days, step up to +$10, spin up to +$5'
      );
      for (const id of LADDER_GROUP_IDS) {
         expect(tierText(id)).not.toMatch(/null|undefined|NaN|pay any time/);
         expect(tierOption(id)).not.toMatch(/null|undefined|NaN/);
      }
   });
   it('"Tier N · NAME": the database\'s own number and name win when it sent them', () => {
      expect(LADDER_GROUP_IDS.map((id) => tierLabel(id))).toEqual([
         'Tier 1 · NO LOAN',
         'Tier 2 · STARTER',
         'Tier 3 · CORE',
         'Tier 4 · GROWTH',
         'Tier 5 · PRIME (income)'
      ]);
      expect(tierLabel('g3', { tier: 3, name: 'CORE' })).toBe('Tier 3 · CORE');
      // The income tier PRIME is marked, also when the database sent the name: Moodeng's Pandesal look is called Prime too.
      expect(tierLabel('g5', { tier: 5, name: 'PRIME' })).toBe('Tier 5 · PRIME (income)');
      expect(tierLabel('g5', { tier: 5, name: 'Prime' })).toBe('Tier 5 · Prime (income)');
      expect(LADDER_GROUP_IDS.filter((id) => tierLabel(id).includes('(income)'))).toEqual(['g5']);
      expect(tierLabel('g3', { tier: null, name: null })).toBe('Tier 3 · CORE');
      expect(tierLabel('g3', { tier: 3, name: 'CORE PLUS' })).toBe('Tier 3 · CORE PLUS');
   });
   it('the picker offers the tiers by name (the values stay g1..g5)', () => {
      expect(LADDER_GROUP_IDS.map(tierOption)).toEqual([
         'Tier 1 · NO LOAN (no growth)',
         'Tier 2 · STARTER (cap $25)',
         'Tier 3 · CORE (cap $35)',
         'Tier 4 · GROWTH (cap $60)',
         'Tier 5 · PRIME (income) (cap $80)'
      ]);
   });
   it('sign-up answer', () => {
      expect(text({ ceiling: 25, source: 'sign_up', group: 'g2', tier: 2, name: 'STARTER', answered: true })).toBe(
         'Tier 2 · STARTER (₱10,000 to ₱14,000): starts $10, cap $25, at most +$3 in 30 days, step up to +$2, spin up to +$2 (from their sign-up answer)'
      );
      expect(text({ ceiling: 25, source: 'sign_up', group: 'g2', answered: false })).toBe(
         'Tier 2 · STARTER (₱10,000 to ₱14,000): starts $10, cap $25, at most +$3 in 30 days, step up to +$2, spin up to +$2 (from their sign-up answer) · never answered income (default)'
      );
   });
   it('tier 1: frozen at the limit they have, never "top $…for them" and never "$null"', () => {
      const line = text({ ceiling: 15, source: 'sign_up', group: 'g1', tier: 1, name: 'NO LOAN', frozen: true, answered: true });
      expect(line).toBe(
         'Tier 1 · NO LOAN (under ₱10,000): no loans, no growth, keeps the limit they have · frozen at $15 (the limit they have) (from their sign-up answer)'
      );
      expect(line).not.toMatch(/null|for them/);
      // The team's number does not unfreeze tier 1.
      expect(text({ ceiling: 30, source: 'team', group: 'g1', frozen: true, team_ceiling: 30, team_group: 'g1' })).toContain(
         "frozen: no growth; the team's top $30 changes nothing while they are in tier 1"
      );
   });
   it('a tier 1 pass: shown as tier 2 with the pass said plainly', () => {
      const line = text({ ceiling: 25, source: 'sign_up', group: 'g2', tier: 2, name: 'STARTER', tier1_pass: true, answered: true });
      expect(line).toContain('Tier 2 · STARTER');
      expect(line).toContain('tier 1 pass: proven income is under ₱10,000, a person confirmed them');
   });
   it("treated with tier 2's numbers for now (spec 6j): said on the row", () => {
      expect(text({ ceiling: 60, source: 'sign_up', group: 'g4', rule_override: 'budget', answered: true })).toContain(
         "paced: tier 2's step, spin and month for now, never more than their own"
      );
      expect(text({ ceiling: 60, source: 'sign_up', group: 'g4', answered: true })).not.toContain('paced');
   });
   it('approved proof shows the figure and until when it counts', () => {
      expect(text({ ceiling: 80, source: 'income_proof', group: 'g5', monthly_php: 30000, proof_until: '2027-02-20' })).toBe(
         'Tier 5 · PRIME (income) (over ₱25,000): starts $15, cap $80, at most +$10 in 30 days, step up to +$10, spin up to +$5 (from approved income proof) · counted as ₱30,000/month, counts until 2027-02-20'
      );
   });
   it('an AI-read payslip: marked as not confirmed, with the kind of evidence', () => {
      expect(
         text({
            ceiling: 35,
            source: 'ai_evidence',
            group: 'g3',
            monthly_php: 17500,
            proof_until: '2027-02-20',
            evidence: 'document',
            base_ceiling: 25
         })
      ).toBe(
         'Tier 3 · CORE (over ₱14,000 to ₱20,000): starts $15, cap $35, at most +$5 in 30 days, step up to +$5, spin up to +$2 (from AI-read income proof, not yet confirmed) · counted as ₱17,500/month, counts until 2027-02-20 · uploaded payslip'
      );
      expect(text({ ceiling: 35, source: 'ai_evidence', group: 'g3', monthly_php: 17500, evidence: 'intake' })).toContain('income questions');
      expect(text({ ceiling: 35, source: 'ai_evidence', group: 'g3', monthly_php: 15725, evidence: 'coe' })).toContain('pre-screening COE / salary notice');
   });
   it('an AI-read payslip that shows enough for the top tier: says a person can confirm it', () => {
      const line = text({
         ceiling: 60,
         source: 'ai_evidence',
         group: 'g4',
         monthly_php: 30000,
         evidence: 'pre_screening',
         review_for: 'g5'
      });
      expect(line).toContain('Tier 4 · GROWTH (over ₱20,000 to ₱25,000): starts $15, cap $60');
      expect(line).toContain('pre-screening payslip');
      expect(line).toContain('Shows enough for a higher tier (Tier 5 · PRIME (income) (over ₱25,000): starts $15, cap $80');
      expect(line).toContain('a person can confirm it');
   });
   it("the team's number: the tier, their own top, and the note", () => {
      expect(text({ ceiling: 30, source: 'team', group: 'g3', team_ceiling: 30, team_note: 'call notes' })).toBe(
         'Tier 3 · CORE (over ₱14,000 to ₱20,000): starts $15, cap $35, at most +$5 in 30 days, step up to +$5, spin up to +$2 · top $30 for them (set by the team) · "call notes"'
      );
      expect(text({ ceiling: 50, source: 'team', group: 'g3', team_ceiling: 50, team_group: 'g3' })).toContain('top $50 for them');
   });
   it('someone above their tier\'s cap from before the change: keeps the limit and stops growing', () => {
      expect(text({ ceiling: 60, source: 'sign_up', group: 'g3', grandfathered: true, group_top: 35, answered: true })).toBe(
         "Tier 3 · CORE (over ₱14,000 to ₱20,000): starts $15, cap $35, at most +$5 in 30 days, step up to +$5, spin up to +$2 · keeps $60 and stops growing (had a loan before the change; nobody's limit is cut) (from their sign-up answer)"
      );
   });
   it('a member from before September 2026 has no tier: the old rules, said plainly', () => {
      expect(text({ ceiling: 140, source: 'income_proof', group: null, monthly_php: 30000 }, EARLY)).toBe(
         'legacy (joined before Sept 2026): old ladder steps, pay in the 2nd half, top $140 (from approved income proof) · counted as ₱30,000/month'
      );
      expect(text({ ceiling: 35, source: 'sign_up', group: null, answered: true }, EARLY)).toContain('old ladder');
   });
   it('no tier and not legacy (Indonesia): not called legacy', () => {
      const line = text({ ceiling: 60, source: 'sign_up', group: null, answered: true }, NEW);
      expect(line).toContain('no tier (the tiers do not apply');
      expect(line).not.toContain('legacy');
   });
   // 2026-11-29 (spec 1b): the October "Track A" date no longer picks the wording. A September joiner is on
   // the tiers exactly like a November joiner.
   it('a September joiner is on the tiers like everyone: no old-ladder steps', () => {
      const september = text({ ceiling: 60, source: 'sign_up', group: 'g4', answered: true }, SEPTEMBER);
      expect(september).toBe(text({ ceiling: 60, source: 'sign_up', group: 'g4', answered: true }, NEW));
      expect(september.startsWith('Tier 4 · GROWTH')).toBe(true);
      expect(september).not.toContain('old ladder');
      expect(september).not.toContain('legacy');
   });
   // Reversed 2026-11-30: there is no "+$10 group" any more, and the database gives a legacy joiner no tier at
   // all (limit_ceiling returns before it reads the team's row), so no tier row ever adds "old ladder steps".
   it('no tier row adds "legacy joiner: old ladder steps" any more, whatever the join date', () => {
      for (const group of ['g2', 'g3', 'g4', 'g5'] as const) {
         for (const joined of [EARLY, '2026-08-31T23:59:00+07:00', '2026-09-01T00:00:00+07:00', NEW]) {
            expect(text({ ceiling: 60, source: 'team', group, team_group: group }, joined)).not.toMatch(/legacy|old ladder/);
         }
      }
   });
   it('around the switch it also says which rule their older loans follow', () => {
      const near = LADDER5_FROM - 86_400_000;
      expect(text({ ceiling: 25, source: 'sign_up', group: 'g2', old_rule: 'spin', answered: true }, NEW, near)).toContain(
         'loans funded before Dec 8: first spin ladder (+$2–5, pay any time)'
      );
      expect(text({ ceiling: 60, source: 'sign_up', group: 'g4', old_rule: 'step', answered: true }, NEW, near)).toContain(
         'loans funded before Dec 8: +$10 steps, 2nd half'
      );
      expect(text({ ceiling: 25, source: 'sign_up', group: 'g2', old_rule: 'spin', answered: true })).not.toContain('Dec 8');
   });
   it('an answer it does not know never breaks the page', () => {
      expect(text({ ceiling: 35, source: 'something_new' as Ladder['source'], group: 'g9' as Ladder['group'] })).toContain('top $35');
   });
});

describe('admin ladder row: the month, the sure path, the pass and the claims', () => {
   const base: Ladder = { ceiling: 35, source: 'sign_up', group: 'g3', tier: 3, name: 'CORE' };
   it('the month: used and left of the cap; nothing for someone without a monthly cap', () => {
      expect(monthText({ ...base, month_cap: 5, month_used: 2, month_left: 3 })).toBe('$2 of $5 used, $3 left');
      expect(monthText({ ...base, month_cap: 3, month_used: 3, month_left: 0 })).toBe('$3 of $3 used, $0 left');
      // Left not sent: worked out, never below zero; more used than the cap is said.
      expect(monthText({ ...base, month_cap: 3, month_used: 4 })).toBe('$4 of $3 used, $0 left (over: no more this month)');
      expect(monthText({ ...base, month_cap: null, month_used: 0, month_left: null })).toBeNull();
      expect(monthText({ ceiling: 140, source: 'sign_up', group: null })).toBeNull();
   });
   it('the sure path: on-time repayments and the every-3rd rule, banked +$1s (no notches since 2026-12-06)', () => {
      expect(sureText({ ...base, month_cap: 5, repaid_count: 4, repay_every: 3, banked: 0 })).toBe(
         'on-time repayments 4, counted since Dec 8 (full limit, held 7+ days; a sure +$1 every 3) · nothing banked'
      );
      // Old notches the server may still send are never shown.
      const withNotches = { ...base, month_cap: 5, notches: 3, notches_for: 5, repaid_count: 4, repay_every: 3, banked: 0 } as Ladder;
      expect(sureText(withNotches)).not.toMatch(/notch/);
      expect(sureText({ ...base, month_cap: 5, repaid_count: 0, repay_every: 3, banked: 1 })).toContain('1 banked +$1 waiting for room');
      expect(sureText({ ...base, month_cap: 5, banked: 2 })).toContain('2 banked +$1s waiting for room');
      // Not on the tier rules and nothing collected: no line (old notches alone never make one).
      expect(sureText({ ceiling: 140, source: 'sign_up', group: null, repaid_count: 0, banked: 0 })).toBeNull();
      expect(sureText({ ceiling: 140, source: 'sign_up', group: null, notches: 3, notches_for: 5 } as Ladder)).toBeNull();
   });
   it('claims: the switch, what is waiting, and each one earned vs claimed with the hours it took', () => {
      const claims = [
         { amount: 1, source: 'spin', earned_at: '2026-12-20T07:05:00Z', claimed_at: null, hours_to_claim: null },
         { amount: 5, source: 'step', earned_at: '2026-12-10T03:00:00Z', claimed_at: '2026-12-10T06:30:00Z', hours_to_claim: 3.5 },
         { amount: 1, source: 'sure', earned_at: '2026-12-01T03:00:00Z', claimed_at: '2026-12-03T03:00:00Z', hours_to_claim: 48 }
      ];
      expect(claimsText({ ...base, claims_on: true, claims_waiting: 1, claims })).toBe(
         'Claims on (a raise waits for their tap) · $1 waiting · 2 of the last 3 claimed'
      );
      expect(claimsText({ ...base, claims_on: false, claims_waiting: 0, claims: [] })).toBe('Claims OFF (raises land at once) · nothing waiting');
      // Times in Bangkok (UTC+7).
      expect(claimText(claims[0])).toBe('+$1 · spin · earned 20 Dec, 14:05 · waiting to be claimed');
      expect(claimText(claims[1])).toBe('+$5 · held loan, on time · earned 10 Dec, 10:00 · claimed after 3.5 h');
      expect(claimText(claims[2])).toBe('+$1 · sure path · earned 1 Dec, 10:00 · claimed after 48 h');
      expect(claimText({ amount: 1, source: 'bank', earned_at: 'not a date' })).toBe('+$1 · banked +$1 landed · waiting to be claimed');
      // The +$1 rule (2026-12-06): the +$1 for repaying and the every-3 extra; old 'sure' rows keep their label.
      expect(claimText({ amount: 1, source: 'repay', earned_at: 'not a date' })).toBe('+$1 · +$1 for repaying · waiting to be claimed');
      expect(claimText({ amount: 1, source: 'streak', earned_at: 'not a date' })).toBe('+$1 · every-3 extra · waiting to be claimed');
      expect(claimText({ amount: 1, source: 'something_new', earned_at: '2026-12-01T03:00:00Z' })).toContain('something_new');
   });
   it('the tier 1 pass: who, when and the note; said when it is recorded but not in use', () => {
      expect(passText(base)).toBeNull();
      expect(
         passText({ ...base, group: 'g2', tier1_pass: true, tier1_pass_row: { source: 'admin', note: 'all three proofs, no flag', passed_at: '2026-12-01T03:00:00Z' } })
      ).toBe('Recorded 1 Dec, 10:00 (admin): "all three proofs, no flag"');
      expect(passText({ ...base, tier1_pass_row: { source: 'admin', note: 'checked', passed_at: '2026-12-01T03:00:00Z' } })).toContain(
         'not in use right now'
      );
   });
});

describe('admin ladder row, rendered', () => {
   it('before the answer arrives it shows the row and the "set top" tools, with the tiers by name in the picker', () => {
      const html = renderToStaticMarkup(createElement(LadderRow, { userId: '00000000-0000-4000-8000-000000000001', joinedAt: NEW }));
      expect(html).toContain('Ladder');
      for (const option of ['Tier: by the number', 'Tier 1 · NO LOAN (no growth)', 'Tier 2 · STARTER (cap $25)', 'Tier 5 · PRIME (income) (cap $80)']) {
         expect(html).toContain(option);
      }
      for (const id of LADDER_GROUP_IDS) expect(html).toContain(`value="${id}"`);
      expect(html).not.toMatch(/₱10k–15k|pay any time|\$null/);
   });
});
