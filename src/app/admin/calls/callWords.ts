import type { AdminCallApprovalRow } from '@/app/admin/adminSupabase';
import type { CallAction } from '@/app/admin/useCallDecisions';

// The words of the Calls page: who, and when, said the way a person would say it.

const DAY_MS = 24 * 3600000;

export const formatClock = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
/** The row name is "Name · @username · email"; a card shows just the name. */
export const shortName = (name: string) => name.split(' · ')[0] || name;
// New accounts get a made-up handle ("moodeng-nx8wxv") until they set a name; their Facebook name says who they are.
const AUTO_HANDLE = /^@?moodeng-[a-z0-9]{4,}$/i;
export const personName = (row: Pick<AdminCallApprovalRow, 'name' | 'facebookName'>) => {
   const name = shortName(row.name);
   // No real name yet, only a handle: their Facebook name says who they are, the handle stands small below it.
   return (AUTO_HANDLE.test(name) || name.startsWith('@')) && row.facebookName?.trim() ? row.facebookName.trim() : name;
};
export const localDayStart = (ms: number, offsetDays = 0) => {
   const d = new Date(ms);
   d.setHours(0, 0, 0, 0);
   d.setDate(d.getDate() + offsetDays);
   return d.getTime();
};
export const dayLabel = (dayStart: number, now: number) => {
   const diff = Math.round((dayStart - localDayStart(now)) / DAY_MS);
   if (diff === 0) return 'Today';
   if (diff === 1) return 'Tomorrow';
   if (diff === -1) return 'Yesterday';
   return new Date(dayStart).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
};

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const span = (min: number) =>
   min < 60 ? count(min, 'minute') : min < 48 * 60 ? count(Math.round(min / 60), 'hour') : count(Math.round(min / 1440), 'day');
/** "in 12 hours", "starting now", "started 4 minutes ago". */
export const startsIn = (iso: string | null, now: number): string => {
   if (!iso) return '';
   const diffMin = Math.round((Date.parse(iso) - now) / 60000);
   if (diffMin > 0) return `in ${span(diffMin)}`;
   if (diffMin === 0) return 'starting now';
   return `started ${span(-diffMin)} ago`;
};
/** "Today at 1:00 PM, in 12 hours". */
export const whenWords = (iso: string | null, now: number): string => {
   if (!iso) return '';
   const start = Date.parse(iso);
   return `${dayLabel(localDayStart(start), now)} at ${formatClock(start)}, ${startsIn(iso, now)}`;
};
const CALL_OVER_MS = 60 * 60000;
/**
 * What Zoom saw, true at this moment. The saved line is written as if the call were over ("never joined"), so before the
 * call that says nothing, and in its first hour (when the app itself marks no-shows) it is "not yet".
 */
export const zoomWords = (row: Pick<AdminCallApprovalRow, 'attendance' | 'callStartsAt' | 'outcome'>, now: number): string | null => {
   const since = row.callStartsAt ? now - Date.parse(row.callStartsAt) : NaN;
   if (!row.attendance || row.outcome || Number.isNaN(since) || since >= CALL_OVER_MS) return row.attendance;
   if (/never joined/i.test(row.attendance)) return since < 0 ? null : 'Zoom: not in the call yet.';
   return row.attendance.replace(/ but never got into the call\.?$/i, since < 0 ? '.' : ', not in the call yet.');
};
/** "Tue 1:00 PM"; with the date for calls that go further back. */
export const callTime = (iso: string | null, withDate = false) =>
   iso
      ? new Date(iso).toLocaleString(undefined, {
           weekday: 'short',
           ...(withDate ? { day: 'numeric', month: 'short' } : {}),
           hour: 'numeric',
           minute: '2-digit'
        })
      : '';
/** The host as a name: "emma" is "Emma". */
export const hostName = (host: string) => host.charAt(0).toUpperCase() + host.slice(1);
/** A decision's words without the little picture in front: the page draws its own sign. */
export const actionWords = (action: Pick<CallAction, 'label'>) =>
   action.label.replace(/^[^\p{L}\p{N}]+/u, '').replace('No-show', 'No show');
