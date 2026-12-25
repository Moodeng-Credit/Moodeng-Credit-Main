// The team moves a booked call to the other host less than 2 hours ahead (2026-12-25): Cal.com's
// minimum notice must not stop it, and the old booking is only cancelled once the new one exists.
import { assertEquals } from 'jsr:@std/assert@1';

Deno.env.set('CALCOM_API_KEY_GEORGE', 'test-george');
Deno.env.set('CALCOM_API_KEY_EMMA', 'test-emma');
const { moveCallToHost } = await import('./callBooking.ts');

type Sent = { url: string; version: string | null; key: string | null; body: Record<string, unknown> };

const run = async (bookingAnswer: { ok: boolean; body: unknown }) => {
   const row: Record<string, unknown> = {
      id: 'user-1',
      email: 'borrower@example.com',
      display_name: 'Test Borrower',
      username: 'testborrower',
      messenger_psid: null,
      video_call_booking_uid: 'old-uid',
      video_call_starts_at: new Date(Date.now() + 90 * 60000).toISOString(),
      video_call_host: 'george',
      video_call_timezone: 'Asia/Manila'
   };
   const svc = {
      from: () => ({
         select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { ...row }, error: null }) }) }),
         update: (patch: Record<string, unknown>) => ({
            eq: () => {
               Object.assign(row, patch);
               return Promise.resolve({ error: null });
            }
         })
      })
   };
   const sent: Sent[] = [];
   const realFetch = globalThis.fetch;
   globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      if (init?.method === 'POST') {
         sent.push({ url, version: headers.get('cal-api-version'), key: headers.get('Authorization'), body: JSON.parse(String(init.body ?? '{}')) });
      }
      const answer = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
      if (url.endsWith('/event-types')) return answer({ data: { eventTypeGroups: [{ eventTypes: [{ slug: '15min', id: 7 }] }] } });
      if (url.endsWith('/me')) return answer({ data: { email: 'host@example.com' } });
      if (url.endsWith('/bookings')) return answer(bookingAnswer.body, bookingAnswer.ok ? 201 : 400);
      return answer({});
   }) as typeof fetch;
   try {
      return { result: await moveCallToHost(svc, 'user-1', 'emma'), sent, row };
   } finally {
      globalThis.fetch = realFetch;
   }
};

Deno.test('a team move under 2 hours ahead skips the booking window and cancels the old call last', async () => {
   const { result, sent, row } = await run({ ok: true, body: { data: { uid: 'new-uid', location: 'https://us05web.zoom.us/j/123456789?pwd=x' } } });
   assertEquals(result.ok, true);
   const calls = sent.filter((s) => s.url.includes('/bookings'));
   assertEquals(calls.map((c) => c.url.replace(/^.*\/v2/, '')), ['/bookings', '/bookings/old-uid/cancel']);
   assertEquals(calls[0].version, '2026-02-25');
   assertEquals(calls[0].key, 'Bearer test-emma');
   assertEquals(calls[0].body.allowBookingOutOfBounds, true);
   assertEquals(row.video_call_host, 'emma');
   assertEquals(row.video_call_booking_uid, 'new-uid');
});

Deno.test('a refused move leaves the old call alone', async () => {
   const { result, sent, row } = await run({ ok: false, body: { message: 'booking_time_out_of_bounds_error' } });
   assertEquals(result.ok, false);
   assertEquals(sent.some((s) => s.url.includes('/cancel')), false);
   assertEquals(row.video_call_host, 'george');
   assertEquals(row.video_call_booking_uid, 'old-uid');
});
