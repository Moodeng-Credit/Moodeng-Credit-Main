import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { markZoomSeen } from '../_shared/attendance.ts';
import { postDiscord } from '../_shared/discord.ts';
import { BORROWER_COLUMNS, type BorrowerRow, getAdminChatId, who } from '../_shared/loanAccess.ts';
import { sendAsking } from '../_shared/postedCard.ts';
import { formatCallTimeForTeam } from '../_shared/videoCall.ts';
import { alertCallCheck, checkCallForm } from '../_shared/callFormCheck.ts';
import { summarizeCallTranscript } from '../_shared/callRiskSummary.ts';
import {
   classifyParticipant,
   classifyTranscriptEvent,
   classifyZoomEvent,
   hmacSha256Hex,
   isZoomDownloadUrl,
   MAX_TRANSCRIPT_BYTES,
   pickBooking,
   readTextUpTo,
   type TranscriptEvent,
   verifyZoomSignature,
   vttToText
} from './lib.ts';

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

// Zoom → "is the borrower actually here?", so hosts stop sitting in empty rooms.
//
// Each host (George, Emma) adds a small Zoom Marketplace app to their own Zoom account with Event
// Subscriptions pointing at  …/functions/v1/zoom-webhook?host=george  (or ?host=emma), subscribed to
// participant joined / left / joined waiting room / waiting for host / admitted. That app's Secret
// Token goes in ZOOM_WEBHOOK_SECRET_GEORGE / ZOOM_WEBHOOK_SECRET_EMMA.
//
// verify_jwt is OFF (Zoom can't send a Supabase token); every request is checked against the
// host's Secret Token instead (x-zm-signature), and only records attendance — nothing else.
//   * borrower first shows up (waiting room or call) → admins get "🟢 Maria is here — Join".
//   * joined / left times → the "did they show up?" card says "joined 11:02, stayed 14 min".
//   * any signed event → marks that host's Zoom as wired up, which is what allows
//     video-call-reminders to treat "never joined" as a no-show.
//
// One Zoom account can host several of our hosts' calls (George and Emma share the team account,
// with one app pointed at ?host=emma). Events are matched to bookings by meeting id, never by the
// URL's host, and every matched booking also marks ITS host as wired up — so one app covers all.

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const HOSTS = new Set(['george', 'emma']);

const json = (body: Record<string, unknown>, status = 200) =>
   new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

type BookingRow = BorrowerRow & {
   video_call_host: string | null;
   video_call_starts_at: string | null;
   video_call_timezone: string | null;
   video_call_join_url: string | null;
   video_call_arrived_at: string | null;
   video_call_joined_at: string | null;
};

// A recorded call's transcript is ready: download it (Zoom's one-day download token, sent because the
// app's "Recording transcript completed" subscription has "include download token" ticked), match it to
// the borrower whose call it was, save it, then ask for the AI risk summary. Runs after we've answered
// Zoom (it wants a reply within seconds).
// deno-lint-ignore no-explicit-any
const saveTranscript = async (svc: any, host: string, event: TranscriptEvent) => {
   if (!event.downloadToken) {
      console.error('zoom-webhook: transcript event without a download token — tick "include download token" on the subscription');
      return;
   }
   if (!isZoomDownloadUrl(event.downloadUrl)) {
      let where = 'not a URL';
      try {
         where = new URL(event.downloadUrl).host;
      } catch {
         // keep 'not a URL'
      }
      console.error(`zoom-webhook: transcript link is not on zoom.us (${where}), not downloaded`);
      return;
   }
   const url = `${event.downloadUrl}${event.downloadUrl.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(event.downloadToken)}`;
   const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
   if (!res.ok) {
      console.error(`zoom-webhook: transcript download failed ${res.status}`);
      return;
   }
   const vtt = await readTextUpTo(res, MAX_TRANSCRIPT_BYTES);
   if (vtt === null) {
      console.error('zoom-webhook: transcript is too big, not saved');
      return;
   }
   const transcript = vttToText(vtt);
   if (!transcript.trim()) return;

   const atMs = event.startTime ? Date.parse(event.startTime) : Date.now();
   const { data: rows } = await svc
      .from('users')
      .select('id, video_call_starts_at, video_call_host')
      .eq('video_call_meeting_id', event.meetingId)
      .gt('video_call_starts_at', new Date(atMs - 4 * 60 * 60 * 1000).toISOString())
      .lt('video_call_starts_at', new Date(atMs + 4 * 60 * 60 * 1000).toISOString());
   const booking = pickBooking((rows ?? []) as Array<{ id: string; video_call_starts_at: string | null; video_call_host: string | null }>, atMs);

   const { data: saved, error } = await svc
      .from('call_transcripts')
      .upsert(
         {
            user_id: booking?.id ?? null,
            meeting_id: event.meetingId,
            meeting_uuid: event.meetingUuid,
            call_started_at: event.startTime,
            host: booking?.video_call_host ?? host,
            transcript
         },
         { onConflict: 'meeting_uuid', ignoreDuplicates: true }
      )
      .select('id')
      .maybeSingle();
   if (error) {
      console.error('zoom-webhook: saving transcript failed', error.message);
      return;
   }
   console.log(`zoom-webhook: transcript saved for meeting ${event.meetingId} → ${booking ? `borrower ${booking.id.slice(0, 8)}` : 'no matching booking'}`);
   if (!saved?.id) return;
   // Both AI passes at once (each can take a minute, and this runs on the edge function's clock), then one
   // team alert with the form check and the risk level.
   await Promise.all([checkCallForm(svc, saved.id), summarizeCallTranscript(svc, saved.id)]);
   await alertCallCheck(svc, saved.id);
};

serve(async (req) => {
   if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
   const host = (new URL(req.url).searchParams.get('host') ?? '').toLowerCase();
   const secret = HOSTS.has(host) ? Deno.env.get(`ZOOM_WEBHOOK_SECRET_${host.toUpperCase()}`) ?? '' : '';
   if (!secret || !SUPABASE_URL || !SERVICE_KEY) return json({ error: 'not_configured' }, 404);

   const raw = await req.text();
   let body: Record<string, unknown>;
   try {
      body = JSON.parse(raw);
   } catch {
      return json({ error: 'bad_json' }, 400);
   }
   const event = classifyZoomEvent(body);
   if (body?.event === 'endpoint.url_validation' && event.kind !== 'validation') {
      console.warn('zoom-webhook: validation token refused (not a short plain string)');
   }

   // Zoom's endpoint check when the app is saved: echo the token, hashed with our secret.
   if (event.kind === 'validation') {
      return json({ plainToken: event.plainToken, encryptedToken: await hmacSha256Hex(secret, event.plainToken) });
   }

   const signed = await verifyZoomSignature(
      secret,
      req.headers.get('x-zm-request-timestamp'),
      raw,
      req.headers.get('x-zm-signature'),
      Date.now()
   );
   if (!signed) return json({ error: 'bad_signature' }, 401);

   const svc = createClient(SUPABASE_URL, SERVICE_KEY);
   await markZoomSeen(svc, host);

   const transcriptEvent = classifyTranscriptEvent(body as never);
   if (transcriptEvent) {
      const job = saveTranscript(svc, host, transcriptEvent).catch((err) =>
         console.error('zoom-webhook: transcript failed', err instanceof Error ? err.message : err)
      );
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(job);
      else await job;
      return json({ ok: true, transcript: true });
   }
   if (event.kind === 'ignore') return json({ ok: true });

   const atMs = Date.parse(event.at);
   const { data: rows, error } = await svc
      .from('users')
      .select(
         `${BORROWER_COLUMNS}, video_call_host, video_call_timezone, video_call_join_url, video_call_arrived_at, video_call_joined_at`
      )
      .eq('video_call_meeting_id', event.meetingId)
      .gt('video_call_starts_at', new Date(atMs - 4 * 60 * 60 * 1000).toISOString())
      .lt('video_call_starts_at', new Date(atMs + 4 * 60 * 60 * 1000).toISOString());
   if (error) {
      console.error('zoom-webhook: lookup failed', error.message);
      return json({ ok: true });
   }
   const booking = pickBooking((rows ?? []) as BookingRow[], atMs);
   if (!booking) return json({ ok: true, matched: false });

   // This meeting is one our webhook hears: only then can silence from the borrower mean a no-show.
   await svc.from('users').update({ video_call_zoom_seen_at: event.at }).eq('id', booking.id).is('video_call_zoom_seen_at', null);
   // Shared Zoom account: this booking's host gets its alerts through this app too.
   if (booking.video_call_host && booking.video_call_host !== host && HOSTS.has(booking.video_call_host)) {
      await markZoomSeen(svc, booking.video_call_host);
   }
   // The host coming and going says nothing about the borrower — only the heartbeat above.
   if (event.isHost) return json({ ok: true });
   // Nor does a teammate or a note-taker bot joining (only the host is flagged by Zoom).
   const participantKind = classifyParticipant(event, booking);
   console.log(`zoom-webhook: ${event.kind} "${event.name}" → ${participantKind} (booking ${booking.id.slice(0, 8)})`);
   if (participantKind === 'bot' || participantKind === 'team') return json({ ok: true, ignored: participantKind });

   if (event.kind === 'left') {
      // Only the borrower's own leave time counts; an unknown leaving says nothing about them.
      if (participantKind === 'borrower') await svc.from('users').update({ video_call_left_at: event.at }).eq('id', booking.id);
      return json({ ok: true });
   }

   // First sighting (waiting room or straight in) — claimed conditionally so Zoom's retries or two
   // near-simultaneous events can't ping the admins twice. An unknown participant claims it too: that
   // holds off the automatic no-show (a human decides) without marking anyone as in the call.
   const { data: firstArrival } = await svc
      .from('users')
      .update({ video_call_arrived_at: event.at })
      .eq('id', booking.id)
      .is('video_call_arrived_at', null)
      .select('id')
      .maybeSingle();
   // "Joined" is only ever the borrower.
   let borrowerJoinedNow = false;
   if (event.kind === 'joined' && participantKind === 'borrower') {
      const { data: joined } = await svc
         .from('users')
         .update({ video_call_joined_at: event.at })
         .eq('id', booking.id)
         .is('video_call_joined_at', null)
         .select('id')
         .maybeSingle();
      borrowerJoinedNow = Boolean(joined);
   }

   // Alert on the first sighting, and again when the borrower is confirmed in the call after an
   // earlier sighting (waiting room, or a "maybe" under another name).
   if ((firstArrival || borrowerJoinedNow) && booking.video_call_starts_at) {
      const where = event.kind === 'arrived' ? 'is in the waiting room' : 'just joined the call';
      // Show the Zoom name: when it doesn't match the borrower it's a maybe, and the host can tell.
      const zoomName = event.name.trim() || 'no name';
      const lead =
         participantKind === 'borrower'
            ? firstArrival
               ? `🟢 ${who(booking)} ${where} (Zoom name “${zoomName}”).`
               : `🟢 Confirmed: ${who(booking)} is in the call now (Zoom name “${zoomName}”).`
            : `🟡 Someone ${where} as “${zoomName}”. Maybe ${who(booking)}: the name doesn't match. No automatic no-show; please check.`;
      const hostName = booking.video_call_host === 'emma' ? 'Emma' : booking.video_call_host === 'george' ? 'George' : 'Host';
      const text = [
         lead,
         `Call: ${formatCallTimeForTeam(booking.video_call_starts_at, booking.video_call_timezone)}`,
         `${hostName}, you can join now.`
      ].join('\n');
      try {
         const chat = await getAdminChatId(svc);
         if (chat) {
            // Closed when the call is marked, or 2 hours after it started (closePosts.ts).
            await sendAsking(svc, { kind: 'in_call', ref: booking.id, user: booking.id, extra: { starts: booking.video_call_starts_at } }, chat, text, {
               inlineKeyboard: booking.video_call_join_url ? [[{ text: '🎥 Join the call', url: booking.video_call_join_url }]] : undefined
            });
         }
      } catch (err) {
         console.error('zoom-webhook: telegram failed', err instanceof Error ? err.message : err);
      }
      // Discord can't carry the button, so the link goes in the text (suppressed preview via <…>).
      await postDiscord(
         { content: booking.video_call_join_url ? `${text}\nJoin: <${booking.video_call_join_url}>` : text },
         { prefer: ['DISCORD_BOOKINGS_WEBHOOK_URL'] }
      );
   }

   return json({ ok: true });
});
