import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   CHECKIN_QUICK_REPLIES,
   checkinFirstName,
   checkinLang,
   checkinMessengerText,
   checkinNoReplyTeamLine,
   checkinPlace,
   checkinReplyTeamLine,
   checkinThanksText,
   checkinWhatsAppLine,
   formatMinutes,
   isCheckinSendHour,
   minutesBetween,
   parseCheckinReply
} from './cashoutCheckin.ts';
import { cleanTemplateParam } from './metaMessenger.ts';

Deno.test('cash-out check-in: language, name, place', () => {
   assertEquals(checkinLang('fil'), 'fil');
   assertEquals(checkinLang('en-US'), 'en');
   assertEquals(checkinFirstName({ display_name: 'Test Person Sample' }), 'Test');
   assertEquals(checkinFirstName({}), 'there');
   assertEquals(checkinPlace('GCrypto', 'en'), 'GCrypto');
   assertEquals(checkinPlace('BPI via Stableyard', 'en'), 'your bank');
   assertEquals(checkinPlace('BPI via Stableyard', 'fil'), 'bank mo');
});

Deno.test('cash-out check-in: the messages', () => {
   const en = checkinMessengerText('Test', 15, 'GCrypto', 'en');
   assertStringIncludes(en, '$15');
   assertStringIncludes(en, 'GCrypto');
   assertStringIncludes(en, '1 = Yes');
   const fil = checkinMessengerText('Test', 12.5, 'PDAX', 'fil');
   assertStringIncludes(fil, '$12.50');
   assertStringIncludes(fil, 'Dumating');
   for (const lang of ['en', 'fil'] as const) {
      const line = checkinWhatsAppLine(15, 'GCrypto', lang);
      assert(!line.includes('$') && !line.includes('\n'), 'WhatsApp template param: one line, no $');
      assertEquals(cleanTemplateParam(line), line);
      for (const q of CHECKIN_QUICK_REPLIES[lang]) assert(q.length <= 20, q);
   }
});

Deno.test('cash-out check-in: reading replies', () => {
   const cases: Array<[string, string]> = [
      ['1', 'yes'],
      ['1 ✅ Yes, arrived', 'yes'],
      ['2 ⏳ Not yet', 'not_yet'],
      ['3 😟 Had trouble', 'trouble'],
      ['1 ✅ Oo, dumating', 'yes'],
      ['2 ⏳ Hindi pa', 'not_yet'],
      ['3 😟 May problema', 'trouble'],
      ['yes po thank you', 'yes'],
      ['Salamat po Moodeng!', 'yes'],
      ['oo pero wala pa sa gcash', 'not_yet'],
      ['still processing', 'not_yet'],
      ['wala pa po', 'not_yet'],
      ['stuck po sa gcrypto, help', 'trouble'],
      ['👍', 'yes'],
      ['how do i pay back?', 'other'],
      ['can I borrow again after 3 days', 'other'],
      ['pay on dec 2', 'other'],
      ['', 'other']
   ];
   for (const [text, want] of cases) assertEquals(parseCheckinReply(text), want, text);
});

Deno.test('cash-out check-in: thanks + team lines', () => {
   assertEquals(checkinThanksText('other', 'en'), null);
   assert(checkinThanksText('yes', 'fil'));
   assertEquals(minutesBetween('2026-11-30T10:00:00Z', '2026-11-30T10:42:10Z'), 42);
   assertEquals(formatMinutes(42), '42 min');
   assertEquals(formatMinutes(135), '2h 15m');
   const help = checkinReplyTeamLine({
      who: '@tester',
      answer: 'not_yet',
      minutes: 12,
      channel: 'Messenger',
      amount: 15,
      exchange: 'GCrypto',
      text: 'wala pa'
   });
   assertStringIncludes(help, '🚨');
   assertStringIncludes(help, '12 min');
   const ok = checkinReplyTeamLine({
      who: '@tester',
      answer: 'yes',
      minutes: 5,
      channel: 'WhatsApp',
      amount: 15,
      exchange: 'PDAX',
      text: null
   });
   assertStringIncludes(ok, '✅ arrived');
   assertStringIncludes(
      checkinNoReplyTeamLine({ who: '@tester', channel: 'Messenger', amount: 20, exchange: 'GCrypto' }),
      'no reply in 24h'
   );
});

Deno.test('cash-out check-in: quiet hours (Manila)', () => {
   assertEquals(isCheckinSendHour(new Date('2026-11-30T01:00:00Z')), true); // 09:00 Manila
   assertEquals(isCheckinSendHour(new Date('2026-11-30T14:30:00Z')), false); // 22:30 Manila
   assertEquals(isCheckinSendHour(new Date('2026-11-29T23:59:00Z')), false); // 07:59 Manila
});
