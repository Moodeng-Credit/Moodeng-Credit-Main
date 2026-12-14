import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   buildMatchSuggestionCard,
   buildMessengerStuckAlert,
   buildMessengerVerifyCallback,
   buildStuckEmail,
   buildStuckTelegram,
   connectedTwin,
   isEmailable,
   markMessengerVerified,
   parseMessengerVerifyCallback,
   REALERT_AFTER_MS,
   shouldAlertStuck,
   type StuckBorrower
} from './messengerStuckAlert.ts';

const NOW = Date.parse('2026-09-29T07:34:00Z');
const USER_ID = 'b5e3f979-6f66-45c7-9af1-c56133e6c1b4';

const borrower = (overrides: Partial<StuckBorrower> = {}): StuckBorrower => ({
   id: USER_ID,
   username: 'aya-b5e3f9',
   display_name: 'Aya',
   email: 'aya@example.com',
   user_role: 'borrower',
   messenger_verified_at: null,
   messenger_stuck_alerted_at: null,
   ...overrides
});

Deno.test('alert: name, handle, email, minutes waiting, the code and whether we emailed them', () => {
   const text = buildMessengerStuckAlert(
      borrower(),
      { code: 'MDNG-3D66AD', user_id: USER_ID, created_at: '2026-09-29T07:22:25Z' },
      NOW,
      'sent'
   );
   assertEquals(
      text,
      '📵 Facebook not confirmed — Aya\n@aya-b5e3f9 · aya@example.com\nTapped "Verify via Messenger" 12 min ago (code MDNG-3D66AD), and our bot never heard from them.\n📧 We emailed them a link and the code (both work for 24 h).\nIf they stay stuck, find them in the Page inbox. Once you have them, tap ✅ Mark Facebook verified.'
   );
});

Deno.test('alert: shows a possible Facebook match and a failed email', () => {
   const text = buildMessengerStuckAlert(
      borrower(),
      { code: 'MDNG-3D66AD', user_id: USER_ID, created_at: '2026-09-29T07:22:25Z', suggested_contact_name: 'Aya Albarracin' },
      NOW,
      'failed'
   );
   assertEquals(text.includes('🤔 Possible match: "Aya Albarracin" messaged the Page without a code.'), true);
   assertEquals(text.includes("📧 Emailing them failed — they haven't heard from us."), true);
});

Deno.test('alert: falls back to the username, drops an empty contact line', () => {
   const text = buildMessengerStuckAlert(
      borrower({ display_name: '  ', username: null, email: null }),
      { code: 'MDNG-000000', user_id: USER_ID, created_at: '2026-09-29T07:24:00Z' },
      NOW
   );
   assertEquals(text.split('\n')[0], '📵 Facebook not confirmed — A borrower');
   assertEquals(text.split('\n')[1].startsWith('Tapped'), true);
});

Deno.test('shouldAlertStuck: unverified borrower never alerted → yes', () => {
   assertEquals(shouldAlertStuck(borrower(), NOW), true);
});

Deno.test('shouldAlertStuck: already verified, a lender, or a banned account → no', () => {
   assertEquals(shouldAlertStuck(borrower({ messenger_verified_at: '2026-09-29T07:30:00Z' }), NOW), false);
   assertEquals(shouldAlertStuck(borrower({ user_role: 'lender' }), NOW), false);
   assertEquals(shouldAlertStuck(borrower({ account_status: 'banned' }), NOW), false);
   assertEquals(shouldAlertStuck(borrower({ account_status: 'active' }), NOW), true);
   // NULL role still counts as a borrower (some real borrowers have one).
   assertEquals(shouldAlertStuck(borrower({ user_role: null }), NOW), true);
});

Deno.test('shouldAlertStuck: once per borrower per day', () => {
   const hourAgo = new Date(NOW - 60 * 60 * 1000).toISOString();
   const dayAgo = new Date(NOW - REALERT_AFTER_MS).toISOString();
   assertEquals(shouldAlertStuck(borrower({ messenger_stuck_alerted_at: hourAgo }), NOW), false);
   assertEquals(shouldAlertStuck(borrower({ messenger_stuck_alerted_at: dayAgo }), NOW), true);
});

Deno.test('callback round-trips and rejects anything else', () => {
   const data = buildMessengerVerifyCallback(USER_ID);
   assertEquals(new TextEncoder().encode(data).length <= 64, true);
   assertEquals(parseMessengerVerifyCallback(data), { userId: USER_ID });
   assertEquals(parseMessengerVerifyCallback(`la:a:${USER_ID}`), null);
   assertEquals(parseMessengerVerifyCallback('mv:not-a-uuid'), null);
   assertEquals(parseMessengerVerifyCallback(undefined), null);
});

Deno.test('isEmailable: real-looking addresses only', () => {
   assertEquals(isEmailable('aya@example.com'), true);
   assertEquals(isEmailable(' aya@example.com '), true);
   assertEquals(isEmailable(null), false);
   assertEquals(isEmailable('aya'), false);
   assertEquals(isEmailable('aya@localhost'), false);
   // Telegram/LINE/phone sign-ups get a made-up address nobody reads.
   assertEquals(isEmailable('telegram_240878789@moodeng.app'), false);
   assertEquals(isEmailable('line_U123@moodeng.app'), false);
});

Deno.test('alert: says when we reached them on Telegram instead of email, or could not', () => {
   const code = { code: 'MDNG-001C20', user_id: USER_ID, created_at: '2026-09-29T07:22:25Z' };
   const b = borrower({ email: 'telegram_240878789@moodeng.app' });
   assertEquals(
      buildMessengerStuckAlert(b, code, NOW, 'telegram_sent').includes(
         '💬 No real email, so our Telegram bot sent them the code and a link (code works for 24 h).'
      ),
      true
   );
   assertEquals(buildMessengerStuckAlert(b, code, NOW, 'telegram_failed').includes('our Telegram message to them failed'), true);
   assertEquals(buildMessengerStuckAlert(b, code, NOW).includes('No real email and no Telegram chat'), true);
});

Deno.test('telegram nudge: the code, the two steps and the 24 h window, in English or Bahasa', () => {
   const en = buildStuckTelegram('MDNG-001C20', 'en');
   for (const part of ['MDNG-001C20', 'Moodeng Credit', 'Get Started', '24 hours', 'Reply']) assertEquals(en.includes(part), true);
   const id = buildStuckTelegram('MDNG-001C20', 'id');
   for (const part of ['MDNG-001C20', 'Kirim kode ini', '24 jam']) assertEquals(id.includes(part), true);
});

Deno.test('email: greets by first name, carries the link, the code and the app link; escapes HTML', () => {
   const links = {
      messenger: 'https://m.me/1?ref=f__mdng_code=MDNG-3D66AD',
      apply: 'https://moodeng.app/request-board?applyLoan=1',
      page: 'https://www.facebook.com/1'
   };
   const email = buildStuckEmail({ display_name: 'Aya Albarracin' }, 'MDNG-3D66AD', links);
   assertEquals(email.subject, 'Finish connecting your Facebook to Moodeng');
   assertEquals(email.text.startsWith('Hi Aya,'), true);
   for (const part of [links.messenger, links.apply, 'MDNG-3D66AD', '24 hours']) assertEquals(email.text.includes(part), true);
   assertEquals(email.html.includes('MDNG-3D66AD'), true);

   const sneaky = buildStuckEmail({ display_name: '<script>x</script>' }, 'MDNG-3D66AD', links);
   assertEquals(sneaky.html.includes('<script>'), false);
   assertEquals(buildStuckEmail({ display_name: null }, 'MDNG-3D66AD', links).text.startsWith('Hi there,'), true);
});

Deno.test('suggestion card: Facebook name, borrower, code and the names we compared', () => {
   const text = buildMatchSuggestionCard(
      { username: 'aya-b5e3f9', display_name: 'Aya', email: null },
      ['aya albaracin', 'AYA M ALBARRACIN'],
      'Aya Albarracin',
      { code: 'MDNG-3D66AD', user_id: USER_ID, created_at: '2026-09-29T07:22:25Z' },
      Date.parse('2026-09-29T07:25:25Z')
   );
   assertEquals(
      text,
      '🤔 Is this them? "Aya Albarracin" just messaged the Page without a code.\nAya (@aya-b5e3f9) tapped "Verify via Messenger" 3 min ago (code MDNG-3D66AD).\nNames we have for them: aya albaracin · AYA M ALBARRACIN\nIf it is, tap ✅ — we also save that Facebook chat so reminders reach them.'
   );
});

// Minimal stand-in for the supabase-js query builder. users: an update (guarded by
// messenger_verified_at IS NULL) returns `updated`, a plain select returns `existing`.
// contact_verification_codes: the borrower's open code (with any suggested Facebook chat).
const fakeDb = (updated: unknown, existing: unknown, openCode: unknown = null, takenBy: unknown = null) => {
   const writes: unknown[] = [];
   return {
      writes,
      // messenger_taken_by: the other account already on this Facebook chat (one Messenger per account).
      rpc: () => Promise.resolve({ data: takenBy, error: null }),
      from: (table: string) => {
         let isUpdate = false;
         const builder = {
            update: (values: unknown) => {
               isUpdate = true;
               writes.push(values);
               return builder;
            },
            select: () => builder,
            eq: () => builder,
            is: () => builder,
            maybeSingle: () =>
               Promise.resolve({ data: table === 'contact_verification_codes' ? openCode : isUpdate ? updated : existing, error: null })
         };
         return builder;
      }
   };
};

Deno.test('markMessengerVerified: stamps an unverified borrower', async () => {
   const db = fakeDb({ username: 'aya-b5e3f9', display_name: 'Aya' }, null);
   const result = await markMessengerVerified(db, USER_ID, '@george');
   assertEquals(result.ok, true);
   assertEquals(result.summary, '✅ Facebook marked verified for Aya — by @george');
   assertEquals(result.stamp?.header, '✔️ MESSENGER VERIFIED — Aya can continue their application');
   assertEquals(db.writes.length, 1);
   assertEquals('messenger_psid' in (db.writes[0] as Record<string, unknown>), false);
});

Deno.test('markMessengerVerified: saves the suggested Facebook chat so reminders reach them', async () => {
   const db = fakeDb({ username: 'aya-b5e3f9', display_name: 'Aya' }, null, {
      suggested_contact_id: 'sp-contact-1',
      suggested_contact_name: 'Aya Albarracin'
   });
   const result = await markMessengerVerified(db, USER_ID, '@george');
   assertEquals(result.summary, '✅ Facebook marked verified for Aya (Facebook: Aya Albarracin) — by @george');
   assertEquals((db.writes[0] as Record<string, unknown>).messenger_psid, 'sp-contact-1');
});

Deno.test('markMessengerVerified: already verified is a friendly no-op', async () => {
   const db = fakeDb(null, { username: 'aya-b5e3f9', display_name: 'Aya' });
   const result = await markMessengerVerified(db, USER_ID, '@george');
   assertEquals(result.ok, true);
   assertEquals(result.summary, 'Facebook already verified for Aya. Nothing to do.');
   // The tapped card closes as "already decided", not as an error.
   assertEquals(result.stamp?.header, 'ℹ️ Already decided — Facebook already verified for Aya');
});

Deno.test('markMessengerVerified: unknown borrower', async () => {
   const result = await markMessengerVerified(fakeDb(null, null), USER_ID, '@george');
   assertEquals(result, { ok: false, summary: 'Borrower not found.' });
});

Deno.test('alert: a same-email guest account with Facebook connected = second account, not stuck', () => {
   const code = { code: 'MDNG-044A1B', user_id: USER_ID, created_at: '2026-09-29T07:22:25Z' };
   const twins = [
      { id: 'g-2', username: 'aya-old', messenger_verified_at: null, is_guest: true },
      { id: 'g-1', username: 'aya', messenger_verified_at: '2026-09-29T07:00:00Z', is_guest: true }
   ];
   const twin = connectedTwin(twins);
   assertEquals(twin?.id, 'g-1');
   const text = buildMessengerStuckAlert(borrower(), code, NOW, 'twin_skipped', twin);
   assertEquals(text.startsWith('👯 Second account — Aya'), true);
   assertEquals(
      text.includes('Same person as @aya: that guest account (Facebook-browser sign-up) has the same email and Facebook IS connected.'),
      true
   );
   assertEquals(text.includes("We didn't email them"), true);
   assertEquals(text.includes('Mark Facebook verified'), false);

   const unconnected = buildMessengerStuckAlert(borrower(), code, NOW, 'sent', twins[0]);
   assertEquals(unconnected.startsWith('📵 Facebook not confirmed — Aya'), true);
   assertEquals(unconnected.includes("👯 Same email as @aya-old's guest account"), true);
   assertEquals(connectedTwin([]), null);
});

Deno.test('markMessengerVerified: refuses a Facebook chat already on another account', async () => {
   const db = fakeDb(
      { username: 'aya-b5e3f9', display_name: 'Aya' },
      null,
      { suggested_contact_id: 'sp-contact-1', suggested_contact_name: 'Aya' },
      {
         user_id: 'other',
         username: 'firstacct',
         display_name: null,
         status: 'approved'
      }
   );
   const result = await markMessengerVerified(db, USER_ID, '@george');
   assertEquals(result.ok, false);
   assertEquals(result.summary, 'Not verified: that Facebook chat is already on @firstacct (approved). One Messenger per account.');
   assertEquals(db.writes.length, 0);
});
