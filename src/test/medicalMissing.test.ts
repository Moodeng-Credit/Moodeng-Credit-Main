import { describe, expect, it } from 'vitest';

import { EMPTY_MEDICAL, medicalAnswerText, medicalMissing, type MedicalPick, medicalReady, medicalSummary } from '@/lib/medicalPick';

const full: MedicalPick = {
   ...EMPTY_MEDICAL,
   who: 'family',
   relation: 'Mother',
   parts: ['Back'],
   conditions: ['Back: Back pain'],
   since: 'This week',
   future: 'once',
   futureAmount: 'Not sure',
   payer: 'Me',
   confirmed: true
};

/** The rule as it stood before medicalMissing, written out again so the two are really compared. */
const readyBefore = (m: MedicalPick) =>
   (m.who === 'me' || (m.who === 'family' && !!m.relation)) &&
   m.parts.length > 0 &&
   (m.conditions.length > 0 || m.detail.trim().length >= 3) &&
   !!m.since &&
   !!m.future &&
   (m.future === 'done' || m.future === 'unsure' || (!!m.futureAmount && !!m.payer)) &&
   m.confirmed;

describe('medicalMissing: the first part of the card without an answer', () => {
   it.each([
      ['who', { who: null }],
      ['who', { relation: null }],
      ['where', { parts: [], conditions: [] }],
      ['what', { conditions: [] }],
      ['what', { conditions: [], detail: ' ab ' }],
      ['since', { since: null }],
      ['costs', { future: null }],
      ['amount', { futureAmount: null }],
      ['amount', { future: 'monthly', futureAmount: null, payer: null }],
      ['payer', { payer: null }],
      ['confirm', { confirmed: false }],
      [null, {}],
      [null, { who: 'me', relation: null }],
      [null, { conditions: [], detail: 'fell at work' }],
      [null, { future: 'done', futureAmount: null, payer: null }],
      [null, { future: 'unsure', futureAmount: null, payer: null }]
   ] as Array<[string | null, Partial<MedicalPick>]>)('%s when %j', (missing, patch) =>
      expect(medicalMissing({ ...full, ...patch })).toBe(missing)
   );

   it('names the highest gap first, whatever is answered below it', () =>
      expect(medicalMissing({ ...full, conditions: [], since: null, payer: null })).toBe('what'));

   it('agrees with medicalReady, and with the old rule, in every state', () => {
      let states = 0;
      for (const who of [null, 'no', 'me', 'family'] as const)
         for (const relation of [null, 'Mother'])
            for (const parts of [[], ['Back']])
               for (const conditions of [[], ['Back: Back pain']])
                  for (const detail of ['', 'ab', 'fell at work'])
                     for (const since of [null, 'This week'])
                        for (const future of [null, 'done', 'once', 'monthly', 'unsure'] as const)
                           for (const futureAmount of [null, 'Not sure'])
                              for (const payer of [null, 'Me'])
                                 for (const confirmed of [false, true]) {
                                    const m = {
                                       ...EMPTY_MEDICAL,
                                       who,
                                       relation,
                                       parts,
                                       conditions,
                                       detail,
                                       since,
                                       future,
                                       futureAmount,
                                       payer,
                                       confirmed
                                    };
                                    if (medicalReady(m) !== readyBefore(m) || medicalReady(m) !== (medicalMissing(m) === null))
                                       throw new Error(JSON.stringify(m));
                                    states += 1;
                                 }
      expect(states).toBe(7680);
   });

   it('what is sent still says "Back"', () => {
      const m = { ...full, conditions: [], detail: 'fell at work' };
      expect(medicalSummary(m)).toBe('Your mother · Back · since this week · one more cost of not sure, paid by me');
      expect(medicalAnswerText(m)).toBe(
         'My mother — Back — since: this week — more costs: one more, about not sure, paid by me — fell at work'
      );
   });
});
