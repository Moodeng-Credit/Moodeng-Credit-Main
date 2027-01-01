import { type PaidExtensionKind, paidUsd } from '@/app/admin/paidExtension';
import { type PaidChoice, paidDayLabel, paidFrom } from '@/lib/reminderAnswers';

// What "Let them extend it in the app" (ExtensionInApp.tsx) reads and says. Pure.

export type InApp = {
   late: boolean;
   opened: PaidExtensionKind | null;
   openedAt: string | null;
   week: PaidChoice | null;
   month: PaidChoice | null;
};

/** admin_extension_in_app's answer; null when it is not one. Pure. */
export const inAppFrom = (v: unknown): InApp | null => {
   const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
   if (!o || typeof o.late !== 'boolean') return null;
   const offer = paidFrom({ it: o.offer })?.it;
   return {
      late: o.late,
      opened: o.opened === 'week' || o.opened === 'month' ? o.opened : null,
      openedAt: typeof o.opened_at === 'string' ? o.opened_at : null,
      week: offer?.week ?? null,
      month: offer?.month ?? null
   };
};

const bkk = (iso: string) =>
   new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** What it says for the kind picked. Pure. */
export const inAppLine = (s: InApp, kind: PaidExtensionKind): string | null => {
   const open = s.opened ? s[s.opened] : null;
   if (s.opened && s.openedAt)
      return open
         ? `Open in their app since ${bkk(s.openedAt)}: 1 ${s.opened}, fee ${paidUsd(open.fee)}, pay ${paidUsd(open.owedAfter)} by ${paidDayLabel(open.newDueOn, 'en')}. Not signed yet.`
         : `You opened 1 ${s.opened} in their app on ${bkk(s.openedAt)}, but they no longer see it: the new due day has passed.`;
   if (s.late) return `They see “Extend my due date” on Home and on Repay, read the contract and sign it. We don’t message them.`;
   return s[kind] ? `They can already extend it for 1 ${kind} in the app, with the contract.` : null;
};
