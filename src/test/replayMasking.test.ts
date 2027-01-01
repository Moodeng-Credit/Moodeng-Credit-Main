import { describe, expect, it } from 'vitest';

import { isSensitiveReplayInput, maskReplayAttribute, maskReplayInput, redactBody, redactHeaders } from '@/lib/analytics/replayMasking';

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
      const body = JSON.stringify([
         { id: 'u1', username: 'sample', pay_route: route, pay_route_at: '2026-12-16', nested: { pay_route_check: { detail: 'BPI' } } }
      ]);
      const out = redactBody(body, `${rest}users?select=*`) as string;
      expect(JSON.parse(out)).toEqual([
         { id: 'u1', username: 'sample', pay_route: '[redacted]', pay_route_at: '[redacted]', nested: { pay_route_check: '[redacted]' } }
      ]);
   });

   it('the reach card: its calls have no body, and a users row never carries the answer', () => {
      for (const fn of ['save_reach', 'reach_state', 'admin_user_reach'])
         expect(redactBody(JSON.stringify({ p: { phone: '+639170000000' } }), `${rest}rpc/${fn}`)).toBe('[redacted body]');
      const body = JSON.stringify([{ id: 'u1', reach: { phone: '+639170000000' }, reach_at: '2026-12-20', outreach_note: 'kept' }]);
      expect(JSON.parse(redactBody(body, `${rest}users?select=*`) as string)).toEqual([
         { id: 'u1', reach: '[redacted]', reach_at: '[redacted]', outreach_note: 'kept' }
      ]);
   });

   it('a private link’s key: not in a body, whatever the name it sits under', () => {
      const KEY = 'abcdef0123456789'.repeat(2);
      const files = JSON.stringify({ p_token: KEY, p_files: [{ path: `${KEY}/work/a.jpg`, name: 'a.jpg' }] });
      for (const fn of [
         'submit_proof_request',
         'add_proof_files',
         'add_more_proof',
         'answer_proof_question',
         'my_send_link',
         'get_send_link',
         'submit_send_link',
         'pre_screening_start',
         'pre_screening_submit'
      ])
         expect(redactBody(files, `${rest}rpc/${fn}`)).toBe('[redacted body]');
      const storage = 'https://example.test/storage/v1/object/';
      for (const path of [
         `proof-requests/${KEY}/work/a.jpg`,
         `pre-screenings/${KEY}/q1.wav`,
         `income-docs/ana/link-${KEY.slice(0, 24)}/a.jpg`
      ])
         expect(redactBody(JSON.stringify({ Key: path }), storage + path)).toBe('[redacted body]');
      // any other call: the text around the key stays
      const other = { note: 'hi', url: `https://moodeng.app/send/${KEY}`, folder: `ana/link-${KEY.slice(0, 24)}`, bare: KEY, [KEY]: 1 };
      expect(JSON.parse(redactBody(JSON.stringify(other), `${rest}rpc/something_else`) as string)).toEqual({
         note: 'hi',
         url: 'https://moodeng.app/send/[link]',
         folder: 'ana/link-[link]',
         bare: '[link]',
         '[link]': 1
      });
      expect(redactBody(JSON.stringify(KEY), `${rest}rpc/something_else`)).toBe('"[link]"');
      // ids and wallets are not keys
      const plain = JSON.stringify({
         id: '12345678-1234-4123-8123-123456789012',
         wallet: `0x${'ab'.repeat(20)}`,
         tx: `0x${'cd'.repeat(32)}`
      });
      expect(redactBody(plain, `${rest}loans`)).toBe(plain);
   });

   it('links in the recorded page and typed text go without the key; pictures and styles pass as they are', () => {
      expect(maskReplayAttribute('href', 'https://moodeng.app/proof/made-up-key')).toBe('https://moodeng.app/proof/[link]');
      expect(maskReplayAttribute('href', 'https://m.me/123?ref=flow__mdng_code=MDNG-ABC123')).toBe(
         'https://m.me/123?ref=flow__mdng_code=[link]'
      );
      expect(maskReplayAttribute('class', 'flex p-4')).toBe('flex p-4');
      for (const [name, value] of [
         ['src', 'data:image/png;base64,AA/fb/AbCd/t/x'],
         ['_cssText', '.a{background:url(/send/x)}']
      ])
         expect(maskReplayAttribute(name, value)).toBe(value);
      const box = document.createElement('input');
      expect(maskReplayInput('https://moodeng.app/send/made-up-key', box)).toBe('https://moodeng.app/send/[link]');
   });

   it('the calls that carry the answer, or name their bank, have no body at all', () => {
      for (const fn of [
         'save_pay_route',
         'pay_route_state',
         'my_papers',
         'my_papers_for',
         'my_sent_papers',
         'save_paper_note',
         'say_cant_get_paper',
         'say_other_proof',
         'say_no_electric_bill',
         'my_paper_notes',
         'admin_paper_notes',
         'admin_user_dossier'
      ])
         expect(redactBody(JSON.stringify({ p_route: route }), `${rest}rpc/${fn}`)).toBe('[redacted body]');
      expect(redactBody('{"ok":true}', 'https://example.test/functions/v1/check-loan-input')).toBe('[redacted body]');
      // The follow-up board carries other borrowers' names, numbers and what they owe.
      expect(
         redactBody('{"allowed":true,"overdue":[{"full_name":"A","whatsapp":"639170000001","owed":22}]}', `${rest}rpc/my_followup_board`)
      ).toBe('[redacted body]');
      // So do the admin view, and the contact log calls (keys, results and notes about other people).
      for (const fn of [
         'admin_followup_board',
         'log_followup_contact',
         'save_followup_result',
         'sign_followup_contract',
         'team_followup_updates',
         'my_recruit_board',
         'admin_recruit_board',
         'recruit_add',
         'recruit_sent',
         'sign_recruiter_contract'
      ]) {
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

   it('the agency flow: the company link, staff names and amounts never reach a recording', () => {
      const secret = 'a'.repeat(64);
      const page = JSON.stringify({ ok: true, staff: [{ name: 'Joy Ramos', status: 'confirmed' }], paydays: [{ total: 60.5 }] });
      for (const [fn, body] of [
         ['agency_page', JSON.stringify({ p_token: secret })],
         ['agency_page', page],
         ['agency_confirm_staff', JSON.stringify({ p_token: secret, p_key: 'k1', p_works: true })],
         ['agency_staff_left', JSON.stringify({ p_token: secret, p_key: 'k1' })],
         ['agency_row_state', JSON.stringify({ p_token: secret, p_key: 'k2', p_take: false, p_reason: 'no_pay' })],
         ['agency_pay_late', JSON.stringify({ p_token: secret, p_key: 'k3', p_new_date: '2027-01-18' })],
         ['agency_mark_sent', JSON.stringify({ p_token: secret, p_key: 'k3', p_total: 60.5, p_ref: 'TRANSFER-1' })],
         ['agency_set_limit', JSON.stringify({ p_token: secret, p_limit: 3000, p_currency: 'PHP' })],
         ['agency_code_check', JSON.stringify({ p_code: 'NW7K4M2Q' })],
         ['agency_join', JSON.stringify({ p_code: 'NW7K4M2Q', p_version: '2026-12-22' })],
         ['agency_leave', '{}'],
         ['my_agency', JSON.stringify({ on: true, company: 'Northwind Support Co.', loans: [{ amount: 16.5 }] })],
         ['admin_agency_board', JSON.stringify({ workers: [{ name: 'Joy Ramos', username: 'joy' }] })],
         ['admin_agency_new_link', JSON.stringify({ contact_id: 'c1', token: secret })],
         ['admin_agency_landed', JSON.stringify({ p_payday: 'p1', p_amount: 60.5 })]
      ])
         expect(redactBody(body, `${rest}rpc/${fn}`)).toBe('[redacted body]');
      // A function that only starts with the same letters is not one of them.
      expect(redactBody('{"note":"hi"}', `${rest}rpc/agencyother`)).toBe('{"note":"hi"}');
   });

   it('secrets stay out, the rest stays readable', () => {
      expect(redactBody('{"password":"x","note":"hi"}', `${rest}loans`)).toBe('{"password":"[redacted]","note":"hi"}');
      expect(redactBody(null, rest)).toBeNull();
      expect(redactHeaders({ Authorization: 'Bearer x', Accept: 'json' })).toEqual({ Authorization: '[redacted]', Accept: 'json' });
   });

   it('never keeps whose betting it is: their own words about their family', () => {
      expect(redactBody('[{"whose":{"said":[{"words":"my cousin plays"}]}}]', `${rest}bet_whose?select=facts,whose`)).toBe(
         '[redacted body]'
      );
   });

   it('never keeps the notes the team writes about a borrower', () => {
      const rest = 'https://x.supabase.co/rest/v1/rpc/';
      for (const fn of [
         'admin_team_notes',
         'admin_team_note_add',
         'admin_team_note_done',
         'admin_open_team_notes',
         'admin_claude_reads',
         'admin_claude_line',
         'admin_claude_skill',
         'admin_judge_claude_read',
         'admin_team_note_remind'
      ])
         expect(redactBody('[{"name":"Testana","lines":[{"text":"New date agreed"}]}]', `${rest}${fn}`)).toBe('[redacted body]');
   });
});
