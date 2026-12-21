// Sample credit records for the preview routes (/r-preview/..., /dashboard-v2-preview?record=...): invented
// names and numbers, always marked "Sample" on the page. No real borrower is in this file.
import type { MyRecord, RecordNumbers, RecordStamp, SharedRecord } from '@/lib/creditRecord';

const onTime = (day: string): RecordStamp => ({ kind: 'on_time', day });
const late = (day: string, daysLate: number): RecordStamp => ({ kind: 'late', day, daysLate });

/** The design's sample: 6 repaid, 5 on time, one paid 4 days after the date, one loan open. */
const KRISTINE: RecordNumbers = {
   loansRepaid: 6,
   onTime: 5,
   late: 1,
   notPaid: 0,
   openNow: 1,
   overdueNow: 0,
   lateDays: [4],
   overdueDays: [],
   stamps: [
      onTime('2026-09-30'),
      onTime('2026-10-15'),
      onTime('2026-10-30'),
      late('2026-11-19', 4),
      onTime('2026-11-30'),
      onTime('2026-12-15')
   ],
   buildingSince: '2026-09'
};

/** The day of her late payment: 4 repaid, 3 on time, the newest one late. */
const AFTER_LATE: RecordNumbers = {
   loansRepaid: 4,
   onTime: 3,
   late: 1,
   notPaid: 0,
   openNow: 0,
   overdueNow: 0,
   lateDays: [4],
   overdueDays: [],
   stamps: [onTime('2026-09-30'), onTime('2026-10-15'), onTime('2026-10-30'), late('2026-11-19', 4)],
   buildingSince: '2026-09'
};

const NOTHING_YET: RecordNumbers = {
   loansRepaid: 0,
   onTime: 0,
   late: 0,
   notPaid: 0,
   openNow: 1,
   overdueNow: 0,
   lateDays: [],
   overdueDays: [],
   stamps: [],
   buildingSince: '2026-09'
};

/** A hard record: several late, one overdue now, one never paid, more than one row of stamps. */
const ROUGH: RecordNumbers = {
   loansRepaid: 9,
   onTime: 6,
   late: 3,
   notPaid: 1,
   openNow: 0,
   overdueNow: 1,
   lateDays: [1, 4, 12],
   overdueDays: [5],
   stamps: [
      onTime('2026-05-30'),
      onTime('2026-06-15'),
      late('2026-07-01', 1),
      onTime('2026-07-30'),
      onTime('2026-08-15'),
      late('2026-09-03', 4),
      onTime('2026-09-30'),
      late('2026-10-27', 12),
      onTime('2026-11-15')
   ],
   buildingSince: '2026-05'
};

const shared = (numbers: RecordNumbers, extra: Partial<SharedRecord> = {}): SharedRecord => ({
   ...numbers,
   name: 'Kristine D.',
   firstName: 'Kristine',
   idVerified: true,
   payslipChecked: false,
   job: 'Virtual assistant',
   sharedOn: '2026-12-20',
   code: '7KQ2-M4XD',
   asOf: '2026-12-20',
   ...extra
});

/** /r-preview/<name>. `null` = the one neutral line (unknown or turned-off link). */
export const RECORD_PAGE_SAMPLES: Record<string, SharedRecord | null> = {
   sample: shared(KRISTINE),
   // As drawn in the design: "Payslip checked" shows only once the payslip path (PR 2400) is on.
   payslip: shared(KRISTINE, { payslipChecked: true }),
   'full-name': shared(KRISTINE, { name: 'Kristine Dela Cruz', job: null }),
   rough: shared(ROUGH, { name: 'Marvin S.', firstName: 'Marvin', job: null, code: '4HTW-9B6C' }),
   none: null
};

const mine = (numbers: RecordNumbers, extra: Partial<MyRecord> = {}): MyRecord => ({
   record: numbers,
   firstName: 'Kristine',
   nameShort: 'Kristine D.',
   nameFull: 'Kristine Dela Cruz',
   idVerified: true,
   payslipChecked: false,
   canShare: true,
   whyNot: null,
   consentVersion: 'sample',
   share: null,
   ...extra
});

/** /dashboard-v2-preview?record=<name>: the "My record" card's states. */
export const MY_RECORD_SAMPLES: Record<string, MyRecord> = {
   '1': mine(KRISTINE),
   shared: mine(KRISTINE, { share: { code: '7KQ2-M4XD', showFullName: false, showJob: true, job: 'va', createdOn: '2026-12-20' } }),
   new: mine(NOTHING_YET, { canShare: false, whyNot: 'no_repayment' }),
   late: mine(AFTER_LATE),
   overdue: mine({ ...KRISTINE, openNow: 0, overdueNow: 1, overdueDays: [5] }),
   rough: mine(ROUGH),
   noid: mine(KRISTINE, { firstName: null, nameShort: null, nameFull: null, idVerified: false, canShare: false, whyNot: 'no_id' })
};

export const myRecordSample = (name: string | null): MyRecord => MY_RECORD_SAMPLES[name ?? ''] ?? MY_RECORD_SAMPLES['1'];
