import type { RentHome } from '@/lib/intake/cards';
import {
   CHECKIN_MAX_PESOS,
   CHECKIN_VALID,
   type CheckinAnswers,
   checkinBackupOptions,
   checkinPaybackOptions,
   type CheckinWork,
   GSCORE_MAX
} from '@/lib/loanCheckin';

// What the "Your money now" screens hold while they are filled in: taps as ids, peso boxes as the digits typed. Pure,
// so the rules (what each screen needs, what a change clears) are tested without a browser.

export type MoneyNowDraft = {
   work: CheckinWork | null;
   jobstart: string | null;
   wtype: string | null;
   days: number | null;
   hours: number | null;
   sideHas: 'yes' | 'no' | null;
   sideFrom: string[];
   sideAmt: string;
   rentMode: 'none' | 'pay' | 'share' | null;
   /** Why there is no rent; null with mode 'none' = an older answer, so it is asked. */
   rentHome: RentHome | null;
   rentAmt: string;
   /** null = not answered; true = someone else pays (no amount). */
   billsNone: boolean | null;
   billsAmt: string;
   debtsHas: 'yes' | 'no' | null;
   debtsWho: string[];
   debtsAmt: string;
   late: 'yes' | 'no' | null;
   appUsed: 'yes' | 'no' | null;
   appTotal: string;
   appWhy: string | null;
   gscore: string;
   gscoreDunno: boolean;
   payback: string | null;
   backup: string | null;
};

export const EMPTY_DRAFT: MoneyNowDraft = {
   work: null,
   jobstart: null,
   wtype: null,
   days: null,
   hours: null,
   sideHas: null,
   sideFrom: [],
   sideAmt: '',
   rentMode: null,
   rentHome: null,
   rentAmt: '',
   billsNone: null,
   billsAmt: '',
   debtsHas: null,
   debtsWho: [],
   debtsAmt: '',
   late: null,
   appUsed: null,
   appTotal: '',
   appWhy: null,
   gscore: '',
   gscoreDunno: false,
   payback: null,
   backup: null
};

const text = (n: number | null | undefined) => (n == null ? '' : String(n));
const pesos = (t: string): number | null => (t === '' ? null : Math.min(Number(t), CHECKIN_MAX_PESOS));

/** Pure: the screens pre-filled with what we know. How they'll repay and their backup plan are never pre-picked. */
export function draftFrom(known: Partial<CheckinAnswers>): MoneyNowDraft {
   const d: MoneyNowDraft = { ...EMPTY_DRAFT };
   d.work = known.work ?? null;
   d.jobstart = known.jobstart ?? null;
   if (known.worktime) {
      d.wtype = known.worktime.type;
      d.days = known.worktime.days || null;
      d.hours = known.worktime.hours || null;
   }
   if (known.side) {
      d.sideHas = known.side.has;
      d.sideFrom = [...known.side.from];
      d.sideAmt = text(known.side.amount);
   }
   if (known.rent) {
      d.rentMode = known.rent.mode;
      d.rentHome = known.rent.home ?? null;
      d.rentAmt = text(known.rent.amount);
   }
   if (known.bills) {
      d.billsNone = known.bills.none;
      d.billsAmt = text(known.bills.amount);
   }
   if (known.debts) {
      d.debtsHas = known.debts.has;
      d.debtsWho = [...known.debts.who];
      d.debtsAmt = text(known.debts.monthly);
      d.late = known.debts.late;
   }
   if (known.app) {
      d.appUsed = known.app.used;
      d.appTotal = text(known.app.total);
      d.appWhy = known.app.why;
      // Left out = never asked (so asked now); null = they said they don't know it.
      if (known.app.gscore === null) d.gscoreDunno = true;
      else d.gscore = text(known.app.gscore);
   }
   return d;
}

const owesAppNow = (d: MoneyNowDraft) => d.debtsHas === 'yes' && d.debtsWho.includes('app');

/** Pure: the answer the screens hold, in the saved shape (parts not answered yet are left as they read). */
export function answersFrom(d: MoneyNowDraft): Partial<CheckinAnswers> {
   const job = d.work === 'job';
   const usedApp = owesAppNow(d) ? 'yes' : d.appUsed;
   const out: Partial<CheckinAnswers> = {
      work: d.work ?? undefined,
      jobstart: d.work === 'job' || d.work === 'sell' ? d.jobstart : null,
      worktime: job ? { type: d.wtype ?? '', days: d.days ?? 0, hours: d.hours ?? 0 } : null,
      side: {
         has: d.sideHas as 'yes' | 'no',
         from: d.sideHas === 'yes' ? d.sideFrom : [],
         amount: d.sideHas === 'yes' ? pesos(d.sideAmt) : null
      },
      rent: {
         mode: d.rentMode as 'none',
         amount: d.rentMode && d.rentMode !== 'none' ? pesos(d.rentAmt) : null,
         ...(d.rentMode === 'none' && d.rentHome ? { home: d.rentHome } : {})
      },
      bills: { none: d.billsNone as boolean, amount: d.billsNone === false ? pesos(d.billsAmt) : null },
      debts: {
         has: d.debtsHas as 'yes' | 'no',
         who: d.debtsHas === 'yes' ? d.debtsWho : [],
         monthly: d.debtsHas === 'yes' ? pesos(d.debtsAmt) : null,
         late: d.debtsHas === 'yes' ? d.late : null
      },
      app:
         usedApp === 'yes'
            ? {
                 used: 'yes',
                 total: pesos(d.appTotal),
                 why: d.appWhy,
                 gscore: d.gscoreDunno
                    ? null
                    : d.gscore === ''
                      ? (undefined as unknown as null)
                      : Math.min(Number(d.gscore), GSCORE_MAX + 1)
              }
            : { used: usedApp as 'no', total: null, why: null, gscore: null }
   };
   if (d.payback) out.payback = d.payback;
   if (d.backup) out.backup = d.backup;
   return out;
}

/** The parts each screen asks (0 work, 1 home costs, 2 extra income, 3 what they owe, 4 this loan). */
export const SCREEN_PARTS: ReadonlyArray<ReadonlyArray<keyof CheckinAnswers>> = [
   ['work', 'jobstart', 'worktime'],
   ['rent', 'bills'],
   ['side'],
   ['debts', 'app'],
   ['payback', 'backup']
];

/** Pure: is this screen complete (so its button turns on)? */
export const screenReady = (d: MoneyNowDraft, screen: number): boolean => {
   const a = answersFrom(d);
   // "No rent" from before the reason was asked: no answer looks picked, so the button waits for one.
   if (screen === 1 && d.rentMode === 'none' && !d.rentHome) return false;
   return (SCREEN_PARTS[screen] ?? []).every((k) => CHECKIN_VALID[k](a));
};

/**
 * Pure: one change to the screens, then what it makes no longer apply is cleared: a new kind of work clears time in
 * the job and work hours it does not ask, and a repay or backup choice it does not offer; "No" extra income clears a
 * repay from extra income; a lending app among their debts makes "Ever used a lending app?" a yes.
 */
export function changeDraft(d: MoneyNowDraft, patch: Partial<MoneyNowDraft>): MoneyNowDraft {
   const next = { ...d, ...patch };
   if (patch.work !== undefined && patch.work !== d.work) {
      if (next.work !== 'job' && next.work !== 'sell') next.jobstart = null;
      if (next.work !== 'job') {
         next.wtype = null;
         next.days = null;
         next.hours = null;
      }
   }
   const a = answersFrom(next);
   if (next.payback && !checkinPaybackOptions(a).some((x) => x.id === next.payback)) next.payback = null;
   if (next.backup && !checkinBackupOptions(a).some((x) => x.id === next.backup)) next.backup = null;
   if (owesAppNow(next)) next.appUsed = 'yes';
   return next;
}
