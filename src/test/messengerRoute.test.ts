import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { MESSENGER_PAGE_ID } from '@/config/contactVerification';
import { messengerHref } from '@/lib/support/messengerRoute';
import { SUPPORT_FACEBOOK_URL } from '@/views/support/constants';

const M_ME = `https://m.me/${MESSENGER_PAGE_ID}`;

describe('messengerHref', () => {
   it('gives each route its own address', () => {
      expect(messengerHref('m_me')).toBe(M_ME);
      expect(messengerHref('no_messenger')).toBe(M_ME);
      expect(messengerHref('android_app')).toBe(`fb-messenger://user-thread/${MESSENGER_PAGE_ID}`);
      expect(messengerHref('desktop')).toBe(`https://www.facebook.com/messages/t/${MESSENGER_PAGE_ID}`);
   });

   it('writes the topic in the message box on m.me only', () => {
      expect(messengerHref('m_me', ' Repay: USDC not arrived ')).toBe(`${M_ME}?text=Repay%3A%20USDC%20not%20arrived`);
      expect(messengerHref('m_me', '   ')).toBe(M_ME);
      for (const route of ['no_messenger', 'android_app', 'desktop'] as const)
         expect(messengerHref(route, 'Repay'), route).toBe(messengerHref(route));
   });

   it('a topic with & or # cannot break the link', () => {
      const topic = 'Rent & food #1 ?ref=x "ok" 100%';
      const url = new URL(messengerHref('m_me', topic));
      expect(url.hash).toBe('');
      expect([...url.searchParams.entries()]).toEqual([['text', topic]]);
   });

   it('cuts a long topic to 200 characters, never through the middle of an emoji', () => {
      const textOf = (topic: string) => new URL(messengerHref('m_me', topic)).searchParams.get('text');
      expect(textOf('a'.repeat(500))).toBe('a'.repeat(200));
      expect(textOf(`${'a'.repeat(199)}🦛🦛`)).toBe(`${'a'.repeat(199)}🦛`);
   });
});

it("the landing pages' own script opens the same Facebook Page as the app", () => {
   expect(readFileSync('public/landing/messenger-chat.js', 'utf8')).toContain(`'${SUPPORT_FACEBOOK_URL}'`);
});
