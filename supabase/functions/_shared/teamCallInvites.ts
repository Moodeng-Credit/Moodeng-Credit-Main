// Each cofounder sees the other's calls on their own Google Calendar (George 2026-12-03: "we should be
// invited to both of each other's calls"). A Cal.com guest invite would mark them busy then (why #1912
// turned those off), so each call is emailed to the one not hosting as a calendar invite marked Free
// (TRANSP:TRANSPARENT): on their calendar, none of their time taken. video-call-reminders compares sent
// invites with upcoming calls every 5 minutes, so every way a call can move, drop or change host is
// covered in one place. A host change is a cancel for one cofounder and a new invite for the other.
// Switch: telegram_bot_settings `team_call_invites` ('on'; anything else = nothing sent).
import { fetchAccountEmail } from './calcomSlots.ts';
import { calendarFile, CALL_MINUTES_ON_CALENDAR, escapeText, stamp } from './callCalendar.ts';
import { readCallSecret } from './callSecrets.ts';
import { sendEmail } from './email.ts';

export const TEAM_INVITE_SWITCH = 'team_call_invites';
const ORGANIZER = 'support@moodeng.app';
const DAYS_AHEAD = 31;

const OTHER: Record<string, string> = { emma: 'george', george: 'emma' };

export type TeamCall = { userId: string; host: string; name: string; startsAt: string; joinUrl: string | null };
export type SentInvite = { id: string; user_id: string; host: string; starts_at: string; join_url: string | null; sequence: number };
export type InviteStep =
   { kind: 'new'; call: TeamCall } | { kind: 'update'; invite: SentInvite; call: TeamCall } | { kind: 'cancel'; invite: SentInvite };

/** What to send, given the upcoming calls and the invites already out. `held` users are mid-move: left alone. */
export const planInvites = (calls: TeamCall[], sent: SentInvite[], held: Set<string>): InviteStep[] => {
   const byCall = new Map(sent.map((i) => [`${i.host}:${i.user_id}`, i]));
   const wanted = new Set(calls.map((c) => `${c.host}:${c.userId}`));
   const steps: InviteStep[] = [];
   for (const call of calls) {
      if (held.has(call.userId)) continue;
      const invite = byCall.get(`${call.host}:${call.userId}`);
      if (!invite) steps.push({ kind: 'new', call });
      else if (Date.parse(invite.starts_at) !== Date.parse(call.startsAt) || invite.join_url !== call.joinUrl)
         steps.push({ kind: 'update', invite, call });
   }
   for (const invite of sent)
      if (!wanted.has(`${invite.host}:${invite.user_id}`) && !held.has(invite.user_id)) steps.push({ kind: 'cancel', invite });
   return steps;
};

export const buildTeamIcs = (e: {
   id: string;
   sequence: number;
   startsAt: string;
   joinUrl: string | null;
   title: string;
   description: string;
   to: string;
   cancel: boolean;
   now?: number;
}): string => {
   const start = Date.parse(e.startsAt);
   return calendarFile([
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Moodeng Credit//Team calls//EN',
      `METHOD:${e.cancel ? 'CANCEL' : 'REQUEST'}`,
      'BEGIN:VEVENT',
      `UID:team-call-${e.id}@moodeng.app`,
      `SEQUENCE:${e.sequence}`,
      `DTSTAMP:${stamp(e.now ?? Date.now())}`,
      `DTSTART:${stamp(start)}`,
      `DTEND:${stamp(start + CALL_MINUTES_ON_CALENDAR * 60_000)}`,
      `SUMMARY:${escapeText(e.title)}`,
      `DESCRIPTION:${escapeText(e.description)}`,
      ...(e.joinUrl ? [`LOCATION:${escapeText(e.joinUrl)}`] : []),
      `ORGANIZER;CN=Moodeng Credit:mailto:${ORGANIZER}`,
      `ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=OPT-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:${e.to}`,
      `STATUS:${e.cancel ? 'CANCELLED' : 'CONFIRMED'}`,
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
      'END:VCALENDAR'
   ]);
};

const base64 = (s: string) => btoa(Array.from(new TextEncoder().encode(s), (b) => String.fromCharCode(b)).join(''));

const bangkok = (iso: string) =>
   `${new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso))} Bangkok`;

const emailInvite = async (to: string, invite: SentInvite, name: string, siteUrl: string, kind: InviteStep['kind']) => {
   const cancel = kind === 'cancel';
   const hostName = invite.host[0].toUpperCase() + invite.host.slice(1);
   const title = `${hostName}: Moodeng call${name ? ` with ${name}` : ''}`;
   const description = [
      `${hostName} is hosting. Shown as Free, so your own call times stay open.`,
      invite.join_url ? `Zoom: ${invite.join_url}` : '',
      `Call sheet: ${siteUrl}/admin/calls?sheet=${invite.user_id}`
   ]
      .filter(Boolean)
      .join('\n\n');
   const ics = buildTeamIcs({
      id: invite.id,
      sequence: invite.sequence,
      startsAt: invite.starts_at,
      joinUrl: invite.join_url,
      title,
      description,
      to,
      cancel
   });
   const subject = `${cancel ? 'Cancelled: ' : kind === 'update' ? 'Updated: ' : ''}${title}, ${bangkok(invite.starts_at)}`;
   await sendEmail(
      to,
      subject,
      cancel ? `This call is no longer with ${hostName} at this time.` : description,
      undefined,
      undefined,
      undefined,
      [
         {
            filename: 'invite.ics',
            content: base64(ics),
            content_type: `text/calendar; charset=utf-8; method=${cancel ? 'CANCEL' : 'REQUEST'}`
         }
      ]
   );
};

// Where a cofounder's invites go. George: the Google Calendar we check for his busy times. Emma: her
// Cal.com account email, where the guest invites went before #1912.
// deno-lint-ignore no-explicit-any
const inviteAddress = async (svc: any, person: string): Promise<string> => {
   if (person === 'george') {
      const id = (await readCallSecret(svc, 'GOOGLE_CALENDAR_ID_GEORGE')).trim().toLowerCase();
      if (id.includes('@')) return id;
   }
   const key = Deno.env.get(`CALCOM_API_KEY_${person.toUpperCase()}`);
   return key ? ((await fetchAccountEmail(key)) ?? '').trim().toLowerCase() : '';
};

/** One pass. `onlyUser` sends just that borrower's call, whatever the switch says (the one-call test). */
// deno-lint-ignore no-explicit-any
export const syncTeamInvites = async (svc: any, now: number, siteUrl: string, onlyUser?: string): Promise<Record<string, number>> => {
   const tally: Record<string, number> = {};
   if (!onlyUser) {
      const { data: row } = await svc.from('telegram_bot_settings').select('value').eq('key', TEAM_INVITE_SWITCH).maybeSingle();
      if (row?.value !== 'on') return tally;
   }

   const nowIso = new Date(now).toISOString();
   const [calls, sent] = await Promise.all([
      svc
         .from('users')
         .select(
            'id, username, display_name, video_call_host, video_call_starts_at, video_call_join_url, video_call_booking_uid, loan_access_status'
         )
         .in('video_call_host', Object.keys(OTHER))
         .not('video_call_booking_uid', 'is', null)
         .gt('video_call_starts_at', nowIso)
         .lt('video_call_starts_at', new Date(now + DAYS_AHEAD * 86_400_000).toISOString())
         .or('is_test.is.null,is_test.eq.false'),
      // Only calls still ahead: a past one needs no update, and a borrower's next call gets a fresh invite.
      svc.from('team_call_invites').select('id, user_id, host, starts_at, join_url, sequence').is('ended_at', null).gt('starts_at', nowIso)
   ]);
   // A failed read must never look like "every call was cancelled".
   if (calls.error || sent.error) throw new Error(calls.error?.message ?? sent.error?.message);

   // deno-lint-ignore no-explicit-any
   const rows = (calls.data ?? []) as any[];
   // A `moving-` booking is halfway through a move_host: wait for it to settle.
   const held = new Set<string>(rows.filter((r) => String(r.video_call_booking_uid).startsWith('moving-')).map((r) => r.id));
   const teamCalls: TeamCall[] = rows
      .filter((r) => r.loan_access_status !== 'rejected')
      .map((r) => ({
         userId: r.id,
         host: r.video_call_host,
         name: r.display_name || r.username || '',
         startsAt: r.video_call_starts_at,
         joinUrl: r.video_call_join_url ?? null
      }));

   const addresses = new Map<string, string>();
   for (const step of planInvites(teamCalls, (sent.data ?? []) as SentInvite[], held)) {
      const userId = step.kind === 'cancel' ? step.invite.user_id : step.call.userId;
      if (onlyUser && (userId !== onlyUser || step.kind === 'cancel')) continue;
      const viewer = OTHER[step.kind === 'cancel' ? step.invite.host : step.call.host];
      try {
         if (!addresses.has(viewer)) addresses.set(viewer, await inviteAddress(svc, viewer));
         const to = addresses.get(viewer) ?? '';
         if (!to.includes('@')) throw new Error(`no calendar address for ${viewer}`);
         if (step.kind === 'new') {
            // Claim first (one open invite per borrower and time), so overlapping ticks can't both send.
            const { data: claimed, error } = await svc
               .from('team_call_invites')
               .insert({ user_id: userId, host: step.call.host, starts_at: step.call.startsAt, join_url: step.call.joinUrl })
               .select('id, user_id, host, starts_at, join_url, sequence')
               .maybeSingle();
            if (error || !claimed) continue;
            try {
               await emailInvite(to, claimed, step.call.name, siteUrl, 'new');
            } catch (err) {
               await svc.from('team_call_invites').delete().eq('id', claimed.id);
               throw err;
            }
         } else {
            const before = step.invite;
            const change = step.kind === 'cancel' ? { ended_at: nowIso } : { starts_at: step.call.startsAt, join_url: step.call.joinUrl };
            const { data: claimed } = await svc
               .from('team_call_invites')
               .update({ ...change, sequence: before.sequence + 1 })
               .eq('id', before.id)
               .eq('sequence', before.sequence)
               .is('ended_at', null)
               .select('id, user_id, host, starts_at, join_url, sequence')
               .maybeSingle();
            if (!claimed) continue;
            try {
               await emailInvite(to, claimed, step.kind === 'update' ? step.call.name : '', siteUrl, step.kind);
            } catch (err) {
               await svc
                  .from('team_call_invites')
                  .update({ starts_at: before.starts_at, join_url: before.join_url, sequence: before.sequence, ended_at: null })
                  .eq('id', before.id);
               throw err;
            }
         }
         tally[step.kind] = (tally[step.kind] ?? 0) + 1;
      } catch (err) {
         console.error('teamCallInvites:', step.kind, 'failed for', userId, err instanceof Error ? err.message : err);
         tally.failed = (tally.failed ?? 0) + 1;
      }
      // Resend allows 2 a second.
      await new Promise((r) => setTimeout(r, 600));
   }
   return tally;
};
