import { describe, expect, it } from 'vitest';

import {
   birthdateForms,
   firstNames,
   MAX_TRIES,
   passwordCandidates,
   passwordHint,
   providerOf
} from '../../supabase/functions/_shared/statementPasswords';

// Locked PDFs beyond GCash (fix round 2026-11-30): the published bank rules from the ID check's birthdate, the
// weak Maya / GoTyme rules (tried, never hinted), one cap on the tries. Made-up people only.
const JUAN = { names: ['Juan Dela Cruz'], phones: ['+639171234567'], birthdate: '1985-01-08' };

describe('birthdate shapes', () => {
   it('Mmmddyyyy / ddMmmyyyy / DDMMMYYYY with zero-padded days', () => {
      expect(birthdateForms('1985-01-08')).toEqual({ Mmmddyyyy: 'Jan081985', ddMmmyyyy: '08Jan1985', DDMMMYYYY: '08JAN1985' });
      expect(birthdateForms('1990-12-25T00:00:00Z')).toEqual({ Mmmddyyyy: 'Dec251990', ddMmmyyyy: '25Dec1990', DDMMMYYYY: '25DEC1990' });
   });
   it('no date, or a broken one: nothing (the rules are skipped)', () => {
      expect(birthdateForms(null)).toBeNull();
      expect(birthdateForms('')).toBeNull();
      expect(birthdateForms('1985-13-08')).toBeNull();
      expect(birthdateForms('08/01/1985')).toBeNull();
      expect(passwordCandidates('bdo', { ...JUAN, birthdate: null })).toEqual([]);
   });
});

describe('each provider\'s own rule first', () => {
   it('BDO: Jan081985 first, then the older 08Jan1985', () => {
      expect(passwordCandidates('bdo', JUAN).slice(0, 2)).toEqual(['Jan081985', '08Jan1985']);
   });
   it('Security Bank: uppercase month first', () => {
      expect(passwordCandidates('security_bank', JUAN)[0]).toBe('08JAN1985');
   });
   it('China Bank and any other bank: the three birthdate shapes', () => {
      expect(passwordCandidates('china_bank', JUAN)).toEqual(['08Jan1985', 'Jan081985', '08JAN1985']);
      expect(passwordCandidates('bank', JUAN)).toEqual(['08Jan1985', 'Jan081985', '08JAN1985']);
      expect(passwordCandidates('gotyme', JUAN)).toEqual(['08Jan1985', 'Jan081985', '08JAN1985']);
   });
   it('GCash: only its published rule (surname + last 4), unchanged', () => {
      expect(passwordCandidates('gcash', JUAN)).toEqual(['delacruz4567', 'cruz4567']);
   });
   it('Maya wallet (weak): initial + Surname + last 5, and full first name + surname; Maya credit: birthday + last 6', () => {
      const m = passwordCandidates('maya', { ...JUAN, phones: ['09171234567', '09989876543'] });
      expect(m).toContain('JDelacruz34567');
      expect(m).toContain('JuanDelacruz34567');
      expect(m).toContain('JDelacruz76543');
      expect(m).toContain('JCruz34567');
      expect(m).toContain('08Jan1985234567');
      expect(passwordCandidates('maya_credit', JUAN)[0]).toBe('08Jan1985234567');
   });
   it('compound surnames and "SURNAME, FIRST" names', () => {
      expect(firstNames(['DELA CRUZ, JUAN', 'Ana Santos-Reyes'])).toEqual(['juan', 'ana']);
      const m = passwordCandidates('maya', { names: ['Ana Santos-Reyes'], phones: ['09170000001'], birthdate: null });
      expect(m).toEqual(expect.arrayContaining(['ASantosreyes00001', 'ASantos00001', 'AReyes00001', 'AnaSantosreyes00001']));
   });
   it('payslips: only the birthdate shapes (Sprout needs a TIN we do not hold)', () => {
      expect(passwordCandidates('payslip', JUAN)).toEqual(['08Jan1985', 'Jan081985', '08JAN1985']);
   });
   it('unknown provider: GCash first, then birthdays, then Maya; never more than the cap', () => {
      const u = passwordCandidates('unknown', JUAN);
      expect(u[0]).toBe('delacruz4567');
      expect(u).toContain('08Jan1985');
      expect(u).toContain('JDelacruz34567');
      expect(new Set(u).size).toBe(u.length);
   });
});

describe('the cap', () => {
   it(`at most ${MAX_TRIES} tries per file, however many names and numbers, and every rule still gets a turn`, () => {
      const many = {
         names: ['Maria Clara de los Santos-Reyes', 'Maria Clara Santos Reyes', 'SANTOS-REYES, MARIA'],
         phones: Array.from({ length: 8 }, (_, i) => `0917000000${i}`),
         birthdate: '1990-12-25'
      };
      for (const p of ['unknown', 'maya', 'maya_credit', 'gcash', 'bdo', 'payslip'] as const) {
         const list = passwordCandidates(p, many);
         expect(list.length).toBeLessThanOrEqual(MAX_TRIES);
         expect(new Set(list).size).toBe(list.length);
      }
      const u = passwordCandidates('unknown', many);
      expect(u.length).toBe(MAX_TRIES);
      expect(u).toContain('25Dec1990');
      expect(u.some((x) => /^[A-Z][a-z]+\d{5}$/.test(x) || /^[A-Z][A-Z]?[a-z]+\d{5}$/.test(x))).toBe(true);
   });
});

describe('hints: only the official rules, never the weak ones', () => {
   it('GCash, BDO, Security Bank, China Bank: a generic "usually your birthday" line, not verified', () => {
      expect(passwordHint('bdo', 'en')).toEqual({ text: 'Usually your birthday, like Jan081985', verified: false });
      expect(passwordHint('security_bank', 'en')?.text).toContain('08JAN1985');
      expect(passwordHint('china_bank', 'fil')?.text).toContain('08Jan1985');
      expect(passwordHint('gcash', 'en')?.verified).toBe(false);
   });
   it('Maya, Maya credit, GoTyme, other banks, unknown: no hint', () => {
      for (const p of ['maya', 'maya_credit', 'gotyme', 'bank', 'unknown', null] as const) expect(passwordHint(p, 'en')).toBeNull();
   });
   it('a payslip: the ask-your-HR line', () => {
      expect(passwordHint('payslip', 'en')?.text).toBe('Payslip files often open with a password from your HR (ask them or check the payslip email)');
   });
   it('names the provider from a source app or an institution', () => {
      expect(providerOf('gcash')).toBe('gcash');
      expect(providerOf('BDO Unibank')).toBe('bdo');
      expect(providerOf('Security Bank')).toBe('security_bank');
      expect(providerOf('security_bank')).toBe('security_bank');
      expect(providerOf('china_bank')).toBe('china_bank');
      expect(providerOf('China Banking Corporation')).toBe('china_bank');
      expect(providerOf('Maya')).toBe('maya');
      expect(providerOf('GoTyme Bank')).toBe('gotyme');
      expect(providerOf('BPI')).toBe('bank');
      expect(providerOf(null)).toBe('unknown');
   });
});
