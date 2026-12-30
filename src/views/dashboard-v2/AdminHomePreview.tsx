import { useEffect, useState } from 'react';

import { useSearchParams } from 'react-router-dom';

// The guard on the real admin pages loads this one.
import '@/app/admin/adminFigmaLook.css';
import { AdminHomeLayout, type DailyCheck, DailyCheckNote } from '@/app/admin/AdminHome';
import { applyAdminLook } from '@/app/admin/adminLook';
import { CloseSample } from '@/app/admin/close/ClosePreview';
import type { ChatPromise } from '@/app/admin/collect/chatPromises';
import CollectRow from '@/app/admin/collect/CollectRow';
import type { Contact } from '@/app/admin/collect/contactModel';
import { type BookRow, collectCounts, type LateBook, rowsInBand } from '@/app/admin/collect/lateBook';
import TalkSheet from '@/app/admin/collect/TalkSheet';
import { Panel } from '@/app/admin/creditLineUi';
import { HomeWorklistView } from '@/app/admin/home/HomeWorklist';
import type { HomeWorkGroup, HomeWorkItem } from '@/app/admin/home/homeWorkModel';
import type { LateChat } from '@/app/admin/home/lateChats';
import { LatePeopleView } from '@/app/admin/home/LatePeople';
import { type LateContact, lateToContact } from '@/app/admin/home/lateToContact';
import { type RepayLoanRow, repaymentPicture } from '@/app/admin/repaymentModel';
import { RepaymentCharts } from '@/app/admin/RepaymentPanel';
import type { OpenTeamNote } from '@/app/admin/teamNotesApi';

// Every person, amount and date below is made up (the first names are fruit and food). The counts are like a real
// day: 13 people late with $240, 2 due today with $34.10, a few decisions from this week and many older ones.

const NOW = Date.parse('2026-12-27T03:00:00Z');
const TODAY = '2026-12-27';
const ago = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();
const day = (daysLate: number) => new Date(NOW - daysLate * 86_400_000).toISOString().slice(0, 10);

const late = (n: number, name: string, daysLate: number, dollars: number, more: Partial<BookRow> = {}): BookRow => ({
   loanId: `loan-${n}`,
   trackingId: null,
   userId: `late-${n}`,
   person: {
      id: `late-${n}`,
      username: name.toLowerCase().replace(/\W+/g, '_'),
      display_name: name,
      email: null,
      telegram_username: null,
      wallet_address: null,
      // Every second person has a WhatsApp number, so both kinds of row are on the page.
      whatsapp_number: n % 2 ? `+63 900 555 01${String(n).padStart(2, '0')}` : null,
      facebook_name: name
   },
   dueDollars: dollars,
   leftDollars: dollars,
   dueOn: day(daysLate),
   daysLate,
   band:
      daysLate === 0 ? 'today' : daysLate <= 3 ? '1-3' : daysLate <= 7 ? '4-7' : daysLate <= 14 ? '8-14' : daysLate <= 30 ? '15-30' : '30+',
   coming: [],
   part: null,
   notCounted: null,
   money: null,
   team: false,
   indonesia: false,
   first: false,
   ...more
});

const ROWS: BookRow[] = [
   late(1, 'Mango Santos', 2, 22),
   late(2, 'Pandan Cruz', 5, 11),
   late(3, 'Ube Reyes', 6, 22),
   late(4, 'Calamansi Lim', 7, 16.5),
   late(5, 'Guava Mendoza', 8, 22),
   late(6, 'Lychee Navarro', 9, 11),
   late(7, 'Papaya Aquino', 9, 22),
   late(8, 'Durian Villanueva-Dela Cruz', 14, 22),
   late(9, 'Atis Ramos', 14, 16.5),
   late(10, 'Kamote Garcia', 14, 11),
   late(11, 'Singkamas Torres', 15, 22),
   late(12, 'Langka Bautista', 17, 20),
   late(13, 'Santol Flores', 33, 22),
   late(14, 'Buko Salazar', 0, 22),
   late(15, 'Saging Castillo', 0, 12.1)
];
const BOOK: LateBook = { rows: ROWS, today: TODAY, labelsMissing: false };

const contact = (n: number, hours: number, more: Partial<Contact>): Contact => ({
   at: ago(hours),
   loanId: `loan-${n}`,
   userId: `late-${n}`,
   kind: 'talk',
   outcome: null,
   promisedOn: null,
   note: null,
   by: 'emma',
   ...more
});
const CONTACTS: Contact[] = [
   contact(4, 30, { outcome: 'will_pay', promisedOn: '2026-12-24', note: 'Pay comes on the 24th' }),
   contact(2, 26, { kind: 'nudge' }),
   contact(7, 20, { outcome: 'will_pay', promisedOn: '2026-12-29', by: 'george' }),
   contact(9, 130, { outcome: 'no_answer' }),
   contact(12, 200, { kind: 'checkIn', by: null })
];

const note = (n: number, name: string, lines: string[]): OpenTeamNote => ({
   id: `note-${n}`,
   userId: `late-${n}`,
   name,
   username: null,
   source: 'person',
   lines: lines.map((text, i) => ({ key: `l${i}`, text })),
   reason: null,
   at: ago(60),
   by: 'George'
});
const NOTES: OpenTeamNote[] = [
   note(1, 'Mango Santos', ['Agreed on Messenger: pays $11 on Dec 30 and the rest on Jan 5. No fee.']),
   note(2, 'Pandan Cruz', [
      'Wrote on Messenger on Dec 20 that the phone was stolen and somebody else took the money out of the wallet. Looks like they were scammed, so no reminders with a fee until George has looked at the chat.'
   ]),
   note(3, 'Ube Reyes', [
      'Phone is broken, answers only on Messenger in the evening.',
      'Sister can be asked too.',
      'Do not call before noon.'
   ])
];

const item = (id: string, title: string, hours: number, detail?: string, href = '/admin/requests'): HomeWorkItem => ({
   id,
   title,
   detail,
   userId: id,
   waitingSince: ago(hours),
   href
});
const group = (
   key: string,
   title: string,
   short: string,
   seeAllHref: string,
   items: HomeWorkItem[],
   more: Partial<HomeWorkGroup> = {}
): HomeWorkGroup => ({ key, title, short, seeAllHref, items, total: items.length, state: 'ready', tone: 'soon', ...more });

const GROUPS: HomeWorkGroup[] = [
   group(
      'requests',
      'Loan requests to decide',
      'Loan requests',
      '/admin/requests',
      [item('w1', 'Suha Marquez', 5, '$20 request'), item('w2', 'Bayabas Ong', 28, '$15 request')],
      { tone: 'now' }
   ),
   group('calls', 'Calls to decide', 'Calls to decide', '/admin/calls', [item('w3', 'Kaimito Dizon', 9, undefined, '/admin/calls')], {
      tone: 'now',
      olderTotal: 1
   }),
   group(
      'pre-screening',
      'Pre-screenings to decide',
      'Pre-screenings',
      '/admin/pre-screening',
      [
         item('w4', 'Duhat Soriano', 3, undefined, '/admin/pre-screening'),
         item('w5', 'Rambutan Pascual', 40, undefined, '/admin/pre-screening'),
         item('w6', 'Chico Valdez', 77, undefined, '/admin/pre-screening')
      ],
      { total: 5, olderTotal: 12 }
   ),
   group(
      'income-docs',
      'Income papers to decide',
      'Income papers',
      '/admin/income-docs',
      [
         item('w6', 'Chico Valdez', 50, 'Payslip', '/admin/income-docs'),
         item('w7', 'Macopa Ferrer', 100, 'Bank statement', '/admin/income-docs')
      ],
      { olderTotal: 14 }
   ),
   group(
      'proof-requests',
      'Proof sent in, to check',
      'Proof to check',
      '/admin/proof-requests',
      [item('w8', 'Sineguelas Abad', 14, '3 papers', '/admin/proof-requests')],
      { olderTotal: 7 }
   ),
   group('bills', 'Bills to pay', 'Bills', '/admin/bills', [
      { id: 'b1', title: 'Database, December', detail: '$25.00', waitingSince: ago(30), href: '/admin/bills' }
   ]),
   group('referral-claims', 'Friends people say they invited', 'Friends', '/admin/referrals', [], { total: 4, tone: 'plain' }),
   group('ai-lessons', 'AI lessons waiting for a yes', 'AI lessons', '/admin/ai-brain', [], { total: 2, tone: 'plain' })
];
const lateGroup = (total: number, state: HomeWorkGroup['state'] = 'ready'): HomeWorkGroup =>
   group('late', 'People late on a loan', 'People late', '/admin/collect?band=late', [], { total, state, tone: 'now' });

// A few loans since November, so the four numbers on top have something to show.
const REPAY_ROWS: RepayLoanRow[] = Array.from({ length: 24 }, (_, i) => {
   const paid = i % 4 !== 0;
   return {
      id: `repay-${i}`,
      borrower_user_id: `repay-user-${i % 16}`,
      loan_amount: 20,
      total_repayment_amount: 22,
      repaid_amount: paid ? 22 : 0,
      repayment_status: paid ? 'Paid' : 'Unpaid',
      repayment_schedule: null,
      funded_at: `2026-11-${String(5 + (i % 20)).padStart(2, '0')}T04:00:00Z`,
      due_date: `2026-12-${String(2 + (i % 20)).padStart(2, '0')}T00:00:00Z`,
      due_timezone: 'Asia/Manila',
      due_moved_days: null,
      repaid_at: paid ? `2026-12-${String(1 + (i % 20)).padStart(2, '0')}T04:00:00Z` : null,
      borrower: { username: `sample_${i % 16}`, created_at: '2026-11-03T00:00:00Z', is_test: false }
   };
});

const PASSED: DailyCheck = { ran: true, ok: true, issues: 0, checkedAt: 'Dec 27, 6:00 AM', lines: [] };
const FOUND: DailyCheck = {
   ran: true,
   ok: false,
   issues: 3,
   checkedAt: 'Dec 27, 6:00 AM',
   lines: [
      { code: 'flagged_request_still_open', label: 'Flagged request still open', count: 2, tab: 'requests' },
      { code: 'verified_borrower_missing_wallet', label: 'Verified borrower without a wallet', count: 1, tab: null }
   ] as DailyCheck['lines']
};

/** Two people wrote to us, one was written to in the inbox. */
const CHATS = new Map<string, LateChat>([
   ['late-5', { typedAt: null, wroteAt: ago(5) }],
   ['late-6', { typedAt: ago(30), wroteAt: ago(1) }],
   ['late-1', { typedAt: ago(3), wroteAt: ago(9) }]
]);

/** What some wrote on Messenger about paying: today, a day that passed, no day, not yet, and "already paid". */
const SAID = new Map<string, ChatPromise>([
   ['loan-14', { kind: 'will_pay', day: TODAY, words: 'mamaya po 3pm', saidAt: ago(2) }],
   ['loan-3', { kind: 'will_pay', day: '2026-12-26', words: 'bukas po babayaran ko', saidAt: ago(40) }],
   ['loan-5', { kind: 'will_pay', day: '2026-12-30', words: 'sweldo ko sa 30, bayad agad', saidAt: ago(5) }],
   ['loan-6', { kind: 'cant_yet', day: null, words: 'sorry wala pa po talaga', saidAt: ago(1) }],
   ['loan-8', { kind: 'will_pay', day: null, words: 'malapit na po', saidAt: ago(20) }],
   ['loan-10', { kind: 'says_paid', day: null, words: 'nagbayad na po ako kahapon', saidAt: ago(3) }]
]);

const STATES = ['full', 'contacted', 'notes', 'names', 'empty', 'loading', 'failed', 'nohistory'] as const;
type State = (typeof STATES)[number];

/**
 * Dev only: Admin → Home with made-up people, no account and no calls to the database.
 * ?state=full (default: 13 late, nobody contacted yet) | contacted (promises and nudges saved) | notes (team notes on
 * three people) | names (decisions with their names) | empty (nobody late, nothing waiting) | loading | failed (reads
 * failed, the data check found something) | nohistory (what we already did could not be read). &folds=open opens the
 * shut parts. &collect=1 shows the same people as Collect does. The shell's side menu is left out; its room is kept free on a wide screen.
 */
export default function AdminHomePreview() {
   const [params] = useSearchParams();
   useEffect(() => applyAdminLook(), []);
   const asked = params.get('state') as State | null;
   const state: State = asked && STATES.includes(asked) ? asked : 'full';
   const [talking, setTalking] = useState<LateContact | null>(null);
   const [notice, setNotice] = useState<string | null>(null);

   const book: LateBook = state === 'empty' ? { ...BOOK, rows: [] } : BOOK;
   const read = state !== 'loading' && state !== 'failed';
   const activity =
      state === 'contacted' ? { contacts: CONTACTS, calls: null, said: SAID } : { contacts: [], calls: null, said: new Map() };
   const people = read ? lateToContact(rowsInBand(book, 'late'), activity, TODAY, NOW, state === 'contacted' ? CHATS : new Map()) : null;
   const counts = collectCounts(book);
   const groups: HomeWorkGroup[] =
      state === 'empty'
         ? [...GROUPS.map((entry) => ({ ...entry, items: [], total: 0, olderTotal: 0 })), lateGroup(0)]
         : state === 'loading'
           ? [
                ...GROUPS.map((entry) => ({ ...entry, items: [], total: 0, olderTotal: 0, state: 'loading' as const })),
                lateGroup(0, 'loading')
             ]
           : state === 'failed'
             ? [
                  ...GROUPS.map((entry, i) =>
                     i === 1 || i === 3 ? { ...entry, state: 'failed' as const, retry: () => undefined } : entry
                  ),
                  lateGroup(0, 'failed')
               ]
             : [...GROUPS, lateGroup(counts.latePeople)];
   const stand = (title: string) => (
      <Panel title={title}>
         <p className="text-sm text-[#a89bb8]">Not in this preview: on the real page this reads the database when the part is opened.</p>
      </Panel>
   );

   if (params.get('collect'))
      return (
         <main className="min-h-screen bg-[#120429] px-3 pb-12 pt-4 text-white sm:px-6 lg:pl-[256px]">
            <ul className="space-y-3">
               {book.rows.map((row) => (
                  <CollectRow
                     activity={activity}
                     activityLoading={false}
                     key={row.loanId}
                     notes={[]}
                     now={NOW}
                     onSent={() => undefined}
                     onTalk={() => undefined}
                     row={row}
                     today={TODAY}
                     trail={{ label: 'Collect', ids: [] }}
                  />
               ))}
            </ul>
         </main>
      );

   return (
      <main className="min-h-screen bg-[#120429] px-3 pb-12 pt-4 text-white sm:px-6 lg:pl-[256px]">
         <AdminHomeLayout
            changes={stand('Since you last looked')}
            charts={stand('Loans over time')}
            check={<DailyCheckNote check={state === 'failed' ? FOUND : PASSED} loaded onOpen={() => undefined} />}
            close={<CloseSample />}
            foldsOpen={params.get('folds') === 'open' ? true : undefined}
            late={
               <LatePeopleView
                  counts={read ? counts : null}
                  history={state === 'nohistory' ? 'failed' : 'ready'}
                  notes={state === 'notes' ? NOTES : []}
                  notice={notice}
                  now={NOW}
                  onReload={() => undefined}
                  onTalk={setTalking}
                  people={people}
                  state={state === 'failed' ? 'failed' : state === 'loading' ? 'loading' : 'ready'}
                  today={TODAY}
               />
            }
            money={stand('Money with borrowers')}
            repayment={
               <Panel
                  aside={<span className="text-xs text-[#a89bb8]">Loans given since Nov 1. Team accounts and scammed people left out</span>}
                  title="Are people paying us back?"
               >
                  <RepaymentCharts picture={repaymentPicture(REPAY_ROWS, [], NOW)} />
               </Panel>
            }
            work={<HomeWorklistView decisionNames={state === 'names'} groups={groups} now={NOW} />}
         />
         {talking ? (
            <TalkSheet
               call={undefined}
               name={talking.loans[0].person?.display_name ?? 'No name'}
               onClose={() => setTalking(null)}
               onSave={async () => {
                  setNotice(`Saved for ${talking.loans[0].person?.display_name} (not really: this is the preview).`);
                  setTalking(null);
               }}
               row={talking.loans[0]}
               today={TODAY}
            />
         ) : null}
      </main>
   );
}
