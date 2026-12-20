import { describe, expect, it } from 'vitest';

import { dealLines, REACH_DEAL, reachFrom, reachLines, reachTeamView, validReach } from '@/lib/reach';

const NOW = Date.parse('2026-12-20T06:00:00Z');
const H = 3_600_000;
const base = {
   on: true,
   reach: null as unknown,
   reach_at: null,
   messenger_verified_at: '2026-11-01T00:00:00Z',
   messenger_last_seen: null as string | null,
   whatsapp_verified_at: null as string | null,
   sign_in_phone: false
};
const answer = {
   prefer: 'whatsapp',
   awake: 'night',
   phone: '+639170000001',
   phone_verified: true,
   phone_taken: false,
   network: null as string | null,
   deal_at: '2026-12-20T03:00:00Z'
};

describe('reach answers', () => {
   it('checks the shape like the server', () => {
      expect(
         validReach({ prefer: 'call', awake: 'day', phone: '+639170000001', phone_verified: false, phone_taken: false, network: null })
      ).toBe(true);
      expect(
         validReach({ prefer: 'call', awake: 'day', phone: '+639180000001', phone_verified: false, phone_taken: false, network: 'smart' })
      ).toBe(true);
      expect(validReach({ prefer: 'call', awake: 'day', phone: null, phone_verified: false, phone_taken: false, network: null })).toBe(
         false
      );
      expect(
         validReach({
            prefer: 'sms' as never,
            awake: 'day',
            phone: '+639170000001',
            phone_verified: false,
            phone_taken: false,
            network: null
         })
      ).toBe(false);
      expect(
         validReach({ prefer: 'messenger', awake: 'day', phone: null, phone_verified: false, phone_taken: false, network: 'smart' })
      ).toBe(false);
      expect(
         validReach({ prefer: 'messenger', awake: 'day', phone: '09170000001', phone_verified: false, phone_taken: false, network: null })
      ).toBe(false);
      expect(
         validReach({ prefer: 'email' as never, awake: 'day', phone: null, phone_verified: false, phone_taken: false, network: null })
      ).toBe(false);
      expect(
         validReach({
            prefer: 'messenger',
            awake: 'evening' as never,
            phone: null,
            phone_verified: false,
            phone_taken: false,
            network: null
         })
      ).toBe(false);
   });
   it('offers only the lines that exist', () => {
      expect(reachLines({ messenger: true, whatsapp: false }, true)).toEqual(['messenger', 'call']);
      expect(reachLines({ messenger: false, whatsapp: true }, false)).toEqual(['whatsapp']);
   });
   it('every language has the same four deal rows', () => {
      for (const rows of Object.values(REACH_DEAL)) expect(rows).toHaveLength(4);
   });
   it('the 4th row ("we call you") only while someone makes the calls', () => {
      for (const lang of Object.keys(REACH_DEAL) as Array<keyof typeof REACH_DEAL>) {
         expect(dealLines(lang, true)).toEqual(REACH_DEAL[lang]);
         expect(dealLines(lang, false)).toEqual(REACH_DEAL[lang].slice(0, 3));
         expect(dealLines(lang, undefined)).toHaveLength(3);
      }
      expect(dealLines('fil', false).join(' ')).not.toContain('tatawagan');
   });
   it('reads a saved answer, refuses anything else', () => {
      expect(reachFrom(answer)?.prefer).toBe('whatsapp');
      expect(reachFrom({ ...answer, deal_at: undefined })).toBeNull();
      expect(reachFrom('x')).toBeNull();
   });
});

describe('the team Reach block', () => {
   it('answered: what they check, when awake, the deal date (Manila)', () => {
      const v = reachTeamView({ ...base, reach: answer, whatsapp_verified_at: '2026-11-01T00:00:00Z' }, NOW);
      expect(v.checks).toBe('Checks most: WhatsApp · night shift');
      expect(v.deal).toBe('Deal agreed: 20 Dec');
      expect(v.lines).toContainEqual({ label: 'WhatsApp', text: 'confirmed', tone: 'good' });
      expect(v.lines).toContainEqual({
         label: 'Phone',
         text: 'number confirmed by code · call only, we can’t text reminders',
         tone: 'good'
      });
   });
   it('Messenger: can send within 24 h of their last message, not after; words always with the colour', () => {
      const fresh = reachTeamView({ ...base, messenger_last_seen: new Date(NOW - 3 * H).toISOString() }, NOW).lines[0];
      expect(fresh).toEqual({ label: 'Messenger', text: 'last wrote today · can send', tone: 'good' });
      const old = reachTeamView({ ...base, messenger_last_seen: new Date(NOW - 9 * 24 * H).toISOString() }, NOW).lines[0];
      expect(old).toEqual({ label: 'Messenger', text: 'last wrote 9 days ago · can’t send', tone: 'warn' });
      const day = reachTeamView({ ...base, messenger_last_seen: new Date(NOW - 25 * H).toISOString() }, NOW).lines[0];
      expect(day.text).toBe('last wrote 1 day ago · can’t send');
   });
   it('a caller marked the number wrong: says so, red, until they give a new one', () => {
      const wrong = reachTeamView({ ...base, reach: answer, phone_wrong_at: '2026-12-20T07:00:00Z' }, NOW).lines[2];
      expect(wrong.tone).toBe('bad');
      expect(wrong.text).toMatch(/^number is wrong \(marked .+\) · ask for a new one on Messenger$/);
      expect(reachTeamView({ ...base, reach: answer, phone_wrong_at: null }, NOW).lines[2].text).not.toContain('wrong');
   });
   it('not asked yet; typed only; Smart; on another account; none', () => {
      const only = ' · call only, we can’t text reminders';
      expect(reachTeamView(base, NOW).deal).toBe('Not asked yet');
      expect(reachTeamView(base, NOW).checks).toBeNull();
      expect(reachTeamView(base, NOW).lines[2]).toEqual({ label: 'Phone', text: 'none', tone: 'default' });
      expect(reachTeamView({ ...base, reach: { ...answer, phone_verified: false } }, NOW).lines[2].text).toBe(`typed only${only}`);
      expect(reachTeamView({ ...base, reach: { ...answer, phone_verified: false, network: 'smart' } }, NOW).lines[2].text).toBe(
         `typed only (Smart)${only}`
      );
      expect(reachTeamView({ ...base, reach: { ...answer, phone_verified: false, phone_taken: true } }, NOW).lines[2]).toEqual({
         label: 'Phone',
         text: `on another account${only}`,
         tone: 'bad'
      });
      expect(reachTeamView({ ...base, reach: { ...answer, prefer: 'call', awake: 'day' } }, NOW).checks).toBe(
         'Checks most: Phone call · daytime'
      );
   });
   it('an answer saved without a network still reads', () => {
      const { network: _network, ...old } = answer;
      expect(reachFrom(old)?.network).toBeNull();
   });
});
