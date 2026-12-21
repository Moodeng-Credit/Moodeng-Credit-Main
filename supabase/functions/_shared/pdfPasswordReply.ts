// A locked PDF's password typed in Messenger never gets stored or forwarded (privacy fix, 2026-11-30).
//
// Two things invite a borrower to type the password of a locked proof-of-income PDF in our Messenger chat:
//   * the pre-screening 🔒 ask (lockedPdfAsk.ts askToUnlockPdf: pre_screenings.grade.pdf_unlock_asked_at), and
//   * an income document sent back with resend_reason 'password_protected'. Since 2026-12-13 its message says to
//     type the password on /documents (incomeDocPassword.ts), but people still answer in the chat.
// While one of those is open, a message that LOOKS like a password (looksLikePasswordReply) is cut out of the
// normal handling before anything is saved: sendpulse-events stores and forwards only PASSWORD_HIDDEN
// (messenger_contact_events, the team card, the support ticket, the Telegram ping), and the text itself is used
// once, in memory, by the one call that tries it on the PDF (kyc-cross-check {pdf_password_try}). Only texts this
// gate hides are ever tried, so a text that opens the file was hidden everywhere.
//
// What looks like a password: pdfPasswordShape.ts (also in SQL for the one-time scrub of what was stored before).

import { askForScreenshots } from './lockedPdfAsk.ts';
import { logMessengerContact, rememberMessengerContact } from './messengerContactLog.ts';
import { waitingPdfs } from './lockedPdfRows.ts';
import { langOf } from './messengerIncomeDocReply.ts';
import { HIDDEN_PAYLOAD, looksLikePasswordReply, PASSWORD_HIDDEN } from './pdfPasswordShape.ts';
import { openMessengerTicket } from './messengerSupport.ts';
import { getMessengerContact, messengerDisplayName } from './sendpulse.ts';
import type { SendPulseEvent } from './sendpulseEvents.ts';
import { sendTelegramMessage } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export { HIDDEN_PAYLOAD, looksLikePasswordReply, PASSWORD_HIDDEN };

const DAY = 86_400_000;
/** How long after an ask a password-looking message is hidden (a day longer than the 2 days it is tried). */
export const HIDE_WINDOW_MS = 3 * DAY;

/** The event as it may be stored and forwarded: the text and the raw payload replaced. */
export const hidePasswordInEvent = (event: SendPulseEvent): SendPulseEvent => ({
   ...event,
   // An attachment's event can carry the earlier message as its text (contact.last_message): nothing typed now.
   text: event.hasAttachment ? null : PASSWORD_HIDDEN,
   payload: { ...HIDDEN_PAYLOAD }
});

type Card = { chat?: number | string; msg?: number } | null;
export type PasswordAsk = {
   userIds: string[];
   /** The pre-screening whose locked PDF the password is tried on (null = nothing to try it on). */
   prescreen: { id: string; name: string; card: Card; tryIt: boolean; rejected?: boolean; unlocked?: boolean } | null;
   /** An income document was sent back as password-protected. */
   incomeDoc: boolean;
   /** Whose locked PDFs still wait for a password, asked or not (lockedPdfs.ts): the AI tries it on them. */
   waitingFor?: string | null;
   /** The lookup failed: a password-shaped message is hidden anyway (never tried), rather than stored in clear. */
   unsure?: boolean;
};
const UNSURE: PasswordAsk = { userIds: [], prescreen: null, incomeDoc: false, unsure: true };

/**
 * An open password ask for whoever has this Messenger contact, or null. Fails closed: if a lookup errors, the answer
 * is an "unsure" ask (the message is hidden, nothing is tried). Never throws.
 */
export async function findPasswordAsk(svc: Svc, contactId: string, now = Date.now()): Promise<PasswordAsk | null> {
   try {
      const { data: users, error: usersError } = await svc.from('users').select('id').eq('messenger_psid', contactId).limit(5);
      if (usersError) {
         console.error('pdf password gate: user lookup failed', usersError.message ?? 'error');
         return UNSURE;
      }
      const userIds = ((users ?? []) as Array<{ id: string }>).map((u) => u.id);
      if (!userIds.length) return null;
      const since = new Date(now - HIDE_WINDOW_MS).toISOString();
      const { data: rows, error: psError } = await svc
         .from('pre_screenings')
         .select('id, name, team_decision, team_card, grade')
         .in('user_id', userIds)
         .not('grade->>pdf_unlock_asked_at', 'is', null)
         .order('created_at', { ascending: false })
         .limit(3);
      type Row = { id: string; name: string; team_decision: string | null; team_card: Card; grade: { pdf_unlock_asked_at?: string | null; pdf_unlocked_at?: string | null } | null };
      const asked = ((rows ?? []) as Row[]).find((r) => {
         const at = Date.parse(r.grade?.pdf_unlock_asked_at ?? '');
         return Number.isFinite(at) && now - at < HIDE_WINDOW_MS;
      });
      const { data: docs, error: docError } = await svc
         .from('income_documents')
         .select('id')
         .in('user_id', userIds)
         .eq('verdict', 'resend')
         .eq('resend_reason', 'password_protected')
         .gte('created_at', since)
         .limit(1);
      const incomeDoc = Boolean((docs as unknown[] | null)?.length);
      if (psError || docError) console.error('pdf password gate: ask lookup failed', (psError ?? docError)?.message ?? 'error');
      const waiting = await waitingPdfs(svc, userIds, now);
      if (!asked && !incomeDoc && !waiting?.length) return psError || docError || waiting === null ? { ...UNSURE, userIds } : null;
      // Tried even after a ❌ (the read still goes under the card; tryPdfPassword never messages a rejected person).
      const tryIt = !!asked && !asked.grade?.pdf_unlocked_at && now - Date.parse(asked.grade?.pdf_unlock_asked_at ?? '') < 2 * DAY;
      return {
         userIds,
         prescreen: asked
            ? { id: asked.id, name: asked.name, card: asked.team_card, tryIt, rejected: asked.team_decision === 'not_fit', unlocked: !!asked.grade?.pdf_unlocked_at }
            : null,
         incomeDoc,
         waitingFor: waiting?.[0]?.user_id ?? null
      };
   } catch (err) {
      console.error('pdf password gate: ask lookup failed', err instanceof Error ? err.message : err);
      return UNSURE;
   }
}

export type PasswordGate = { event: SendPulseEvent; secret: string | null; ask: PasswordAsk | null };

/**
 * sendpulse-events, before anything is stored: a Messenger message that looks like a password while a password ask
 * is open comes back hidden (event.text / payload replaced) with the typed text as `secret`; anything else comes
 * back unchanged. Bot buttons, codes and the menu never count.
 */
export async function gatePasswordReply(svc: Svc, event: SendPulseEvent, now = Date.now()): Promise<PasswordGate> {
   const plain = { event, secret: null, ask: null };
   if (event.channel !== 'messenger' || !event.fromPerson || !event.contactId || !event.text) return plain;
   if (event.isPostback || event.typedCodes.length || !looksLikePasswordReply(event.text)) return plain;
   const ask = await findPasswordAsk(svc, event.contactId, now);
   if (!ask) return plain;
   return { event: hidePasswordInEvent(event), secret: event.hasAttachment ? null : event.text, ask };
}

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

/**
 * A hidden password reply, from start to end (sendpulse-events then moves on to the next event): logged as
 * PASSWORD_HIDDEN, a line under the pre-screening card, tried on the locked PDF (kyc-cross-check, the only place
 * the text goes), and the support ticket gets PASSWORD_HIDDEN with no AI reply. Never throws.
 */
export async function handleHiddenPasswordReply(svc: Svc, gate: PasswordGate & { secret: string; ask: PasswordAsk }): Promise<void> {
   const { event, ask, secret } = gate;
   const contactId = event.contactId!;
   try {
      const known = await logMessengerContact(svc, contactId, 'message', event.at, event.payload);
      const remembered = await rememberMessengerContact(svc, contactId, 'message', event.at, known?.userId ?? null, async () =>
         messengerDisplayName(await getMessengerContact(contactId))
      );
      const ps = ask.prescreen;
      // A password we can't try (income document sent back, or the 2 days are over): ask them for screenshots of
      // the PDF instead. Not after a ❌, not once it's open, not when the lookup failed.
      const wantScreens = !ask.unsure && !ask.waitingFor && (ps ? !ps.tryIt && !ps.rejected && !ps.unlocked : ask.incomeDoc);
      let askedScreens = false;
      if (wantScreens) {
         const { data: u } = await svc.from('users').select('preferred_locale, market').eq('id', ask.userIds[0]).maybeSingle();
         const who = u as { preferred_locale: string | null; market: string | null } | null;
         // An income document: its password box is on /documents (incomeDocPassword.ts), never the chat.
         askedScreens = await askForScreenshots(svc, ask.userIds, contactId, langOf(who?.preferred_locale, who?.market), ps ? 'chat' : 'site');
      }
      if (ps?.card?.chat && ps.card.msg) {
         const line = ps.tryIt
            ? `${PASSWORD_HIDDEN} — ${ps.name} replied to the locked-PDF ask. Trying it on the PDF; we don't keep it.`
            : `${PASSWORD_HIDDEN} — ${ps.name} sent something that looks like the PDF password. We don't keep it.${askedScreens ? ' Asked them on Messenger to open the PDF and send screenshots.' : ''}`;
         await sendTelegramMessage(ps.card.chat, line, { replyToMessageId: ps.card.msg }).catch(() => undefined);
      }
      const tries = [
         ...(ps?.tryIt ? [{ pdf_password_try: ps.id }] : []),
         ...(ask.waitingFor ? [{ pdf_password_user: ask.waitingFor, quiet: !!ps?.tryIt }] : [])
      ];
      for (const what of tries) {
         const run = fetch(`${Deno.env.get('SUPABASE_URL') ?? ''}/functions/v1/kyc-cross-check`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Admin-Token': Deno.env.get('ADMIN_API_TOKEN') ?? '' },
            body: JSON.stringify({ ...what, text: secret.slice(0, 500) }),
            signal: AbortSignal.timeout(120_000)
         })
            .then(() => undefined)
            .catch((err) => console.error('pdf password gate: try call failed', err instanceof Error ? err.name : 'error'));
         if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(run);
         else await run;
      }
      const hint = ask.waitingFor
         ? ' The AI is typing it into their locked PDF now; we don’t keep it.'
         : ps?.tryIt
         ? ''
         : askedScreens
           ? ps
              ? ' It was for their locked PDF; we don’t keep it. We asked them to open the PDF on their phone and send screenshots here.'
              : ' It was for their locked PDF; we don’t keep it. We asked them to type it at moodeng.app/documents, or to send screenshots here.'
           : ' It was for their locked PDF; we don’t keep it. Ask them to type it at moodeng.app/documents, or to send screenshots here.';
      await openMessengerTicket(svc, {
         contactId,
         facebookName: remembered.facebookName,
         userId: known?.userId ?? null,
         text: `${PASSWORD_HIDDEN}${hint}`,
         hasAttachment: false,
         at: event.at,
         hidden: true
      });
   } catch (err) {
      console.error('pdf password gate: handling failed', err instanceof Error ? err.name : 'error');
   }
}
