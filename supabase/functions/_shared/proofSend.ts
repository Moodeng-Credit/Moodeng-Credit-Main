import { postDiscord } from './discord.ts';
import { sendEmail } from './email.ts';
import { sendPushToUser } from './pushDelivery.ts';
import { sendMessengerMessage } from './sendpulse.ts';
import { sendTelegramMessage } from './telegram.ts';

// How a message about a proof link looks in an email, and the ways it can go out.
// Kept apart from proofGuard.ts on purpose: this file imports nothing of the paper checks. A function that
// only sends a message (person-update, close-people) takes these from here and stays small. Do NOT import
// proofGuard.ts, proofRequests.ts or any file of the paper checks here: src/test/functionSize.test.ts fails then.

export const BUTTON = 'Send my info';

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const emailHtml = (title: string, body: string, url: string, button = BUTTON) =>
   `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#100733;font-size:15px;line-height:1.55;">` +
   `<p style="margin:0 0 16px;font-weight:700;font-size:18px;">${escapeHtml(title)}</p>` +
   `<p style="margin:0 0 20px;">${escapeHtml(body).replace(/\n/g, '<br>')}</p>` +
   `<p style="margin:0 0 20px;"><a href="${url}" style="display:inline-block;background:#6010d2;color:#fff;text-decoration:none;padding:11px 20px;border-radius:10px;font-weight:600;">${escapeHtml(button)}</a></p>` +
   `<p style="margin:0;">The Moodeng Credit team</p></div>`;

/** The ways out, replaceable in tests. */
export const senders = { push: sendPushToUser, messenger: sendMessengerMessage, email: sendEmail, telegram: sendTelegramMessage, discord: postDiscord };
export type Senders = typeof senders;
