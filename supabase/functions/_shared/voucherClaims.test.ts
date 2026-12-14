import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   buildMessengerNudgeCallback,
   buildNudgeDraft,
   buildRewardNudgeMessage,
   buildRewardSentMessage,
   buildVoucherCallback,
   buildVoucherCodeEmail,
   buildVoucherDigest,
   buildVoucherDigestKeyboard,
   buildVoucherReceiptMessage,
   messengerChatButton,
   messengerOutcomeLine,
   parseMessengerNudgeCallback,
   parseVoucherCallback,
   voucherDecidedBy,
   voucherStampHeader
} from './voucherClaims.ts';

const CLAIM_ID = '0274e575-7921-4a25-b4f3-722fba3c2da6';

Deno.test('voucher card buttons round-trip', () => {
   assertEquals(parseVoucherCallback(buildVoucherCallback('sent', CLAIM_ID)), { decision: 'sent', claimId: CLAIM_ID });
   assertEquals(parseVoucherCallback(buildVoucherCallback('rejected', CLAIM_ID)), { decision: 'rejected', claimId: CLAIM_ID });
   assertEquals(parseVoucherCallback('vo:x:' + CLAIM_ID), null);
});

Deno.test('voucher email: one ₱50 link is one button, with the brands and the reason', () => {
   const email = buildVoucherCodeEmail({
      fullName: '  Maria  Santos ',
      amountPhp: 50,
      reward: 'tier_rising',
      links: ['https://rewards.xoxoday.com/a']
   });
   assertEquals(email.subject, 'Your ₱50 food voucher from Moodeng Credit');
   assertStringIncludes(email.text, 'Hi Maria,');
   assertStringIncludes(email.text, 'for growing your Moodeng to Rising');
   assertStringIncludes(email.text, 'Your voucher: https://rewards.xoxoday.com/a');
   assertStringIncludes(email.text, 'Jollibee');
   assertStringIncludes(email.html, 'Open my food voucher');
});

Deno.test('voucher email: ₱100 sends two ₱50 links', () => {
   const email = buildVoucherCodeEmail({
      fullName: 'Ana',
      amountPhp: 100,
      reward: 'referral_inviter',
      links: ['https://x/1', 'https://x/2']
   });
   assertStringIncludes(email.text, '₱50 voucher 1: https://x/1');
   assertStringIncludes(email.text, '₱50 voucher 2: https://x/2');
   assertStringIncludes(email.html, 'Open ₱50 voucher 2');
});

Deno.test('voucher email escapes HTML in the name and link', () => {
   const email = buildVoucherCodeEmail({ fullName: '<b>x</b>', amountPhp: 50, reward: 'unknown', links: ['https://x/?a=1&b="2"'] });
   assert(!email.html.includes('<b>x</b>'));
   assertStringIncludes(email.html, 'a=1&amp;b=&quot;2&quot;');
});

Deno.test('who decided, read from the admin note', () => {
   assertEquals(voucherDecidedBy('rejected by @george via Telegram'), '@george');
   assertEquals(voucherDecidedBy('Xoxo link sent by auto · rejected by @ann via Telegram'), '@ann');
   assertEquals(voucherDecidedBy('Xoxo link sent by auto'), null);
});

Deno.test('stamp headers say food voucher', () => {
   assertStringIncludes(voucherStampHeader('sent', { full_name: 'Irish Cruz', amount_php: 100 }), '₱100 (~$1.56) food voucher');
});

Deno.test('receipt message: got it vs didn’t arrive, naming the pick', async () => {
   const { buildVoucherReceiptMessage } = await import('./voucherClaims.ts');
   const base = {
      id: CLAIM_ID,
      reward: 'tier_rising',
      amount_php: '50',
      full_name: 'Maria Santos',
      mobile: '0917',
      email: 'm@x.ph',
      status: 'sent',
      created_at: ''
   };
   assertStringIncludes(
      buildVoucherReceiptMessage({ ...base, brand: 'food', received_at: '2026-10-27' }),
      '✅ Maria Santos got their ₱50 (~$0.78) 🍗 Food link'
   );
   const issue = buildVoucherReceiptMessage({ ...base, brand: 'grabmart', received_at: null });
   assertStringIncludes(issue, "didn't arrive");
   assertStringIncludes(issue, '🛒 GrabMart');
});

Deno.test('daily digest: sections, Facebook, days, stock and the all-clear', () => {
   const person = { name: 'Ana Cruz', username: 'ana.c', facebook: 'Ana C', messenger: true, amountPhp: 100, vouchers: 2, days: null };
   const text = buildVoucherDigest(
      {
         unclaimed: [person],
         pending: [],
         not_arrived: [],
         no_answer: [{ ...person, name: 'Jun', username: null, facebook: null, amountPhp: '50.00', vouchers: 1, days: 3 }]
      },
      4
   );
   // Only people who claimed are listed; the unclaimed are left out entirely.
   assertEquals(text.includes('Not claimed'), false);
   assertEquals(text.includes('• Ana Cruz'), false);
   assertStringIncludes(text, '❌ CLAIMED, but has NOT GOTTEN the voucher: nobody ✅');
   assertStringIncludes(text, '📬 GOT the voucher (link sent) — but has NOT opened / used it yet (no "I got it") — 1 person, ₱50 (~$0.78)');
   assertStringIncludes(text, '• Jun · ₱50 (~$0.78) · Messenger ✓ · sent 3d ago');
   assertStringIncludes(text, '₱50 Xoxo links left: 4 = ₱200 (~$3.13) — restock soon');
   assertStringIncludes(
      buildVoucherDigest({ unclaimed: [], pending: [], not_arrived: [], no_answer: [] }, 20),
      'everyone who claimed has their voucher'
   );
   const onlyUnclaimed = buildVoucherDigest({ unclaimed: [person], pending: [], not_arrived: [], no_answer: [] }, 20);
   assertStringIncludes(onlyUnclaimed, 'everyone who claimed has their voucher');
   assertEquals(onlyUnclaimed.includes('Ana'), false);
   const owed = buildVoucherDigest({ unclaimed: [], pending: [{ ...person, days: 2 }], not_arrived: [], no_answer: [] }, 20);
   assertStringIncludes(owed, '❌ CLAIMED, but has NOT GOTTEN the voucher — 1 person, ₱100');
   assertStringIncludes(owed, 'claimed 2d ago · NOT SENT YET');
   const lost = buildVoucherDigest({ unclaimed: [], pending: [], not_arrived: [{ ...person, days: 1 }], no_answer: [] }, 20);
   assertStringIncludes(lost, "sent 1d ago · SAID IT DIDN'T ARRIVE — resend");
});

Deno.test('reward on Messenger: ₱100 is two link buttons, in the bot language', () => {
   const en = buildRewardSentMessage({
      firstName: 'Ana',
      locale: 'en',
      amountPhp: 100,
      reward: 'referral_inviter',
      links: ['https://plum.gift/a', 'https://plum.gift/b']
   });
   assertStringIncludes(en.text, 'Hi Ana! Your ₱100 food reward is here for inviting a friend');
   assertEquals(en.card.button, { title: 'Open ₱50 voucher 1', url: 'https://plum.gift/a' });
   assertEquals(en.card.moreButtons, [{ title: 'Open ₱50 voucher 2', url: 'https://plum.gift/b' }]);
   const fil = buildRewardSentMessage({
      firstName: null,
      locale: 'fil',
      amountPhp: 50,
      reward: 'tier_rising',
      links: ['https://plum.gift/a']
   });
   assertStringIncludes(fil.text, 'Nandito na ang ₱50 food reward mo dahil umabot na sa Rising');
   assertStringIncludes(fil.text, 'Mang Inasal o Red Ribbon');
   assertEquals(fil.card.button.title, 'Buksan ang voucher');
   for (const msg of [en, fil]) for (const b of [msg.card.button, ...(msg.card.moreButtons ?? [])]) assert(b.title.length <= 20, b.title);
});

Deno.test('reward on Messenger: Bitrefill send points to the email; nudges link to the app', () => {
   const bitrefill = buildRewardSentMessage({
      firstName: 'Ana',
      locale: 'en',
      amountPhp: 100,
      reward: 'tier_prime',
      links: [],
      product: 'GrabMart'
   });
   assertStringIncludes(bitrefill.text, 'Bitrefill emailed it to you');
   assertStringIncludes(bitrefill.card.button.url, '/dashboard');
   const nudge = buildRewardNudgeMessage({ kind: 'unclaimed', firstName: 'Ana', locale: 'fil', amountPhp: 150 });
   assertStringIncludes(nudge.text, 'May ₱150 food reward ka');
   assertEquals(nudge.card.button.title, 'I-claim ang reward');
   assertStringIncludes(
      buildRewardNudgeMessage({ kind: 'no_answer', firstName: null, locale: 'en', amountPhp: 50 }).text,
      'Did your ₱50 food voucher arrive?'
   );
});

Deno.test('admin side: 💬 button opens their SendPulse chat; outcome line says what happened', () => {
   const facebook = {
      contactId: 'c0ffee00-0000-4000-8000-000000000001',
      facebookName: 'Ana Cruz',
      firstName: 'Ana',
      locale: 'en' as const
   };
   assertEquals(messengerChatButton(facebook), {
      text: '💬 Message Ana on Messenger',
      url: 'https://login.sendpulse.com/chatbots/chats?contact_id=c0ffee00-0000-4000-8000-000000000001&channel=messenger'
   });
   assertEquals(messengerChatButton({ ...facebook, contactId: null }), null);
   assertStringIncludes(messengerOutcomeLine('sent'), 'told them ✓');
   assertStringIncludes(messengerOutcomeLine('send_failed'), 'outside the 24h window');
   assertStringIncludes(messengerOutcomeLine('no_contact'), 'not linked');
});

Deno.test('WhatsApp fallback: template says what was sent and where; card line says who reached them', async () => {
   const { buildRewardWhatsAppTemplate } = await import('./voucherClaims.ts');
   const t = buildRewardWhatsAppTemplate('Irish', { what: '₱50 food voucher', sentTo: 'your email' });
   assertEquals(t.name, 'moodeng_reward_sent');
   assertEquals(
      t.components?.[0].parameters.map((p) => p.text),
      ['Irish', '₱50 food voucher', 'your email']
   );
   assertEquals(buildRewardWhatsAppTemplate('  ', { what: 'x', sentTo: 'y' }).components?.[0].parameters[0].text, 'there');
   assertStringIncludes(messengerOutcomeLine('send_failed', 'sent'), 'WhatsApp: told them where it went ✓');
   assertStringIncludes(messengerOutcomeLine('no_contact', 'sent'), 'WhatsApp: told them');
   assertStringIncludes(messengerOutcomeLine('send_failed', 'send_failed'), 'WhatsApp failed too');
   assertStringIncludes(messengerOutcomeLine('send_failed', null), 'tap 💬');
   assertEquals(messengerOutcomeLine('sent', null), '💬 Messenger: told them ✓');
});

Deno.test('digest: bot nudge marks and one 💬 button per Messenger person', () => {
   const base = { username: null, facebook: 'Ana Cruz', messenger: true, amountPhp: 50, vouchers: 1, days: 2 };
   const digest = {
      unclaimed: [{ ...base, name: 'Ana', userId: 'u1', messengerContactId: 'c1', nudge: 'sent' as const }],
      pending: [],
      not_arrived: [],
      no_answer: [
         { ...base, name: 'Ana', userId: 'u1', messengerContactId: 'c1', nudge: 'sent' as const },
         { ...base, name: 'Ben', facebook: null, userId: 'u2', messengerContactId: null, nudge: null }
      ]
   };
   const text = buildVoucherDigest(digest, 6);
   assertStringIncludes(text, '🤖 bot nudged');
   assertStringIncludes(text, '📤 sends them the ready message on Messenger');
   const keyboard = buildVoucherDigestKeyboard(digest);
   assertEquals(keyboard.length, 3);
   assertEquals(
      keyboard[0].map((b) => b.text),
      ['📥 Open the Moodeng Page inbox']
   );
   assertEquals(
      keyboard[1].map((b) => b.text),
      ['💬 Ana Cruz', '📤 Send on Messenger']
   );
   assertEquals((keyboard[1][1] as { callback_data: string }).callback_data, 'vm:u1');
   assertEquals(
      keyboard[2].map((b) => b.text),
      ['📋 Copy message · Ben']
   );
   const copy = keyboard[2][0] as { copy_text: { text: string } };
   assertStringIncludes(copy.copy_text.text, 'We sent your ₱50 food voucher');
   assert(!keyboard.flat().some((b) => b.text.includes('👤')));
   assertEquals(buildVoucherDigestKeyboard({ unclaimed: [], pending: [], not_arrived: [], no_answer: [] }), []);
   // Unclaimed people get no buttons.
   assertEquals(buildVoucherDigestKeyboard({ ...digest, no_answer: [] }), []);

   const reach = buildVoucherDigest(digest, 6);
   assertStringIncludes(reach, '👋 HOW TO REACH THEM');
   assertStringIncludes(reach, '📘 On Facebook Messenger (2)');
   assertStringIncludes(reach, '• Type "Ana Cruz" — that\'s Ana · ₱50 sent, not confirmed');
   assertStringIncludes(reach, '• Ben — on Messenger, name not saved: tap their 💬 below · ₱50 sent, not confirmed');
   const owed = buildVoucherDigest(
      {
         ...digest,
         pending: [{ ...base, name: 'Ana', userId: 'u1', amountPhp: 100 }],
         not_arrived: [{ ...base, name: 'Ana', userId: 'u1', amountPhp: '50.00' }]
      },
      6
   );
   assertStringIncludes(owed, '• Type "Ana Cruz" — that\'s Ana · ₱150 claimed, NOT received yet + ₱50 sent, not confirmed');
   const offline = buildVoucherDigest(
      {
         unclaimed: [],
         pending: [],
         not_arrived: [],
         no_answer: [{ ...base, name: 'Cy', facebook: null, messenger: false, email: 'cy@example.com' }]
      },
      6
   );
   assertStringIncludes(offline, '📵 Not on Facebook (1): email or text them\n• Cy — ✉️ cy@example.com · ₱50 sent, not confirmed');
});

Deno.test('digest: says what each person is owed and how to reach them', () => {
   const person = {
      name: 'Ana Cruz',
      username: 'ana.c',
      facebook: null,
      messenger: false,
      amountPhp: 100,
      vouchers: 2,
      days: null,
      rewards: [
         { reward: 'first_on_time_repayment', amountPhp: 50 },
         { reward: 'tier_rising', amountPhp: '50.00' }
      ],
      phone: '09171234567',
      email: 'ana@example.com'
   };
   const text = buildVoucherDigest({ unclaimed: [], pending: [], not_arrived: [], no_answer: [person] }, 6);
   assertStringIncludes(text, '↳ First on-time ₱50 (~$0.78) + Rising ₱50 (~$0.78)');
   assertStringIncludes(text, '↳ 📞 09171234567 · ✉️ ana@example.com');
   assertStringIncludes(text, '📋 copies the message');
   const noContact = buildVoucherDigest(
      { unclaimed: [], pending: [], not_arrived: [], no_answer: [{ ...person, phone: null, email: null, rewards: [] }] },
      6
   );
   assertEquals(noContact.includes('↳'), false);
});

Deno.test('reward message: a Giftaway food eGift is one button and says where it works', () => {
   const msg = buildRewardSentMessage({
      firstName: 'Ana',
      locale: 'en',
      amountPhp: 100,
      reward: 'tier_rising',
      links: ['https://gft.ph/x'],
      product: 'Jollibee Group',
      provider: 'giftaway'
   });
   assertStringIncludes(msg.text, 'Your ₱100 food reward is here');
   assertStringIncludes(msg.text, 'Burger King');
   assertStringIncludes(msg.text, 'Giftaway also texted and emailed it');
   assertEquals(msg.card.button.url, 'https://gft.ph/x');
   assertEquals(msg.card.moreButtons, undefined);

   const grab = buildRewardSentMessage({
      firstName: null,
      locale: 'fil',
      amountPhp: 50,
      reward: 'tier_rising',
      links: ['https://gft.ph/g'],
      product: 'Grab',
      provider: 'giftaway'
   });
   assertStringIncludes(grab.text, 'Grab app');
   assertStringIncludes(grab.text, 'Na-text at na-email');
});

Deno.test('receipt message says whether Giftaway resent it', () => {
   const claim = {
      id: CLAIM_ID,
      reward: 'tier_rising',
      amount_php: 50,
      brand: 'food',
      full_name: 'Ana Cruz',
      mobile: '09171234567',
      email: 'a@b.co',
      status: 'sent',
      created_at: '',
      received_at: null
   };
   assertStringIncludes(buildVoucherReceiptMessage(claim, true), 'Giftaway resent the eGift');
   assertStringIncludes(buildVoucherReceiptMessage(claim, false), "Giftaway resend didn't go through");
   assertStringIncludes(buildVoucherReceiptMessage(claim), 'resend from Admin');
});

Deno.test('digest shows Giftaway credits', () => {
   const empty = { unclaimed: [], pending: [], not_arrived: [], no_answer: [] };
   assertStringIncludes(buildVoucherDigest(empty, 6, 320), 'Giftaway credits: ₱320 (~$5.00) — top up soon');
   assertStringIncludes(buildVoucherDigest(empty, null, 1200), '\n\nGiftaway credits: ₱1200 (~$18.75)');
   assert(!buildVoucherDigest(empty, 6).includes('Giftaway'));
});

Deno.test('nudge drafts fit Telegram and match the situation', () => {
   const person = {
      name: 'Ana Cruz',
      username: null,
      facebook: 'Ana C',
      messenger: true,
      amountPhp: '100.00',
      vouchers: 2,
      days: 1,
      email: 'ana@example.com'
   };
   assertStringIncludes(buildNudgeDraft('unclaimed', person), 'Hi Ana! 🎁 You have ₱100 in food rewards');
   assertStringIncludes(buildNudgeDraft('no_answer', person), 'sent your ₱100 food voucher to ana@example.com');
   assertStringIncludes(buildNudgeDraft('not_arrived', person), "didn't arrive");
   assertStringIncludes(buildNudgeDraft('pending', { ...person, facebook: null }), 'Hi Ana!');
   const long = buildNudgeDraft('no_answer', { ...person, email: `${'x'.repeat(240)}@example.com` });
   assert(long.length <= 256);
});

Deno.test('WhatsApp links: PH and Indonesian numbers, message already typed', async () => {
   const { whatsappUrl } = await import('./voucherClaims.ts');
   assertEquals(whatsappUrl('09173197764', 'Hi!'), 'https://wa.me/639173197764?text=Hi!');
   assertEquals(whatsappUrl('+63 991 362 3059', 'Hi'), 'https://wa.me/639913623059?text=Hi');
   assertEquals(whatsappUrl('081910649183', 'Hi'), 'https://wa.me/6281910649183?text=Hi');
   assertEquals(whatsappUrl('+62 895636700137', 'a b'), 'https://wa.me/62895636700137?text=a%20b');
   assertEquals(whatsappUrl(null, 'Hi'), null);
   assertEquals(whatsappUrl('12', 'Hi'), null);
});

Deno.test('digest keyboard: WhatsApp button for people with a phone', () => {
   const person = {
      name: 'Nina Cruz',
      username: null,
      facebook: null,
      messenger: false,
      amountPhp: 100,
      vouchers: 2,
      days: 1,
      userId: 'u9',
      phone: '09171234567'
   };
   const keyboard = buildVoucherDigestKeyboard({ unclaimed: [], pending: [], not_arrived: [], no_answer: [person] });
   assertEquals(
      keyboard[1].map((b) => b.text),
      ['🟢 WhatsApp · Nina Cruz', '📋']
   );
   const both = buildVoucherDigestKeyboard({
      unclaimed: [],
      pending: [],
      not_arrived: [],
      no_answer: [{ ...person, messengerContactId: 'c9', facebook: 'Nina C' }]
   });
   assertEquals(
      both[1].map((b) => b.text),
      ['💬 Nina C', '📤 Send', '🟢 WhatsApp']
   );
   assertStringIncludes((keyboard[1][0] as { url: string }).url, 'https://wa.me/639171234567?text=Hi%20Nina!');
});

Deno.test('📤 Send on Messenger button round-trips', () => {
   const id = '5f266893-85db-4970-9832-cb6f192f7d7e';
   assertEquals(parseMessengerNudgeCallback(buildMessengerNudgeCallback(id)), { userId: id });
   assert(buildMessengerNudgeCallback(id).length <= 64);
   assertEquals(parseMessengerNudgeCallback('vo:s:' + id), null);
});

Deno.test('team amounts show dollars next to pesos; borrower drafts stay in pesos', async () => {
   const { pesoUsd } = await import('./voucherClaims.ts');
   assertEquals(pesoUsd(600), '₱600 (~$9.38)');
   assertEquals(pesoUsd('50.00'), '₱50 (~$0.78)');
   const draft = buildNudgeDraft('unclaimed', {
      name: 'Ana',
      username: null,
      facebook: null,
      messenger: false,
      amountPhp: 100,
      vouchers: 1,
      days: null
   });
   assert(!draft.includes('$'));
});

Deno.test('voucher email buttons use the tracked moodeng.app link; step 1 still names the real site', async () => {
   const { trackedVoucherUrl } = await import('./voucherClaims.ts');
   const tracked = trackedVoucherUrl('0274e575-7921-4a25-b4f3-722fba3c2da6');
   assertEquals(tracked, 'https://moodeng.app/v/0274e575-7921-4a25-b4f3-722fba3c2da6');
   const email = buildVoucherCodeEmail({
      fullName: 'Irish',
      amountPhp: 50,
      reward: 'first_on_time_repayment',
      links: ['https://plum.gift/abc'],
      trackedLinks: [tracked]
   });
   assertStringIncludes(email.html, `href="${tracked}"`);
   assert(!email.html.includes('href="https://plum.gift/abc"'));
   assertStringIncludes(email.text, `Your voucher: ${tracked}`);
   assertStringIncludes(email.text, 'it opens plum.gift');
});

Deno.test('card tracking lines: delivered, opened, tapped, I got it — in Bangkok time', async () => {
   const { voucherTrackingLines } = await import('./voucherClaims.ts');
   assertEquals(voucherTrackingLines({}), []);
   assertEquals(voucherTrackingLines({ email_message_id: 're_1' }), ['⏳ Email sent, not delivered yet']);
   const lines = voucherTrackingLines({
      email_message_id: 're_1',
      email_delivered_at: '2026-10-30T13:04:30Z',
      email_opened_at: '2026-10-30T13:15:00Z',
      voucher_clicked_at: '2026-10-30T13:16:00Z',
      received_at: '2026-10-30T14:00:00Z'
   });
   assertEquals(lines, [
      '📬 Email delivered · Oct 30, 8:04 PM',
      '👀 Email opened · Oct 30, 8:15 PM',
      '🍗 Tapped the voucher · Oct 30, 8:16 PM',
      '✅ They tapped "I got it" · Oct 30, 9:00 PM'
   ]);
   const bounced = voucherTrackingLines({
      email_message_id: 're_1',
      email_delivered_at: '2026-10-30T13:04:30Z',
      email_bounced_at: '2026-10-30T13:05:00Z',
      receipt_issue_at: '2026-10-31T01:00:00Z'
   });
   assertStringIncludes(bounced[0], '⚠️ Email bounced');
   assertStringIncludes(bounced[1], "didn't arrive");
});

Deno.test('seen pings: opened, tapped, bounced', async () => {
   const { buildVoucherSeenMessage } = await import('./voucherClaims.ts');
   const claim = { full_name: 'Irish Delos Santos', amount_php: 50, email: 'irish@example.com' };
   assertStringIncludes(buildVoucherSeenMessage('opened', claim), '👀 Irish Delos Santos opened their ₱50');
   assertStringIncludes(buildVoucherSeenMessage('tapped', claim), "they've seen it");
   assertStringIncludes(buildVoucherSeenMessage('bounced', claim), 'irish@example.com');
   assertStringIncludes(buildVoucherSeenMessage('opened', {}), 'The borrower');
});
