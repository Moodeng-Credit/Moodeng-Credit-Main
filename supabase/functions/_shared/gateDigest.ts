// Daily admin digest for the pre-KYC gate (loan-access action=gate_digest, pg_cron 09:00 Manila):
//   ⏳ call happened, still waiting on us: did they come, then yes or no for a loan — without a tap they
//      sit on "Thanks for joining" until the request expires;
//   📭 connected Messenger, no call coming up    — never booked, cancelled, or missed it and never
//      rebooked: the biggest drop-off, and we can now message them.
// Nothing is sent on a day with nothing to report. Test accounts (users.is_test — /testaccount in the
// admin Telegram) are never listed.

import { needsPreKycGate } from './preKycGate.ts';
import { formatCallTimeForTeam } from './videoCall.ts';

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;

// ref: what /showed and /noshow take — a request-id prefix, or the borrower's @username / user id
// when they booked but their request never reached us (app closed after booking).
// came: they were on the call, so what is left is the yes or no for a loan.
export type WaitingRow = { ref: string; name: string; callAt: string; callTimezone: string | null; came?: boolean };
export type UnbookedRow = { name: string; connectedAt: string; note?: string };

// The call is 15 min; a request still pending this long after the start needs a tap.
const CALL_DONE_AFTER_MS = 30 * 60 * 1000;
// Older connections are cold — the list is for people we can still win back.
const UNBOOKED_WINDOW_DAYS = 14;
const MAX_LINES = 15;

const daysAgo = (iso: string, now: number) => {
   const days = Math.floor((now - Date.parse(iso)) / 86400000);
   return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days}d ago`;
};

const nameOf = (u: { display_name?: string | null; username?: string | null; email?: string | null; id?: string }, fallback?: string | null) =>
   [fallback || u.display_name, u.username ? `@${u.username}` : null].filter(Boolean).join(' ') || u.email || u.id || '?';

export const formatGateDigest = (waiting: WaitingRow[], unbooked: UnbookedRow[], now = Date.now()): string | null => {
   if (!waiting.length && !unbooked.length) return null;
   const list = <T>(rows: T[], line: (row: T, i: number) => string) => [
      ...rows.slice(0, MAX_LINES).map(line),
      ...(rows.length > MAX_LINES ? [`…and ${rows.length - MAX_LINES} more`] : [])
   ];
   return [
      '☀️ Onboarding check-in',
      ...(waiting.length
         ? [
              '',
              `⏳ Call done, waiting on your ✅ / ❌ (${waiting.length}):`,
              ...list(waiting, (r, i) =>
                 `${i + 1}. ${r.name} · call ${formatCallTimeForTeam(r.callAt, r.callTimezone)}${r.came ? `, came: a loan? — /approve ${r.ref} · /reject ${r.ref}` : ` — /showed ${r.ref} · /noshow ${r.ref}`}`)
           ]
         : []),
      ...(unbooked.length
         ? [
              '',
              `📭 Connected Messenger, no call booked (${unbooked.length}):`,
              ...list(unbooked, (r, i) => `${i + 1}. ${r.name} · connected ${daysAgo(r.connectedAt, now)}${r.note ? ` · ${r.note}` : ''}`),
              'Give them a nudge from the Page inbox.'
           ]
         : [])
   ].join('\n');
};

export const collectGateDigest = async (svc: SupabaseClient, now = Date.now()): Promise<{ waiting: WaitingRow[]; unbooked: UnbookedRow[] }> => {
   const { data: pending, error } = await svc
      .from('loan_access_requests')
      .select('id, display_name, created_at, users!inner(id, username, email, display_name, video_call_starts_at, video_call_timezone, video_call_outcome, video_call_outcome_at)')
      .eq('status', 'pending')
      .eq('kind', 'call')
      .eq('users.is_test', false)
      .order('created_at', { ascending: true });
   if (error) throw new Error(error.message);
   type PendingUser = {
      id: string;
      username: string | null;
      email: string | null;
      display_name: string | null;
      video_call_starts_at: string | null;
      video_call_timezone: string | null;
      video_call_outcome?: string | null;
      video_call_outcome_at?: string | null;
   };
   const came = (u: { video_call_outcome?: string | null } | null) => u?.video_call_outcome === 'attended';
   const waiting: WaitingRow[] = ((pending ?? []) as Array<{
      id: string;
      display_name: string | null;
      created_at: string;
      users: PendingUser;
   }>)
      .filter((r) => came(r.users) || (r.users?.video_call_starts_at && Date.parse(r.users.video_call_starts_at) + CALL_DONE_AFTER_MS < now))
      .map((r) => ({
         ref: r.id.slice(0, 8),
         name: nameOf(r.users, r.display_name),
         callAt: (r.users.video_call_starts_at ?? r.users.video_call_outcome_at ?? r.created_at) as string,
         callTimezone: r.users.video_call_timezone,
         ...(came(r.users) ? { came: true } : {})
      }));
   // A pending call request whose booking is gone (cancelled on Cal.com, lost): they sit on "waiting"
   // with nothing coming and can't book again, and neither list above showed them (2026-11-23: one
   // borrower waited 4 days like this).
   const orphaned: UnbookedRow[] = ((pending ?? []) as Array<{
      id: string;
      display_name: string | null;
      created_at: string;
      users: { username: string | null; email: string | null; display_name: string | null; video_call_starts_at: string | null; video_call_outcome?: string | null };
   }>)
      .filter((r) => !came(r.users) && !r.users?.video_call_starts_at && Date.parse(r.created_at) + 2 * 3600_000 < now)
      .map((r) => ({ name: nameOf(r.users, r.display_name), connectedAt: r.created_at, note: '⚠️ stuck on "waiting", their call booking is gone — message them to rebook, or ✅ in admin' }));

   const { data: candidates, error: candidateError } = await svc
      .from('users')
      .select('id, username, email, display_name, messenger_verified_at, loan_access_status, video_call_starts_at, video_call_timezone, video_call_outcome')
      .not('messenger_verified_at', 'is', null)
      .eq('is_test', false)
      .or(`video_call_starts_at.is.null,video_call_starts_at.lt.${new Date(now).toISOString()}`)
      .in('loan_access_status', ['none', 'pending', 'rejected'])
      .gte('messenger_verified_at', new Date(now - UNBOOKED_WINDOW_DAYS * 86400000).toISOString())
      .order('messenger_verified_at', { ascending: false });
   if (candidateError) throw new Error(candidateError.message);
   const unbooked: UnbookedRow[] = [...orphaned];
   const asked = new Set(((pending ?? []) as Array<{ users: { id: string } | null }>).map((r) => r.users?.id));
   for (const u of (candidates ?? []) as Array<{
      id: string;
      username: string | null;
      email: string | null;
      display_name: string | null;
      messenger_verified_at: string;
      video_call_starts_at: string | null;
      video_call_timezone: string | null;
      loan_access_status?: string | null;
      video_call_outcome: string | null;
   }>) {
      // Listed above with their request, or turned down after their call.
      if ((u.loan_access_status === 'pending' && (asked.has(u.id) || !came(u))) || (u.loan_access_status === 'rejected' && came(u))) continue;
      // Only people the gate is actually holding (not verified, not approved, never borrowed).
      if (!(await needsPreKycGate(svc, u.id))) continue;
      // Booked, the call time has passed, and nobody recorded an outcome: their request never reached
      // us, so it needs a tap like any other. 'attended' too: they came and still wait for the yes or no.
      if (u.video_call_starts_at && (!u.video_call_outcome || u.video_call_outcome === 'attended') && Date.parse(u.video_call_starts_at) + CALL_DONE_AFTER_MS < now) {
         waiting.push({ ref: u.username ? `@${u.username}` : u.id, name: nameOf(u), callAt: u.video_call_starts_at, callTimezone: u.video_call_timezone, ...(came(u) ? { came: true } : {}) });
         continue;
      }
      unbooked.push({ name: nameOf(u), connectedAt: u.messenger_verified_at });
   }
   return { waiting, unbooked };
};
