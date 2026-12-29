import { execFileSync } from 'node:child_process';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { AuthErrorAlert, SignUpFormErrorAlert } from '@/components/auth';
import { MESSENGER_PAGE_ID } from '@/config/contactVerification';

// The public GitBook was redone on 2026-12-27: ten pages, every older address is a 404 with no redirect.
// A link to any other address there is a dead link.
const DOCS = 'https://moodeng-credit.gitbook.io/moodeng-credit';
const DOCS_PAGES = [
   '',
   '/how-borrowing-works',
   '/how-we-use-ai',
   '/your-credit-record',
   '/how-we-protect-you',
   '/for-companies',
   '/for-lenders',
   '/our-team-and-contact',
   '/lender-diversity-score',
   '/iou-points'
].map((path) => DOCS + path);

describe('links to the public docs', () => {
   it('only go to pages that exist', () => {
      // git grep, not a walk over every file: about 3,500 files to look through.
      const address = 'https?://[A-Za-z0-9.-]*gitbook\\.(io|com)[^ "\'`<>)]*';
      const found = execFileSync('git', ['grep', '-InoE', address, '--', 'src', 'public', 'supabase/functions'], { encoding: 'utf8' })
         .trim()
         .split('\n');
      expect(found.length).toBeGreaterThan(5);
      expect(found.filter((line) => !DOCS_PAGES.includes(line.replace(/^[^:]+:\d+:/, '').replace(/\/$/, '')))).toEqual([]);
   });
});

describe('someone stuck at sign-in or sign-up reaches real help', () => {
   const links = (element: ReturnType<typeof createElement>) =>
      Object.fromEntries(
         [...renderToStaticMarkup(createElement(MemoryRouter, null, element)).matchAll(/<a [^>]*?href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map(
            ([, href, text]) => [text.trim(), href]
         )
      );
   // The address differs by phone and computer (MessengerChatButton); every one ends in our Page's id.
   const MOODENG_CHAT = new RegExp(`(m\\.me|facebook\\.com/messages/t|user-thread)/${MESSENGER_PAGE_ID}$`);

   it('Contact Support opens our Messenger chat', () => {
      for (const type of ['provider_failed', 'too_many_attempts'] as const)
         expect(links(createElement(AuthErrorAlert, { type }))['Contact Support'], type).toMatch(MOODENG_CHAT);
      expect(links(createElement(SignUpFormErrorAlert, { type: 'email_taken' }))['Contact Support']).toMatch(MOODENG_CHAT);
   });

   it('"Why am I seeing this?" opens the help page, which needs no sign-in', () => {
      expect(links(createElement(SignUpFormErrorAlert, { type: 'email_taken' }))['Why am I seeing this?']).toBe('/support/faq');
   });
});
