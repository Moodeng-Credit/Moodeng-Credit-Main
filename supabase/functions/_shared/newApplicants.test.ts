import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { BAND_IDS } from './intakeCards.ts';
import { applicantButtons, type ApplicantRow, type ApplicantScreen, applicantsText, isWaiting, postParts, rankApplicants } from './newApplicants.ts';
import { countLine } from './newApplicantsList.ts';

const NOW = Date.parse('2026-12-24T08:00:00Z');
// Made-up people.
const person = (id: string, more: Partial<ApplicantRow> = {}): ApplicantRow => ({
   user_id: id,
   name: `Test ${id}`,
   username: `test.${id}`,
   facebook_name: null,
   signed_up_at: '2026-12-24T02:00:00Z',
   source: null,
   code: null,
   messenger: true,
   access: 'none',
   access_reason: null,
   blocked: false,
   id_check: false,
   call_at: null,
   borrowed: false,
   papers: [],
   twins: [],
   screen: null,
   ...more
});
const screen = (more: Partial<ApplicantScreen> = {}): ApplicantScreen => ({
   id: 's1',
   status: 'graded',
   created_at: '2026-12-24T02:00:00Z',
   sent_at: '2026-12-24T03:00:00Z',
   last_at: '2026-12-24T03:00:00Z',
   score: 60,
   questions: [],
   answers: [],
   draft_job: null,
   draft_videos: 0,
   intake: { band: BAND_IDS[2], jobstart: 'gt12' } as unknown as ApplicantScreen['intake'],
   intake_reads: {},
   intake_result: { holds: [], leftOverPhp: 5000 },
   grade: { gambling: { count: 0 } } as unknown as ApplicantScreen['grade'],
   auto_flags: [],
   last_ask: null,
   asked_at: null,
   decision: null,
   decided_by: null,
   reason: null,
   ...more
});
const slip = { readable: true, doc_type: 'payslip', employer: 'Sample Corp', monthly_php: 21000 };
const slipRead = { ...slip, problem: null, holder_name: 'Test best', institution: null, currency: 'PHP', period_start: '2026-11-01', period_end: '2026-11-30', months_covered: 1, transactions: 0, monthly_in: null, monthly_income_usd: 350, net_pay: 19000, gross_pay: 21000, warnings: [] };
const history = { readable: true, doc_type: 'gcash_history', history: { lines: 80, from: '2026-11-20', to: '2026-12-22', days: 33, bet: { count: 0 } } };
const proven = (more: Partial<ApplicantScreen> = {}) =>
   screen({
      intake_reads: { proof: slip, gcash: history } as unknown as ApplicantScreen['intake_reads'],
      grade: {
         gambling: { count: 0 },
         income: { read: slipRead },
         goal_check: { goals: [{ goal: 'work', result: 'proven', because: 'Payslip fits the job' }, { goal: 'income', result: 'proven', because: 'Payslip shows pay' }], problems: [] }
      } as unknown as ApplicantScreen['grade'],
      ...more
   });
const one = (r: ApplicantRow) => rankApplicants([r], NOW)[0];

Deno.test('puts proven people first, then who to ask, then the rest, and numbers only the first two', () => {
   const list = rankApplicants(
      [
         person('idle'),
         person('no', { access: 'rejected', access_reason: 'gambling', screen: screen() }),
         person('half', { screen: screen({ sent_at: null, draft_job: 'Cashier' }) }),
         person('thin', { screen: screen() }),
         person('best', { screen: proven() })
      ],
      NOW
   );
   assertEquals(list.map((a) => [a.userId, a.group, a.place]), [
      ['best', 'good', 1],
      ['thin', 'ask', 2],
      ['no', 'no', null],
      ['half', 'started', null],
      ['idle', 'signed_up', null]
   ]);
   assertEquals(countLine(list), '5 new · 3 finished · 1 look good · 1 to ask · 1 turned down');
});

Deno.test('says what is good and what is missing', () => {
   const best = one(person('best', { screen: proven() }));
   assert(best.good.join('\n').includes('Sample Corp'));
   assert(best.good.join('\n').includes('No betting in their history'));
   assertEquals(best.bad, []);
   const thin = one(person('thin', { screen: screen() }));
   assert(thin.bad.join('\n').includes('No bank or GCash history yet'));
});

Deno.test('someone the team turned down is never numbered, whatever their papers say', () => {
   const a = one(person('x', { screen: proven({ decision: 'not_fit', reason: 'Sam 2026-12-13: story does not fit' }) }));
   assertEquals([a.group, a.place, a.standing.text], ['no', null, 'Turned down: story does not fit']);
});

Deno.test('a history sent later replaces "no history yet", and never claims there is no betting', () => {
   const papers = [{ type: 'bank_statement', at: '2026-12-24T05:00:00Z', from: '2026-11-03', to: '2026-12-16', net: null, decision: null, betting: false }];
   const a = one(person('late', { screen: screen(), papers }));
   assert(a.good.join('\n').includes('Sent a bank or GCash history on their account'));
   assert(!/No bank or GCash history|No betting/.test([...a.good, ...a.bad].join('\n')));
   const b = one(person('bet', { screen: screen(), papers: [{ ...papers[0], betting: true }] }));
   assert(b.bad.includes('Betting in the papers on their account'));
});

Deno.test('knows an asked question from an answered one', () => {
   const asked_at = '2026-12-24T06:00:00+00:00';
   const standing = (more: Partial<ApplicantScreen>) => one(person('q', { screen: screen({ asked_at, ...more }) })).standing.text;
   assertEquals(standing({}), 'We asked them, waiting for an answer');
   assertEquals(standing({ loop: { thanked_for: asked_at } }), 'Waiting for your yes or no');
   assertEquals(standing({ loop: { evaluated_through: '2026-12-24T06:10:00.000Z' } }), 'Waiting for your yes or no');
   assertEquals(standing({ asked_at: '2026-12-20T06:00:00+00:00' }), 'Waiting for your yes or no');
});

Deno.test('one odd saved row does not take the list down', () => {
   const broken = screen({ intake_reads: { proof: { readable: true, doc_type: 5 } } as unknown as ApplicantScreen['intake_reads'], grade: { gambling: 7, income: 'x' } as unknown as ApplicantScreen['grade'] });
   assertEquals(rankApplicants([person('odd', { screen: broken }), person('best', { screen: proven() })], NOW).length, 2);
});

const twin = { user_id: 't', username: 'other.one', created_at: '2026-12-01T00:00:00Z', access: 'none', applied: false };
const list = rankApplicants([person('best', { screen: proven() }), person('thin', { screen: screen({ id: 's2' }), twins: [twin] }), person('idle')], NOW);

Deno.test('names the day, the ranked people with notes, and only counts the rest', () => {
   const text = applicantsText(list, '2026-12-24') ?? '';
   assert(text.includes('New applicants, Thursday 24 December'));
   assert(text.includes('1. Test best'));
   assert(text.includes('Only signed up (1): Test idle'));
   // An "@name" would file the whole post under that account (teamFacebook.ts).
   assert(text.includes('Second account of the same person: other.one, still empty'));
   assert(!text.includes('@'));
   assertEquals(applicantsText([], '2026-12-24'), null);
});

Deno.test('has a button per ranked person and stays under Telegram’s limit', () => {
   assertEquals(applicantButtons(list).flat().map((b) => b.url), ['s1', 's2'].map((id) => `https://moodeng.app/admin/pre-screening?screen=${id}`));
   const long = Array.from({ length: 40 }, (_, i) => `${i} ${'x'.repeat(300)}`).join('\n\n');
   const parts = postParts(long);
   assert(Math.max(...parts.map((p) => p.length)) <= 3900);
   assertEquals(parts.join('\n\n'), long);
});

Deno.test('the sorting board holds only people who finished, were checked, and have no yes or no', () => {
   const waits = (more: Partial<ApplicantRow>) => isWaiting(person('w', { screen: screen(), ...more }));
   assertEquals(waits({}), true);
   assertEquals(waits({ access: 'pending' }), true);
   assertEquals(waits({ screen: screen({ status: 'failed' }) }), true);
   assertEquals(waits({ screen: null }), false);
   assertEquals(waits({ screen: screen({ sent_at: null, status: 'open' }) }), false);
   assertEquals(waits({ screen: screen({ status: 'sent' }) }), false);
   assertEquals(waits({ screen: screen({ decision: 'good' }) }), false);
   assertEquals(waits({ screen: screen({ decision: 'not_fit' }) }), false);
   assertEquals(waits({ access: 'rejected' }), false);
   assertEquals(waits({ access: 'approved' }), false);
   assertEquals(waits({ blocked: true }), false);
   assertEquals(waits({ borrowed: true }), false);
});
