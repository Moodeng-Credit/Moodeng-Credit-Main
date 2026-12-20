import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
   cleanRecordCode,
   formatLongDay,
   formatSince,
   formatStampDay,
   jobLabel,
   lateLine,
   latePaymentTitle,
   manilaToday,
   type MyRecord,
   overdueLine,
   parseMyRecord,
   parseRecordNumbers,
   parseSharedRecord,
   RECORD_COPY,
   RECORD_JOBS,
   recordLink,
   recordLinkText,
   recordSentence,
   type RecordStamp,
   recordSummaryLine,
   stampsLabel,
   stampSlots,
   toSharedRecord
} from '@/lib/creditRecord';
import { jpegToPdf, recordPdfName } from '@/lib/creditRecordPdf';
import { MY_RECORD_SAMPLES, RECORD_PAGE_SAMPLES } from '@/lib/creditRecordSample';

// Credit record (docs/CREDIT_RECORD.md). The counting itself (on time, late, not paid, open, overdue, with test,
// refunded and unfunded loans left out) lives in ONE place, the database, and is tested there:
// supabase/tests/credit_record.test.sql. These tests cover the app's side: reading the server's answer without
// ever adding a field, the fixed words around the numbers, the share link, and the PDF wrapper.

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
const MIGRATION = read('supabase/migrations/20261220170000_credit_record.sql');

/** What public.credit_record_by_code() answers for the design's sample person. */
const SERVER_PAGE = {
   name: 'Kristine D.',
   first_name: 'Kristine',
   id_verified: true,
   payslip_checked: false,
   job: 'Virtual assistant',
   shared_on: '2026-12-20',
   code: '7KQ2-M4XD',
   as_of: '2026-12-20',
   loans_repaid: 6,
   on_time: 5,
   late: 1,
   not_paid: 0,
   open_now: 1,
   overdue_now: 0,
   late_days: [4],
   overdue_days: [],
   building_since: '2026-09',
   stamps: [
      { kind: 'on_time', day: '2026-09-30' },
      { kind: 'on_time', day: '2026-10-15' },
      { kind: 'on_time', day: '2026-10-30' },
      { kind: 'late', day: '2026-11-19', days_late: 4 },
      { kind: 'on_time', day: '2026-11-30' },
      { kind: 'on_time', day: '2026-12-15' }
   ]
};

const onTime = (day: string): RecordStamp => ({ kind: 'on_time', day });
const late = (day: string, daysLate: number): RecordStamp => ({ kind: 'late', day, daysLate });

describe('the counts as the server sends them', () => {
   it('reads on time, late, not paid, open and overdue', () => {
      const n = parseRecordNumbers({ ...SERVER_PAGE, not_paid: 2, overdue_now: 1, overdue_days: [5] });
      expect(n).toMatchObject({ loansRepaid: 6, onTime: 5, late: 1, notPaid: 2, openNow: 1, overdueNow: 1 });
      expect(n.lateDays).toEqual([4]);
      expect(n.overdueDays).toEqual([5]);
      expect(n.buildingSince).toBe('2026-09');
   });

   it('keeps one stamp per repaid loan, oldest first, and the late one stays late', () => {
      const n = parseRecordNumbers(SERVER_PAGE);
      expect(n.stamps).toHaveLength(6);
      expect(n.stamps.map((s) => s.kind)).toEqual(['on_time', 'on_time', 'on_time', 'late', 'on_time', 'on_time']);
      expect(n.stamps[3]).toEqual({ kind: 'late', day: '2026-11-19', daysLate: 4 });
   });

   it('shows nothing made up when the answer is unreadable', () => {
      for (const junk of [null, undefined, 'x', 7, [], { loans_repaid: 'six', on_time: -3, stamps: 'no', late_days: [0, 'a'] }]) {
         const n = parseRecordNumbers(junk);
         expect(n).toMatchObject({ loansRepaid: 0, onTime: 0, late: 0, notPaid: 0, openNow: 0, overdueNow: 0 });
         expect(n.stamps).toEqual([]);
         expect(n.lateDays).toEqual([]);
      }
   });

   it('drops a stamp it cannot place, and never turns a late one into on time', () => {
      const n = parseRecordNumbers({
         stamps: [
            { kind: 'late', day: '2026-11-19' },
            { kind: 'other', day: '2026-11-20' },
            { kind: 'on_time', day: 'soon' }
         ]
      });
      expect(n.stamps).toEqual([{ kind: 'late', day: '2026-11-19', daysLate: 1 }]);
   });
});

describe('the shared page: only what the page may show', () => {
   const ALLOWED = [
      'asOf',
      'buildingSince',
      'code',
      'firstName',
      'idVerified',
      'job',
      'late',
      'lateDays',
      'loansRepaid',
      'name',
      'notPaid',
      'onTime',
      'openNow',
      'overdueDays',
      'overdueNow',
      'payslipChecked',
      'sharedOn',
      'stamps'
   ];

   it('carries exactly the allowed fields', () => {
      const page = parseSharedRecord(SERVER_PAGE);
      expect(page).not.toBeNull();
      expect(Object.keys(page ?? {}).sort()).toEqual(ALLOWED);
   });

   it('never passes on anything else, even if a server answer had it', () => {
      const page = parseSharedRecord({
         ...SERVER_PAGE,
         user_id: '00000000-0000-0000-0000-000000000001',
         username: 'kristine_dc',
         amount: 15,
         reason: 'rent',
         lender: 'someone',
         limit: 35,
         monthly_income: 400
      });
      expect(Object.keys(page ?? {}).sort()).toEqual(ALLOWED);
      expect(JSON.stringify(page)).not.toMatch(/kristine_dc|rent|someone|00000000/);
   });

   it('is the one neutral line (null) for an unknown or turned-off link, or a broken answer', () => {
      expect(parseSharedRecord(null)).toBeNull();
      expect(parseSharedRecord(undefined)).toBeNull();
      expect(parseSharedRecord({})).toBeNull();
      expect(parseSharedRecord({ ...SERVER_PAGE, name: '' })).toBeNull();
      expect(parseSharedRecord({ ...SERVER_PAGE, code: 'nope' })).toBeNull();
      expect(parseSharedRecord({ ...SERVER_PAGE, shared_on: 'yesterday' })).toBeNull();
   });

   it('says "Payslip checked" only when the server says it really was', () => {
      expect(parseSharedRecord(SERVER_PAGE)?.payslipChecked).toBe(false);
      expect(parseSharedRecord({ ...SERVER_PAGE, payslip_checked: 'yes' })?.payslipChecked).toBe(false);
      expect(parseSharedRecord({ ...SERVER_PAGE, payslip_checked: true })?.payslipChecked).toBe(true);
   });

   it('never links to a profile, in the page, the sheet, the card or the PDF', () => {
      for (const file of [
         'src/app/r/page.tsx',
         'src/app/record/page.tsx',
         'src/components/creditRecord/RecordDocument.tsx',
         'src/views/dashboard-v2/components/MyRecordCard.tsx',
         'src/views/dashboard-v2/components/ShareRecordSheet.tsx',
         'src/components/creditRecord/RecordLinkOffRow.tsx',
         'src/lib/creditRecordPdf.ts'
      ]) {
         const code = read(file)
            .split('\n')
            .filter((line) => !line.trim().startsWith('//'))
            .join('\n');
         expect(code, file).not.toMatch(/\/user\/|username/i);
      }
   });
});

describe('the words around the numbers', () => {
   it('the sentence', () => {
      expect(recordSentence({ loansRepaid: 6, onTime: 5 })).toEqual({ lead: '6 loans repaid.', mark: '5 on time.' });
      expect(recordSentence({ loansRepaid: 1, onTime: 1 })).toEqual({ lead: '1 loan repaid.', mark: '1 on time.' });
      expect(recordSentence({ loansRepaid: 4, onTime: 0 })).toEqual({ lead: '4 loans repaid.', mark: '0 on time.' });
   });

   it('under Late: how many days after the date', () => {
      expect(lateLine([4])).toBe('Paid 4 days after the date');
      expect(lateLine([1])).toBe('Paid 1 day after the date');
      expect(lateLine([4, 1, 12])).toBe('Paid 1 to 12 days after the date');
      expect(lateLine([2, 2])).toBe('Paid 2 days after the date');
      expect(lateLine([])).toBeNull();
   });

   it('under Overdue now: how many days past the date', () => {
      expect(overdueLine([5])).toBe('5 days past the date');
      expect(overdueLine([1])).toBe('1 day past the date');
      expect(overdueLine([26, 3])).toBe('3 to 26 days past the date');
      expect(overdueLine([])).toBeNull();
   });

   it('after a late payment: said plainly, only while it is the newest repayment', () => {
      expect(latePaymentTitle([onTime('2026-10-30'), late('2026-11-19', 4)])).toBe('This payment was 4 days late.');
      expect(latePaymentTitle([late('2026-11-19', 1)])).toBe('This payment was 1 day late.');
      expect(latePaymentTitle([late('2026-11-19', 4), onTime('2026-11-30')])).toBeNull();
      expect(latePaymentTitle([])).toBeNull();
   });

   it('what she agrees to share always names late, not paid and overdue', () => {
      expect(recordSummaryLine({ loansRepaid: 6, onTime: 5, late: 1, notPaid: 0, overdueNow: 0 })).toBe(
         '6 loans repaid. 5 on time. 1 late.'
      );
      expect(recordSummaryLine({ loansRepaid: 3, onTime: 3, late: 0, notPaid: 0, overdueNow: 0 })).toBe('3 loans repaid. 3 on time.');
      expect(recordSummaryLine({ loansRepaid: 9, onTime: 6, late: 3, notPaid: 1, overdueNow: 1 })).toBe(
         '9 loans repaid. 6 on time. 3 late. 1 not paid. 1 overdue now.'
      );
   });

   it('the home card shows the newest six stamps and pads with empty slots', () => {
      const three = [onTime('2026-09-30'), onTime('2026-10-15'), late('2026-11-19', 4)];
      expect(stampSlots(three)).toEqual([...three, null, null, null]);
      expect(stampSlots([])).toEqual([null, null, null, null, null, null]);
      const eight = Array.from({ length: 8 }, (_, i) => onTime(`2026-0${i + 1}-15`));
      expect(stampSlots(eight)).toEqual(eight.slice(2));
   });

   it('reads the stamps out for a screen reader', () => {
      expect(stampsLabel([])).toBe('No repayments yet');
      expect(stampsLabel([onTime('2026-09-30')])).toBe('1 repayment, oldest first: 1 on time, 0 late');
      expect(stampsLabel(parseRecordNumbers(SERVER_PAGE).stamps)).toBe('6 repayments, oldest first: 5 on time, 1 late');
   });

   it('dates', () => {
      expect(formatStampDay('2026-09-30')).toBe('Sep 30');
      expect(formatStampDay('2026-12-05')).toBe('Dec 5');
      expect(formatStampDay('soon')).toBe('');
      expect(formatLongDay('2026-12-20')).toBe('20 December 2026');
      expect(formatSince('2026-09')).toBe('September 2026');
      expect(formatSince(null)).toBe('');
      expect(formatSince('2026-13')).toBe('');
      // 23:30 UTC on the 19th is already the 20th in Manila.
      expect(manilaToday(new Date('2026-12-19T23:30:00Z'))).toBe('2026-12-20');
      expect(manilaToday(new Date('2026-12-19T15:59:00Z'))).toBe('2026-12-19');
   });

   it('the three meanings, word for word', () => {
      expect(RECORD_COPY.meanings.map((m) => `${m.title} ${m.text}`)).toEqual([
         'On time. Paid in full by the end of the day it was due.',
         'Late. Paid in full, but after the day it was due.',
         'Not paid. A loan that was never paid back.'
      ]);
   });
});

describe('copy rules', () => {
   const strings = (value: unknown): string[] =>
      typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];

   it('never a score, a bureau, "no papers", how limits grow, or a discount in the fixed words', () => {
      for (const text of strings(RECORD_COPY)) {
         expect(text).not.toMatch(/score|bureau|no papers|no payslip|skip|limit|discount|partner/i);
      }
   });

   it('says "credit score" and "bureau" only to say the record is neither', () => {
      const NOT_THESE = 'It is not a credit score and it is not a credit bureau report.';
      for (const file of [
         'src/components/creditRecord/RecordDocument.tsx',
         'src/lib/creditRecordPdf.ts',
         'src/app/r/page.tsx',
         'src/app/record/page.tsx',
         'src/views/dashboard-v2/components/MyRecordCard.tsx',
         'src/views/dashboard-v2/components/ShareRecordSheet.tsx'
      ]) {
         const code = read(file)
            .split('\n')
            .filter((line) => !line.trim().startsWith('//'))
            .join(' ')
            .replace(/\s+/g, ' ')
            .split(NOT_THESE)
            .join('')
            // The page wraps that sentence over two lines.
            .replace(/It is not a credit score and it is not a credit bureau report\./g, '')
            .replace(/not a credit score and it is not a credit\s+bureau report/g, '');
         expect(code, file).not.toMatch(/credit score|bureau/i);
      }
   });

   it('samples are invented and say so: no real code shape leaks a user', () => {
      for (const sample of Object.values(RECORD_PAGE_SAMPLES)) {
         if (sample) expect(cleanRecordCode(sample.code)).toBe(sample.code);
      }
      expect(RECORD_COPY.sample).toBe('Sample');
   });
});

describe('the share link', () => {
   it('tidies a code however it was typed', () => {
      expect(cleanRecordCode('7KQ2-M4XD')).toBe('7KQ2-M4XD');
      expect(cleanRecordCode('7kq2m4xd')).toBe('7KQ2-M4XD');
      expect(cleanRecordCode(' 7kq2 m4xd ')).toBe('7KQ2-M4XD');
   });

   it('refuses what cannot be a code, without asking the server', () => {
      for (const bad of [
         null,
         undefined,
         '',
         '7KQ2',
         '7KQ2-M4XD-9',
         '7KQ2-M4X0',
         '7KQ2-M4XO',
         '7KQ2-M4X1',
         '7KQ2-M4XI',
         "'; drop table x; --"
      ]) {
         expect(cleanRecordCode(bad)).toBeNull();
      }
   });

   it('prints the short address and links the full one', () => {
      expect(recordLinkText('7KQ2-M4XD')).toBe('moodeng.app/r/7KQ2-M4XD');
      expect(recordLink('7KQ2-M4XD')).toBe('https://moodeng.app/r/7KQ2-M4XD');
   });

   it('is kept out of search engines twice, by a header and by the page itself, and sends no referrer', () => {
      type Route = { src?: string; handle?: string; headers?: Record<string, string>; continue?: boolean };
      const routes = (JSON.parse(read('vercel.json')) as { routes: Route[] }).routes;
      const at = routes.findIndex((route) => route.headers?.['X-Robots-Tag'] !== undefined);
      const rule = routes[at];
      expect(rule.headers).toEqual({ 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Referrer-Policy': 'no-referrer' });
      // It only adds headers (the page is still served), and it comes before the files are looked up.
      expect(rule.continue).toBe(true);
      expect(at).toBeLessThan(routes.findIndex((route) => route.handle === 'filesystem'));
      const matches = (path: string) => new RegExp(rule.src ?? '').test(path);
      expect(['/r/7KQ2-M4XD', '/r/7kq2m4xd/'].every(matches)).toBe(true);
      expect(['/r', '/r/', '/record', '/repay', '/r/7KQ2-M4XD/more'].some(matches)).toBe(false);
      const head = read('src/components/creditRecord/useRecordPageHead.ts');
      expect(head).toContain('noindex, nofollow, noarchive');
      expect(head).toContain('no-referrer');
   });

   it('uses the same code alphabet as the database (no 0, 1, I or O)', () => {
      expect(MIGRATION).toContain("'^[2-9A-HJ-NP-Z]{8}$'");
      expect(MIGRATION).toContain('23456789ABCDEFGHJKLMNPQRSTUVWXYZ');
   });
});

describe('her own record', () => {
   const SERVER_MINE = {
      on: true,
      record: SERVER_PAGE,
      first_name: 'Kristine',
      name_short: 'Kristine D.',
      name_full: 'Kristine Dela Cruz',
      id_verified: true,
      payslip_checked: false,
      can_share: true,
      why_not: null,
      consent_version: '2026-12-20',
      share: null
   };

   it('renders nothing while the switch is off', () => {
      expect(parseMyRecord({ on: false })).toBeNull();
      expect(parseMyRecord(null)).toBeNull();
      expect(parseMyRecord({ ...SERVER_MINE, on: 'true' })).toBeNull();
   });

   it('reads whether she can share, and why not yet', () => {
      expect(parseMyRecord(SERVER_MINE)).toMatchObject({ canShare: true, whyNot: null, consentVersion: '2026-12-20', share: null });
      expect(parseMyRecord({ ...SERVER_MINE, can_share: false, why_not: 'no_repayment' })).toMatchObject({
         canShare: false,
         whyNot: 'no_repayment'
      });
      expect(parseMyRecord({ ...SERVER_MINE, can_share: false, why_not: 'no_id' })).toMatchObject({ canShare: false, whyNot: 'no_id' });
      // A reason always wins over a stray "can share".
      expect(parseMyRecord({ ...SERVER_MINE, can_share: true, why_not: 'no_id' })?.canShare).toBe(false);
   });

   it('reads her live link and its two switches', () => {
      const mine = parseMyRecord({
         ...SERVER_MINE,
         share: { code: '7KQ2-M4XD', show_full_name: false, show_job: true, job: 'va', created_on: '2026-12-20' }
      });
      expect(mine?.share).toEqual({ code: '7KQ2-M4XD', showFullName: false, showJob: true, job: 'va', createdOn: '2026-12-20' });
      // "Show my job" with a job that is not on the list shows no job.
      const odd = parseMyRecord({ ...SERVER_MINE, share: { code: '7KQ2-M4XD', show_job: true, job: 'Acme Corp' } });
      expect(odd?.share).toMatchObject({ showJob: false, job: null });
   });

   const mine = (share: MyRecord['share']): MyRecord => ({ ...MY_RECORD_SAMPLES['1'], share });

   it('shows first name and last initial unless she turned her full name on', () => {
      const off = toSharedRecord(
         mine({ code: '7KQ2-M4XD', showFullName: false, showJob: false, job: null, createdOn: '2026-12-20' }),
         '2026-12-21'
      );
      expect(off).toMatchObject({ name: 'Kristine D.', job: null, code: '7KQ2-M4XD', sharedOn: '2026-12-20', asOf: '2026-12-21' });
      const on = toSharedRecord(
         mine({ code: '7KQ2-M4XD', showFullName: true, showJob: true, job: 'va', createdOn: '2026-12-20' }),
         '2026-12-21'
      );
      expect(on).toMatchObject({ name: 'Kristine Dela Cruz', job: 'Virtual assistant' });
   });

   it('keeps a picked job hidden while "Show my job" is off, and has no link before she shares', () => {
      const hidden = toSharedRecord(
         mine({ code: '7KQ2-M4XD', showFullName: false, showJob: false, job: 'bpo', createdOn: '2026-12-20' }),
         '2026-12-21'
      );
      expect(hidden?.job).toBeNull();
      expect(toSharedRecord(mine(null), '2026-12-21')).toMatchObject({ code: '', name: 'Kristine D.', job: null });
   });

   it('has no page to show without a checked name', () => {
      expect(toSharedRecord(MY_RECORD_SAMPLES.noid, '2026-12-21')).toBeNull();
   });
});

describe('the job list', () => {
   it('is the same list, with the same words, as the database', () => {
      const body = MIGRATION.slice(MIGRATION.indexOf('function app_private.credit_record_job_label'));
      const labels = body.slice(0, body.indexOf('$$;'));
      const sql = [...labels.matchAll(/when '([a-z_]+)' then '([^']+)'/g)].map((m) => ({ key: m[1], label: m[2] }));
      expect(sql).toEqual(RECORD_JOBS.map((job) => ({ key: job.key, label: job.label })));
      const allowed = /job in \(([^)]*)\)/.exec(MIGRATION)?.[1].replace(/[\s']/g, '').split(',');
      expect(allowed).toEqual(RECORD_JOBS.map((job) => job.key));
   });

   it('has no free text: an unknown job has no label', () => {
      expect(jobLabel('va')).toBe('Virtual assistant');
      expect(jobLabel(null)).toBeNull();
      expect(jobLabel('Acme Corp' as never)).toBeNull();
   });
});

describe('the PDF wrapper', () => {
   const latin1 = (bytes: Uint8Array) => Array.from(bytes, (b) => String.fromCharCode(b)).join('');
   // Not a real picture: the wrapper only carries the bytes. 0xFF 0xD8 ... 0xFF 0xD9 with every byte value inside.
   const jpeg = Uint8Array.from([0xff, 0xd8, ...Array.from({ length: 256 }, (_, i) => i), 0xff, 0xd9]);
   const link = { url: 'https://moodeng.app/r/7KQ2-M4XD', rect: [461.82, 90.11, 547.27, 175.56] as [number, number, number, number] };

   const check = (bytes: Uint8Array, objects: number) => {
      const text = latin1(bytes);
      expect(text.startsWith('%PDF-1.4\n')).toBe(true);
      expect(text.endsWith('%%EOF\n')).toBe(true);
      const xrefAt = Number(/startxref\n(\d+)\n%%EOF/.exec(text)?.[1]);
      expect(text.slice(xrefAt, xrefAt + 5)).toBe('xref\n');
      const offsets = [...text.slice(xrefAt).matchAll(/(\d{10}) 00000 n \n/g)].map((m) => Number(m[1]));
      expect(offsets).toHaveLength(objects);
      offsets.forEach((offset, index) => expect(text.slice(offset, offset + `${index + 1} 0 obj`.length)).toBe(`${index + 1} 0 obj`));
      expect(text).toContain(`/Size ${objects + 1} /Root 1 0 R /Info ${objects} 0 R`);
      return text;
   };

   it('is one A4 page showing the picture, byte for byte', () => {
      const bytes = jpegToPdf(jpeg, { width: 1240, height: 1754 });
      const text = check(bytes, 6);
      expect(text).toContain('/MediaBox [0 0 595.28 841.89]');
      expect(text).toContain('/Kids [3 0 R] /Count 1');
      expect(text).toContain(
         `/Width 1240 /Height 1754 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length}`
      );
      expect(text).not.toContain('/Annots');
      const at = text.indexOf('/DCTDecode');
      const start = text.indexOf('stream\n', at) + 'stream\n'.length;
      expect(Array.from(bytes.slice(start, start + jpeg.length))).toEqual(Array.from(jpeg));
      expect(text.slice(start + jpeg.length, start + jpeg.length + 10)).toBe('\nendstream');
   });

   it('links the QR block to the live page', () => {
      const text = check(jpegToPdf(jpeg, { width: 1240, height: 1754 }, { link }), 7);
      expect(text).toContain('/Annots [6 0 R]');
      expect(text).toContain('/Subtype /Link /Rect [461.82 90.11 547.27 175.56]');
      expect(text).toContain('/URI (https://moodeng.app/r/7KQ2-M4XD)');
   });

   it('carries no name: only "Credit record" as its title, and the code in the file name', () => {
      const text = check(jpegToPdf(jpeg, { width: 10, height: 10 }, { title: 'Credit (record) \\ ñ' }), 6);
      expect(text).toContain('/Title (Credit \\(record\\) \\\\ ?)');
      expect(recordPdfName('7KQ2-M4XD')).toBe('moodeng-credit-record-7KQ2-M4XD.pdf');
      expect(recordPdfName('')).toBe('moodeng-credit-record.pdf');
   });
});
