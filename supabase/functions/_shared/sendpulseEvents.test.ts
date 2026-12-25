import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { MAX_FILES } from './messengerPhotoIntake.ts';
import { MAX_MESSAGE_PHOTOS, parseSendPulseEvents } from './sendpulseEvents.ts';

const NOW = Date.parse('2026-09-15T06:23:00Z');

const subscribe = {
   service: 'messenger',
   title: 'new_subscriber',
   bot: { id: '81acb48b-e32c-4c85-b29f-0efae2ca2716', external_id: '1148756028310286', name: 'Moodeng Credit' },
   contact: { id: 'sp-contact-1', name: 'Lia Santarrosa', last_message: 'Get started', variables: {} },
   date: Date.parse('2026-09-15T06:22:40Z')
};

Deno.test('a first-time "Get Started" without a code', () => {
   assertEquals(parseSendPulseEvents([subscribe], NOW), [
      {
         title: 'new_subscriber',
         channel: 'messenger',
         botId: '81acb48b-e32c-4c85-b29f-0efae2ca2716',
         pageId: '1148756028310286',
         contactId: 'sp-contact-1',
         contactName: 'Lia Santarrosa',
         codes: [],
         typedCodes: [],
         at: Date.parse('2026-09-15T06:22:40Z'),
         fromPerson: true,
         text: null,
         hasAttachment: false,
         imageUrls: [],
         videoUrls: [],
         fileUrls: [],
         isButtonTap: false,
         isPostback: false,
         payload: null,
         mid: null
      }
   ]);
});

Deno.test('a single object (not an array) is accepted too', () => {
   assertEquals(parseSendPulseEvents(subscribe, NOW).length, 1);
});

Deno.test('codes from a typed message, the raw info, or the mdng_code the link set', () => {
   const typed = { ...subscribe, title: 'incoming_message', contact: { ...subscribe.contact, last_message: 'mdng 7e22be' } };
   assertEquals(parseSendPulseEvents([typed], NOW)[0].codes, ['MDNG-7E22BE']);
   const info = { ...subscribe, title: 'incoming_message', info: { message: { text: 'code MDNG-84AE0C' } } };
   assertEquals(parseSendPulseEvents([info], NOW)[0].codes, ['MDNG-84AE0C']);
   const variable = { ...subscribe, contact: { ...subscribe.contact, variables: { mdng_code: 'MDNG-6FF290' } } };
   assertEquals(parseSendPulseEvents([variable], NOW)[0].codes, ['MDNG-6FF290']);
});

Deno.test('the saved mdng_code is not a typed code: a later "YES" is still just YES', () => {
   const yes = {
      ...subscribe,
      title: 'incoming_message',
      contact: { ...subscribe.contact, last_message: 'YES', variables: { mdng_code: 'MDNG-6FF290' } },
      info: { message: { channel_data: { message: { text: 'YES', attachments: [] } } } }
   };
   const [event] = parseSendPulseEvents([yes], NOW);
   assertEquals(event.text, 'YES');
   assertEquals(event.codes, ['MDNG-6FF290']);
   assertEquals(event.typedCodes, []);
   const typed = { ...yes, contact: { ...yes.contact, last_message: 'MDNG-7E22BE' }, info: {} };
   assertEquals(parseSendPulseEvents([typed], NOW)[0].typedCodes, ['MDNG-7E22BE']);
});

Deno.test("the bot's own outgoing messages never count as the person", () => {
   const outgoing = { ...subscribe, title: 'outgoing_message', contact: { ...subscribe.contact, last_message: 'MDNG-7E22BE' } };
   const [event] = parseSendPulseEvents([outgoing], NOW);
   assertEquals(event.fromPerson, false);
   assertEquals(event.codes, []);
   // Leaving or blocking the bot isn't reaching out either.
   for (const title of ['unsubscribe', 'bot_unsubscribe', 'bot_block', 'redirect', 'open_live_chat']) {
      assertEquals(parseSendPulseEvents([{ ...subscribe, title }], NOW)[0].fromPerson, false);
   }
});

Deno.test('other channels, junk and odd dates', () => {
   assertEquals(parseSendPulseEvents([{ ...subscribe, service: 'telegram' }], NOW), []);
   assertEquals(parseSendPulseEvents(null, NOW), []);
   assertEquals(parseSendPulseEvents(['x', 3], NOW), []);
   // Seconds are converted; the future is clamped to now; missing → now.
   assertEquals(parseSendPulseEvents([{ ...subscribe, date: 1789453360 }], NOW)[0].at, 1789453360000);
   assertEquals(parseSendPulseEvents([{ ...subscribe, date: NOW + 60_000 }], NOW)[0].at, NOW);
   assertEquals(parseSendPulseEvents([{ ...subscribe, date: undefined }], NOW)[0].at, NOW);
});

Deno.test('TikTok events are kept and tagged', () => {
   const tiktok = {
      ...subscribe,
      service: 'tiktok',
      title: 'incoming_message',
      bot: { id: '6ae0c655b46f4667e40f5082', name: 'Moodeng Credit' },
      contact: { id: 'tt-contact-1', name: 'Ana', last_message: 'how do I borrow?', variables: {} }
   };
   const [event] = parseSendPulseEvents([tiktok], NOW);
   assertEquals(event.channel, 'tiktok');
   assertEquals(event.botId, '6ae0c655b46f4667e40f5082');
   assertEquals(event.text, 'how do I borrow?');
});

Deno.test('what the person wrote: platform text first, then last_message; attachments and button taps', () => {
   const nested = {
      ...subscribe,
      title: 'incoming_message',
      contact: { ...subscribe.contact, last_message: 'older text' },
      info: { message: { channel_data: { message: { text: 'how do I repay?' } } } }
   };
   const [a] = parseSendPulseEvents([nested], NOW);
   assertEquals([a.text, a.hasAttachment, a.isButtonTap], ['how do I repay?', false, false]);
   assertEquals((a.payload as { last_message: string }).last_message, 'older text');

   const lastOnly = { ...subscribe, title: 'incoming_message', contact: { ...subscribe.contact, last_message: 'hello po' } };
   assertEquals(parseSendPulseEvents([lastOnly], NOW)[0].text, 'hello po');

   const photo = { ...subscribe, title: 'incoming_message', contact: { ...subscribe.contact, last_message: null }, info: { message: { channel_data: { message: { attachments: [{ type: 'image' }] } } } } };
   const [b] = parseSendPulseEvents([photo], NOW);
   assertEquals([b.text, b.hasAttachment], [null, true]);
   assertEquals(b.imageUrls, []); // no URL in that one

   const photos = {
      ...subscribe,
      title: 'incoming_message',
      contact: { ...subscribe.contact, last_message: null },
      info: {
         message: {
            channel_data: {
               message: {
                  attachments: [
                     { type: 'image', payload: { url: 'https://scontent.xx.fbcdn.net/v/a.jpg?x=1' } },
                     { type: 'image', payload: { url: 'https://scontent.xx.fbcdn.net/v/b.jpg?x=2' } },
                     { type: 'audio', payload: { url: 'https://cdn.fbsbx.com/v/c.mp4' } }
                  ]
               }
            }
         }
      }
   };
   assertEquals(parseSendPulseEvents([photos], NOW)[0].imageUrls, ['https://scontent.xx.fbcdn.net/v/a.jpg?x=1', 'https://scontent.xx.fbcdn.net/v/b.jpg?x=2']);
   assertEquals(parseSendPulseEvents([photos], NOW)[0].fileUrls, []);
   // A PDF sent in the chat: type "file" (shape seen in messenger_contact_events, 2026-11-29).
   const pdf = {
      ...photos,
      info: { message: { channel_data: { message: { attachments: [{ type: 'file', payload: { url: 'https://cdn.fbsbx.com/v/t59/statement.pdf?x=1', title: null } }] } } } }
   };
   const parsed = parseSendPulseEvents([pdf], NOW)[0];
   assertEquals([parsed.fileUrls, parsed.imageUrls, parsed.hasAttachment], [['https://cdn.fbsbx.com/v/t59/statement.pdf?x=1'], [], true]);

   // The 👍 like is an "image" sticker: never a photo, and it reads as a typed 👍 (2026-11-25).
   const sticker = (id: string) => ({
      ...subscribe,
      title: 'incoming_message',
      contact: { ...subscribe.contact, last_message: 'https://scontent.xx.fbcdn.net/v/like.png' },
      info: { message: { channel_data: { message: { attachments: [{ type: 'image', payload: { url: 'https://scontent.xx.fbcdn.net/v/s.png', sticker_id: id } }] } } } }
   });
   const [like] = parseSendPulseEvents([sticker('369239263222822')], NOW);
   assertEquals([like.text, like.hasAttachment, like.imageUrls], ['👍', false, []]);
   const [other] = parseSendPulseEvents([sticker('126361874215276')], NOW);
   assertEquals([other.hasAttachment, other.imageUrls], [true, []]);

   const tap = { ...subscribe, title: 'incoming_message', info: { message: { channel_data: { postback: { payload: 'GET_STARTED' } } } } };
   assertEquals(parseSendPulseEvents([tap], NOW)[0].isButtonTap, true);
   const menuTap = {
      ...subscribe,
      title: 'incoming_message',
      info: { message: { channel_data: { message: { text: '📋 Menu / Help', postback: { title: '📋 Menu / Help', payload: 'eyJ9' } } } } }
   };
   assertEquals(parseSendPulseEvents([menuTap], NOW)[0].isButtonTap, true);
   // Menu taps are postbacks (left to the SendPulse menu flow); a quick reply's tap is the button's text.
   assertEquals(parseSendPulseEvents([menuTap], NOW)[0].isPostback, true);
   const quick = { ...subscribe, title: 'incoming_message', info: { message: { channel_data: { message: { text: '⭐ Tue 3 · 3:00 PM', quick_reply: { payload: 'x' } } } } } };
   const [q] = parseSendPulseEvents([quick], NOW);
   assertEquals([q.text, q.isButtonTap, q.isPostback], ['⭐ Tue 3 · 3:00 PM', true, false]);

   // A subscribe never carries text, even though last_message is set.
   assertEquals(parseSendPulseEvents([subscribe], NOW)[0].text, null);
});

Deno.test('a video they sent: Messenger’s shape (type video, payload.url) gives its URL; anything else gives none', () => {
   const vid = (attachments: unknown[]) => ({
      ...subscribe,
      title: 'incoming_message',
      contact: { ...subscribe.contact, last_message: null },
      info: { message: { channel_data: { message: { attachments } } } }
   });
   const a = parseSendPulseEvents([vid([{ type: 'video', payload: { url: 'https://video.xx.fbcdn.net/v/t42/a.mp4?x=1' } }])], NOW)[0];
   assertEquals([a.hasAttachment, a.videoUrls, a.imageUrls], [true, ['https://video.xx.fbcdn.net/v/t42/a.mp4?x=1'], []]);
   // No URL, or not https: an attachment we cannot use (the bot then asks them to type instead).
   const b = parseSendPulseEvents([vid([{ type: 'video' }, { type: 'video', payload: { url: 'http://x/a.mp4' } }])], NOW)[0];
   assertEquals([b.hasAttachment, b.videoUrls], [true, []]);
   const c = parseSendPulseEvents([vid([{ type: 'file', payload: { url: 'https://cdn.fbsbx.com/v/a.mov' } }])], NOW)[0];
   assertEquals([c.hasAttachment, c.videoUrls, c.imageUrls], [true, [], []]);
});

Deno.test('every photo of one message is kept, up to 30, in the order sent (17 bank screenshots came as 6, 2026-12-23)', () => {
   const message = (n: number) => ({
      ...subscribe,
      title: 'incoming_message',
      contact: { ...subscribe.contact, last_message: null },
      info: { message: { channel_data: { message: { attachments: Array.from({ length: n }, (_, i) => ({ type: 'image', payload: { url: `https://scontent.xx.fbcdn.net/v/${i}.jpg?x=1` } })) } } } }
   });
   const urls = parseSendPulseEvents([message(17)], NOW)[0].imageUrls;
   assertEquals([urls.length, urls[0], urls[16]], [17, 'https://scontent.xx.fbcdn.net/v/0.jpg?x=1', 'https://scontent.xx.fbcdn.net/v/16.jpg?x=1']);
   assertEquals(parseSendPulseEvents([message(40)], NOW)[0].imageUrls.length, MAX_MESSAGE_PHOTOS);
});

Deno.test('the bot, the intake and the database keep the same number of photos', async () => {
   const sql = await Deno.readTextFile(new URL('../../migrations/20261223213000_income_documents_30_files.sql', import.meta.url));
   assertEquals([MAX_FILES, Number(sql.match(/where i <= (\d+)/)?.[1])], [MAX_MESSAGE_PHOTOS, MAX_MESSAGE_PHOTOS]);
});
