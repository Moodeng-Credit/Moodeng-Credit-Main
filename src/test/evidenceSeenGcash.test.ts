// EVIDENCE "This is wrong" on the recap after the statement step (switch evidence_signup): its own row seen:gcash, never
// the proof card's seen:proof. The team sees it next to the GCash history and the call sheet asks about it; a payslip's
// own recap answered later never wipes it. Team words only; nothing a borrower sees. Everyone here is made up.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { CALL_ITEM, callOpenItems } from '@/lib/evidence/callItems';
import { buildClaims, type ClaimsEvidenceRow, EVIDENCE_KEYS, SEEN_WRONG_FLAG, SEEN_WRONG_GCASH_FLAG } from '@/lib/evidence/claims';

const row = (key: string, answer: 'ok' | 'wrong'): ClaimsEvidenceRow => ({ key, claim: 'pay', value: { answer, tries: 1 }, source: 'signup' });
const answers = { work: 'job', band: 'b20', lands: 'gcash' } as never;
const flagsOf = (rows: ClaimsEvidenceRow[], id: string) => buildClaims({ answers, evidenceRows: rows }).find((c) => c.id === id)!.flags;

describe('seen:gcash', () => {
   it('its own key', () => {
      expect(EVIDENCE_KEYS.seenGcash).toBe('seen:gcash');
      expect(EVIDENCE_KEYS.seenProof).toBe('seen:proof');
   });
   it('"wrong": a flag on where the pay lands (next to the GCash history), and its own call line', () => {
      const rows = [row('seen:gcash', 'wrong')];
      expect(flagsOf(rows, 'pay_lands')).toEqual([SEEN_WRONG_GCASH_FLAG]);
      expect(flagsOf(rows, 'pay')).toEqual([]);
      expect(callOpenItems(rows)).toEqual(['They said our read of their GCash history is wrong: ask what is wrong with it']);
      expect(CALL_ITEM.seenWrongGcash).toBe('They said our read of their GCash history is wrong: ask what is wrong with it');
   });
   it('"ok": nothing', () => {
      expect(flagsOf([row('seen:gcash', 'ok')], 'pay_lands')).toEqual([]);
      expect(callOpenItems([row('seen:gcash', 'ok')])).toEqual([]);
   });
   it('seen:proof is unchanged: its flag on pay and its own line', () => {
      const rows = [row('seen:proof', 'wrong')];
      expect(flagsOf(rows, 'pay')).toEqual([SEEN_WRONG_FLAG]);
      expect(flagsOf(rows, 'pay_lands')).toEqual([]);
      expect(callOpenItems(rows)).toEqual([CALL_ITEM.seenWrong]);
   });
   it('statement "wrong", then the payslip recap "ok": both rows kept, the GCash line still on the call sheet', () => {
      const rows = [row('seen:gcash', 'wrong'), row('seen:proof', 'ok')];
      expect(flagsOf(rows, 'pay_lands')).toEqual([SEEN_WRONG_GCASH_FLAG]);
      expect(flagsOf(rows, 'pay')).toEqual([]);
      expect(callOpenItems(rows)).toEqual([CALL_ITEM.seenWrongGcash]);
   });
   it('both "wrong": the proof line, then the GCash history line', () => {
      expect(callOpenItems([row('seen:gcash', 'wrong'), row('seen:proof', 'wrong')])).toEqual([CALL_ITEM.seenWrong, CALL_ITEM.seenWrongGcash]);
   });
   it('the database takes seen:gcash with the same value check and claim as seen:proof (migration 20261207200000)', () => {
      const sql = readFileSync('supabase/migrations/20261207200000_evidence_seen_gcash.sql', 'utf8');
      expect(sql).toContain("when 'seen:proof', 'seen:gcash' then");
      expect(sql).toMatch(/when 'seen:gcash' then 'pay'/);
   });
});
