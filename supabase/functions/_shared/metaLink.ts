// Confirm a borrower's Facebook from our own app's webhook, with SendPulse not involved.
//
// sendpulse-events?meta=1 hands every Meta post here. With the switch off (telegram_bot_settings
// .messenger_own_app, the default) nothing happens beyond the log line that was there before.
//
// HOW A POST IS TRUSTED. The webhook URL is public, so a post alone proves nothing, and a forged one could
// tie any made-up Facebook id to an account (which would also walk around "one Facebook = one account").
//   1. If the app secret is in the vault (META_APP_SECRET), Meta's signature must match, or the whole post
//      is dropped.
//   2. A typed code is acted on only after the Graph API, asked by message id, says that same person sent
//      that text. This needs no app secret, so typed codes work today.
//   3. A code that came by link (referral / Get Started) has no message to read back, so it is acted on only
//      when the signature was checked.
// The confirmation itself goes through sendpulse-messenger-verify (via: 'meta'), so the code rules, the
// one-account check, the team's "Facebook connected" card and the follow-ups are the same as ever.

import { CONNECTED_BY_TIMING_TEXT } from './messengerStatusFollowUp.ts';
import { readMetaSecret, readPageMessage, sendPageText } from './metaMessenger.ts';
import { confirmedTypedCodes, type MessageReadBack, type MetaInboundEvent, type OwnAppMode, ownAppMode, parseMetaWebhook, verifyMetaSignature } from './metaInbound.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export type MetaConfirmResult = { ok?: boolean; already?: boolean; error?: string };

export type MetaLinkDeps = {
   /** telegram_bot_settings.messenger_own_app */
   mode: () => Promise<OwnAppMode>;
   /** META_APP_SECRET from the vault, or '' */
   appSecret: () => Promise<string>;
   /** Graph API read-back of one message id */
   readMessage: (mid: string) => Promise<MessageReadBack | null>;
   /** sendpulse-messenger-verify with via: 'meta' */
   confirm: (code: string, psid: string, name: string | null) => Promise<MetaConfirmResult>;
   /**
    * Is a code that came by link ours to confirm? False while SendPulse's flow still answers it (switch
    * messenger_no_sendpulse): confirming it here too would tell them "connected" twice. Typed codes are not asked.
    */
   linkCodeIsOurs: (code: string) => Promise<boolean>;
   /** A plain reply from our own app */
   reply: (psid: string, text: string) => Promise<unknown>;
};

export type MetaLinkOutcome = {
   mode: OwnAppMode;
   signature: 'ok' | 'bad' | 'not_checked';
   events: number;
   linked: number;
   notes: string[];
};

// Same words the timing match uses: connected, go back to the app.
export const OWN_APP_CONNECTED_TEXT = CONNECTED_BY_TIMING_TEXT;

const tag = (ev: MetaInboundEvent) => `${ev.lane} ${ev.kind} from=${ev.psid.slice(0, 4)}…`;

export const handleMetaInbound = async (rawBody: string, signatureHeader: string | null, deps: MetaLinkDeps): Promise<MetaLinkOutcome> => {
   const outcome: MetaLinkOutcome = { mode: 'off', signature: 'not_checked', events: 0, linked: 0, notes: [] };
   let body: unknown = null;
   try {
      body = JSON.parse(rawBody);
   } catch {
      return outcome;
   }
   // Most posts carry no code (reads, deliveries, ordinary chat): nothing to do, nothing to look up.
   const events = parseMetaWebhook(body).filter((ev) => ev.codes.length);
   if (!events.length) return outcome;

   outcome.mode = await deps.mode();
   if (outcome.mode === 'off') return outcome;
   outcome.events = events.length;

   const secret = await deps.appSecret();
   if (secret) {
      outcome.signature = (await verifyMetaSignature(rawBody, signatureHeader, secret)) ? 'ok' : 'bad';
      if (outcome.signature === 'bad') {
         outcome.notes.push('signature mismatch: post dropped');
         return outcome;
      }
   }

   for (const ev of events) {
      let codes: string[] = [];
      let name: string | null = null;
      if (ev.kind === 'message' && ev.text && ev.mid) {
         const readBack = await deps.readMessage(ev.mid);
         codes = confirmedTypedCodes(ev, readBack);
         name = readBack?.fromName ?? null;
         if (!codes.length) outcome.notes.push(`${tag(ev)}: Meta did not confirm this message, ignored`);
      } else if (outcome.signature === 'ok') {
         for (const code of ev.codes) if (await deps.linkCodeIsOurs(code)) codes.push(code);
         // The proof, before the switch, that links reach our app with their code. Never the code itself.
         if (!codes.length) outcome.notes.push(`${tag(ev)}: link code read, left to SendPulse`);
      } else {
         outcome.notes.push(`${tag(ev)}: code came by link and the post is unsigned (no META_APP_SECRET), ignored`);
      }
      for (const code of codes) {
         const result = await deps.confirm(code, ev.psid, name);
         const fresh = Boolean(result.ok) && !result.already;
         outcome.notes.push(`${tag(ev)}: ${fresh ? 'connected' : result.ok ? 'already connected' : `refused (${result.error ?? 'unknown'})`}`);
         if (!fresh) continue;
         outcome.linked++;
         // 'link': SendPulse's flow sees the same message and answers them. 'full': we answer.
         if (outcome.mode === 'full') await deps.reply(ev.psid, OWN_APP_CONNECTED_TEXT);
         break;
      }
   }
   return outcome;
};

/** The real wiring, for sendpulse-events. `confirm` posts to sendpulse-messenger-verify. */
export const metaLinkDeps = (svc: Svc, confirm: MetaLinkDeps['confirm'], linkCodeIsOurs: MetaLinkDeps['linkCodeIsOurs']): MetaLinkDeps => ({
   mode: async () => {
      const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'messenger_own_app').maybeSingle();
      return ownAppMode((data as { value?: string } | null)?.value);
   },
   appSecret: () => readMetaSecret(svc, 'META_APP_SECRET'),
   readMessage: (mid) => readPageMessage(svc, mid),
   confirm,
   linkCodeIsOurs,
   reply: (psid, text) => sendPageText(svc, psid, text)
});
