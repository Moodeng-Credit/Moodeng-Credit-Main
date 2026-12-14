// Booking the borrower video call on Cal.com: the merged free times, and booking one. Shared by
// calcom-round-robin (the app's booking page, signed-in borrower) and sendpulse-messenger-verify
// (Indonesia's WhatsApp bot, which books for the person behind a linked WhatsApp contact), so both
// book the same way: same hosts, cooldown, Zoom link, saved call, reminders and team alerts.
// Moved here unchanged from calcom-round-robin/index.ts (2026-10-25).
import {
   type BookedCall,
   bookingCooldownUntil,
   clusterSlots,
   dayIsFull,
   dropBusySlots,
   dropFullHostDays,
   dropMorningAfterLateNight,
   hostDayIsFull,
   hostsFreeAt,
   isGoodCallTime,
   isZoomJoinUrl,
   mergeSlots,
   orderHostsToTry,
   pinnedHostAway,
   preferHost,
   PREFERRED_HOST,
   preferSoonSlots,
   recheckRange,
   teamGuests,
   zoomFallbackWarning,
   zoomPaused
} from '../calcom-round-robin/lib.ts';
import { adminUserUrl, OPEN_IN_ADMIN_TEXT } from './adminCards.ts';
import { ATTENDANCE_RESET, meetingIdFromJoinUrl } from './attendance.ts';
import { bookingBotAnswers, loadBookingBotMode } from './bookingBotSwitch.ts';
import { cancelCalBooking } from './calcomCancel.ts';
import { CAL_BASE, CALL_MINUTES, fetchAccountEmail, fetchSlots, resolveEventTypeId } from './calcomSlots.ts';
import { callLessonLine } from './callLesson.ts';
import { changeTimeLinkButton } from './callReschedule.ts';
import { autoRejectForStrikes, loadCallStrikes, logCallEvent, strikeVerdict } from './callStrikes.ts';
import { postDiscord } from './discord.ts';
import { photoCheckLine } from './fbPhotoCheck.ts';
import { fetchGeorgeBusy } from './googleBusy.ts';
import { loadIdStatus, sendIdTelegram } from './idTrack.ts';
import { isOnLinkedHold } from './linkedHoldGate.ts';
import { PAGE_INBOX_URL } from './loanAccess.ts';
import { callInboxFor, isPlaceholderEmail } from './placeholderEmail.ts';
import { needsPreKycGate } from './preKycGate.ts';
import { sendMessengerMessage } from './sendpulse.ts';
import { sendTelegramMessage } from './telegram.ts';
import { testAccountRow } from './testAccount.ts';
import {
   formatCallTime,
   formatCallTimeForTeam,
   newConfirmToken,
   sendBookedMessenger,
   sendMovedSoonerMessenger,
   sendTextReminderAsk
} from './videoCall.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

// What the HTTP handler answers: same bodies and statuses as before the move.
export type CallBookingReply = { status: number; body: Record<string, unknown> };
const reply = (body: Record<string, unknown>, status = 200): CallBookingReply => ({ status, body });

/** The borrower being booked: their id, and their sign-in email (the profile email wins). */
export type CallUser = { id: string; email?: string | null };

const DAYS_AHEAD = 14;

export const HOSTS = [
   { id: 'george', apiKey: Deno.env.get('CALCOM_API_KEY_GEORGE') ?? '' },
   { id: 'emma', apiKey: Deno.env.get('CALCOM_API_KEY_EMMA') ?? '' }
].filter((h) => h.apiKey);

const ymd = (d: Date) => d.toISOString().slice(0, 10);

type Attendee = { name: string; email: string; timeZone: string; language: string };

// Every call should be on Zoom, so ask for it explicitly rather than trusting each host's event
// default (Emma's kept handing out Cal Video links). Cal.com only accepts a location that's on the
// event type, so if a host's event has no Zoom we fall back to their default instead of failing.
const ZOOM_LOCATION = { type: 'integration', integration: 'zoom' };

// Returns the created booking uid, or an error tag. 'taken' means the slot was no longer free.
const createBooking = async (
   apiKey: string,
   eventTypeId: number,
   start: string,
   attendee: Attendee,
   metadata: Record<string, string>,
   guests: string[] = []
): Promise<{ uid: string; joinUrl: string | null } | { error: 'taken' | 'other' }> => {
   for (const location of [ZOOM_LOCATION, null]) {
      const res = await fetch(`${CAL_BASE}/bookings`, {
         method: 'POST',
         headers: { Authorization: `Bearer ${apiKey}`, 'cal-api-version': '2024-08-13', 'Content-Type': 'application/json' },
         body: JSON.stringify({
            start,
            eventTypeId,
            attendee,
            metadata,
            ...(guests.length ? { guests } : {}),
            ...(location ? { location } : {})
         })
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body?.data?.uid) {
         // The meeting's join link: `location` when it's a URL (Zoom / Cal Video), else the older meetingUrl.
         const joinLocation = typeof body.data.location === 'string' && /^https?:\/\//.test(body.data.location) ? body.data.location : null;
         const meetingUrl =
            typeof body.data.meetingUrl === 'string' && /^https?:\/\//.test(body.data.meetingUrl) ? body.data.meetingUrl : null;
         return { uid: body.data.uid as string, joinUrl: joinLocation ?? meetingUrl };
      }
      const msg = String(body?.message ?? body?.error?.message ?? '').toLowerCase();
      if (msg.includes('no longer available') || msg.includes('already') || msg.includes('busy')) return { error: 'taken' };
      if (location)
         console.error(`calcom-round-robin: Zoom location refused (${msg || res.status}) — booking with the host's default location`);
   }
   return { error: 'other' };
};

// Best-effort team alert when a call is booked — on top of the Cal.com calendar invite the hosts
// already get. Posts to Telegram and/or Discord only if their env is set, and never throws into the
// booking flow (a failed ping must not fail the booking).
const notifyTeamBooking = async (
   hostId: string,
   start: string,
   attendee: { name: string; email: string; timeZone: string },
   joinUrl: string | null,
   tgChat: string,
   // deno-lint-ignore no-explicit-any
   borrower?: { svc: any; id: string; username?: string | null; isTest?: boolean | null }
) => {
   let facebookName: string | null = null;
   if (borrower) {
      try {
         const { data } = await borrower.svc.from('users').select('facebook_name').eq('id', borrower.id).maybeSingle();
         facebookName = (data as { facebook_name?: string | null } | null)?.facebook_name ?? null;
      } catch {
         // the photo line still goes out, just without the name
      }
   }
   const text =
      `📅 New Moodeng call booked\nHost: ${hostId}\nWith: ${attendee.name} (${attendee.email})\nWhen: ${formatCallTimeForTeam(start, attendee.timeZone)}` +
      `\nJoin: ${joinUrl ?? 'no link on the booking — check the host’s Cal.com'}` +
      zoomFallbackWarning(joinUrl, hostId) +
      (borrower?.isTest ? '\n🧪 Test account' : '') +
      (borrower ? `\n${photoCheckLine(facebookName)}` : '');

   // tgChat is the admins-only channel (telegram_bot_settings.team_group_chat_id), resolved by the
   // caller — never the lender or support group.
   const tgToken = Deno.env.get('TELEGRAM_BOT_TOKEN') || Deno.env.get('TELEGRAM_API_TOKEN');
   if (tgToken && tgChat) {
      try {
         // 🔄 Change time: opens the booking's Cal.com reschedule page via calcom-webhook (callReschedule.ts).
         // 🧪 Test account?: one tap (+ confirm) marks a team test booking (testAccount.ts).
         // aboutUserIds: the text names them by name + email only, so the Facebook line needs the id.
         await sendTelegramMessage(tgChat, text, {
            ...(borrower
               ? {
                    inlineKeyboard: [
                       [await changeTimeLinkButton(borrower.id), { text: '💬 Open Page inbox', url: PAGE_INBOX_URL }],
                       ...testAccountRow(borrower.id, borrower.isTest)
                    ]
                 }
               : {}),
            ...(borrower ? { aboutUserIds: [borrower.id] } : {})
         });
      } catch (err) {
         console.error('calcom-round-robin: telegram booking notify failed', err);
      }
   }

   // Prefers a dedicated bookings channel, falls back to the shared team channel (DISCORD_TEAM_WEBHOOK_URL).
   // Remembered under the borrower's loan_access ref: edited to SHOWED UP / NO-SHOW / APPROVED.
   await postDiscord(
      { content: borrower ? `${text}\n${OPEN_IN_ADMIN_TEXT}: <${adminUserUrl(borrower.id, borrower.username)}>` : text },
      {
         prefer: ['DISCORD_BOOKINGS_WEBHOOK_URL'],
         ...(borrower ? { ref: { svc: borrower.svc, kind: 'loan_access', refId: borrower.id } } : {})
      }
   );
};

// George 2026-11-30: "emma can do meetings while i do meetings at the same time". The other
// cofounder used to be invited as a Cal.com guest on every call, which put the call on their
// calendar and made them look busy then. Off now, so both hosts can take calls at the same time.
const INVITE_TEAM_GUESTS = false;
const guestsFor = (hostId: string, emailsByHost: Record<string, string | null>, attendeeEmail: string): string[] =>
   INVITE_TEAM_GUESTS ? teamGuests(hostId, emailsByHost, attendeeEmail) : [];

// Start times of everyone else's booked calls between `from` and `to` (test accounts and the
// borrower's own booking left out — a rebook replaces theirs). Feeds the daily cap and clustering;
// never sent to the borrower.
const bookedCalls = async (svc: Svc, userId: string, from: string, to: string): Promise<BookedCall[]> => {
   const { data, error } = await svc
      .from('users')
      .select('video_call_starts_at, video_call_host')
      .not('video_call_booking_uid', 'is', null)
      .gte('video_call_starts_at', from)
      .lt('video_call_starts_at', to)
      .or('is_test.is.null,is_test.eq.false')
      .neq('id', userId);
   if (error) console.error('calcom-round-robin: could not read booked calls', error.message);
   return ((data ?? []) as Array<{ video_call_starts_at: string | null; video_call_host: string | null }>)
      .filter((r) => Boolean(r.video_call_starts_at))
      .map((r) => ({ start: r.video_call_starts_at as string, host: r.video_call_host ?? PREFERRED_HOST }));
};

// The "You're booked" message offers the Messenger bot's questions ("type QUESTIONS") to people the bot
// answers who haven't answered them in the last 30 days (a bot booking already has). Best-effort: false on error.
// Text reminders are on, we could text them (they book in Manila time) and we have no number yet.
const wantsTextReminderAsk = async (svc: Svc, userId: string): Promise<boolean> => {
   try {
      const { data } = await svc.rpc('call_sms_status', { p_user: userId });
      const s = (data ?? {}) as { enabled?: boolean; eligible?: boolean; number?: string | null };
      return s.enabled === true && s.eligible === true && !s.number;
   } catch {
      return false;
   }
};

const offerBotQuestions = async (svc: Svc, userId: string): Promise<boolean> => {
   try {
      const since = new Date(Date.now() - 30 * 86400000).toISOString();
      const [mode, { data: u }, { data: done }] = await Promise.all([
         loadBookingBotMode(svc),
         svc.from('users').select('is_test').eq('id', userId).maybeSingle(),
         svc
            .from('booking_bot_answers')
            .select('id')
            .eq('user_id', userId)
            .in('kind', ['answers', 'held_off'])
            .gte('created_at', since)
            .limit(1)
      ]);
      return bookingBotAnswers(mode, (u as { is_test?: boolean | null } | null)?.is_test) && !(done ?? []).length;
   } catch {
      return false;
   }
};

type Resolved = Array<{ id: string; apiKey: string; eventTypeId: number }>;

// No Cal Video (George, 2026-11-14): hosts whose last booking came back without a Zoom link are left out
// for a while (lib.ts zoomPaused). Both cofounders' Cal.com on the one support@ Zoom login knock each
// other's connection out — each needs their own Zoom login.
const zoomKey = (hostId: string) => `zoom_broken_${hostId}`;
const zoomPausedHosts = async (svc: Svc): Promise<Set<string>> => {
   const { data, error } = await svc
      .from('telegram_bot_settings')
      .select('key, value')
      .in(
         'key',
         HOSTS.map((h) => zoomKey(h.id))
      );
   if (error) console.error('calcom-round-robin: could not read Zoom pauses', error.message);
   const now = Date.now();
   return new Set(
      ((data ?? []) as Array<{ key: string; value: string | null }>)
         .filter((r) => zoomPaused(r.value, now))
         .map((r) => r.key.replace(/^zoom_broken_/, ''))
   );
};
const pauseHostZoom = async (svc: Svc, hostId: string, joinUrl: string | null) => {
   const { error } = await svc
      .from('telegram_bot_settings')
      .upsert({ key: zoomKey(hostId), value: new Date().toISOString() }, { onConflict: 'key' });
   if (error) console.error('calcom-round-robin: could not save Zoom pause', error.message);
   const name = hostId === 'george' ? 'George' : 'Emma';
   const text =
      `⚠️ ${name}'s Zoom is disconnected in Cal.com — a booking came back ${joinUrl ? 'on Cal Video' : 'with no link'}, so it was cancelled and the borrower moved to a Zoom host (or asked to pick another time).\n` +
      `${name}'s times are hidden for 3 hours, then tried again automatically.\n` +
      `Fix: ${name}'s Cal.com → Settings → Apps → Zoom → reconnect with ${name}'s OWN Zoom login. Both Cal.coms on the shared support@ Zoom is why it keeps dropping.`;
   const tgToken = Deno.env.get('TELEGRAM_BOT_TOKEN') || Deno.env.get('TELEGRAM_API_TOKEN');
   const { data: setting } = await svc.from('telegram_bot_settings').select('value').eq('key', 'team_group_chat_id').maybeSingle();
   const chat = Deno.env.get('TELEGRAM_TEAM_GROUP_CHAT_ID') || ((setting as { value?: string } | null)?.value ?? '');
   if (tgToken && chat) {
      try {
         await fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: chat, text })
         });
      } catch (err) {
         console.error('calcom-round-robin: Zoom alert failed', err);
      }
   }
   await postDiscord({ content: text }, { prefer: ['DISCORD_BOOKINGS_WEBHOOK_URL'] });
};

// Time off (George 2026-11-20: "place all calls from Saturday until Monday under George"): the
// telegram_bot_settings `call_blocks` JSON list [{host: 'emma'|'george'|'all', from, to}] hides that
// host's times inside each window — in the list, and again when booking. Past windows are ignored.
type CallBlock = { host: string; from: string; to: string };
export const loadCallBlocks = async (svc: Svc): Promise<CallBlock[]> => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'call_blocks').maybeSingle();
   const raw = (data as { value?: string | null } | null)?.value;
   if (!raw) return [];
   try {
      const list = JSON.parse(raw);
      const now = Date.now();
      return (Array.isArray(list) ? list : []).filter(
         (b): b is CallBlock => b && typeof b.host === 'string' && !Number.isNaN(Date.parse(b.from)) && Date.parse(b.to) > now
      );
   } catch {
      console.error('calcom-round-robin: call_blocks is not valid JSON — ignored');
      return [];
   }
};
export const blocksFor = (blocks: CallBlock[], hostId: string) =>
   blocks.filter((b) => b.host === 'all' || b.host === hostId).map((b) => ({ start: b.from, end: b.to }));

const eitherHostOn = async (svc: Svc): Promise<boolean> => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'calls_either_host').maybeSingle();
   return String((data as { value?: unknown } | null)?.value ?? '').toLowerCase() === 'true';
};

// Each host's event type, the pinned host, and the no-show cooldown: a reply to send back, or the hosts.
const prepare = async (svc: Svc, user: CallUser, pin?: string | null): Promise<CallBookingReply | { resolved: Resolved }> => {
   // Rejected is final (George, 2026-11-11): no times, no booking, on any channel — the app, the
   // Messenger bot and WhatsApp all come through here. An admin's /reopen lets them back in.
   const { data: access } = await svc.from('users').select('loan_access_status').eq('id', user.id).maybeSingle();
   if ((access as { loan_access_status?: string | null } | null)?.loan_access_status === 'rejected') {
      return reply({ ok: false, error: 'rejected', slots: [] });
   }
   // 2 missed calls (or 3 reschedules) and never attended: rejected automatically and told why
   // (callStrikes.ts) — also catches people who got there before the rule existed.
   if (await autoRejectForStrikes(svc, user.id)) return reply({ ok: false, error: 'rejected', slots: [] });
   // One new borrower per home (linkedHold.ts): someone they live with is still new → no times yet.
   if (await isOnLinkedHold(svc, user.id)) return reply({ ok: false, error: 'on_hold', slots: [] });

   // Resolve each host's event type id once per request.
   const resolved: Array<{ id: string; apiKey: string; eventTypeId: number }> = [];
   for (const host of HOSTS) {
      const eid = await resolveEventTypeId(host.apiKey);
      if (eid) resolved.push({ ...host, eventTypeId: eid });
   }
   if (resolved.length === 0) return reply({ error: 'no_events' }, 500);

   // Either cofounder (George, 2026-10-29): a time is offered when Emma OR George is free in their
   // own Cal.com (each copied nightly from their Calendly), and booked on Emma's when both are
   // (preferHost). The other cofounder is still invited as a guest. A request can pin one host.
   // Until telegram_bot_settings `calls_either_host` is 'true' (George's Cal.com needs Zoom first,
   // or his calls get Cal Video links), every call stays on Emma's calendar as before.
   // A pinned host who's away most of the next 2 days gives way to every host (pinnedHostAway).
   if (pin && pinnedHostAway(blocksFor(await loadCallBlocks(svc), pin), Date.now())) pin = null;
   if (!pin && !(await eitherHostOn(svc))) pin = 'emma';
   if (pin) {
      const pinned = resolved.filter((h) => h.id === pin);
      if (pinned.length > 0) resolved.splice(0, resolved.length, ...pinned);
      else console.error(`calcom-round-robin: host '${pin}' not configured — using every host`);
   }
   const paused = await zoomPausedHosts(svc);
   if (paused.size) {
      const usable = resolved.filter((h) => !paused.has(h.id));
      if (usable.length === 0) return reply({ ok: false, error: 'no_zoom', slots: [] });
      resolved.splice(0, resolved.length, ...usable);
   }

   // Two strikes: repeat no-shows wait a week before they can take another slot from the hosts.
   // Gated flows record a no-show on the access request; the open flow only on the user, so both
   // are counted (public.video_call_no_shows logs every open-flow no-show).
   const [{ data: strikes }, { data: openFlowStrikes }] = await Promise.all([
      svc.from('loan_access_requests').select('decided_at').eq('user_id', user.id).eq('status', 'no_show'),
      svc.from('video_call_no_shows').select('recorded_at').eq('user_id', user.id).eq('active', true).eq('kind', 'no_show')
   ]);
   const cooldownUntil = bookingCooldownUntil(
      [
         ...((strikes ?? []) as Array<{ decided_at: string | null }>).map((r) => r.decided_at),
         ...((openFlowStrikes ?? []) as Array<{ recorded_at: string | null }>).map((r) => r.recorded_at)
      ],
      Date.now()
   );
   if (cooldownUntil) {
      return reply({ ok: false, error: 'cooldown', until: cooldownUntil, slots: [] });
   }

   return { resolved };
};

/** Free call times for this borrower (empty during a no-show cooldown). */
export const listCallSlots = async (
   svc: Svc,
   user: CallUser,
   timeZone: string,
   pin?: string | null,
   includeAll = false
): Promise<CallBookingReply> => {
   const prepared = await prepare(svc, user, pin);
   if ('status' in prepared) return prepared;
   const { resolved } = prepared;
   // From yesterday's UTC date: Cal.com reads date-only bounds in the borrower's zone, and it
   // never returns past times anyway — so this can't lose "later today" for anyone.
   const start = ymd(new Date(Date.now() - 86400000));
   const end = ymd(new Date(Date.now() + DAYS_AHEAD * 86400000));
   const [perHost, georgeBusy, bookedList, blocks] = await Promise.all([
      Promise.all(resolved.map((h) => fetchSlots(h.apiKey, h.eventTypeId, start, end, timeZone))),
      fetchGeorgeBusy(svc, new Date().toISOString(), new Date(Date.now() + (DAYS_AHEAD + 1) * 86400000).toISOString()),
      bookedCalls(
         svc,
         user.id,
         new Date(Date.now() - 86400000).toISOString(),
         new Date(Date.now() + (DAYS_AHEAD + 2) * 86400000).toISOString()
      ),
      loadCallBlocks(svc)
   ]);
   // Max DAILY_CALL_CAP calls a Bangkok day, and on a day that has calls only the times around them (the
   // nearest ones ⭐ recommended), so calls come in one block. `recommended` is a subset of `slots`.
   // George's own Google busy times only take away George's times; Emma's stand on their own.
   // A host who already has their HOST_DAILY_CAP calls that day drops out (Emma full → George's times).
   const booked = bookedList.map((b) => b.start);
   const hostSlots = perHost.map((slots, i) =>
      dropFullHostDays(
         resolved[i].id,
         dropBusySlots(
            resolved[i].id === 'george' ? dropBusySlots(slots, georgeBusy, CALL_MINUTES) : slots,
            blocksFor(blocks, resolved[i].id),
            CALL_MINUTES
         ),
         bookedList
      )
   );
   const free = mergeSlots(hostSlots);
   const emmaIndex = resolved.findIndex((h) => h.id === PREFERRED_HOST);
   // Evenings and weekend days lead as ⭐ (isGoodCallTime); late-night bookers get nothing before noon.
   const clustered = clusterSlots(
      dropMorningAfterLateNight(free, Date.now(), timeZone),
      booked,
      emmaIndex >= 0 ? hostSlots[emmaIndex] : [],
      (s) => isGoodCallTime(s, timeZone)
   );
   const slots = preferSoonSlots(clustered.slots, Date.now());
   const offered = new Set(slots);
   // includeAll (admin preview only): also every free time over the next two weeks, before the soonest-first cut.
   // Who would take each time (Emma when both are free), for "with Emma" / "with George" labels.
   const byHost = Object.fromEntries(resolved.map((h, i) => [h.id, hostSlots[i]]));
   const hosts = Object.fromEntries(slots.map((s) => [s, preferHost(hostsFreeAt(s, byHost))[0] ?? null]));
   return reply({
      slots,
      recommended: clustered.recommended.filter((s) => offered.has(s)),
      hosts,
      ...(includeAll ? { all: clustered.slots } : {})
   });
};

/** Books `startRaw` for this borrower and saves it on their account (see the comments inside). */
export const bookCall = async (
   svc: Svc,
   user: CallUser,
   startRaw: string | null | undefined,
   timeZone: string,
   pin?: string | null
): Promise<CallBookingReply> => {
   // Indonesia track: the call is the last step — everything before it must be done first.
   const idStatus = await loadIdStatus(svc, user.id);
   if (idStatus?.market === 'ID' && idStatus.readyForCall !== true) {
      return reply({ ok: false, error: 'ID_ONBOARDING_INCOMPLETE', next: idStatus.next ?? null }, 409);
   }
   const prepared = await prepare(svc, user, pin);
   if ('status' in prepared) return prepared;
   const { resolved } = prepared;
   // Slots arrive with the borrower's offset (…T07:00:00.000+08:00); book and store the instant in
   // UTC so Cal.com, the database and every reminder agree on one unambiguous time.
   const startMs = startRaw ? Date.parse(startRaw) : NaN;
   if (Number.isNaN(startMs)) return reply({ error: 'missing_start' }, 400);
   if (startMs <= Date.now()) return reply({ ok: false, error: 'slot_taken' });
   const start = new Date(startMs).toISOString();

   // The daily cap, again here: the list may be stale, or the request made by hand.
   const dayCalls = await bookedCalls(svc, user.id, new Date(startMs - 86400000).toISOString(), new Date(startMs + 86400000).toISOString());
   if (
      dayIsFull(
         start,
         dayCalls.map((b) => b.start)
      )
   )
      return reply({ ok: false, error: 'day_full' });

   // Re-check who's actually free at this instant right now (availability may have moved).
   const range = recheckRange(start);
   const perHostMap: Record<string, string[]> = {};
   await Promise.all(
      resolved.map(async (h) => {
         perHostMap[h.id] = await fetchSlots(h.apiKey, h.eventTypeId, range.from, range.to, timeZone);
      })
   );
   let free = hostsFreeAt(start, perHostMap);
   // George only counts as free when his Google Calendar is clear too.
   if (free.includes('george')) {
      const georgeBusy = await fetchGeorgeBusy(svc, start, new Date(startMs + CALL_MINUTES * 60000).toISOString());
      if (dropBusySlots([start], georgeBusy, CALL_MINUTES).length === 0) free = free.filter((h) => h !== 'george');
   }
   // Time off (call_blocks): a host away at this instant isn't free, whatever Cal.com says.
   const blocks = await loadCallBlocks(svc);
   free = free.filter((h) => dropBusySlots([start], blocksFor(blocks, h), CALL_MINUTES).length > 0);
   // A host already at their daily limit isn't free either (Emma's 10 → George).
   free = free.filter((h) => !hostDayIsFull(h, start, dayCalls));
   if (free.length === 0) return reply({ ok: false, error: 'slot_taken' });

   const { data: prof } = await svc
      .from('users')
      .select(
         'email, display_name, username, video_call_booking_uid, video_call_starts_at, video_call_host, video_call_scheduled_at, video_call_outcome, is_test'
      )
      .eq('id', user.id)
      .maybeSingle();
   // One booking per person: a quick double-book is refused, and booking again replaces the old
   // slot (cancelled on Cal.com once the new one is made), so nobody can hold every slot.
   if (prof?.video_call_scheduled_at && Date.now() - Date.parse(prof.video_call_scheduled_at) < 60_000) {
      return reply({ ok: false, error: 'too_fast' });
   }
   // Booking again counts as a reschedule: the 3rd is refused and they're rejected automatically.
   const strikes = await loadCallStrikes(svc, user.id);
   const rebook = { extraReschedule: strikes.bookings > 0 };
   if (strikeVerdict(strikes, rebook) && (await autoRejectForStrikes(svc, user.id, rebook))) {
      return reply({ ok: false, error: 'rejected', slots: [] });
   }
   const previousBooking =
      prof?.video_call_booking_uid && prof.video_call_starts_at && Date.parse(prof.video_call_starts_at) > Date.now()
         ? { uid: prof.video_call_booking_uid as string, host: (prof.video_call_host as string | null) ?? null }
         : null;
   const signInEmail = prof?.email || user.email;
   if (!signInEmail) return reply({ ok: false, error: 'no_email' });
   // A made-up sign-up address (phone, guest, Telegram…) would bounce Cal.com's invite: use our call inbox.
   const email = isPlaceholderEmail(signInEmail) ? callInboxFor(user.id) : signInEmail;
   const attendee: Attendee = { name: prof?.display_name || prof?.username || 'Moodeng borrower', email, timeZone, language: 'en' };

   // Every configured host (not just the pinned/free ones), so the other cofounder is always invited.
   const emailsByHost: Record<string, string | null> = {};
   await Promise.all(
      HOSTS.map(async (h) => {
         emailsByHost[h.id] = await fetchAccountEmail(h.apiKey);
      })
   );

   // Emma first when she's free, then the seeded order; the next one is tried if the first races and loses the slot.
   let zoomFailed = false;
   for (const hostId of preferHost(orderHostsToTry(free, `${user.id}:${start}`))) {
      const host = resolved.find((h) => h.id === hostId);
      if (!host) continue;
      const metadata = { moodeng_user_id: user.id, moodeng_host: hostId };
      const guests = guestsFor(hostId, emailsByHost, email);
      let result = await createBooking(host.apiKey, host.eventTypeId, start, attendee, metadata, guests);
      // The guest invite is a nice-to-have: if Cal.com refuses it, book the borrower without it.
      if ('error' in result && result.error === 'other' && guests.length) {
         console.error('calcom-round-robin: booking with team guests failed — retrying without them');
         result = await createBooking(host.apiKey, host.eventTypeId, start, attendee, metadata);
      }
      // Cal Video (or no link) means this host's Zoom is broken: undo it, pause them, try the next free host.
      if ('uid' in result && !isZoomJoinUrl(result.joinUrl)) {
         console.error(`calcom-round-robin: ${hostId} booking came back without Zoom (${result.joinUrl ?? 'no link'}) — cancelling`);
         const undone = await cancelCalBooking(hostId, result.uid, 'Zoom link could not be created — rebooking on Zoom.');
         if (!undone) console.error(`calcom-round-robin: could not cancel non-Zoom booking ${result.uid}`);
         await pauseHostZoom(svc, hostId, result.joinUrl);
         zoomFailed = true;
         continue;
      }
      if ('uid' in result) {
         // Source of truth: we made the booking, so stamp the gate directly (the signed webhook
         // will also fire and land on the same values).
         const confirmToken = newConfirmToken();
         // "Attended" normally sticks (one call is all a borrower needs) — except for someone the
         // pre-KYC gate is holding: they must attend this new call, and a kept 'attended' skipped
         // its reminders, the team's call cards and the admin panel's buttons.
         const keepAttended = prof?.video_call_outcome === 'attended' && !(await needsPreKycGate(svc, user.id));
         const { data: booked } = await svc
            .from('users')
            .update({
               video_call_scheduled_at: new Date().toISOString(),
               video_call_host: hostId,
               video_call_starts_at: start,
               video_call_booking_uid: result.uid,
               video_call_timezone: timeZone,
               video_call_join_url: result.joinUrl,
               // Lets zoom-webhook match "participant joined" events to this booking.
               video_call_meeting_id: meetingIdFromJoinUrl(result.joinUrl),
               ...ATTENDANCE_RESET,
               // Fresh booking → restart the reminder ladder (see video-call-reminders) and
               // clear the last call's confirm/attendance. "Attended" is never cleared: the call
               // is a one-time thing, so a borrower who already showed up keeps that for good.
               video_call_reminder_stage: 0,
               video_call_confirm_token: confirmToken,
               video_call_confirmed_at: null,
               ...(keepAttended ? {} : { video_call_outcome: null, video_call_outcome_at: null })
            })
            .eq('id', user.id)
            .select(
               'messenger_psid, video_call_host, video_call_starts_at, video_call_timezone, video_call_join_url, video_call_confirm_token, video_call_confirmed_at, video_call_booking_uid'
            )
            .maybeSingle();
         await logCallEvent(svc, user.id, 'booked', start);
         // Indonesia track: the confirmation on Telegram, in WIB, with the join link.
         if (idStatus?.market === 'ID') {
            await sendIdTelegram(svc, user.id, 'call_booked', {
               callAt: start,
               joinUrl: booked?.video_call_join_url ?? result.joinUrl ?? null
            });
         }
         // Messenger confirmation with the "✅ I'll be there" button — best-effort, never blocks.
         let messengerSent = false;
         if (booked) {
            // "3 things to know before your call" (switch call_lesson): a line while it's on for them and not played yet.
            const sent = await sendBookedMessenger(booked, await offerBotQuestions(svc, user.id), await callLessonLine(svc, user.id));
            messengerSent = sent.ok;
            if (!sent.ok) console.log('calcom-round-robin: messenger confirmation skipped:', sent.reason);
            // No mobile number on file (they didn't sign up by phone): ask for one, for the text reminder.
            if (sent.ok && (await wantsTextReminderAsk(svc, user.id))) {
               const asked = await sendTextReminderAsk(booked);
               if (!asked.ok) console.log('calcom-round-robin: text reminder ask skipped:', asked.reason);
            }
         }
         // Bookings go to the call-changes ("rearrange meetings") group with their 🔄 Change time
         // button; the team group only until that group is set.
         const { data: callChanges } = await svc
            .from('telegram_bot_settings')
            .select('value')
            .eq('key', 'call_changes_chat_id')
            .maybeSingle();
         let teamChat = (callChanges as { value?: string } | null)?.value || Deno.env.get('TELEGRAM_TEAM_GROUP_CHAT_ID') || '';
         if (!teamChat) {
            const { data: setting } = await svc.from('telegram_bot_settings').select('value').eq('key', 'team_group_chat_id').maybeSingle();
            teamChat = (setting as { value?: string } | null)?.value ?? '';
         }
         await notifyTeamBooking(hostId, start, attendee, result.joinUrl, teamChat, {
            svc,
            id: user.id,
            username: prof?.username,
            isTest: prof?.is_test
         });
         // Free the slot they had before. Our row already points at the new booking, so the cancel
         // webhook for the old uid matches nothing and sends no "your call was cancelled".
         if (previousBooking && previousBooking.uid !== result.uid) {
            const cancelled = await cancelCalBooking(previousBooking.host, previousBooking.uid, 'Rebooked to a new time.');
            if (!cancelled) console.error(`calcom-round-robin: could not cancel previous booking ${previousBooking.uid}`);
         }
         return reply({ ok: true, host: hostId, start, messenger: messengerSent });
      }
      if (result.error !== 'taken') break;
   }
   // Only Cal Video was on offer at that time: they pick another (the paused host's times are gone now).
   if (zoomFailed) console.error('calcom-round-robin: no Zoom host free at that time — asking for another');
   return reply({ ok: false, error: 'slot_taken' });
};

/**
 * Move a borrower's booked call to another host at the SAME time (admin: calcom-round-robin
 * { action: 'move_host', user_id, host }). Books it on the new host's Cal.com (Zoom only), points
 * the user's row at it (confirm state and reminders kept), then cancels the old booking. The borrower
 * gets Cal.com's emails (new invite + the old one cancelled); every reminder carries the new link.
 * With `start` it's a move to a NEW time too (moveCallToHostAt).
 */
export const moveCallToHost = async (
   svc: Svc,
   userId: string,
   toHost: string,
   newStart?: string | null
): Promise<{ ok: boolean; summary: string }> => {
   if (newStart) return moveCallToHostAt(svc, userId, toHost, newStart);
   const host = HOSTS.find((h) => h.id === toHost);
   if (!host) return { ok: false, summary: `Host ${toHost} not configured.` };
   const { data: u } = await svc
      .from('users')
      .select(
         'id, email, display_name, username, messenger_psid, video_call_booking_uid, video_call_starts_at, video_call_host, video_call_timezone'
      )
      .eq('id', userId)
      .maybeSingle();
   if (!u?.video_call_booking_uid || !u.video_call_starts_at || Date.parse(u.video_call_starts_at) <= Date.now())
      return { ok: false, summary: 'No upcoming call.' };
   const who = u.username ? `@${u.username}` : u.display_name || u.id;
   if (u.video_call_host === toHost) return { ok: true, summary: `${who} is already with ${toHost}.` };
   const eventTypeId = await resolveEventTypeId(host.apiKey);
   if (!eventTypeId) return { ok: false, summary: `No event type for ${toHost}.` };
   const start = new Date(Date.parse(u.video_call_starts_at)).toISOString();
   const timeZone = u.video_call_timezone || 'Asia/Manila';
   const signInEmail = u.email as string | null;
   if (!signInEmail) return { ok: false, summary: `${who} has no email.` };
   const email = isPlaceholderEmail(signInEmail) ? callInboxFor(u.id) : signInEmail;
   const attendee: Attendee = { name: u.display_name || u.username || 'Moodeng borrower', email, timeZone, language: 'en' };
   const emailsByHost: Record<string, string | null> = {};
   await Promise.all(HOSTS.map(async (h) => (emailsByHost[h.id] = await fetchAccountEmail(h.apiKey))));
   const metadata = { moodeng_user_id: u.id, moodeng_host: toHost };
   const guests = guestsFor(toHost, emailsByHost, email);
   // A move that already cancelled the old booking but couldn't book the new host leaves the row on
   // `moving-<uid>`: a second try just books (there's nothing left to cancel).
   const resumed = String(u.video_call_booking_uid).startsWith('moving-');
   const oldUid = resumed ? String(u.video_call_booking_uid).slice('moving-'.length) : (u.video_call_booking_uid as string);
   const oldHost = (u.video_call_host as string | null) ?? 'emma';
   const book = async () => {
      let r = await createBooking(host.apiKey, eventTypeId, start, attendee, metadata, guests);
      if ('error' in r && r.error === 'other' && guests.length)
         r = await createBooking(host.apiKey, eventTypeId, start, attendee, metadata);
      return r;
   };
   // The cancelled call's invite lingers on the new host's calendar for a while (3s wasn't enough,
   // 2026-11-20), so wait until Cal.com itself offers the new host that exact time — up to ~80s.
   const waitUntilFree = async () => {
      const day = start.slice(0, 10);
      const next = new Date(Date.parse(start) + 86400000).toISOString().slice(0, 10);
      for (let i = 0; i < 10; i++) {
         const slots = await fetchSlots(host.apiKey, eventTypeId, day, next, 'UTC');
         if (slots.some((s) => Date.parse(s) === Date.parse(start))) return true;
         await new Promise((r) => setTimeout(r, 8000));
      }
      return false;
   };
   let result = resumed ? (await waitUntilFree(), await book()) : await book();
   let oldCancelled = resumed;
   // Older calls have the other cofounder as a guest, so the old booking itself can make the new host look busy
   // at that time. Free it first, then book; if the new host still can't take it, put it back on the old host.
   if (!resumed && 'error' in result && result.error === 'taken') {
      // Point the row away from the old uid first, so Cal.com's cancel webhook matches nobody and the
      // borrower isn't told "your call was cancelled".
      await svc
         .from('users')
         .update({ video_call_booking_uid: `moving-${oldUid}` })
         .eq('id', u.id);
      oldCancelled = await cancelCalBooking(
         oldHost,
         oldUid,
         `Same time — moving to ${toHost === 'george' ? 'George' : 'Emma'}. A new invite is on its way.`
      );
      if (!oldCancelled) await svc.from('users').update({ video_call_booking_uid: oldUid }).eq('id', u.id);
      if (oldCancelled) {
         await waitUntilFree();
         result = await book();
         if ('error' in result) {
            const back = HOSTS.find((h) => h.id === oldHost);
            const backType = back ? await resolveEventTypeId(back.apiKey) : null;
            const restored =
               back && backType
                  ? await createBooking(
                       back.apiKey,
                       backType,
                       start,
                       attendee,
                       { moodeng_user_id: u.id, moodeng_host: oldHost },
                       guestsFor(oldHost, emailsByHost, email)
                    )
                  : null;
            if (restored && 'uid' in restored) {
               await svc
                  .from('users')
                  .update({
                     video_call_booking_uid: restored.uid,
                     video_call_join_url: restored.joinUrl,
                     video_call_meeting_id: meetingIdFromJoinUrl(restored.joinUrl)
                  })
                  .eq('id', u.id);
               return {
                  ok: false,
                  summary: `${who}: ${toHost} couldn't take it even after freeing the slot — rebooked with ${oldHost} at the same time (new link ${restored.joinUrl}).`
               };
            }
            return {
               ok: false,
               summary: `⚠️ ${who}: old ${oldHost} booking cancelled but ${toHost} couldn't take it and re-booking ${oldHost} failed — rebook them by hand.`
            };
         }
      }
   }
   if ('error' in result)
      return {
         ok: false,
         summary: `${who}: ${toHost} isn't free at that time in Cal.com (${result.error}) — open those hours in Cal.com first.`
      };
   if (!isZoomJoinUrl(result.joinUrl)) {
      await cancelCalBooking(toHost, result.uid, 'Zoom link could not be created.');
      return {
         ok: false,
         summary: `${who}: ${toHost}'s booking came back without Zoom — reconnect Zoom in Cal.com.${oldCancelled ? ' ⚠️ Old booking already cancelled — rebook them by hand.' : ' Call left as it was.'}`
      };
   }
   const { error } = await svc
      .from('users')
      .update({
         video_call_host: toHost,
         video_call_booking_uid: result.uid,
         video_call_join_url: result.joinUrl,
         video_call_meeting_id: meetingIdFromJoinUrl(result.joinUrl)
      })
      .eq('id', u.id);
   if (error) return { ok: false, summary: `${who}: booked on ${toHost} but saving failed (${error.message}) — check by hand.` };
   const cancelled =
      oldCancelled ||
      (await cancelCalBooking(
         oldHost,
         oldUid,
         `Same time — moved to ${toHost === 'george' ? 'George' : 'Emma'}. Use the new invite's link.`
      ));
   // The old Zoom link is dead now, and a placeholder-email borrower never sees Cal.com's new invite.
   const told = await sendMessengerMessage(u.messenger_psid, {
      text: `🔗 Your Moodeng call is still ${formatCallTime(start, u.video_call_timezone)} — but it has a NEW Zoom link. Please use this one:\n${result.joinUrl}`
   });
   return {
      ok: true,
      summary: `🔀 ${who}'s call (${formatCallTimeForTeam(start, 'Asia/Bangkok')}) moved ${oldHost} → ${toHost}. New link: ${result.joinUrl}${told.ok ? ' (sent on Messenger)' : ' ⚠️ new link NOT sent on Messenger'}${cancelled ? '' : `\n⚠️ Old ${oldHost} booking NOT cancelled — cancel ${oldUid} in Cal.com.`}`
   };
};

/**
 * The team moves a borrower's call to another host AND a new time (admin: move_host with `start`;
 * George 2026-11-20: referred borrowers stuck on Tuesday while Emma was away → George on Saturday).
 * Books the new host first (nothing changes if that fails), points the row at it with a fresh ✅ ask
 * and reminder ladder, cancels the old booking, and tells them on Messenger. Logged as 'team_moved',
 * so it never counts as the borrower rescheduling.
 */
const moveCallToHostAt = async (svc: Svc, userId: string, toHost: string, newStart: string): Promise<{ ok: boolean; summary: string }> => {
   const host = HOSTS.find((h) => h.id === toHost);
   if (!host) return { ok: false, summary: `Host ${toHost} not configured.` };
   const startMs = Date.parse(newStart);
   if (Number.isNaN(startMs) || startMs < Date.now() + 30 * 60_000)
      return { ok: false, summary: 'start must be a valid time at least 30 min from now.' };
   const start = new Date(startMs).toISOString();
   const { data: u } = await svc
      .from('users')
      .select(
         'id, email, display_name, username, messenger_psid, video_call_booking_uid, video_call_starts_at, video_call_host, video_call_timezone'
      )
      .eq('id', userId)
      .maybeSingle();
   if (!u?.video_call_booking_uid || !u.video_call_starts_at || Date.parse(u.video_call_starts_at) <= Date.now())
      return { ok: false, summary: 'No upcoming call.' };
   const who = u.username ? `@${u.username}` : u.display_name || u.id;
   if (String(u.video_call_booking_uid).startsWith('moving-'))
      return { ok: false, summary: `${who}: a same-time move is half done — finish it first.` };
   const eventTypeId = await resolveEventTypeId(host.apiKey);
   if (!eventTypeId) return { ok: false, summary: `No event type for ${toHost}.` };
   const timeZone = u.video_call_timezone || 'Asia/Manila';
   const signInEmail = u.email as string | null;
   if (!signInEmail) return { ok: false, summary: `${who} has no email.` };
   const email = isPlaceholderEmail(signInEmail) ? callInboxFor(u.id) : signInEmail;
   const attendee: Attendee = { name: u.display_name || u.username || 'Moodeng borrower', email, timeZone, language: 'en' };
   const emailsByHost: Record<string, string | null> = {};
   await Promise.all(HOSTS.map(async (h) => (emailsByHost[h.id] = await fetchAccountEmail(h.apiKey))));
   const metadata = { moodeng_user_id: u.id, moodeng_host: toHost };
   const guests = guestsFor(toHost, emailsByHost, email);
   let result = await createBooking(host.apiKey, eventTypeId, start, attendee, metadata, guests);
   if ('error' in result && result.error === 'other' && guests.length)
      result = await createBooking(host.apiKey, eventTypeId, start, attendee, metadata);
   if ('error' in result)
      return {
         ok: false,
         summary: `${who}: ${toHost} isn't free at ${formatCallTimeForTeam(start, 'Asia/Bangkok')} (${result.error}). Call left as it was.`
      };
   if (!isZoomJoinUrl(result.joinUrl)) {
      await cancelCalBooking(toHost, result.uid, 'Zoom link could not be created.');
      return { ok: false, summary: `${who}: ${toHost}'s booking came back without Zoom. Call left as it was.` };
   }
   const oldUid = u.video_call_booking_uid as string;
   const oldHost = (u.video_call_host as string | null) ?? 'emma';
   const oldStart = u.video_call_starts_at as string;
   // Logged first, so the webhooks treat this as the team's move, not theirs.
   await logCallEvent(svc, u.id, 'team_moved', start);
   const { data: moved, error } = await svc
      .from('users')
      .update({
         video_call_host: toHost,
         video_call_starts_at: start,
         video_call_scheduled_at: new Date().toISOString(),
         video_call_booking_uid: result.uid,
         video_call_join_url: result.joinUrl,
         video_call_meeting_id: meetingIdFromJoinUrl(result.joinUrl),
         ...ATTENDANCE_RESET,
         video_call_reminder_stage: 0,
         video_call_confirm_token: newConfirmToken(),
         video_call_confirmed_at: null
      })
      .eq('id', u.id)
      .select(
         'messenger_psid, video_call_host, video_call_starts_at, video_call_timezone, video_call_join_url, video_call_confirm_token, video_call_confirmed_at, video_call_booking_uid'
      )
      .maybeSingle();
   if (error || !moved) {
      await cancelCalBooking(toHost, result.uid, 'Could not save the move.');
      return { ok: false, summary: `${who}: saving the move failed (${error?.message ?? 'no row'}). Call left as it was.` };
   }
   const cancelled = await cancelCalBooking(
      oldHost,
      oldUid,
      `Moved to an earlier time with ${toHost === 'george' ? 'George' : 'Emma'}. A new invite is on its way.`
   );
   const told = await sendMovedSoonerMessenger(moved, toHost === 'george' ? 'George' : 'Emma');
   return {
      ok: true,
      summary: `🔀 ${who}: ${formatCallTimeForTeam(oldStart, 'Asia/Bangkok')} (${oldHost}) → ${formatCallTimeForTeam(start, 'Asia/Bangkok')} (${toHost}). ${result.joinUrl}${told.ok ? ' (told on Messenger)' : ` ⚠️ NOT told on Messenger (${'reason' in told ? told.reason : 'failed'})`}${cancelled ? '' : `\n⚠️ Old ${oldHost} booking NOT cancelled — cancel ${oldUid} in Cal.com.`}`
   };
};
