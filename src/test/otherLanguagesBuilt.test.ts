// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';

import { followupTitle } from '@/app/screen/intake/copy';
import { billUnderQuestion } from '@/lib/billName';
import { type BorrowerContextInput, buildBorrowerContextFit } from '@/lib/borrowerContextFit';
import { dayMonthWords } from '@/lib/otherLanguages';
import { missingDaysLine, paperText } from '@/lib/papersStep';
import { linkChange } from '@/lib/proofRequests';
import { addNowIn } from '@/lib/twoMonths';
import { plusOneSpinView } from '@/views/dashboard-v2/components/LimitSpinPrompt';
import { sentenceDateLocale, spinUnlockLabel } from '@/views/dashboard-v2/limitSpinDisplay';

// Sentences built around a name, a date or an amount: the page translator cannot match them, so Bahasa, Thai and
// Vietnamese have their own words in the code. All data here is made up.
const OTHERS = ['id', 'th', 'vi'] as const;
const SEEN =
   'We saw payments to Play Zone in your history. If they were for your customers, show us that they sent you the money: GCash receipts or your chats with them.';
const WHO =
   'We saw payments to Play Zone in your history. Tell us who made them, and who else uses this account. If it was you, just say so.';

describe('sentences built in code, for Bahasa, Thai and Vietnamese', () => {
   afterEach(() => {
      document.documentElement.lang = 'en';
   });

   it('the paper hints with a name inside', () => {
      const shot = 'A screenshot of your Example Bank showing your pay for 30 Apr';
      expect(paperText(shot, 'en')).toBe(shot);
      expect(paperText(shot, 'fil')).toBe('Screenshot ng Example Bank mo, kita ang sahod mo para sa 30 Apr');
      expect(paperText(shot, 'en', 'id')).toBe('Screenshot Example Bank kamu yang menunjukkan gajimu untuk 30 Apr');
      expect(paperText(shot, 'en', 'th')).toBe('ภาพหน้าจอ Example Bank ของคุณที่เห็นเงินเดือนของวันที่ 30 เม.ย.');
      expect(paperText(shot, 'en', 'vi')).toBe('Ảnh chụp màn hình Example Bank của bạn cho thấy lương ngày 30 tháng Tư');
      const bank = 'The history of your Example Bank, from 30 Apr to today';
      expect(paperText(bank, 'en', 'id')).toBe('Riwayat Example Bank kamu, dari 30 Apr sampai hari ini');
      expect(paperText(bank, 'en', 'th')).toBe('ประวัติ Example Bank ของคุณ ตั้งแต่ 30 เม.ย. ถึงวันนี้');
      expect(paperText(bank, 'en', 'vi')).toBe('Lịch sử Example Bank của bạn, từ 30 tháng Tư đến hôm nay');
      for (const locale of OTHERS)
         for (const text of [SEEN, WHO]) {
            const own = paperText(text, 'en', locale);
            expect(own).toContain('Play Zone');
            expect(own).not.toMatch(/We saw|history|customers/);
         }
      // Four long names (the most the server sends) still match.
      const four = Array(4).fill('EXAMPLE GAMES AND ENTERTAINMENT CENTER').join(', ');
      expect(paperText(WHO.replace('Play Zone', four), 'en', 'id')).toContain(`pembayaran ke ${four} di riwayatmu`);
      expect(paperText(SEEN, 'en', 'id')).not.toBe(paperText(WHO, 'en', 'id'));
   });
   it('English, Filipino and the texts the page knows stay as they are', () => {
      expect(paperText(SEEN, 'en')).toBe(SEEN);
      expect(paperText(SEEN, 'en', 'en')).toBe(SEEN);
      expect(paperText(SEEN, 'fil', 'fil')).toBe(paperText(SEEN, 'fil'));
      const known = SEEN.replace('Play Zone', 'betting sites');
      for (const locale of OTHERS) {
         expect(paperText(known, 'en', locale)).toBe(known);
         expect(paperText('Your payslips', 'en', locale)).toBe('Your payslips');
      }
   });
   it('"Now add …": the dates, "and", and the same app', () => {
      const ranges = [
         { from: '2026-10-23', to: '2026-11-05' },
         { from: '2026-12-01', to: '2026-12-25' }
      ];
      expect(addNowIn(ranges, '2026-12-25', 'GCash', 'id')).toBe(
         'Sekarang tambahkan 23 Okt sampai 5 Nov dan 1 Des sampai hari ini, dari GCash yang sama.'
      );
      expect(addNowIn(ranges, '2026-12-25', 'Maya', 'th')).toBe('ตอนนี้เพิ่ม 23 ต.ค. ถึง 5 พ.ย. และ 1 ธ.ค. ถึงวันนี้ จาก Maya เดิม');
      expect(addNowIn(ranges.slice(1), '2026-12-25', null, 'vi')).toBe('Giờ hãy thêm từ 1 tháng Mười Hai đến hôm nay.');
      expect(addNowIn(ranges.slice(1), '2026-12-25', 'GCash', 'vi')).toBe(
         'Giờ hãy thêm từ 1 tháng Mười Hai đến hôm nay, từ cùng GCash như trước.'
      );
      expect(dayMonthWords('12 May', 'id')).toBe('12 Mei');
      expect(dayMonthWords('soon', 'id')).toBe('soon');
      expect(missingDaysLine({ id: 'x', label: 'Your ID', hint: '', from: null, window: null } as never, 'en', 'id')).toBeNull();
   });
   it('whose bill it is', () => {
      expect(billUnderQuestion('Lorna Cruz', 'en')).toBe('This is under Lorna Cruz. Who is that to you?');
      expect(billUnderQuestion('Lorna de la Cruz', 'en', 'id')).toBe('Ini atas nama Lorna de la Cruz. Siapa dia bagimu?');
      for (const locale of OTHERS) expect(billUnderQuestion('Lorna de la Cruz', 'en', locale)).toContain('Lorna de la Cruz');
   });
   it('the sign-up questions with a sender or a deduction name', () => {
      const sender = { kind: 'sender' as const, php: 5000, date: '2026-11-15', text: 'ANA SAMPLE' };
      const deduct = { kind: 'deduct' as const, php: 800, date: null, text: 'Coop loan' };
      const english = [followupTitle(sender, 'en'), followupTitle(deduct, 'en')];
      for (const locale of OTHERS) {
         document.documentElement.lang = locale;
         expect(followupTitle(sender, 'en')).toContain('**ANA SAMPLE**');
         expect(followupTitle(sender, 'en')).toContain('5,000');
         expect(followupTitle(deduct, 'en')).toContain('**Coop loan**');
         expect([followupTitle(sender, 'en'), followupTitle(deduct, 'en')]).not.toEqual(english);
      }
      document.documentElement.lang = 'vi';
      expect(followupTitle(sender, 'en')).toContain('15 tháng Mười Một');
   });
   it('a changed list comes in pieces: the lead, then each paper name', () => {
      const item = (id: string, label: string) => ({ id, kind: 'photo', label }) as never;
      const change = linkChange(
         [item('a', 'Your payslips'), item('b', 'Your ID'), item('d', 'A paper we typed')],
         [item('a', 'Your payslips'), item('c', 'Your bill')],
         ['Your ID']
      );
      expect(change?.said).toEqual([
         { lead: 'We have:', labels: ['Your ID'] },
         { lead: 'Not needed now:', labels: ['A paper we typed'] },
         { lead: 'Please add:', labels: ['Your bill'] }
      ]);
      expect(change?.en).toBe('This list changed. We have: Your ID. Not needed now: A paper we typed. Please add: Your bill.');
   });
   it('the spin words and its date', () => {
      const args = { on: true, tier: 2, slices: [1, 1, 2, 1], amount: 1, bonus: 0, lost: false };
      const en = plusOneSpinView({ ...args, locale: 'en' })?.plusOne;
      for (const locale of OTHERS) {
         const own = plusOneSpinView({ ...args, locale })?.plusOne;
         expect(own?.line).toBeTruthy();
         expect(own?.line).not.toBe(en?.line);
         expect(spinUnlockLabel('2026-12-04T02:00:00Z', locale)).toMatch(/4/);
         expect(spinUnlockLabel('2026-12-04T02:00:00Z', locale)).not.toBe('Fri, Dec 4');
      }
      expect(spinUnlockLabel('2026-12-04T02:00:00Z', 'fil')).toBe('Fri, Dec 4');
   });
   it('the "pay from" date inside a sentence: their own month name; English and Filipino as before', () => {
      const day = (locale?: string) =>
         new Date('2026-12-25T07:00:00Z').toLocaleDateString(sentenceDateLocale(locale), {
            month: 'short',
            day: 'numeric',
            timeZone: 'Asia/Manila'
         });
      for (const locale of [undefined, 'en', 'fil']) expect(day(locale)).toBe('Dec 25');
      for (const locale of OTHERS) {
         expect(day(locale)).toContain('25');
         expect(day(locale)).not.toContain('Dec');
      }
   });
});

describe('the first line lenders read about a borrower', () => {
   const input: BorrowerContextInput = {
      borrowerName: 'Ana Sample',
      requestDate: new Date('2026-12-01T00:00:00Z'),
      dueDate: new Date('2026-12-15T00:00:00Z'),
      amount: 15,
      reason: 'bills',
      incomeType: 'full-time',
      paydayType: 'weekly',
      paydayStart: 1,
      paydayEnd: 5,
      gapReasons: ['bills_before_payday', 'transport', 'gap_before_payday', 'school books'],
      monthlyIncome: '700_plus',
      monthlyExpenses: '50_150',
      profession: 'I am a call center agent',
      otherIncome: 'online selling'
   };
   const lines = (extra: Partial<BorrowerContextInput>, locale?: 'en' | 'fil' | 'id' | 'th' | 'vi') =>
      buildBorrowerContextFit({ ...input, ...extra }, locale).paragraphText.split('\n');
   it('English is unchanged; the trust line and chips are the same in every language', () => {
      expect(lines({}, 'en')).toEqual(lines({}));
      for (const locale of ['fil', ...OTHERS] as const) {
         expect(lines({}, locale).slice(1)).toEqual(lines({}).slice(1));
         expect(buildBorrowerContextFit(input, locale).chips).toEqual(buildBorrowerContextFit(input).chips);
      }
   });
   it('says the same facts, with what they typed kept', () => {
      expect(lines({}, 'id')[0]).toBe(
         'Ana Sample punya penghasilan tetap (di atas $700, gajian mingguan). Sumber penghasilan utama: call center agent. Penghasilan lain: online selling. Pengeluarannya $50–$150 sebulan untuk tagihan, transportasi, dan school books.'
      );
      expect(lines({ gapReasons: ['bills_before_payday', 'transport'] }, 'th')[0]).toBe(
         'Ana Sample มีรายได้ที่มั่นคง (มากกว่า $700, เงินออกรายสัปดาห์) รายได้หลัก: call center agent รายได้อื่น: online selling ใช้จ่าย $50–$150 ต่อเดือนไปกับค่าบิล และค่าเดินทาง'
      );
      for (const locale of ['fil', ...OTHERS] as const) {
         const first = lines({}, locale)[0];
         for (const fact of ['Ana Sample', '$700', 'call center agent', 'online selling', '$50–$150', 'school books'])
            expect(first).toContain(fact);
         expect(first).not.toMatch(/undefined|demonstrates|a month/);
      }
   });
   it('no income, no costs, no name', () => {
      for (const locale of ['fil', ...OTHERS] as const) {
         const first = lines({ borrowerName: ' ', incomeType: 'none', gapReasons: [] }, locale)[0];
         expect(first).toContain('$15');
         expect(first).not.toMatch(/undefined|null|This borrower|\s{2}/);
      }
      expect(
         lines(
            {
               borrowerName: '',
               incomeType: 'freelance',
               monthlyIncome: undefined,
               paydayType: 'irregular',
               gapReasons: [],
               profession: '',
               otherIncome: ''
            },
            'fil'
         )[0]
      ).toBe('Per project ang kita ng borrower na ito.');
   });
});
