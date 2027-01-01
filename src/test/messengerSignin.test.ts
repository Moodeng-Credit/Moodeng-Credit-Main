import { describe, expect, it } from 'vitest';

import {
   MESSENGER_SIGNIN_COPY,
   MESSENGER_SIGNIN_OFFER,
   MESSENGER_SIGNIN_PATH,
   messengerSigninLanguage,
   messengerSigninTokenFrom
} from '@/lib/messengerSignin';

const TOKEN = 'Ab3_-'.repeat(8) + 'xyz';

describe('the sign-in link from Messenger', () => {
   it('reads the secret only when it has the shape our links have', () => {
      expect(TOKEN).toHaveLength(43);
      expect(messengerSigninTokenFrom(`?token=${TOKEN}`)).toBe(TOKEN);
      expect(messengerSigninTokenFrom(`?ia=1&token=${TOKEN}&src=fb`)).toBe(TOKEN);
      for (const search of [
         '',
         '?token=',
         '?token=abc',
         `?token=${TOKEN}x`,
         `?token=${TOKEN.slice(1)}`,
         `?token=${TOKEN.slice(0, 42)}!`,
         `?t=${TOKEN}`
      ]) {
         expect(messengerSigninTokenFrom(search)).toBeNull();
      }
   });

   it('opens on the page the server puts in the message', () => {
      expect(MESSENGER_SIGNIN_PATH).toBe('/auth/messenger');
   });
});

describe('the words', () => {
   it('are Filipino only for someone who chose Filipino', () => {
      expect(messengerSigninLanguage('fil')).toBe('fil');
      for (const other of ['en', 'id', 'es', '', null, undefined]) expect(messengerSigninLanguage(other)).toBe('en');
   });

   it('exist in both languages, every line', () => {
      const en = MESSENGER_SIGNIN_COPY.en;
      const fil = MESSENGER_SIGNIN_COPY.fil;
      expect(Object.keys(fil).sort()).toEqual(Object.keys(en).sort());
      for (const [key, line] of [...Object.entries(en), ...Object.entries(fil)]) {
         expect(line.trim(), key).not.toBe('');
      }
   });

   it('stay short: a title fits two lines on a small phone, a button one', () => {
      for (const copy of Object.values(MESSENGER_SIGNIN_COPY)) {
         for (const title of [copy.askTitle, copy.sendTitle, copy.used, copy.expired, copy.unknown, copy.failed])
            expect(title.length).toBeLessThanOrEqual(56);
         for (const button of [copy.askButton, copy.openMessenger, copy.newLink]) expect(button.length).toBeLessThanOrEqual(26);
      }
      expect(MESSENGER_SIGNIN_OFFER.length).toBeLessThanOrEqual(34);
   });

   it('say how long the link works and that it works once', () => {
      expect(MESSENGER_SIGNIN_COPY.en.sendBody).toMatch(/once/);
      expect(MESSENGER_SIGNIN_COPY.en.sendBody).toMatch(/10 minutes/);
      expect(MESSENGER_SIGNIN_COPY.fil.sendBody).toMatch(/10 minuto/);
   });

   it('never say whether a number has an account', () => {
      for (const copy of Object.values(MESSENGER_SIGNIN_COPY)) {
         for (const line of Object.values(copy)) expect(line).not.toMatch(/no account|not found|walang account|hindi nahanap/i);
      }
   });
});
