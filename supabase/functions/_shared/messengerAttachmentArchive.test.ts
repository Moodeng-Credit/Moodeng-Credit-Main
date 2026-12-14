import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { extOf, folderOf, itemsFromLoggedPayload, sniffMime, sourceKey } from './messengerAttachmentArchive.ts';

Deno.test('sourceKey drops the signed query so a re-delivered link matches', () => {
   assertEquals(sourceKey('https://scontent.xx.fbcdn.net/v/t1/a.jpg?oh=1&oe=2'), 'scontent.xx.fbcdn.net/v/t1/a.jpg');
   assertEquals(
      sourceKey('https://scontent.xx.fbcdn.net/v/t1/a.jpg?oh=9'),
      sourceKey('https://scontent.xx.fbcdn.net/v/t1/a.jpg?oh=1&oe=2')
   );
});

Deno.test('sniffMime trusts a real header, else the first bytes', () => {
   const bytes = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
   assertEquals(sniffMime(bytes('%PDF-1.7'), 'application/octet-stream'), 'application/pdf');
   assertEquals(sniffMime(new Uint8Array([0xff, 0xd8, 0xff]), ''), 'image/jpeg');
   assertEquals(sniffMime(bytes('\x89PNG\r\n'), 'binary/octet-stream'), 'image/png');
   assertEquals(sniffMime(bytes('GIF89a'), ''), 'image/gif');
   assertEquals(sniffMime(bytes('hello'), 'image/webp; charset=x'), 'image/webp');
   assertEquals(sniffMime(bytes('hello'), ''), 'application/octet-stream');
});

Deno.test('extOf and folderOf', () => {
   assertEquals([extOf('image/jpeg'), extOf('application/pdf'), extOf('video/mp4')], ['jpg', 'pdf', 'bin']);
   assertEquals(folderOf('u-1', '123'), 'u-1');
   assertEquals(folderOf(null, '12/3'), 'contact-123');
});

const logged = (attachments: unknown[]) => ({ info: { message: { channel_data: { message: { attachments } } } }, last_message: null });

Deno.test('itemsFromLoggedPayload reads photos, files and videos, never the 👍 sticker', () => {
   const items = itemsFromLoggedPayload(
      logged([
         { type: 'image', payload: { url: 'https://scontent.xx.fbcdn.net/v/a.jpg?x=1', sticker_id: null } },
         { type: 'image', payload: { url: 'https://scontent.xx.fbcdn.net/v/like.png?x=1', sticker_id: '369239263222822' } },
         { type: 'file', payload: { url: 'https://cdn.fbsbx.com/v/statement.pdf?x=1' } },
         { type: 'video', payload: { url: 'https://video.xx.fbcdn.net/v/a.mp4?x=1' } }
      ]),
      'c1',
      '2026-12-02T05:00:00Z'
   );
   assertEquals(
      items.map((i) => i.kind),
      ['image', 'file', 'video']
   );
   assertEquals(itemsFromLoggedPayload(null, 'c1', '2026-12-02T05:00:00Z'), []);
   assertEquals(itemsFromLoggedPayload({ truncated: '...' }, 'c1', '2026-12-02T05:00:00Z'), []);
});
