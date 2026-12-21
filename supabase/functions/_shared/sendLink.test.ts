// Papers go on the website link, not in the Messenger chat (George 2026-12-16): every ask that has a link uses it and
// says nothing about sending here; with no link the old words stay.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { lockedPdfText, SCREENSHOTS_TEXT, screenshotsText, TYPE_ON_SITE_TEXT, typeOnSiteText } from './lockedPdfAsk.ts';
import { limitReply } from './messengerLoanTiming.ts';
import { photoReply, proofAsk } from './messengerPhotoIntake.ts';
import { photoWhyReply } from './photoNotProofWhy.ts';
import { messengerText } from './preScreeningAsk.ts';
import { otherHalfAsk } from './prescreenPayslip.ts';
import { sendLinkFor } from './sendLink.ts';

const TOKEN = 'a1b2c3d4e5f60718293a4b5c';
const URL_ = `https://moodeng.app/send/${TOKEN}`;
const LANGS = ['en', 'fil', 'id'] as const;
const rpc = (data: unknown, error: { message: string } | null = null) => ({ rpc: () => Promise.resolve({ data, error }) });

Deno.test('the link: only a real token becomes one, and nothing ever throws', async () => {
   assertEquals(await sendLinkFor(rpc(TOKEN), 'u'), URL_);
   assertEquals(await sendLinkFor(rpc(null), 'u'), null);
   assertEquals(await sendLinkFor(rpc('not a token'), 'u'), null);
   assertEquals(await sendLinkFor(rpc(TOKEN, { message: 'function does not exist' }), 'u'), null);
   assertEquals(await sendLinkFor({ rpc: () => Promise.reject(new Error('down')) }, 'u'), null);
   assertEquals(await sendLinkFor(rpc(TOKEN), null), null);
});

// "send it here in this chat", in the three languages. "not in this chat" is the one allowed mention.
const ASKS_IN_CHAT = /send (it|them|us|the photo|your|the screenshots|screenshots)[^.]*\bhere\b|(?<!not )in this chat|(i-send|ipadala) (mo )?(lang )?(ang photo )?dito|(?<!hindi )(?<!pinadala )sa chat|(?<!bukan )(di|ke) chat/i;
const slips = { slips: [{ period_start: '2026-11-01', period_end: '2026-11-15' }] } as unknown as Parameters<typeof otherHalfAsk>[1];
const qs = [{ en: 'Send the other payslip.', local: 'Ang isa pang payslip.' }] as unknown as Parameters<typeof messengerText>[1];

Deno.test('every ask with a link carries it once and never asks for the paper in the chat', () => {
   for (const lang of LANGS) {
      const texts = {
         proof: proofAsk(lang, URL_),
         locked: lockedPdfText('Maria Santos', lang, URL_),
         screens: screenshotsText(lang, URL_),
         site: typeOnSiteText(lang, URL_),
         why: photoWhyReply(lang, { kind: 'receipt', files: 10, institution: 'GCash', url: URL_ }),
         lesson: photoWhyReply(lang, {
            kind: 'other', files: 1, url: URL_,
            lesson: { what: { en: 'W', fil: 'W', id: 'W' }, send: { en: 'S', fil: 'S', id: 'S' } }
         }),
         half: otherHalfAsk(null, slips, lang, '2026-12-03', URL_),
         round1: messengerText('Maria', qs, lang, 1, URL_),
         round2: messengerText('Maria', qs, lang, 2, URL_),
         got: photoReply(lang, 2, 'photo', false, URL_)
      };
      for (const [name, text] of Object.entries(texts)) {
         assertEquals(text.split(URL_).length, 2, `${name} ${lang}: the link once`);
         assert(!ASKS_IN_CHAT.test(text), `${name} ${lang}: ${text}`);
      }
   }
   for (const lang of ['en', 'fil'] as const) {
      const text = limitReply('step', lang, URL_);
      assertEquals(text.split(URL_).length, 2);
      assert(!ASKS_IN_CHAT.test(text), text);
   }
});

Deno.test('no link (switched off): the old words, so there is always a way to send', () => {
   for (const lang of LANGS) {
      assertEquals(screenshotsText(lang, null), SCREENSHOTS_TEXT[lang]);
      assertEquals(typeOnSiteText(lang, null), TYPE_ON_SITE_TEXT[lang]);
      assert(proofAsk(lang, null).includes('📎'));
      assert(/here|dito|sini/.test(photoWhyReply(lang, { kind: 'receipt', files: 1 })));
      assert(messengerText('Maria', qs, lang, 2).includes('📸'));
      assertEquals(photoReply(lang, 1, 'photo', false).includes('👉'), false);
   }
   assert(limitReply('step', 'en').includes('in this chat'));
});

Deno.test('the password itself is still typed in the chat for a pre-screening PDF', () => {
   assert(lockedPdfText('Maria', 'en', URL_).includes('Reply here with the PDF’s password'));
   assert(typeOnSiteText('en', URL_).startsWith('For your safety, we don’t use passwords sent in chat'));
});
