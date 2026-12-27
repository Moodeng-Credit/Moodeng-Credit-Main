import { type AreaPerson, parseAreaTest } from '@/app/admin/areaTest/areaTestModel';

// Made-up people in the shape public.admin_area_test returns: for the tests and the DEV preview (/area-test-preview).
const fine = (key: string, label: string, why = 'here') => ({ key, label, answer: 'fine', why });
export const AREA_TEST_SAMPLE_ROWS: unknown[] = [
   {
      user_id: '00000000-0000-0000-0000-000000000001',
      name: 'Sample One',
      score: 87,
      today: 'call',
      today_text: 'Good fit since Dec 25, no call booked yet.',
      new: 'ask',
      new_text: 'Ask them for: Money history (part of one is here, not the whole last month)',
      differs: true,
      areas: [
         fine('id', 'Who they are', 'checked'),
         fine('job', 'Job', 'on their payslip'),
         fine('pay', 'Pay', 'payslips for the whole month: here'),
         { key: 'history', label: 'Money history', answer: 'missing', why: 'part of one is here, not the whole last month' },
         { key: 'betting', label: 'Betting', answer: 'later', why: 'none seen so far, the whole month is not here' },
         { key: 'loans', label: 'Other loans', answer: 'odd', why: 'borrowing to repay other loans' },
         fine('bills', 'Bills', 'no bill asked for yet')
      ],
      not_counted: []
   },
   {
      user_id: '00000000-0000-0000-0000-000000000002',
      name: 'Sample Two',
      score: 98,
      today: 'call',
      today_text: 'Good fit since Dec 26, no call booked yet.',
      new: 'look',
      new_text: 'A person looks at: Pay (payslips for the whole month: sent, nobody has looked yet)',
      differs: false,
      areas: [
         fine('id', 'Who they are', 'checked on the loan form'),
         fine('job', 'Job', 'shown by what they sent'),
         { key: 'pay', label: 'Pay', answer: 'ours', why: 'payslips for the whole month: sent, nobody has looked yet' },
         fine('history', 'Money history'),
         fine('betting', 'Betting', 'none seen'),
         fine('loans', 'Other loans', 'none seen'),
         fine('bills', 'Bills', 'no bill asked for yet')
      ],
      not_counted: []
   },
   {
      user_id: '00000000-0000-0000-0000-000000000003',
      name: 'Sample Three',
      score: 63,
      today: 'look',
      today_text: 'Waits for our yes or no since Dec 24 (3 days).',
      new: 'loan',
      new_text: 'Everything is in and fine: loan, no call',
      differs: true,
      areas: [
         fine('id', 'Who they are', 'checked'),
         fine('job', 'Job', 'on their payslip'),
         fine('pay', 'Pay', 'payslips for the whole month: here; seen arriving in their account'),
         fine('history', 'Money history'),
         fine('betting', 'Betting', 'none seen'),
         fine('loans', 'Other loans', 'none seen'),
         fine('bills', 'Bills', 'the bill: here')
      ],
      not_counted: ['weak answers in the interview'],
      today_why: 'To look at: weak answers in the interview'
   },
   {
      user_id: '00000000-0000-0000-0000-000000000004',
      name: 'Sample Four',
      score: 82,
      today: 'look',
      today_text: 'Waits for our yes or no since Dec 25 (2 days).',
      new: 'no',
      new_text: 'No: betting of ₱1,500, our limit is ₱1,000, and nothing says they are an agent',
      differs: true,
      areas: [
         fine('id', 'Who they are', 'checked on the loan form'),
         fine('job', 'Job', 'on their payslip'),
         { key: 'pay', label: 'Pay', answer: 'odd', why: 'money that does not fit them' },
         { key: 'history', label: 'Money history', answer: 'missing', why: 'only 9 days, asked for again', also: 'Money passing through.' },
         { key: 'betting', label: 'Betting', answer: 'no', why: 'betting of ₱1,500, our limit is ₱1,000, and nothing says they are an agent' },
         fine('loans', 'Other loans', 'none seen'),
         { key: 'bills', label: 'Bills', answer: 'missing', why: 'the bill: not here yet' }
      ],
      not_counted: ['a warning on their page']
   }
];
export const AREA_TEST_SAMPLE: AreaPerson[] = parseAreaTest(AREA_TEST_SAMPLE_ROWS);
