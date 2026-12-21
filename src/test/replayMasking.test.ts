import { describe, expect, it } from 'vitest';

import { isSensitiveReplayInput, maskReplayInput, redactBody, redactHeaders } from '@/lib/analytics/replayMasking';

const input = (attrs: Record<string, string> = {}): HTMLInputElement => {
   const el = document.createElement('input');
   for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
   document.body.appendChild(el);
   return el;
};

describe('session replay input masking', () => {
   it('records what borrowers type into ordinary fields', () => {
      const reason = document.createElement('textarea');
      expect(maskReplayInput('Paying my electricity bill and jeepney fare', reason)).toBe('Paying my electricity bill and jeepney fare');
      expect(maskReplayInput('juan@example.com', input({ type: 'email' }))).toBe('juan@example.com');
   });

   it('masks password fields, including after the eye toggle switches them to text', () => {
      expect(maskReplayInput('hunter2', input({ type: 'password' }))).toBe('*******');
      expect(maskReplayInput('hunter2', input({ type: 'text', 'data-ph-mask': 'true' }))).toBe('*******');
      expect(isSensitiveReplayInput(input({ autocomplete: 'current-password' }))).toBe(true);
      expect(isSensitiveReplayInput(input({ autocomplete: 'new-password' }))).toBe(true);
   });

   it('masks one-time codes and card fields', () => {
      expect(maskReplayInput('123456', input({ autocomplete: 'one-time-code' }))).toBe('******');
      expect(isSensitiveReplayInput(input({ autocomplete: 'cc-number' }))).toBe(true);
   });

   it('masks anything inside a .ph-mask container', () => {
      const wrapper = document.createElement('div');
      wrapper.className = 'ph-mask';
      const inner = document.createElement('input');
      wrapper.appendChild(inner);
      document.body.appendChild(wrapper);
      expect(isSensitiveReplayInput(inner)).toBe(true);
   });

   it('masks when there is no element to inspect', () => {
      expect(maskReplayInput('secret', undefined)).toBe('******');
   });
});

describe('what a recording may carry of a request', () => {
   const rest = 'https://example.test/rest/v1/';
   const route = { where: 'bank', account: 'Sample Bank', amount: 18000, from: 'Sample Trading Corp' };

   it('a users row never carries the pay answer, its time or its check', () => {
      const body = JSON.stringify([{ id: 'u1', username: 'sample', pay_route: route, pay_route_at: '2026-12-16', nested: { pay_route_check: { detail: 'BPI' } } }]);
      const out = redactBody(body, `${rest}users?select=*`) as string;
      expect(JSON.parse(out)).toEqual([{ id: 'u1', username: 'sample', pay_route: '[redacted]', pay_route_at: '[redacted]', nested: { pay_route_check: '[redacted]' } }]);
   });

   it('the reach card: its calls have no body, and a users row never carries the answer', () => {
      for (const fn of ['save_reach', 'reach_state', 'admin_user_reach'])
         expect(redactBody(JSON.stringify({ p: { phone: '+639170000000' } }), `${rest}rpc/${fn}`)).toBe('[redacted body]');
      const body = JSON.stringify([{ id: 'u1', reach: { phone: '+639170000000' }, reach_at: '2026-12-20', outreach_note: 'kept' }]);
      expect(JSON.parse(redactBody(body, `${rest}users?select=*`) as string)).toEqual([
         { id: 'u1', reach: '[redacted]', reach_at: '[redacted]', outreach_note: 'kept' }
      ]);
   });

   it('the calls that carry the answer, or name their bank, have no body at all', () => {
      for (const fn of ['save_pay_route', 'pay_route_state', 'my_papers', 'save_paper_note', 'my_paper_notes', 'admin_paper_notes', 'admin_user_dossier']) expect(redactBody(JSON.stringify({ p_route: route }), `${rest}rpc/${fn}`)).toBe('[redacted body]');
      expect(redactBody('{"ok":true}', 'https://example.test/functions/v1/check-loan-input')).toBe('[redacted body]');
      // The follow-up board carries other borrowers' names, numbers and what they owe.
      expect(redactBody('{"allowed":true,"overdue":[{"full_name":"A","whatsapp":"639170000001","owed":22}]}', `${rest}rpc/my_followup_board`)).toBe('[redacted body]');
      // So do the admin view, and the contact log calls (keys, results and notes about other people).
      for (const fn of ['admin_followup_board', 'log_followup_contact', 'save_followup_result', 'sign_followup_contract', 'team_followup_updates']) {
         expect(redactBody('{"p_key":"abc","p_note":"talked to her mother"}', `${rest}rpc/${fn}`)).toBe('[redacted body]');
      }
      expect(redactBody('{"note":"hi"}', `${rest}rpc/my_followup_board_old`)).toBe('{"note":"hi"}');
   });

   it('the "Call today" page: names, numbers and call notes never reach a recording', () => {
      const tap = JSON.stringify({ p_loan: 'l1', p_outcome: 'reached', p_promised_on: '2026-12-22', p_note: 'payday is Friday' });
      const list = JSON.stringify({ rows: [{ name: 'Ana R.', phone: '+639170000011' }] });
      for (const [fn, body] of [
         ['call_queue_list', list],
         ['followup_call_list', list],
         ['call_queue_mark', tap],
         ['call_queue_number_right', JSON.stringify({ p_user: 'u1' })]
      ])
         expect(redactBody(body, `${rest}rpc/${fn}`)).toBe('[redacted body]');
   });

   it('secrets stay out, the rest stays readable', () => {
      expect(redactBody('{"password":"x","note":"hi"}', `${rest}loans`)).toBe('{"password":"[redacted]","note":"hi"}');
      expect(redactBody(null, rest)).toBeNull();
      expect(redactHeaders({ Authorization: 'Bearer x', Accept: 'json' })).toEqual({ Authorization: '[redacted]', Accept: 'json' });
   });
});
