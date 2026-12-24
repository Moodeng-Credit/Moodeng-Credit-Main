// "You made an account but did not connect Messenger" email (2026-12-25).
//
// The reminders we already have all need a way to reach the person that they only get AFTER the step they
// are stuck on: the finish-your-pre-screening reminder (prescreenStartNudge.ts) needs Messenger or WhatsApp,
// and the "stuck at Messenger" email (messenger-stuck-alerts) only goes to people who asked for a code.
// Whoever never asked for a code gets nothing at all. This is ONLY for them.
//
// loan-access action=start_nudge (pg_cron, hourly, the run that sends the other reminders) sends at most
// two emails per person:
//   1st  3 hours or more after they made the account
//   2nd  24 hours or more after the 1st
// only 09:00–21:00 Manila, only within 7 days of signing up, only while they have no Messenger or WhatsApp
// connected, never to a closed, blocked, hidden or test account, never to a made-up address, never to
// someone who unsubscribed, never to someone who already uses Moodeng on another account: the same email, or the
// same name (first and last word) as an account with Messenger or WhatsApp connected. Not sure = no email.
// Never to anyone another reminder reaches: whoever got the "stuck at Messenger" message or made a Messenger code
// in the last day (that message comes 10 minutes later if they do not get through), whoever has started an
// interview (signupNoPapers.ts), and Indonesia (WhatsApp first there).
//
// It counts in its own table (public.signup_email_nudges), never in users.prescreen_start_nudges: whoever
// connects Messenger after an email still gets both finish-your-interview reminders. The result is kept there
// too ('email' or 'unreached'). No team post.
//
// Switch: telegram_bot_settings.signup_email_nudge = 'on' turns it on. No row, or anything else = OFF.
// Dry run: {"action":"start_nudge","dry":true} → email_nudge.would lists who would get which. Sends nothing,
// writes nothing, and works with the switch off.
import { isDaytimeManila } from './bookCallNudge.ts';
import { sendEmail } from './email.ts';
import { SITE_URL } from './loanAccess.ts';
import { isEmailable } from './messengerStuckAlert.ts';
import { unsubscribeUrl } from './unsubscribe.ts';

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;

export const EMAIL_FIRST_AFTER_MS = 3 * 3600000;
export const EMAIL_SECOND_AFTER_MS = 24 * 3600000;
export const EMAIL_GIVE_UP_AFTER_MS = 7 * 86400000;
export const EMAIL_MAX_NUDGES = 2;
/** They made a Messenger code this recently: they are at it now, and the "stuck at Messenger" message looks after them. */
export const CODE_QUIET_MS = 24 * 3600000;

export const emailContinueUrl = `${SITE_URL}/continue?via=email`;

export type EmailNudgeUser = {
   id: string;
   email: string | null;
   created_at: string | null;
   messenger_verified_at: string | null;
   whatsapp_verified_at: string | null;
   messenger_stuck_alerted_at: string | null;
   market?: string | null;
   email_unsubscribed_at: string | null;
   /** From public.signup_email_nudges: how many of these emails went out, and when the last one did. */
   emails_sent: number;
   last_email_at: string | null;
};

/** Which email (1 or 2) is due now, or null. Pure. */
export const emailNudgeDue = (u: EmailNudgeUser, now: number): 1 | 2 | null => {
   if (u.messenger_verified_at || u.whatsapp_verified_at || u.email_unsubscribed_at) return null;
   if (!isEmailable(u.email)) return null;
   const joined = Date.parse(u.created_at ?? '');
   if (Number.isNaN(joined) || now - joined > EMAIL_GIVE_UP_AFTER_MS) return null;
   // The "stuck at Messenger" message reached them already, or their track starts on WhatsApp.
   if (u.messenger_stuck_alerted_at || u.market === 'ID') return null;
   const sent = u.emails_sent;
   if (sent >= EMAIL_MAX_NUDGES) return null;
   if (sent === 0) return now - joined >= EMAIL_FIRST_AFTER_MS ? 1 : null;
   const last = Date.parse(u.last_email_at ?? '');
   return !Number.isNaN(last) && now - last >= EMAIL_SECOND_AFTER_MS ? 2 : null;
};

/**
 * Who a name says it is: its first and last word, small letters ("Ana Lopez Reyes" and "ana  reyes" are the same).
 * People write middle names in one place and not in the other. Null for one word: too many people share it. Pure.
 */
export const nameKey = (name: string | null | undefined): string | null => {
   const words = (name ?? '')
      .normalize('NFKC')
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w && !/^(jr|sr|ii|iii|iv)\.?$/.test(w));
   return words.length > 1 ? `${words[0]} ${words[words.length - 1]}` : null;
};
type Named = { display_name?: string | null; facebook_name?: string | null };
export const nameKeysOf = (u: Named) => [...new Set([u.display_name, u.facebook_name].map(nameKey).filter((k): k is string => k !== null))];
/** A wide database search for one name (the exact comparison is done here after). Null = nothing to search on. Pure. */
export const nameSearch = (key: string) => {
   const parts = key.split(/[^a-z0-9]+/).filter(Boolean);
   return parts.length ? `%${parts.join('%')}%` : null;
};

const escapeHtml = (s: string) =>
   s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The email. Short, plain, no promise of a loan. Pure. */
export const buildSignupEmail = (nudge: 1 | 2, displayName: string | null, links: { continueUrl: string; unsubscribe: string }) => {
   const first = displayName?.trim().split(/\s+/)[0] || 'there';
   const subject = 'Your next step on Moodeng';
   // Honest about the time: connecting is not the last step.
   const lead = `Your next step is connecting your Messenger (about 1 minute). After that come a few questions, about 30 minutes.${
      nudge === 2 ? ' This is our last reminder.' : ''
   }`;
   const help = 'Messenger does not open on your phone? Reply to this email and our team will help you.';
   const text = [
      `Hi ${first},`,
      '',
      lead,
      '',
      `Continue here: ${links.continueUrl}`,
      '',
      help,
      '',
      'The Moodeng Credit team',
      '',
      `Stop these emails: ${links.unsubscribe}`
   ].join('\n');
   const html = `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#2d2340;max-width:520px">
<p>Hi ${escapeHtml(first)},</p>
<p>${escapeHtml(lead)}</p>
<p><a href="${escapeHtml(links.continueUrl)}" style="display:inline-block;background:#f5b400;color:#2d2340;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:10px">Continue</a></p>
<p style="color:#6b5b86">${escapeHtml(help)}</p>
<p>The Moodeng Credit team</p>
<p style="font-size:13px;color:#8a7d9c"><a href="${escapeHtml(links.unsubscribe)}" style="color:#8a7d9c">Stop these emails</a></p>
</div>`;
   return { subject, text, html };
};

type Candidate = EmailNudgeUser & { username: string | null; display_name: string | null; facebook_name: string | null };

const PAGE_MAX = 1000;
/**
 * Does another account that is already connected carry the same name? True also when that could not be checked:
 * a wrong guess only means one email is not sent.
 */
const connectedNamesake = async (svc: SupabaseClient, u: Candidate): Promise<boolean> => {
   for (const name of nameKeysOf(u)) {
      const like = nameSearch(name);
      if (!like) return true;
      const { data, error } = await svc
         .from('users')
         .select('id, display_name, facebook_name')
         .neq('id', u.id)
         .eq('is_test', false)
         .or('messenger_verified_at.not.is.null,whatsapp_verified_at.not.is.null')
         .or(`display_name.ilike.${like},facebook_name.ilike.${like}`);
      if (error) {
         console.error('signupEmailNudge: name check failed', u.id, error.message);
         return true;
      }
      const rows = (data ?? []) as Named[];
      if (rows.length >= PAGE_MAX || rows.some((o) => nameKeysOf(o).includes(name))) return true;
   }
   return false;
};

/** Who of these people made a Messenger code in the last day. Throws when it cannot be read: then nobody gets an email. */
const madeCodeLately = async (svc: SupabaseClient, ids: string[], now: number): Promise<Set<string>> => {
   const { data, error } = await svc
      .from('contact_verification_codes')
      .select('user_id')
      .eq('channel', 'messenger')
      .in('user_id', ids)
      .gte('created_at', new Date(now - CODE_QUIET_MS).toISOString());
   if (error) throw new Error(error.message);
   return new Set(((data ?? []) as Array<{ user_id: string }>).map((r) => r.user_id));
};

export const runSignupEmailNudges = async (svc: SupabaseClient, now = Date.now(), opts: { dry?: boolean } = {}) => {
   const { data: setting } = await svc.from('telegram_bot_settings').select('value').eq('key', 'signup_email_nudge').maybeSingle();
   const on =
      String(setting?.value ?? '')
         .trim()
         .toLowerCase() === 'on';
   if (!opts.dry && !on) return { ok: true, skipped: 'off', sent: 0 };
   if (!opts.dry && !isDaytimeManila(now)) return { ok: true, skipped: 'night', sent: 0 };

   const since = new Date(now - EMAIL_GIVE_UP_AFTER_MS).toISOString();
   const { data, error } = await svc
      .from('users')
      .select(
         'id, username, display_name, facebook_name, email, created_at, messenger_verified_at, whatsapp_verified_at, messenger_stuck_alerted_at, market, email_unsubscribed_at'
      )
      .eq('prescreen_path', true)
      .eq('is_test', false)
      .eq('loan_access_status', 'none')
      .eq('account_status', 'active')
      .or('user_role.is.null,user_role.eq.borrower')
      .is('ghosted_at', null)
      .is('blocked_for_good_at', null)
      .is('messenger_verified_at', null)
      .is('messenger_stuck_alerted_at', null)
      .is('whatsapp_verified_at', null)
      .is('email_unsubscribed_at', null)
      .gte('created_at', since);
   if (error) throw new Error(error.message);

   const would: Array<Record<string, unknown>> = [];
   const sent: Array<{ user_id: string; nudge: 1 | 2; result: 'email' | 'unreached' }> = [];
   const { data: countRows, error: countError } = await svc
      .from('signup_email_nudges')
      .select('user_id, sent, last_at')
      .gte('last_at', since);
   if (countError) throw new Error(countError.message);
   const counts = new Map(((countRows ?? []) as Array<{ user_id: string; sent: number; last_at: string }>).map((r) => [r.user_id, r]));
   const people = ((data ?? []) as Candidate[])
      .map((u) => ({ ...u, emails_sent: counts.get(u.id)?.sent ?? 0, last_email_at: counts.get(u.id)?.last_at ?? null }))
      .filter((u) => emailNudgeDue(u, now) !== null);
   // Started (or sent) an interview: the other reminders look after them.
   const started = new Set<string>();
   if (people.length) {
      const { data: rows, error: rowsError } = await svc
         .from('pre_screenings')
         .select('user_id')
         .in(
            'user_id',
            people.map((u) => u.id)
         );
      if (rowsError) throw new Error(rowsError.message);
      for (const r of (rows ?? []) as Array<{ user_id: string }>) started.add(r.user_id);
   }
   const trying = people.length
      ? await madeCodeLately(
           svc,
           people.map((u) => u.id),
           now
        )
      : new Set<string>();
   for (const u of people) {
      const nudge = emailNudgeDue(u, now);
      if (!nudge || started.has(u.id) || trying.has(u.id)) continue;
      // Someone who already uses Moodeng on another account with this email is not "stuck": no email.
      // Could not check = no email this hour.
      const { data: twins, error: twinError } = await svc.rpc('same_email_accounts', { p_user_id: u.id });
      if (twinError) {
         console.error('signupEmailNudge: same_email_accounts failed', u.id, twinError.message);
         continue;
      }
      if (((twins ?? []) as Array<{ messenger_verified_at: string | null }>).some((t) => t.messenger_verified_at)) continue;
      if (await connectedNamesake(svc, u)) continue;
      if (opts.dry) {
         would.push({
            user_id: u.id,
            username: u.username,
            nudge,
            hours_since_signup: Math.floor((now - Date.parse(u.created_at ?? '')) / 3600000)
         });
         continue;
      }
      // Still waiting for them this minute? (They may have connected since the list was read.)
      const { data: still } = await svc
         .from('users')
         .select('id')
         .eq('id', u.id)
         .is('messenger_verified_at', null)
         .is('whatsapp_verified_at', null)
         .is('messenger_stuck_alerted_at', null)
         .is('email_unsubscribed_at', null)
         .maybeSingle();
      if (!still || (await madeCodeLately(svc, [u.id], now)).size) continue;
      // Claim it first, so two runs never send the same one twice: the 1st is a new row (a second one fails),
      // the 2nd changes the row only while it still says 1.
      const claim = { sent: nudge, last_at: new Date(now).toISOString() };
      const { data: claimed } =
         nudge === 1
            ? await svc
                 .from('signup_email_nudges')
                 .insert({ user_id: u.id, ...claim })
                 .select('user_id')
                 .maybeSingle()
            : await svc.from('signup_email_nudges').update(claim).eq('user_id', u.id).eq('sent', 1).select('user_id').maybeSingle();
      if (!claimed) continue;
      let result: 'email' | 'unreached' = 'unreached';
      try {
         const unsubscribe = await unsubscribeUrl(u.id);
         const mail = buildSignupEmail(nudge, u.display_name, { continueUrl: emailContinueUrl, unsubscribe });
         await sendEmail(u.email as string, mail.subject, mail.text, mail.html, undefined, { 'List-Unsubscribe': `<${unsubscribe}>` });
         result = 'email';
      } catch (err) {
         console.error('signupEmailNudge: send failed', u.id, err instanceof Error ? err.message : err);
      }
      await svc.from('signup_email_nudges').update({ result }).eq('user_id', u.id);
      sent.push({ user_id: u.id, nudge, result });
   }

   if (opts.dry) return { ok: true, dry: true, on, daytime: isDaytimeManila(now), would };
   return { ok: true, sent: sent.filter((s) => s.result === 'email').length, people: sent };
};
