// Invented applicants for the admin Income check tests (src/test/incomeCheck*.test.ts). Nobody here is real:
// numbered ids, "test_" handles, made-up amounts. Shapes follow the RPCs in migrations 20261129200000 and
// 20261130130000.

const ps = (n: number) => `11111111-0000-0000-0000-${String(n).padStart(12, '0')}`;
const user = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
export const FIX_IDS = {
   passed: ps(1),
   half: ps(2),
   mismatch: ps(3),
   standardApp: ps(4),
   unreadable: ps(5),
   notYet: ps(6),
   future: ps(7),
   betting: ps(8)
};
export const FIX_USERS = { passed: user(1), half: user(2), mismatch: user(3) };

// 30 Nov 2026 12:00 Bangkok
export const NOW = Date.parse('2026-11-30T05:00:00Z');
const at = (minAgo: number) => new Date(NOW - minAgo * 60_000).toISOString();
const file = (n: number, kind: string, mime = 'image/jpeg') => ({
   path: `tok${n}/intake-${kind}-${n}.jpg`,
   name: `photo${n}.jpg`,
   mime,
   size: 1000,
   kind
});
const read = (path: string, over: Record<string, unknown>) => ({
   path,
   status: 'read',
   readable: true,
   doc_type: 'payslip',
   monthly_php: null,
   period_days: 30,
   currency: 'PHP',
   warnings: [],
   ...over
});

// ── list rows (admin_income_checks) ─────────────────────────────────────────────────────────────────────
export const LIST_ROWS = [
   {
      id: FIX_IDS.half,
      user_id: FIX_USERS.half,
      finished_at: at(40),
      said: 'b20',
      shown_php: 12000,
      tier: 'b10',
      group: 'g2',
      left_over: -6500,
      holds: ['costs'],
      flags: ['Half-month payslip (doubled)', 'Said ₱20–25k, payslip showed ₱12,000'],
      outcome: 'held',
      team_status: 'pending'
   },
   {
      id: FIX_IDS.mismatch,
      user_id: FIX_USERS.mismatch,
      finished_at: at(70),
      said: 'b20',
      shown_php: 9000,
      tier: 'u10',
      group: 'g1',
      left_over: 3000,
      holds: ['unproven'],
      flags: ['a', 'b', 'c'],
      outcome: 'held',
      team_status: 'good'
   },
   {
      id: FIX_IDS.passed,
      user_id: FIX_USERS.passed,
      finished_at: at(18),
      said: 'b20',
      shown_php: 22000,
      tier: 'b20',
      group: 'g4',
      left_over: null,
      holds: [],
      flags: [],
      outcome: 'result',
      team_status: 'pending'
   },
   {
      id: FIX_IDS.notYet,
      user_id: null,
      finished_at: at(60 * 30),
      said: null,
      shown_php: null,
      tier: null,
      group: null,
      left_over: null,
      holds: [],
      flags: [],
      outcome: 'not_yet',
      team_status: 'pending'
   },
   {
      id: FIX_IDS.future,
      user_id: null,
      finished_at: 'not a date',
      said: 'b99',
      shown_php: 'lots',
      tier: 'tier7',
      group: 'tier-3',
      left_over: null,
      holds: 'nope',
      flags: null,
      outcome: 'interview',
      team_status: 'maybe'
   }
];
export const PEOPLE = [
   { id: FIX_IDS.half, user_id: FIX_USERS.half, username: 'test_half', display_name: 'Test Half', work: 'job', files_removed_at: null },
   { id: FIX_IDS.mismatch, user_id: FIX_USERS.mismatch, username: null, display_name: 'Test Mismatch', work: 'sell' },
   { id: FIX_IDS.passed, user_id: FIX_USERS.passed, username: '@test_passed', work: 'job' },
   { id: FIX_IDS.future, work: 'gig' }
];

// ── one applicant (admin_income_check) ──────────────────────────────────────────────────────────────────
const passedProof = file(1, 'proof');
export const DETAIL_PASSED = {
   id: FIX_IDS.passed,
   user_id: FIX_USERS.passed,
   name: 'Test Passed',
   status: 'graded',
   finished_at: at(18),
   intake: {
      work: 'job',
      payday: 'd1530',
      worktime: { type: 'full', days: 5 },
      band: 'b20',
      proof: { files: [{ path: passedProof.path, name: 'photo1.jpg', mime: 'image/jpeg', size: 1000 }] },
      debts: { has: 'yes', who: ['app'], monthly: 1500, late: 'no' },
      appdebt: { total: 6000, why: 'limit' },
      purpose: { v: 'bills' },
      payback: 'payday'
   },
   reads: { proof: read(passedProof.path, { monthly_php: 22000 }) },
   result: {
      said: 'b20',
      shown: 'b20',
      shownPhp: 22000,
      tier: 'b20',
      group: 'g4',
      start: 15,
      mode: 'step',
      holds: [],
      flags: [],
      leftOverPhp: null,
      callLines: ['You owe a lending app about ₱1,500 a month, and it’s on time — right?', 'Payday is the 15th and 30th — right?'],
      outcome: 'result',
      notYetReason: null,
      mismatch: null,
      appCard: 'rich',
      at: at(17)
   },
   files: [passedProof],
   team_decision: null,
   team_reason: null,
   auto_check: { stage: 'grade', score: 74, bar: 70, flags: [], result: 'approved' }
};
export const PEOPLE_PASSED = {
   id: FIX_IDS.passed,
   user_id: FIX_USERS.passed,
   username: 'test_passed',
   work: 'job',
   ai_summary: 'The payslip fits what they said.',
   ai_flags: [],
   proof_holder: 'TEST PASSED'
};

const halfProof = file(2, 'proof');
const halfBill = file(22, 'bill', 'application/pdf');
export const DETAIL_HALF = {
   id: FIX_IDS.half,
   user_id: FIX_USERS.half,
   name: 'Test Half',
   finished_at: at(40),
   intake: {
      work: 'job',
      band: 'b20',
      proof: { files: [{ path: halfProof.path, name: 'p.jpg', mime: 'image/jpeg', size: 1 }] },
      rent: { mode: 'pay', amount: 9000 },
      bills: { none: false, amount: 4500 },
      late: { v: 'little', amount: 600 },
      debts: { has: 'yes', who: ['bank'], monthly: 5000, late: 'yes' },
      bill: { files: [{ path: halfBill.path, name: 'b.pdf', mime: 'application/pdf', size: 1 }] }
   },
   reads: {
      proof: read(halfProof.path, { monthly_php: 12000, period_days: 15 }),
      bill: read(halfBill.path, {
         doc_type: 'bill',
         amount_due: 1240,
         due_date: '2026-11-20',
         months_late: 1,
         warnings: ['Name not visible']
      })
   },
   result: {
      said: 'b20',
      shown: 'b10',
      shownPhp: 12000,
      tier: 'b10',
      group: 'g2',
      start: 15,
      holds: ['costs'],
      flags: ['A debt payment is late', 'Half-month payslip (doubled)'],
      leftOverPhp: -6500,
      callLines: ['Your payslip shows about ₱12,000 a month, not ₱20–25k — right?'],
      outcome: 'held',
      appCard: null,
      mismatch: null
   },
   files: [halfProof, halfBill],
   team_decision: null
};

const mmProof = file(3, 'proof');
const mmExtra = file(33, 'proof');
export const DETAIL_MISMATCH = {
   id: FIX_IDS.mismatch,
   user_id: FIX_USERS.mismatch,
   name: 'Test Mismatch',
   intake: {
      work: 'sell',
      sales: 40000,
      band: 'b20',
      proof: { files: [{ path: mmProof.path, name: 'x', mime: 'image/jpeg', size: 1 }] },
      mismatch: { v: 'other_account', files: [{ path: mmExtra.path, name: 'y', mime: 'image/jpeg', size: 1 }] },
      mismatch2: { v: 'sales', kept: 12000 },
      debts: { has: 'no', who: [], monthly: null, late: null }
   },
   reads: {
      proof: read(mmProof.path, { doc_type: 'bank_statement', monthly_php: 6000 }),
      extra: read(mmExtra.path, { doc_type: 'ewallet', monthly_php: 3000, monthly_in: 3500 })
   },
   result: {
      said: 'b20',
      shownPhp: 9000,
      tier: 'u10',
      group: 'g1',
      start: 10,
      holds: ['unproven'],
      flags: ['Said ₱20–25k, proof showed ₱9,000', 'Said the first figure was sales; keeps about ₱12,000'],
      leftOverPhp: null,
      callLines: [],
      outcome: 'held',
      appCard: null,
      mismatch: { saidPhp: 20000, shownPhp: 9000, answer: 'other_account', again: 'sales', keptPhp: 12000 }
   },
   files: [mmProof, mmExtra],
   team_decision: 'good',
   team_reason: 'Checked on the call'
};

export const DETAIL_STANDARD_APP = {
   id: FIX_IDS.standardApp,
   user_id: null,
   intake: {
      work: 'job',
      band: 'b10',
      debts: { has: 'yes', who: ['app'], monthly: 800, late: 'no' },
      appdebt: { total: 3000, why: 'limit' }
   },
   reads: {},
   result: {
      said: 'b10',
      shownPhp: null,
      tier: 'b10',
      group: 'g2',
      holds: ['no_read'],
      flags: ['Proof could not be read'],
      outcome: 'held',
      appCard: 'standard'
   },
   files: []
};

const unreadProof = file(5, 'proof', 'application/pdf');
export const DETAIL_UNREADABLE = {
   id: FIX_IDS.unreadable,
   user_id: null,
   intake: { work: 'job', band: 'b14', proof: { files: [{ path: unreadProof.path, name: 'z.pdf', mime: 'application/pdf', size: 1 }] } },
   reads: {
      proof: {
         path: unreadProof.path,
         status: 'unreadable',
         readable: false,
         doc_type: null,
         monthly_php: null,
         period_days: null,
         currency: 'SGD',
         warnings: ['Other currency']
      }
   },
   result: {
      said: 'b14',
      shownPhp: null,
      tier: 'b14',
      group: 'g3',
      holds: ['no_read'],
      flags: ['Proof could not be read'],
      outcome: 'held'
   },
   files: [unreadProof]
};

export const DETAIL_NOT_YET = {
   id: FIX_IDS.notYet,
   user_id: null,
   intake: { work: 'student' },
   reads: {},
   result: {
      said: null,
      shown: null,
      shownPhp: null,
      tier: null,
      group: null,
      holds: [],
      flags: [],
      callLines: [],
      outcome: 'not_yet',
      notYetReason: 'student'
   },
   files: []
};

const betGcash = file(8, 'gcash');
export const DETAIL_BETTING = {
   id: FIX_IDS.betting,
   user_id: null,
   intake: {
      work: 'job',
      band: 'u10',
      rent: { mode: 'share', amount: 2000 },
      bills: { none: true, amount: null },
      billsby: { who: 'other', other: 'My aunt' },
      late: { v: 'no', amount: null },
      debts: { has: 'no', who: [], monthly: null, late: null },
      gcash: { files: [{ path: betGcash.path, name: 'g', mime: 'image/jpeg', size: 1 }] },
      g1: 'mid',
      g2: 'some',
      people: 'me'
   },
   reads: { gcash: read(betGcash.path, { doc_type: 'gcash', monthly_php: 9000, betting: { total_php: 2600, count: 14 }, regular: true }) },
   result: {
      said: 'u10',
      shownPhp: 9000,
      tier: 'u10',
      group: 'g1',
      holds: ['bet'],
      flags: ['Said betting ₱500–2,000 a month, history showed ₱2,600'],
      leftOverPhp: 7000,
      outcome: 'held'
   },
   files: [betGcash]
};

// Keys and options the page does not know yet (added by later builds): shown as plain text, never a crash.
const futureProof = file(7, 'payslip_v2');
export const DETAIL_FUTURE = {
   id: FIX_IDS.future,
   user_id: null,
   intake: { work: 'gig', band: 'b30', interview: { clip: 'v1', minutes: 3 }, payday: 'monthly_twice', proof: 'not-an-object' },
   reads: { proof: read(futureProof.path, { holder_match: true, doc_type: 'pay_stub', monthly_php: 'abc' }), interview: 'raw' },
   result: { outcome: 'interview', group: 'tier-3', tier: 'tier7', holds: ['interview_needed'], flags: 'x', interviewScore: 7 },
   files: [futureProof, 'junk', { nopath: true }],
   team_decision: 'maybe'
};

// Answers left behind on cards the final route no longer shows (rent / bills asked before the proof raised
// the route), and a "The proof is right" answer on the help-us-understand card.
const offProof = file(9, 'proof');
export const DETAIL_OFF_ROUTE = {
   id: ps(9),
   user_id: null,
   intake: {
      work: 'job',
      band: 'b20',
      proof: { files: [{ path: offProof.path, name: 'p', mime: 'image/jpeg', size: 1 }] },
      rent: { mode: 'pay', amount: 9000 },
      bills: { none: false, amount: 3000 },
      mismatch: { v: 'proof_right' },
      debts: { has: 'no', who: [], monthly: null, late: null }
   },
   reads: { proof: read(offProof.path, { monthly_php: 21000 }) },
   result: {
      said: 'b20',
      shownPhp: 21000,
      tier: 'b20',
      group: 'g4',
      holds: [],
      flags: [],
      leftOverPhp: null,
      outcome: 'result',
      mismatch: { saidPhp: 20000, shownPhp: 21000, answer: 'proof_right', again: null, keptPhp: null }
   },
   files: [offProof]
};
export const DETAIL_PROOF_RIGHT = {
   id: ps(10),
   user_id: null,
   intake: { work: 'sell', band: 'b20' },
   reads: {},
   result: {
      said: 'b20',
      shownPhp: 9000,
      tier: 'u10',
      group: 'g1',
      holds: [],
      flags: [],
      outcome: 'result',
      mismatch: { saidPhp: 20000, shownPhp: 9000, answer: 'proof_right', again: null, keptPhp: null }
   }
};
