// Where the team was shown two things as if they were one (2027-01-02): what the loan is for, and whose name it is. Made-up people.
import { createElement as h } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { buildEmmaChecklist, pickedPurpose } from '@/app/admin/scorecard/emmaChecklist';
import { NotAddingUpBlock } from '@/app/admin/scorecard/NotAddingUpBlock';
import { displayNameNote } from '@/app/admin/scorecard/notAddingUpInput';

const checkin = (purpose: object | null, answers: object = {}) => ({ from: 'sign_up', answers, sign_up: purpose ? { purpose } : {} });

describe('what the loan is for', () => {
   it('the pick is there with where it was made; none = nothing', () => {
      expect(pickedPurpose({ loan_checkin: checkin({ v: 'school' }) })).toEqual({ text: 'School', src: 'In the interview' });
      expect(pickedPurpose({ loan_checkin: checkin({ v: 'else', other: 'a birthday' }) })?.text).toMatch(/: a birthday$/);
      expect(pickedPurpose({ loan_checkin: checkin(null) })).toBeNull();
      expect(pickedPurpose(null)).toBeNull();
   });
   it('the checklist says both when she also wrote a reason, and the reason alone when she never picked', () => {
      const reason = (purpose: object | null) =>
         buildEmmaChecklist({
            dossier: { user: { loan_checkin: checkin(purpose) }, loans: [{ reason: 'for my motor' }], prescreens: [], kyc: [], call_screenings: [] }
         } as never).answers.find((a) => a.key === 'reason')?.text;
      expect(reason({ v: 'school' })).toBe('They wrote “for my motor”. In the interview they picked: School');
      expect(reason(null)).toBe('for my motor');
   });
});

describe('the name they use here', () => {
   const d = (display_name: string | null, full_name: string | null = 'Maria Cruz Santos') =>
      ({ user: { display_name }, kyc: full_name ? [{ session_status: 'Approved', full_name }] : [] }) as never;
   it('no word the same as on the ID: one plain line', () => {
      expect(displayNameNote(d('Sweet Moo'))).toBe('The name they use here is “Sweet Moo”. Their ID says Maria Cruz Santos. No word is the same.');
   });
   it.each([['Maria'], ['SANTOS, Ana'], ['mariasantos'], ['María C.'], [null], ['']])('nothing for %s', (name) => {
      expect(displayNameNote(d(name))).toBeNull();
   });
   it('nothing without an approved ID', () => expect(displayNameNote(d('Sweet Moo', null))).toBeNull());
   it('it is a quiet line: also when nothing else was found, and never makes the yellow box', () => {
      const html = renderToStaticMarkup(
         h(NotAddingUpBlock, { doubts: { lines: [], clear: [], unread: [] } as never, narrow: false, nameNote: 'The name they use here is “Sweet Moo”.' })
      );
      expect(html).toContain('display-name-note');
      expect(html).not.toContain('data-tone="butter"');
      expect(renderToStaticMarkup(h(NotAddingUpBlock, { doubts: { lines: [], clear: [], unread: [] } as never, narrow: false }))).toBe('');
   });
});
