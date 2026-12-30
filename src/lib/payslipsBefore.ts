// Which payslips to send, said BEFORE the first one goes (George, 2026-12-30: "people get paid half half usually, but you need to
// ask them beforehand"). Only the "Payslips for the whole month" row, only while nothing was sent for it. Same card as the fix
// cards (@/lib/paperFaults): one fact, one thing to send. We do not know how often they are paid = one question first, on the card.
// Dates only when they come from a payslip we hold: more than half of the payslips do not start on the 1st or the 16th, so
// "1 to 15 Dec" would be the wrong paper for most people. English and Filipino; the other languages keep today's hint.
// Pure, but for paidPick / savePaidPick / dropPaidPick.
import type { FaultCardWords } from '@/lib/paperFaults';
import { type GuideOpen, otherGuide, type PickGroup, type PickId } from '@/lib/papersHowTo';
import { dayMonthOf, type Paper, type PapersLanguage, type PayslipPaid, type PayslipWant } from '@/lib/papersStep';
import type { DayRange } from '@/lib/twoMonths';

export const PAID_OFTEN = ['twice', 'month', 'week', 'day'] as const satisfies readonly PayslipPaid[];
/** `received`: a file that may be this paper is with us, not read yet. Then nothing is asked here. */
export type PayslipsRow = Pick<Paper, 'id' | 'label' | 'state' | 'paid' | 'paidTap' | 'want' | 'received'>;

export type BeforeVariant = 'ask' | 'twice' | 'have_one' | 'month' | 'week' | 'day';
export type BeforeCard = Omit<FaultCardWords, 'code' | 'variant'> & {
   code: 'payslips_before';
   variant: BeforeVariant;
   /** The missing half joins what we have: "Add the missing days". */
   more: boolean;
   /** The days of the payslip a guide can name ("Open the one for 1 to 15 Dec"), when we know them. */
   what: string | null;
   /** The "1–15 and 16–30" pictures fit: the payslip we hold is one of those halves. */
   halves: boolean;
};

const isPayslipsRow = (row: Pick<PayslipsRow, 'id' | 'label'>): boolean =>
   row.id === 'papers_payslips' && row.label === 'Payslips for the whole month';
const isPaid = (v: unknown): v is PayslipPaid => (PAID_OFTEN as readonly unknown[]).includes(v);
const dayNo = (day: string) => Number(day.slice(8, 10));

/** "1 to 15 Dec" (as the half-month card says it) · "26 Nov to 10 Dec". */
const daysWords = (r: DayRange, fil: boolean): string => {
   const from = r.from.slice(0, 7) === r.to.slice(0, 7) ? String(dayNo(r.from)) : dayMonthOf(r.from);
   return `${from} ${fil ? 'hanggang' : 'to'} ${dayMonthOf(r.to)}`; // FIL: native check
};

/** The payslip we hold and the one still missing, or null: then no date is said. */
const halfHeld = (want: PayslipWant[] | undefined): { held: PayslipWant; other: PayslipWant } | null => {
   const held = want?.find((r) => r.have === true);
   const other = want?.find((r) => r.have !== true);
   return held && other ? { held, other } : null;
};

/**
 * The card, or null: another paper, something was sent for it, or we hold a payslip we are not sure about. picked = what they
 * tapped on the question before; the server's own word goes first. Pure.
 */
export function payslipsBefore(row: PayslipsRow, lang: PapersLanguage, picked: PayslipPaid | null = null): BeforeCard | null {
   if (!isPayslipsRow(row) || row.state !== 'missing' || row.received) return null;
   // Paid once a month and the server does not say which: what we hold may be half of it. The half-month card speaks then.
   // Their own tap never comes with days, and the server does not call it a tap when we do hold a half (payslip_ask).
   if (row.paid === 'month' && !row.want && !row.paidTap) return null;
   const fil = lang === 'fil';
   const card = (variant: BeforeVariant, title: string, send: string): BeforeCard => ({
      code: 'payslips_before',
      variant,
      picture: variant,
      title,
      send,
      more: false,
      what: null,
      halves: false
   });
   const half = halfHeld(row.want);
   if (half) {
      const { held, other } = half;
      const [has, needs] = [daysWords(held, fil), daysWords(other, fil)];
      const after = other.from > held.from;
      return {
         ...card(
            'have_one',
            fil ? `May payslip na kami ng ${has.replace(' hanggang ', '–')}` : `We have your payslip for ${has}`, // FIL: native check
            fil
               ? `I-send din ang ${after ? 'kasunod' : 'nauna'}: ${needs}.` // FIL: native check
               : `Send the one ${after ? 'after' : 'before'} it too: ${needs}.`
         ),
         more: true,
         what: needs,
         halves: [held, other].every((r) => dayNo(r.from) === 1 || dayNo(r.from) === 16)
      };
   }
   switch (isPaid(row.paid) ? row.paid : picked) {
      case 'twice':
         return card(
            'twice',
            fil ? 'Dalawang beses kada buwan ang sahod mo' : 'You are paid twice a month', // FIL: native check
            fil ? 'I-send ang huling 2 payslip mo. Isa sa bawat sahod.' : 'Send your last 2 payslips. One for each payday.' // FIL: native check
         );
      case 'month':
         return card(
            'month',
            fil ? 'Isang beses kada buwan ang sahod mo' : 'You are paid once a month', // FIL: native check
            fil
               ? 'I-send ang pinakabagong payslip mo. Dapat kita ang buong buwan.' // FIL: native check
               : 'Send your newest payslip. It must show the whole month.'
         );
      case 'week':
         return card(
            'week',
            fil ? 'Linggo-linggo ang sahod mo' : 'You are paid every week', // FIL: native check
            fil ? 'I-send ang huling 4 na payslip mo.' : 'Send your last 4 payslips.' // FIL: native check
         );
      case 'day':
         return card(
            'day',
            fil ? 'Araw-araw ang sahod mo' : 'You are paid by the day', // FIL: native check
            fil
               ? 'I-send ang nagpapakita ng sahod mo sa huling 30 araw: payslips, o papel mula sa boss mo.' // FIL: native check
               : 'Send what shows your pay for the last 30 days: your payslips, or a paper from your employer.'
         );
      default:
         return card(
            'ask',
            fil ? 'Gaano ka kadalas sumahod?' : 'How often are you paid?', // FIL: native check
            fil ? 'Para masabi namin kung aling payslip ang kailangan.' : 'Then we tell you which payslips to send.' // FIL: native check
         );
   }
}

/** What the card's link opens: how they get their payslip (asked once, the same answer as on the fix cards), then that guide. Pure. */
export function beforeGuide(card: BeforeCard, lang: PapersLanguage, picks: Partial<Record<PickGroup, PickId>>): GuideOpen | null {
   if (card.variant === 'ask') return null;
   const way = picks.payslip;
   if (way !== 'payslip_email' && way !== 'payslip_site' && way !== 'payslip_paper' && way !== 'payslip_none') return { pick: 'payslip' };
   return { guide: otherGuide(way, card.what ? 'dates' : 'newest', card.what, lang), asked: 'payslip' };
}

/**
 * What they tapped, on this phone and on the server. `tapped` = just now, on this page: it stands until the server's row says it too.
 * Else the server's word goes first, whatever it comes from, and a phone that says something else forgets it.
 * row = for payslipsBefore. change = "Not right? Change it": only a tap can be wrong here, never a payday answer or a payslip.
 * send = the phone has an answer the server never got. drop = the phone's copy is out of date. Pure.
 */
export function paidOften<R extends PayslipsRow>(
   row: R,
   phone: PayslipPaid | null,
   tapped: PayslipPaid | null = null
): { row: R; picked: PayslipPaid | null; change: boolean; send: PayslipPaid | null; drop: boolean } {
   if (!isPayslipsRow(row)) return { row, picked: null, change: false, send: null, drop: false };
   if (tapped && (!row.paid || row.paidTap)) {
      // The days on the row went with the answer before.
      const now = row.paid === tapped ? row : { ...row, paid: undefined, paidTap: undefined, want: undefined };
      return { row: now, picked: tapped, change: true, send: null, drop: false };
   }
   if (row.paid) return { row, picked: null, change: row.paidTap === true, send: null, drop: phone !== null && phone !== row.paid };
   return { row, picked: phone, change: phone !== null, send: phone, drop: false };
}

// ── what they tapped, kept on this phone for this person ────────────────────────────────────────────────────────────
const PAID_KEY = (person: string) => `papers_paid_often:${person}`;
export function paidPick(person: string | null | undefined): PayslipPaid | null {
   if (!person) return null;
   try {
      const saved = window.localStorage.getItem(PAID_KEY(person));
      return isPaid(saved) ? saved : null;
   } catch {
      // Storage blocked (private mode, in-app browsers): asked again next time.
      return null;
   }
}
export function savePaidPick(person: string | null | undefined, paid: PayslipPaid): void {
   if (!person) return;
   try {
      window.localStorage.setItem(PAID_KEY(person), paid);
   } catch {
      // Storage blocked: it holds until the page closes.
   }
}
/** Only when it is still that answer: a tap made meanwhile stays. */
export function dropPaidPick(person: string | null | undefined, paid: PayslipPaid): void {
   if (!person || paidPick(person) !== paid) return;
   try {
      window.localStorage.removeItem(PAID_KEY(person));
   } catch {
      // Storage blocked: the server's word goes first anyway.
   }
}

export const PAID_COPY = {
   en: { often: { twice: 'Twice a month', month: 'Once a month', week: 'Every week', day: 'Every day' }, change: 'Not right? Change it' },
   // FIL: native check
   fil: {
      often: { twice: 'Dalawang beses sa buwan', month: 'Isang beses sa buwan', week: 'Linggo-linggo', day: 'Araw-araw' },
      change: 'Mali? Palitan'
   }
} as const satisfies Record<PapersLanguage, { often: Record<PayslipPaid, string>; change: string }>;
