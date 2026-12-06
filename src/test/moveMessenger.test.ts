import { describe, expect, it } from 'vitest';

import { nameScore, parseCandidates, rankCandidates } from '@/app/admin/user/MoveMessengerButton';

const row = (contact_id: string, facebook_name: string | null, last_seen_at: string) => ({
   contact_id,
   facebook_name,
   first_seen_at: last_seen_at,
   last_seen_at,
   message_count: 1,
   last_text: null
});

describe('Move Messenger picker', () => {
   it('scores look-alike names (restricted account → new one)', () => {
      expect(nameScore('Mariaa Sntos', ['Maria Santos', 'Maria Luz Reyes'])).toBe(1);
      expect(nameScore('Paolo Dizon', ['Maria Santos'])).toBe(0);
      expect(nameScore(null, ['Maria Santos'])).toBe(0);
   });

   it('puts name matches first, then newest, and filters by typed name', () => {
      const rows = [
         row('a', 'Paolo Dizon', '2026-12-06T12:37:00Z'),
         row('b', 'Mariaa Sntos', '2026-12-06T12:50:00Z'),
         row('c', 'Celia Tan', '2026-12-06T13:00:00Z')
      ];
      expect(rankCandidates(rows, ['Maria Santos']).map((r) => r.contact_id)).toEqual(['b', 'c', 'a']);
      expect(rankCandidates(rows, ['Maria Santos'], 'cel').map((r) => r.contact_id)).toEqual(['c']);
   });

   it('parses the RPC answer defensively', () => {
      expect(parseCandidates(null)).toEqual([]);
      expect(parseCandidates([{ contact_id: 'x', message_count: '3' }, { nope: 1 }])).toEqual([
         { contact_id: 'x', facebook_name: null, first_seen_at: '', last_seen_at: '', message_count: 3, last_text: null }
      ]);
   });
});
