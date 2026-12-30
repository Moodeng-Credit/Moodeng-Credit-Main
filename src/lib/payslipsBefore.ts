// Which payslips to send, said BEFORE the first one goes (George, 2026-12-30: "people get paid half half usually, but you need to
// ask them beforehand"). Only the "Payslips for the whole month" row, only while nothing was sent for it. Same card as the fix
// cards (@/lib/paperFaults): one fact, one thing to send. We do not know how often they are paid = one question first, on the card.
// English and Filipino; the other languages keep today's hint. Pure, but for paidPick / savePaidPick.
import type { FaultCardWords } from '@/lib/paperFaults';
import { type GuideOpen, otherGuide, type PickGroup, type PickId } from '@/lib/papersHowTo';
import { dayMonthOf, type Paper, type PapersLanguage } from '@/lib/papersStep';
import type { DayRange } from '@/lib/twoMonths';

export const PAID_OFTEN = ['twice', 'month', 'week', 'day'] as const;
export type PaidOften = (typeof PAID_OFTEN)[number];
/** Two fields the server adds to this row: how often they are paid, and the payslips that count, newest first (have = we hold it). */
export type PayslipsRow = Pick<Paper, 'id' | 'label' | 'state'> & {
   paid?: PaidOften;
   want?: Array<DayRange & { have?: boolean }>;
};

export type BeforeVariant = 'ask' | 'twice' | 'have_one' | 'month' | 'week' | 'day';
export type BeforeCard = Omit<FaultCardWords, 'code' | 'variant'> & {
   code: 'payslips_before';
   variant: BeforeVariant;
   /** The missing half joins what we have: "Add the missing days". */
   more: boolean;
   /** The one payslip a guide can name ("Open the one for December"), when it is one. */
   what: string | null;
};

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isPaid = (v: unknown): v is PaidOften => (PAID_OFTEN as readonly unknown[]).includes(v);

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n: number) => String(n).padStart(2, '0');
const dayNo = (day: string) => Number(day.slice(8, 10));
const lastDayOf = (day: string) => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).getUTCDate();
const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** "December" · "1 to 15 Dec" (as the half-month card says it) · "26 Nov to 10 Dec". */
const daysWords = (r: DayRange, fil: boolean): string => {
   const to = fil ? 'hanggang' : 'to'; // FIL: native check
   if (r.from.slice(0, 7) !== r.to.slice(0, 7)) return `${dayMonthOf(r.from)} ${to} ${dayMonthOf(r.to)}`;
   if (dayNo(r.from) === 1 && dayNo(r.to) === lastDayOf(r.to)) return MONTHS[Number(r.to.slice(5, 7)) - 1];
   return `${dayNo(r.from)} ${to} ${dayMonthOf(r.to)}`;
};
const list = (ranges: DayRange[], fil: boolean): string => {
   const words = ranges.map((r) => daysWords(r, fil));
   const and = fil ? ' at ' : ' and '; // FIL: native check
   return words.length < 3 ? words.join(and) : `${words.slice(0, -1).join(', ')}${and}${words[words.length - 1]}`;
};
/** Oldest first; weeks that follow each other are one stretch. */
const stretches = (ranges: DayRange[]): DayRange[] => {
   const out: DayRange[] = [];
   for (const r of ranges) {
      const last = out[out.length - 1];
      if (last && r.from <= nextDay(last.to)) last.to = r.to > last.to ? r.to : last.to;
      else out.push({ from: r.from, to: r.to });
   }
   return out;
};

/**
 * The month whose payslips they can have by now, when the server did not say which: this month in its last three days, else the
 * month before (on 5 January nobody has the payslip of January). Philippines time. Pure.
 */
export function payslipMonth(now = new Date()): DayRange {
   const today = new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
   const over = dayNo(today) >= lastDayOf(today) - 2;
   const [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7)) - (over ? 0 : 1)];
   const first = `${m === 0 ? y - 1 : y}-${pad(m === 0 ? 12 : m)}-01`;
   return { from: first, to: `${first.slice(0, 8)}${lastDayOf(first)}` };
}

/**
 * The card, or null: another paper, or something was sent for it. picked = what they tapped on the question before; the server's
 * own word goes first. Pure.
 */
export function payslipsBefore(
   row: PayslipsRow,
   lang: PapersLanguage,
   picked: PaidOften | null = null,
   now = new Date()
): BeforeCard | null {
   if (row.id !== 'papers_payslips' || row.label !== 'Payslips for the whole month' || row.state !== 'missing') return null;
   const fil = lang === 'fil';
   const card = (variant: BeforeVariant, title: string, send: string, more: { more?: true; what?: string } = {}): BeforeCard => ({
      code: 'payslips_before',
      variant,
      picture: variant,
      title,
      send,
      more: more.more === true,
      what: more.what ?? null
   });
   const want = (Array.isArray(row.want) ? row.want : [])
      .filter((r) => isDay(r?.from) && isDay(r?.to) && r.from <= r.to)
      .sort((a, b) => (a.from < b.from ? -1 : 1));
   const have = want.filter((r) => r.have === true);
   const need = want.filter((r) => r.have !== true);
   // Known even when we do not know how often they are paid.
   if (have.length && need.length) {
      const what = list(stretches(need), fil);
      return card(
         'have_one',
         fil
            ? `May payslip na kami ng ${list(stretches(have), fil)}` // FIL: native check
            : `We have your ${have.length > 1 ? 'payslips' : 'payslip'} for ${list(stretches(have), fil)}`,
         fil ? `I-send din ang ${what}.` : `Send ${what} too.`, // FIL: native check
         { more: true, ...(need.length === 1 ? { what } : {}) }
      );
   }
   const paid = isPaid(row.paid) ? row.paid : picked;
   if (!paid)
      return card(
         'ask',
         fil ? 'Gaano ka kadalas sumahod?' : 'How often are you paid?', // FIL: native check
         fil ? 'Para masabi namin kung aling payslip ang kailangan.' : 'Then we tell you which payslips to send.' // FIL: native check
      );
   const month = payslipMonth(now);
   const all = want.length ? { from: want[0].from, to: want.reduce((to, r) => (r.to > to ? r.to : to), want[0].to) } : month;
   const when = daysWords(all, fil);
   switch (paid) {
      case 'twice': {
         const halves = want.length
            ? want
            : [
                 { from: month.from, to: `${month.from.slice(0, 8)}15` },
                 { from: `${month.from.slice(0, 8)}16`, to: month.to }
              ];
         return card(
            'twice',
            fil ? 'Dalawang beses kada buwan ang sahod mo' : 'You are paid twice a month', // FIL: native check
            halves.length === 2
               ? fil
                  ? `I-send ang dalawang payslip: ${list(halves, fil)}.` // FIL: native check
                  : `Send both payslips: ${list(halves, fil)}.`
               : fil
                 ? `I-send ang payslips mo: ${list(halves, fil)}.` // FIL: native check
                 : `Send your payslips: ${list(halves, fil)}.`
         );
      }
      case 'month':
         return card(
            'month',
            fil ? 'Isang beses kada buwan ang sahod mo' : 'You are paid once a month', // FIL: native check
            fil ? `I-send ang payslip mo para sa ${when}.` : `Send your payslip for ${when}.`, // FIL: native check
            { what: when }
         );
      case 'week': {
         const n = want.length > 1 ? (fil ? `${want.length} lahat` : String(want.length)) : fil ? 'mga 4 o 5' : '4 or 5'; // FIL: native check
         return card(
            'week',
            fil ? 'Linggo-linggo ang sahod mo' : 'You are paid every week', // FIL: native check
            fil ? `I-send ang lahat ng payslip mo para sa ${when}, ${n}.` : `Send all your payslips for ${when}, ${n} of them.` // FIL: native check
         );
      }
      case 'day':
         return card(
            'day',
            fil ? 'Araw-araw ang sahod mo' : 'You are paid by the day', // FIL: native check
            fil
               ? `I-send ang nagpapakita ng sahod mo para sa ${when}: payslips, o papel mula sa boss mo.` // FIL: native check
               : `Send what shows your pay for ${when}: your payslips, or a paper from your employer.`
         );
   }
}

/** What the card's link opens: how they get their payslip (asked once, the same answer as on the fix cards), then that guide. Pure. */
export function beforeGuide(card: BeforeCard, lang: PapersLanguage, picks: Partial<Record<PickGroup, PickId>>): GuideOpen | null {
   if (card.variant === 'ask') return null;
   const way = picks.payslip;
   if (way !== 'payslip_email' && way !== 'payslip_site' && way !== 'payslip_paper' && way !== 'payslip_none') return { pick: 'payslip' };
   return { guide: otherGuide(way, card.what ? 'dates' : 'list', card.what, lang), asked: 'payslip' };
}

// ── what they tapped, kept on this phone for this person ────────────────────────────────────────────────────────────
const PAID_KEY = (person: string) => `papers_paid_often:${person}`;
export function paidPick(person: string | null | undefined): PaidOften | null {
   if (!person) return null;
   try {
      const saved = window.localStorage.getItem(PAID_KEY(person));
      return isPaid(saved) ? saved : null;
   } catch {
      // Storage blocked (private mode, in-app browsers): asked again next time.
      return null;
   }
}
export function savePaidPick(person: string | null | undefined, paid: PaidOften): void {
   if (!person) return;
   try {
      window.localStorage.setItem(PAID_KEY(person), paid);
   } catch {
      // Storage blocked: it holds until the page closes.
   }
}

export const PAID_COPY = {
   en: { often: { twice: 'Twice a month', month: 'Once a month', week: 'Every week', day: 'Every day' }, change: 'Not right? Change it' },
   // FIL: native check
   fil: {
      often: { twice: 'Dalawang beses sa buwan', month: 'Isang beses sa buwan', week: 'Linggo-linggo', day: 'Araw-araw' },
      change: 'Mali? Palitan'
   }
} as const satisfies Record<PapersLanguage, { often: Record<PaidOften, string>; change: string }>;
