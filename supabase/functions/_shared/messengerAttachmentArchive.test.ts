import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { archiveEventAttachments, extOf, folderOf, itemsFromLoggedPayload, MAX_VIDEO_BYTES, sniffMime, sortUnchecked, sourceKey } from './messengerAttachmentArchive.ts';

Deno.test('sourceKey drops the signed query so a re-delivered link matches', () => {
   assertEquals(sourceKey('https://scontent.xx.fbcdn.net/v/t1/a.jpg?oh=1&oe=2'), 'scontent.xx.fbcdn.net/v/t1/a.jpg');
   assertEquals(sourceKey('https://scontent.xx.fbcdn.net/v/t1/a.jpg?oh=9'), sourceKey('https://scontent.xx.fbcdn.net/v/t1/a.jpg?oh=1&oe=2'));
});

Deno.test('sniffMime trusts a real header, else the first bytes', () => {
   const bytes = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
   assertEquals(sniffMime(bytes('%PDF-1.7'), 'application/octet-stream'), 'application/pdf');
   assertEquals(sniffMime(new Uint8Array([0xff, 0xd8, 0xff]), ''), 'image/jpeg');
   assertEquals(sniffMime(bytes('\x89PNG\r\n'), 'binary/octet-stream'), 'image/png');
   assertEquals(sniffMime(bytes('GIF89a'), ''), 'image/gif');
   assertEquals(sniffMime(bytes('hello'), 'image/webp; charset=x'), 'image/webp');
   assertEquals(sniffMime(bytes('hello'), ''), 'application/octet-stream');
   assertEquals(sniffMime(bytes('\0\0\0\x18ftypmp42'), 'application/octet-stream'), 'video/mp4');
   assertEquals(sniffMime(bytes('\0\0\0\x14ftypqt  '), ''), 'video/quicktime');
});

Deno.test('extOf and folderOf', () => {
   assertEquals([extOf('image/jpeg'), extOf('application/pdf'), extOf('video/mp4'), extOf('video/quicktime'), extOf('x/y')], ['jpg', 'pdf', 'mp4', 'mov', 'bin']);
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

// ── Photos saved while Google was down are sorted later ──────────────────────────────────────────────────────
type Saved = { id: string; path: string; mime: string; category: string | null };
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

/** A pretend database: photos waiting for a label, and what each look at a photo answers, in order. */
const world = async (waiting: Saved[], answers: Array<{ status: number; category?: string }>, run: (svc: unknown) => Promise<unknown>) => {
   const added: Array<{ category: string | null }> = [];
   let looks = 0;
   const table = (name: string) => {
      const q: Record<string, unknown> = {};
      let patch: { category: string } | null = null;
      let id: string | null = null;
      let limit = 100;
      for (const k of ['select', 'not', 'gte', 'order', 'in']) q[k] = () => q;
      q.limit = (n: number) => ((limit = n), q);
      q.update = (p: { category: string }) => ((patch = p), q);
      q.eq = (k: string, v: string) => ((id = k === 'id' ? v : id), q);
      q.maybeSingle = () => Promise.resolve({ data: null });
      q.upsert = (row: { category: string | null }) => (added.push(row), Promise.resolve({ error: null }));
      q.then = (done: (v: unknown) => void) => {
         if (name === 'messenger_attachments' && patch) {
            const row = waiting.find((w) => w.id === id);
            if (row) row.category = patch.category;
            return done({ error: null });
         }
         // The look-up of what is already saved has no limit; the waiting list does.
         done({ data: limit === 100 ? [] : waiting.filter((w) => w.category === 'unchecked').slice(0, limit), error: null });
      };
      return q;
   };
   const svc = {
      from: table,
      rpc: () => Promise.resolve({ data: 'key' }),
      storage: { from: () => ({ download: () => Promise.resolve({ data: new Blob([JPEG]) }), upload: () => Promise.resolve({ error: null }) }) }
   };
   const real = globalThis.fetch;
   globalThis.fetch = ((url: string) => {
      if (!String(url).includes('generativelanguage')) return Promise.resolve(new Response(JPEG, { headers: { 'content-type': 'image/jpeg' } }));
      const a = answers[looks++] ?? { status: 402 };
      const text = JSON.stringify({ category: a.category });
      return Promise.resolve(new Response(a.status === 200 ? JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }) : 'no', { status: a.status }));
   }) as typeof fetch;
   try {
      return { out: await run(svc), added, looks: () => looks };
   } finally {
      globalThis.fetch = real;
   }
};
const waits = (n: number): Saved[] => Array.from({ length: n }, (_, i) => ({ id: `w${i}`, path: `u/${i}.jpg`, mime: 'image/jpeg', category: 'unchecked' }));
const photo = { contactId: 'c1', at: Date.parse('2026-12-19T01:00:00Z'), imageUrls: ['https://scontent.xx.fbcdn.net/v/new.jpg?x=1'], fileUrls: [], videoUrls: [] };

Deno.test('waiting photos get their label, also one we would not have stored', async () => {
   const w = waits(2);
   const r = await world(w, [{ status: 200, category: 'wallet_screen' }, { status: 200, category: 'meme_or_sticker' }], (svc) => sortUnchecked(svc));
   assertEquals([r.out, w.map((x) => x.category)], [2, ['wallet_screen', 'meme_or_sticker']]);
});

Deno.test('it stops when Google is down again (two in a row), and a picture it cannot name is not tried twice', async () => {
   const w = waits(5);
   const r = await world(w, [{ status: 200, category: 'nonsense' }, { status: 400 }, { status: 402 }, { status: 402 }], (svc) => sortUnchecked(svc));
   assertEquals([r.out, r.looks(), w.map((x) => x.category)], [2, 4, ['unsorted', 'unsorted', 'unchecked', 'unchecked', 'unchecked']]);
});

Deno.test('one photo nobody can look at does not hold up the others', async () => {
   const w = waits(3);
   const r = await world(w, [{ status: 503 }, { status: 200, category: 'bill' }, { status: 200, category: 'id' }], (svc) => sortUnchecked(svc));
   assertEquals([r.out, w.map((x) => x.category)], [2, ['unchecked', 'bill', 'id']]);
});

Deno.test('a new photo that gets sorted pulls up to five waiting ones along', async () => {
   const w = waits(7);
   const r = await world(w, Array(9).fill({ status: 200, category: 'payslip' }), (svc) => archiveEventAttachments(svc, photo, 'u1'));
   assertEquals([r.added[0].category, w.filter((x) => x.category === 'payslip').length], ['payslip', 5]);
});

Deno.test('a new photo Google could not look at is kept as unchecked, and nothing else is tried', async () => {
   const w = waits(3);
   const r = await world(w, [{ status: 402 }], (svc) => archiveEventAttachments(svc, photo, 'u1'));
   assertEquals([r.added[0].category, r.looks(), w.every((x) => x.category === 'unchecked')], ['unchecked', 1, true]);
});

Deno.test('a message with 17 photos: all are saved, in the order sent, and the same link twice is saved once', async () => {
   const urls = Array.from({ length: 17 }, (_, i) => `https://scontent.xx.fbcdn.net/v/${i}.jpg?x=1`);
   const r = await world([], Array(17).fill({ status: 200, category: 'money_history' }), (svc) => archiveEventAttachments(svc, { ...photo, imageUrls: [...urls, urls[0]] }, 'u1'));
   assertEquals(r.added.map((a) => (a as unknown as { source_key: string }).source_key), urls.map(sourceKey));
});

// ── Videos ───────────────────────────────────────────────────────────────────────────────────────────────────
type VideoRow = { kind: string; path: string | null; mime: string | null; size: number | null; skipped: string | null; category: string | null };
const video = async (answer: () => Response, uploadError: string | null = null) => {
   const rows: VideoRow[] = [];
   const uploads: string[] = [];
   let looks = 0;
   const q: Record<string, unknown> = {};
   for (const k of ['select', 'eq', 'in']) q[k] = () => q;
   q.maybeSingle = () => Promise.resolve({ data: null });
   q.upsert = (row: VideoRow) => (rows.push(row), Promise.resolve({ error: null }));
   q.then = (done: (v: unknown) => void) => done({ data: [], error: null });
   const svc = {
      from: () => q,
      rpc: () => Promise.resolve({ data: 'key' }),
      storage: { from: () => ({ upload: (path: string) => (uploads.push(path), Promise.resolve({ error: uploadError ? { message: uploadError } : null })) }) }
   };
   const real = globalThis.fetch;
   globalThis.fetch = ((url: string) => {
      if (String(url).startsWith('https://video.')) return Promise.resolve(answer());
      looks++;
      return Promise.resolve(new Response('no', { status: 500 }));
   }) as typeof fetch;
   try {
      await archiveEventAttachments(svc, { ...photo, imageUrls: [], videoUrls: ['https://video.xx.fbcdn.net/v/a.mp4?x=1'] }, 'u1');
   } finally {
      globalThis.fetch = real;
   }
   return { row: rows[0], uploads, looks };
};
const mp4 = (length = 12) => () => new Response(new Uint8Array(12), { headers: { 'content-type': 'video/mp4', 'content-length': String(length) } });

Deno.test('a video is saved in their folder, and no AI looks at it', async () => {
   const r = await video(mp4());
   assertEquals([r.row.kind, r.row.mime, r.row.size, r.row.skipped, r.row.category, r.looks], ['video', 'video/mp4', 12, null, null, 0]);
   assertEquals([r.row.path === r.uploads[0], /^u1\/2026-12-19-[0-9a-f-]{36}\.mp4$/.test(r.row.path ?? '')], [true, true]);
});

Deno.test('a video over the limit, or one that is gone, keeps its row and says why', async () => {
   const big = await video(mp4(MAX_VIDEO_BYTES + 1));
   assertEquals([big.row.path, big.row.skipped, big.uploads.length], [null, 'too_big', 0]);
   const gone = await video(() => new Response('no', { status: 403 }));
   assertEquals([gone.row.path, gone.row.skipped], [null, 'http_403']);
   const refused = await video(mp4(), 'too large');
   assertEquals([refused.row.path, refused.row.skipped], [null, 'upload_failed: too large']);
});
