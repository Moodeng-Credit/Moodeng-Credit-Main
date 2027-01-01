import { type CardStamp, openInAdminButton, stampCardsCounted } from './adminCards.ts';
import { postDiscord } from './discord.ts';
import type { TelegramInlineKeyboard } from './telegram.ts';
import { testAccountRow } from './testAccount.ts';
import { isPlaceholderEmail } from './placeholderEmail.ts';
import { messengerTakenBy } from './messengerOneAccount.ts';

// When a borrower's Facebook (Messenger) confirmation stalls:
//   * the messenger-stuck-alerts cron emails the borrower a fresh way through (link + code) — or, with
//     no real email (Telegram sign-ups), sends it from our Telegram bot — and posts
//     a card to the KYC Telegram group (with a "Mark Facebook verified" button) and Discord #kyc;
//   * sendpulse-events posts an "Is this them?" card when a Facebook chat arrives without a code but
//     with a name close to a borrower who just tapped Verify.
// Both are remembered as the borrower's 'messenger' cards (adminCards.ts): the ✅ button, /confirm,
// or the bot getting their code after all stamps them "✔️ MESSENGER VERIFIED".
//
// Why: Meta doesn't guarantee the m.me ref reaches the bot (first-time "Get Started", some Android
// Messenger versions, Facebook Lite, no Messenger app). The borrower is stuck on the contact step
// and nobody knows unless they happen to open the Page inbox. It happened to
// several borrowers in one week in September.

// How long a code may sit unconfirmed before we call the borrower stuck. The bot normally
// confirms within seconds, and the app offers the typed-code backup as soon as they come back.
export const STUCK_AFTER_MS = 10 * 60 * 1000;
// Don't dig up old attempts (e.g. the first run after deploy, or after the cron was down).
export const LOOKBACK_MS = 2 * 60 * 60 * 1000;
// One ping (and one email) per borrower per day, however many times they retry.
export const REALERT_AFTER_MS = 24 * 60 * 60 * 1000;
// The emailed link and code stay valid this long — people read email hours later.
export const EMAILED_CODE_TTL_MS = 24 * 60 * 60 * 1000;
// They got the "finish signing up" email (signupEmailNudge.ts) this recently: no second email from us so soon.
export const OTHER_EMAIL_QUIET_MS = 3 * 60 * 60 * 1000;

export type StuckBorrower = {
   id: string;
   username: string | null;
   display_name: string | null;
   email: string | null;
   user_role: string | null;
   account_status?: string | null;
   messenger_verified_at: string | null;
   messenger_stuck_alerted_at: string | null;
   /** Telegram chat with our bot (Telegram sign-ups) — where we nudge them when there's no real email. */
   chat_id?: number | string | null;
   market?: string | null;
   preferred_locale?: string | null;
};

export type StuckCode = { code: string; user_id: string; created_at: string; suggested_contact_name?: string | null };

// How we reached the borrower: email when they have a real address; otherwise (Telegram sign-ups get a
// placeholder like telegram_<id>@moodeng.app) a message from our Telegram bot.
export type EmailOutcome = 'sent' | 'failed' | 'no_email' | 'telegram_sent' | 'telegram_failed' | 'twin_skipped' | 'emailed_lately';

// Another account with the same email (one of the two a guest sign-up whose typed email it is):
// same_email_accounts. Usually the person signed in again by email and got a second account.
// Or (`via: 'messenger'`, refusedTwin below) the account whose Facebook this one's code was sent from.
export type TwinAccount = {
   id: string;
   username: string | null;
   messenger_verified_at: string | null;
   is_guest: boolean;
   /** Their name, when we have it: the post says whose second account this is. */
   display_name?: string | null;
   /** How we know it is the same person. Not set = the same email. */
   via?: 'email' | 'messenger';
};

// Lenders are skipped like in sendpulse-messenger-verify (explicit 'lender' only — some real
// borrowers still have a NULL role). Banned/blocked accounts can't borrow, so no point chasing them.
export const shouldAlertStuck = (borrower: StuckBorrower, now = Date.now()) => {
   if (borrower.messenger_verified_at || borrower.user_role === 'lender') return false;
   if (borrower.account_status && borrower.account_status !== 'active') return false;
   const last = borrower.messenger_stuck_alerted_at ? Date.parse(borrower.messenger_stuck_alerted_at) : Number.NaN;
   return Number.isNaN(last) || now - last >= REALERT_AFTER_MS;
};

export const isEmailable = (email: string | null | undefined): email is string =>
   /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email?.trim() ?? '') && !isPlaceholderEmail(email);

const borrowerName = (b: Pick<StuckBorrower, 'username' | 'display_name'>) => b.display_name?.trim() || b.username || 'A borrower';

const EMAIL_LINE: Record<EmailOutcome, string> = {
   sent: '📧 We emailed them a link and the code (both work for 24 h).',
   failed: "📧 Emailing them failed — they haven't heard from us.",
   no_email: "📧 No real email and no Telegram chat — they haven't heard from us.",
   telegram_sent: '💬 No real email, so our Telegram bot sent them the code and a link (code works for 24 h).',
   telegram_failed: "💬 No real email, and our Telegram message to them failed — they haven't heard from us.",
   twin_skipped: "📧 We didn't email them: their other account already has Facebook connected.",
   emailed_lately: '📧 No email about this: we emailed them to finish signing up less than 3 hours ago. The code on their screen works for 24 h.'
};

// A same-email account that has Facebook connected: this one is a leftover duplicate, not stuck.
export const connectedTwin = (twins: TwinAccount[] | null | undefined) => (twins ?? []).find((t) => t.messenger_verified_at) ?? null;

const twinLine = (twin: TwinAccount) => {
   const handle = twin.username ? `@${twin.username}` : 'another account';
   const kind = twin.is_guest ? 'guest account (Facebook-browser sign-up)' : 'account';
   if (twin.via === 'messenger') {
      return `👯 Same person as ${handle}: they sent this code from the Facebook that is connected to that ${kind}, and our bot told them to sign in there. Nothing to do unless they write in.`;
   }
   return twin.messenger_verified_at
      ? `👯 Same person as ${handle}: that ${kind} has the same email and Facebook IS connected. Nothing to do unless they write in.`
      : `👯 Same email as ${handle}'s ${kind}, probably the same person.`;
};

export const buildMessengerStuckAlert = (
   borrower: StuckBorrower,
   code: StuckCode,
   now = Date.now(),
   email: EmailOutcome = 'no_email',
   twin: TwinAccount | null = null
) => {
   const who = [borrower.username ? `@${borrower.username}` : null, borrower.email].filter(Boolean).join(' · ');
   const minutes = Math.max(1, Math.round((now - Date.parse(code.created_at)) / 60_000));
   const duplicate = Boolean(twin?.messenger_verified_at);
   // Whose second account: the name of the account that has Facebook. The first lines have a rule each in
   // public.team_post_rules ("Facebook not confirmed" = NEEDS YOU, "Second account" = nobody has to act): change one
   // here = change it there.
   const owner = twin?.display_name?.trim() || (twin?.username ? `@${twin.username}` : borrowerName(borrower));
   return [
      duplicate ? `👯 Second account of ${owner}` : `📵 Facebook not confirmed — ${borrowerName(borrower)}`,
      twin ? twinLine(twin) : null,
      who || null,
      // The bot did hear from them when it refused their code: only say "never heard" when that is true.
      duplicate && twin?.via === 'messenger'
         ? `Tapped "Verify via Messenger" ${minutes} min ago (code ${code.code}).`
         : `Tapped "Verify via Messenger" ${minutes} min ago (code ${code.code}), and our bot never heard from them.`,
      code.suggested_contact_name ? `🤔 Possible match: "${code.suggested_contact_name}" messaged the Page without a code.` : null,
      EMAIL_LINE[email],
      duplicate ? null : 'If they stay stuck, find them in the Page inbox. Once you have them, tap ✅ Mark Facebook verified.'
   ]
      .filter(Boolean)
      .join('\n');
};

// sendpulse-events: a Facebook chat arrived without a code, and its name is close to this borrower's.
export const buildMatchSuggestionCard = (
   borrower: Pick<StuckBorrower, 'username' | 'display_name' | 'email'>,
   knownNames: string[],
   facebookName: string,
   code: StuckCode,
   now = Date.now()
) => {
   const who = [borrower.username ? `@${borrower.username}` : null, borrower.email].filter(Boolean).join(' · ');
   const minutes = Math.max(0, Math.round((now - Date.parse(code.created_at)) / 60_000));
   return [
      `🤔 Is this them? "${facebookName}" just messaged the Page without a code.`,
      `${borrowerName(borrower)}${who ? ` (${who})` : ''} tapped "Verify via Messenger" ${minutes} min ago (code ${code.code}).`,
      knownNames.length ? `Names we have for them: ${knownNames.join(' · ')}` : null,
      'If it is, tap ✅ — we also save that Facebook chat so reminders reach them.'
   ]
      .filter(Boolean)
      .join('\n');
};

// The Telegram nudge for borrowers without a real email: same two steps as the email. Indonesia-track
// borrowers get Bahasa unless they picked English. A reply to the bot reaches support (telegram-webhook).
export const buildStuckTelegram = (code: string, locale: 'id' | 'en') =>
   locale === 'id'
      ? [
           '👋 Facebook kamu belum terhubung ke Moodeng. Dua langkah cepat:',
           '',
           '1. Buka Messenger atau Facebook, cari Moodeng Credit dan buka chat kami (tombol di bawah).',
           `2. Kirim kode ini: ${code}`,
           'Kami konfirmasi otomatis. Kalau muncul "Mulai" / "Get Started", tekan dulu.',
           '',
           'Kode berlaku 24 jam. Bingung? Balas pesan ini.'
        ].join('\n')
      : [
           "👋 Your Facebook isn't connected to Moodeng yet. Two quick steps:",
           '',
           '1. Open Messenger or Facebook, search for Moodeng Credit and open our chat (button below).',
           `2. Send us this code: ${code}`,
           'We confirm you automatically. If the chat shows "Get Started", tap it first.',
           '',
           'The code works for 24 hours. Stuck? Reply to this message.'
        ].join('\n');

const escapeHtml = (s: string) =>
   s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

// The automatic email to a stuck borrower — the same help an admin would write, without an admin.
export const buildStuckEmail = (
   borrower: Pick<StuckBorrower, 'display_name'>,
   code: string,
   links: { messenger: string; apply: string; page: string }
) => {
   const first = borrower.display_name?.trim().split(/\s+/)[0] || 'there';
   const subject = 'Finish connecting your Facebook to Moodeng';
   // Code first: it works on every phone. The m.me one-tap link never opens Messenger from Android
   // Chrome (2026-10-10 tests), and most stuck borrowers are on Android, so it's only an extra.
   const text = [
      `Hi ${first},`,
      '',
      "Your Facebook isn't connected to Moodeng yet. Two quick steps:",
      '',
      `1. Open Messenger or Facebook, search for Moodeng Credit and open our chat: ${links.page}`,
      `2. Send us this code: ${code}`,
      '   We confirm you automatically. If the chat shows "Get Started", tap it first.',
      '',
      `On an iPhone or a computer you can also open this link and tap Send, your code is already typed: ${links.messenger}`,
      '',
      `Then continue your loan application: ${links.apply}`,
      '',
      'The code works for 24 hours. Stuck? Just reply to this email and we will help.',
      '',
      'The Moodeng Credit team'
   ].join('\n');
   const button = (href: string, label: string) =>
      `<a href="${escapeHtml(href)}" style="display:inline-block;background:#6b55f7;color:#fff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:10px">${label}</a>`;
   const html = `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#2d2340;max-width:520px">
<p>Hi ${escapeHtml(first)},</p>
<p>Your Facebook isn't connected to Moodeng yet. Two quick steps:</p>
<p><b>1.</b> Open Messenger or Facebook, search for <b>Moodeng Credit</b> and open our chat.</p>
<p>${button(links.page, 'Open Moodeng Credit')}</p>
<p><b>2.</b> Send us this code. We confirm you automatically. If the chat shows <b>Get Started</b>, tap it first.</p>
<p style="font-size:22px;font-weight:bold;letter-spacing:2px">${escapeHtml(code)}</p>
<p style="color:#6b5b86">On an iPhone or a computer you can also <a href="${escapeHtml(links.messenger)}">tap here</a> and then tap Send. Your code is already typed.</p>
<p>Then continue your loan application:</p>
<p>${button(links.apply, 'Continue my application')}</p>
<p style="color:#6b5b86">The code works for 24 hours. Stuck? Just reply to this email and we will help.</p>
<p>The Moodeng Credit team</p>
</div>`;
   return { subject, text, html };
};

// Telegram callback_data for the card button: "mv:<user uuid>" (≤64 bytes).
export const buildMessengerVerifyCallback = (userId: string) => `mv:${userId}`;

export const parseMessengerVerifyCallback = (data?: string | null): { userId: string } | null => {
   const match = (data ?? '').match(/^mv:([0-9a-f-]{36})$/i);
   return match ? { userId: match[1] } : null;
};

export const messengerStuckKeyboard = (
   userId: string,
   pageInboxUrl: string,
   label = '✅ Mark Facebook verified',
   username?: string | null
): TelegramInlineKeyboard => [
   [{ text: label, callback_data: buildMessengerVerifyCallback(userId) }],
   [{ text: '💬 Open Page inbox', url: pageInboxUrl }, openInAdminButton(userId, username)],
   ...testAccountRow(userId)
];

// The after-state of a borrower's Messenger cards, whoever verified them.
export const messengerVerifiedStamp = (name: string, by: string, facebookName?: string | null): CardStamp => ({
   header: `✔️ MESSENGER VERIFIED — ${name} can continue their application`,
   detail: facebookName ? `Facebook: ${facebookName}` : null,
   by
});

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;

/**
 * The account whose Facebook this account's code came from. Our bot refuses such a code (one Messenger = one account,
 * messengerOneAccount.ts) and saves the refusal as duplicate_account_events 'messenger_refused'. That is a second
 * account of the same person, also when the two emails differ (same_email_accounts does not find those). Only while
 * the other account still has its Facebook connected. Could not check = null, so the post goes out as before.
 */
export const refusedTwin = async (supabase: SupabaseClient, userId: string): Promise<TwinAccount | null> => {
   const { data: refusals, error } = await supabase
      .from('duplicate_account_events')
      .select('other_user_id, created_at')
      .eq('user_id', userId)
      .eq('kind', 'messenger_refused')
      .order('created_at', { ascending: false })
      .limit(5);
   if (error) console.error('messenger-stuck-alerts: refusal lookup failed', error.message);
   const ids = ((refusals ?? []) as { other_user_id: string | null }[]).map((r) => r.other_user_id).filter((id): id is string => Boolean(id));
   if (error || !ids.length) return null;

   const { data: owners, error: ownersError } = await supabase
      .from('users')
      .select('id, username, display_name, email, messenger_verified_at')
      .in('id', ids)
      .not('messenger_verified_at', 'is', null);
   if (ownersError) console.error('messenger-stuck-alerts: refusal owner lookup failed', ownersError.message);
   type Owner = { id: string; username: string | null; display_name: string | null; email: string | null; messenger_verified_at: string | null };
   const byId = new Map(((owners ?? []) as Owner[]).map((o) => [o.id, o]));
   // The newest refusal whose account still has Facebook.
   const owner = ids.map((id) => byId.get(id)).find((o): o is Owner => Boolean(o?.messenger_verified_at));
   if (!owner) return null;
   return {
      id: owner.id,
      username: owner.username,
      display_name: owner.display_name,
      messenger_verified_at: owner.messenger_verified_at,
      is_guest: /^guest_[^@]+@moodeng\.app$/i.test((owner.email ?? '').trim()),
      via: 'messenger'
   };
};

/** Did the "finish signing up" email reach them in the last hours? Could not check = no, so they get the help as before. */
export const emailedLately = async (supabase: SupabaseClient, userId: string, now = Date.now()): Promise<boolean> => {
   const { data, error } = await supabase
      .from('signup_email_nudges')
      .select('user_id')
      .eq('user_id', userId)
      .eq('result', 'email')
      .gt('last_at', new Date(now - OTHER_EMAIL_QUIET_MS).toISOString())
      .maybeSingle();
   if (error) console.error('messenger-stuck-alerts: sign-up email lookup failed', error.message);
   return Boolean(!error && data);
};

/**
 * The button's action: stamp the borrower's Messenger line as verified, like /confirm does. If
 * sendpulse-events saw a likely Facebook chat for them ("Is this them?"), that chat's SendPulse contact
 * id is saved too, so reminders can reach them. Their open code is left alone on purpose — if the
 * bot does get through before it expires, sendpulse-messenger-verify still stores the contact id.
 */
export const markMessengerVerified = async (
   supabase: SupabaseClient,
   userId: string,
   admin: string
): Promise<{ ok: boolean; summary: string; stamp?: CardStamp }> => {
   const { data: openCode } = await supabase
      .from('contact_verification_codes')
      .select('suggested_contact_id, suggested_contact_name')
      .eq('user_id', userId)
      .eq('channel', 'messenger')
      .is('verified_at', null)
      .maybeSingle();
   const contactId = (openCode as { suggested_contact_id?: string | null } | null)?.suggested_contact_id ?? null;

   // One Messenger = one account: the DB would quietly drop it, so say why instead of "verified".
   const takenBy = await messengerTakenBy(supabase, userId, contactId);
   if (takenBy) {
      return { ok: false, summary: `Not verified: that Facebook chat is already on ${takenBy.username ? `@${takenBy.username}` : 'another account'}${takenBy.status ? ` (${takenBy.status})` : ''}. One Messenger per account.` };
   }

   const { data: updated, error } = await supabase
      .from('users')
      .update({ messenger_verified_at: new Date().toISOString(), ...(contactId ? { messenger_psid: contactId } : {}) })
      .eq('id', userId)
      .is('messenger_verified_at', null)
      .select('username, display_name')
      .maybeSingle();
   if (error) return { ok: false, summary: `Couldn't update: ${error.message}` };

   if (!updated) {
      const { data: existing } = await supabase.from('users').select('username, display_name').eq('id', userId).maybeSingle();
      if (!existing) return { ok: false, summary: 'Borrower not found.' };
      // Verified meanwhile (the bot got their code, /confirm, another card): close this card as such.
      const summary = `Facebook already verified for ${borrowerName(existing)}. Nothing to do.`;
      return { ok: true, summary, stamp: { header: `ℹ️ Already decided — Facebook already verified for ${borrowerName(existing)}`, by: admin, verb: 'Tapped by' } };
   }

   const matched = (openCode as { suggested_contact_name?: string | null } | null)?.suggested_contact_name;
   const stamp = messengerVerifiedStamp(borrowerName(updated), admin, matched);
   const cards = await stampCardsCounted(supabase, 'messenger', userId, stamp);
   const summary = `✅ Facebook marked verified for ${borrowerName(updated)}${matched ? ` (Facebook: ${matched})` : ''} — by ${admin}`;
   if (!cards.discord) await postDiscord({ content: summary }, { prefer: ['DISCORD_KYC_WEBHOOK_URL'] });
   return { ok: true, summary, stamp };
};
