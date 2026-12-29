// Borrower scorecard: every number's rule, the "not seen yet" (null, never 0) cases, the colour bands
// and the weak-must chip. Every person, app and amount here is invented. The evidence goes through the real
// buildClaims / incomeParts, so a change in their wording breaks these tests instead of the card.
import { describe, expect, it } from 'vitest';

import type { AdminRiskCheck, AdminRiskChecks } from '@/app/admin/adminSupabase';
import type { AiRead } from '@/app/admin/scorecard/aiReads';
import {
   ACCOUNT_CHECKS,
   agoText,
   band,
   buildScorecard,
   type CellKey,
   JOB_POINTS,
   lastFive,
   type Scorecard,
   SCORECARD_RULES_VERSION,
   type ScorecardIncomeDoc,
   type ScorecardInput,
   shortQuote,
   stripEmoji,
   weakMustText,
   withMetrics
} from '@/app/admin/scorecard/scorecardModel';
import type { EvidenceLoad } from '@/app/admin/user/evidenceApi';
import type { Dossier, DossierLoan } from '@/app/admin/user/userDossierModel';
import type { ClaimsEvidenceRow, ClaimsStatement } from '@/lib/evidence/claims';
import type { ScanRow } from '@/lib/evidence/teamView';

const NOW = Date.parse('2026-12-13T05:00:00.000Z');
const DAY = 86_400_000;
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();

const dossier = (over: Partial<Dossier> = {}, user: Partial<Dossier['user']> = {}): Dossier =>
   ({
      user: {
         id: 'u-test-1',
         username: 'test_borrower',
         display_name: 'Test Borrower',
         created_at: iso(21 * DAY),
         profession: null,
         monthly_income: null,
         market: 'ph',
         is_didit: null,
         is_world_id: false,
         messenger_verified_at: null,
         about_gender: null,
         about_age: null,
         about_kids: null,
         video_call_outcome: null,
         video_call_starts_at: null,
         loan_access_status: 'none',
         loan_access_reject_reason: null,
         current_risk_score: null,
         current_risk_band: null,
         ...user
      },
      loans: [],
      access_requests: [],
      kyc: [],
      kyc_declines: [],
      call_screenings: [],
      call_transcripts: [],
      no_shows: [],
      prescreens: [],
      income_docs: [],
      linked_alert: null,
      ...over
   }) as unknown as Dossier;

const evidence = (over: Partial<EvidenceLoad> = {}): EvidenceLoad => ({
   rows: [],
   scans: [],
   prescreen: null,
   statements: [],
   proofRequests: [],
   loadedAt: NOW,
   ...over
});

const statement = (over: Partial<ClaimsStatement> = {}): ClaimsStatement => ({
   source_app: 'gcash',
   status: 'complete',
   days_covered: 31,
   bet_total_php: 0,
   bet_names: [],
   holder_match: true,
   ...over
});

const row = (claim: ClaimsEvidenceRow['claim'], key: string, value: Record<string, unknown>): ClaimsEvidenceRow => ({
   claim,
   key,
   value,
   source: 'system'
});

const doc = (over: Partial<ScorecardIncomeDoc> = {}): ScorecardIncomeDoc => ({
   id: 'doc-1',
   created_at: iso(5 * DAY),
   score: 72,
   risk: null,
   flags: [],
   verdict: 'looks_good',
   decision: null,
   doc_type: 'payslip',
   metrics: null,
   ...over
});

const dossierDoc = (over: Partial<Dossier['income_docs'][number]> = {}) =>
   ({
      created_at: iso(5 * DAY),
      doc_type: 'payslip',
      verdict: 'looks_good',
      score: 70,
      risk: null,
      decision: null,
      metrics: { net_pay: 18_000 },
      ...over
   }) as Dossier['income_docs'][number];

const check = (key: string, status: AdminRiskCheck['status'], lines: string[] = []): AdminRiskCheck => ({
   key,
   title: `Check ${key}`,
   status,
   lines
});
const risk = (checks: AdminRiskCheck[], verdict: AdminRiskChecks['rule_verdict'] = 'go'): AdminRiskChecks => ({
   checks,
   rule_verdict: verdict,
   last: null
});

const graded = (over: Partial<Dossier['prescreens'][number]> = {}) =>
   ({
      created_at: iso(10 * DAY),
      status: 'graded',
      score: 78,
      verdict: 'good',
      team_decision: null,
      flags: [],
      ...over
   }) as Dossier['prescreens'][number];

const loan = (id: string, over: Partial<DossierLoan> = {}): DossierLoan => ({
   id,
   amount: 15,
   total: 16.5,
   repaid: 0,
   loan_status: 'Lent',
   repayment_status: null,
   reason: null,
   created_at: '2026-09-01T00:00:00.000Z',
   funded_at: '2026-09-01T00:00:00.000Z',
   due_date: '2026-09-30',
   due_timezone: 'Asia/Manila',
   repayment_schedule_late_at: null,
   repaid_at: null,
   refunded_at: null,
   market: 'ph',
   funding_method: null,
   two_part: false,
   on_hold_reason: null,
   offplatform_settled_at: null,
   is_test: false,
   ...over
});
const paidOnTime = (id: string, created: string, due: string, paid: string) =>
   loan(id, { created_at: created, funded_at: created, due_date: due, repaid_at: paid, repayment_status: 'Paid', repaid: 16.5 });

const build = (over: Partial<ScorecardInput> = {}): Scorecard =>
   buildScorecard({ dossier: dossier(), evidence: evidence(), incomeDocs: [], risk: risk([]), now: NOW, ...over });
const cellOf = (card: Scorecard, key: CellKey) => {
   const c = card.cells.find((x) => x.key === key);
   if (!c) throw new Error(`no cell ${key}`);
   return c;
};

describe('band', () => {
   it('one colour rule: 70 and up good, 50 to 69 check, under 50 weak, null not seen', () => {
      expect([0, 49, 50, 69, 70, 100].map(band)).toEqual(['weak', 'weak', 'check', 'check', 'good', 'good']);
      expect(band(null)).toBe('none');
      expect(band(undefined)).toBe('none');
   });
});

describe('a payslip in somebody else’s name', () => {
   const at = iso(DAY);
   const figures = { employer: 'Sample Trading', gross_pay: 30000, net_pay: 19000, total_deductions: 11000 };
   const metrics = { net_pay: 19000, gross_pay: 30000, months_covered: 1 };
   const paper = (holder: string, over: Partial<ScorecardIncomeDoc> = {}) =>
      doc({
         created_at: at,
         metrics,
         files: [{ path: 'u/slip.jpg' }],
         extracted: { holder_name: holder, currency: 'PHP', period_start: '2025-11-01', period_end: '2025-11-30', payslip: figures },
         ...over
      });
   const scan = { id: 's1', origin: 'income_doc', paths: ['u/slip.jpg'], doc_type: 'payslip', readable: true, created_at: at };
   const person = dossier(
      {
         kyc: [{ session_status: 'Approved', full_name: 'Test Demo Borrower' }],
         income_docs: [{ created_at: at, doc_type: 'payslip', verdict: 'looks_good', score: 72, risk: null, decision: null, metrics }]
      } as unknown as Partial<Dossier>,
      { pay_answers: { gross: 20000, net: 3000, loans: [], loan_month: 0, months_left: null, advance: 0, paluwagan: 0, remit: 0 } } as never
   );
   const card = (p: ScorecardIncomeDoc) =>
      build({
         dossier: person,
         incomeDocs: [p],
         evidence: evidence({ scans: [{ ...scan, facts: { payslip: { ...figures, deductions: [] } } } as unknown as ScanRow] })
      });

   it('its pay is nowhere: not the payslip, not the money left, not the proof', () => {
      const own = card(paper('TEST BORROWER'));
      expect(own.household).toMatchObject({ payMonth: 19000, payFrom: 'payslip' });
      const other = card(paper('LORNA S CRUZ'));
      expect(other.income?.payslip).toBeNull();
      expect(other.household).toMatchObject({ payMonth: 3000, payFrom: 'said' });
      expect(cellOf(other, 'income_proof').fact).toContain('in another name, its pay is not counted');
      expect(JSON.stringify(other)).not.toMatch(/19,?000/);
   });
   it('one the team approved counts as before', () => {
      expect(card(paper('LORNA S CRUZ', { decision: 'approved' })).household).toMatchObject({ payMonth: 19000, payFrom: 'payslip' });
   });
});

describe('a brand-new sign-up with nothing', () => {
   it('every number is null (not seen yet), never 0, and nothing crashes', () => {
      const card = build({ risk: null });
      expect(card.cells.map((c) => [c.key, c.score])).toEqual(card.cells.map((c) => [c.key, null]));
      expect(card.seen).toEqual({ n: 0, m: 11 });
      expect(card.verdict).toBeNull();
      expect(card.showVerdict).toBe(false);
      expect(card.weakMusts).toEqual([]);
      expect(card.last5.map((x) => x.outcome)).toEqual([null, null, null, null, null]);
      expect(cellOf(card, 'gambling').fact).toBe('No money history read yet');
      expect(cellOf(card, 'job').fact).toBe('No job or income given yet');
      expect(cellOf(card, 'ambition').fact).toBe('Host has not rated it yet');
      expect(cellOf(card, 'call').fact).toBe('Not held yet');
      expect(cellOf(card, 'repays').fact).toBe('No loans yet');
      expect(card.name).toBe('Test Borrower');
      expect(card.line).toBe('joined 3 weeks ago · 0 loans');
   });

   it('every load failing (dossier, evidence, documents, risk checks) still builds a card of nulls', () => {
      const card = buildScorecard({ dossier: null, evidence: null, incomeDocs: null, risk: null, now: NOW });
      expect(card.cells.every((c) => c.score === null)).toBe(true);
      expect(card.name).toBe('Unknown');
      expect(card.line).toBe('');
   });
});

describe('must 1: no gambling', () => {
   it('betting found on a statement = 0, with the claim’s own line', () => {
      const card = build({ evidence: evidence({ statements: [statement({ bet_total_php: 7_400, bet_names: ['LuckyTestBet'] })] }) });
      expect(cellOf(card, 'gambling')).toMatchObject({ score: 0, fact: 'Betting on gcash statement: ₱7,400 (LuckyTestBet)' });
   });

   it('a month of history with no betting = 100; under a month = 75', () => {
      expect(cellOf(build({ evidence: evidence({ statements: [statement()] }) }), 'gambling')).toMatchObject({
         score: 100,
         fact: 'None found in a month or more of money history'
      });
      expect(
         cellOf(build({ evidence: evidence({ statements: [statement({ status: 'partial', days_covered: 9 })] }) }), 'gambling')
      ).toMatchObject({
         score: 75,
         fact: 'None found, but under a month of history read'
      });
   });

   it('under ₱1,000 on a statement is a warning; ₱1,000, or an amount nobody read, is not cleared', () => {
      const fact = (over: object) => cellOf(build({ evidence: evidence({ statements: [statement(over)] }) }), 'gambling').score;
      expect(fact({ bet_total_php: 100, bet_names: ['LuckyTestBet'] })).toBe(50);
      expect(fact({ bet_total_php: 1000, bet_names: ['LuckyTestBet'] })).toBe(0);
   });

   it('betting on a photo from Messenger: for a person to look at, never the big red, and it opens the photo', () => {
      const receipt = (over: object = {}) => ({
         bet_find: {
            at: '2026-12-25T10:00:00Z',
            names: [{ name: 'LuckyTestBet', count: 1 }],
            php: 3000,
            open: 0,
            lines: [],
            paths: ['t/messenger-a.jpg'],
            from: '2026-12-24',
            to: '2026-12-24',
            counts: false,
            ...over
         }
      });
      const card = (rows: unknown[] | undefined) =>
         cellOf(build({ evidence: evidence({ statements: [statement()], receiptBets: rows as never }) }), 'gambling');
      expect(card([receipt()])).toMatchObject({
         score: 50,
         fact: 'LuckyTestBet, ₱3,000 bet in all (24 Dec), on a photo they sent on Messenger',
         from: { paths: ['t/messenger-a.jpg'] }
      });
      expect(card([receipt({ names: [], maybe: ['Sample Gaming'], php: 0 })]).fact).toContain('May be betting: Sample Gaming');
      expect(card([]).score).toBe(card(undefined).score);
      expect(card([]).fact).not.toContain('Messenger');
   });

   it('betting in a file from a proof link beats a clean statement, and names its paper', () => {
      const proof = (php: number) => ({
         status: 'submitted',
         items: [{ id: 'wallet', label: 'GCash history' }],
         files: [{ item: 'wallet', path: 't/a.pdf' }],
         bet_find: {
            at: '2026-12-22T10:00:00Z',
            names: [{ name: 'LuckyTestBet', count: 3 }],
            php,
            open: 0,
            lines: [],
            paths: ['t/a.pdf'],
            counts: true
         }
      });
      const card = (php: number) => build({ evidence: evidence({ statements: [statement()], proofRequests: [proof(php)] }) });
      expect(cellOf(card(1390), 'gambling')).toMatchObject({
         score: 0,
         fact: 'LuckyTestBet (3 lines), ₱1,390 bet in all, in the GCash history they sent',
         from: { paths: ['t/a.pdf'] }
      });
      expect(cellOf(card(200), 'gambling').score).toBe(50);
   });

   it('the LOWEST source wins: a red gambling flag on an income document beats a clean statement', () => {
      const card = build({
         evidence: evidence({ statements: [statement()] }),
         incomeDocs: [doc({ flags: [{ code: 'gambling', severity: 'red', detail: '🎰 Gambling in the history: 3 lines (TestCasino 3)' }] })]
      });
      expect(cellOf(card, 'gambling')).toMatchObject({ score: 0, fact: 'Gambling in the history: 3 lines (TestCasino 3)' });
   });

   it('a little betting on a paper (orange, under ₱1,000) is a warning, not a no; another code does not count', () => {
      const card = build({
         incomeDocs: [
            doc({
               flags: [
                  { code: 'gambling', severity: 'orange', detail: '🎰 Gambling in the history: 1 line (TestCasino). Bet: ₱80.' },
                  { code: 'name_mismatch', severity: 'red' }
               ]
            })
         ]
      });
      expect(cellOf(card, 'gambling').score).toBe(50);
   });

   it('a 🎰 "in their answers" pre-screening line caps the number at 50, gives 50 alone, and never lowers it under another source', () => {
      const line = '🎰 Betting / game money in their answers: earns from online games';
      const capped = build({
         dossier: dossier({ prescreens: [graded({ flags: [line] })] }),
         evidence: evidence({ statements: [statement()] })
      });
      expect(cellOf(capped, 'gambling')).toMatchObject({
         score: 50,
         fact: 'Betting / game money in their answers: earns from online games'
      });
      const alone = build({ dossier: dossier({ prescreens: [graded({ flags: [line] })] }) });
      expect(cellOf(alone, 'gambling').score).toBe(50);
      const lower = build({
         dossier: dossier({ prescreens: [graded({ flags: [line] })] }),
         evidence: evidence({ statements: [statement({ bet_total_php: 5000 })] })
      });
      expect(cellOf(lower, 'gambling').score).toBe(0);
   });

   it('a 🎰 "in their statement" pre-screening line is a finding: 0, even beside a clean statement or an answers line', () => {
      const found = '🎰 Gambling in their statement: TestGameZone ×4 (4 lines)';
      const alone = build({ dossier: dossier({ prescreens: [graded({ flags: [found] })] }) });
      expect(cellOf(alone, 'gambling')).toMatchObject({ score: 0, fact: 'Gambling in their statement: TestGameZone ×4 (4 lines)' });
      const besideClean = build({
         dossier: dossier({ prescreens: [graded({ flags: ['🎰 Betting / game money in their answers: x', found] })] }),
         evidence: evidence({ statements: [statement()] })
      });
      expect(cellOf(besideClean, 'gambling').score).toBe(0);
   });

   it('a history on file is never called "no money history"; still no number', () => {
      const card = build({ incomeDocs: [doc({ doc_type: 'gcash_history', extracted: { transactions: [] } })] });
      expect(cellOf(card, 'gambling')).toMatchObject({
         score: null,
         fact: 'Nothing flagged in the money history they sent, not a full check'
      });
   });

   it('a 🎰 "could not check" pre-screening line is not a finding: the number stays, the line says the check was not complete', () => {
      for (const note of [
         '🎰 Gambling check couldn’t read every screenshot: look at the history yourself',
         '🎰 A locked PDF couldn’t be checked for gambling'
      ]) {
         const alone = build({ dossier: dossier({ prescreens: [graded({ flags: [note] })] }) });
         expect(cellOf(alone, 'gambling')).toMatchObject({
            score: null,
            fact: 'No money history read yet · the gambling check could not read every file'
         });
         const clean = build({
            dossier: dossier({ prescreens: [graded({ flags: [note] })] }),
            evidence: evidence({ statements: [statement()] })
         });
         expect(cellOf(clean, 'gambling').score).toBe(100);
         expect(cellOf(clean, 'gambling').fact).toContain('could not read every file');
      }
   });

   // The two lines of supabase/functions/_shared/gamblingBackup.ts (backupWords).
   it('the backup reader: a name it saw is a question, and "saw no name" is never an all-clear', () => {
      const seen = build({
         dossier: dossier({
            prescreens: [graded({ flags: ['🎰 Our backup reader saw TestBet on their photos. Open the photos and look'] })]
         })
      });
      expect(cellOf(seen, 'gambling')).toMatchObject({
         score: 50,
         fact: 'Our backup reader saw TestBet on their photos. Open the photos and look'
      });
      const none = build({
         dossier: dossier({
            prescreens: [
               graded({
                  flags: [
                     '🎰 Our main AI couldn’t read their photos. The backup reader did, and saw no name from our betting list. It can’t spot a site that isn’t on the list, so look before you say yes'
                  ]
               })
            ]
         })
      });
      expect(cellOf(none, 'gambling')).toMatchObject({
         score: null,
         fact: 'No money history read yet · the gambling check could not read every file'
      });
   });

   it('photos nobody could check for gambling: no number, never "None", in a statement or in proof of income', () => {
      const photos = (ok: boolean) => [{ path: 'u/1.jpg', mime: 'image/jpeg', gambling: { ok } }];
      expect(cellOf(build({ evidence: evidence({ statements: [statement({ files: photos(true) })] }) }), 'gambling').score).toBe(100);
      expect(cellOf(build({ evidence: evidence({ statements: [statement({ files: photos(false) })] }) }), 'gambling')).toMatchObject({
         score: null,
         fact: 'The photo couldn’t be checked for gambling on gcash statement'
      });
      const flag = { code: 'gambling_not_checked', severity: 'orange', detail: 'The photos couldn’t be checked for gambling.' };
      const sent = doc({ doc_type: 'gcash_history', extracted: { transactions: [] }, flags: [flag] });
      expect(cellOf(build({ incomeDocs: [sent] }), 'gambling')).toMatchObject({ score: null, fact: flag.detail });
      // Beside another history that was read clean the number stays, and the line says the check was not complete.
      expect(cellOf(build({ incomeDocs: [sent], evidence: evidence({ statements: [statement()] }) }), 'gambling')).toMatchObject({
         score: 100,
         fact: 'None found in a month or more of money history · the gambling check could not read every file'
      });
   });

   it('a name only the AI calls betting is a question (50), not a finding', () => {
      const flag = {
         code: 'gambling_maybe',
         severity: 'orange',
         detail: '🎰 May be betting, not on our list: New Site. Please look at the photos.'
      };
      expect(cellOf(build({ incomeDocs: [doc({ flags: [flag] })] }), 'gambling')).toMatchObject({
         score: 50,
         fact: 'May be betting, not on our list: New Site. Please look at the photos.'
      });
   });

   it('a 🎰 line on a pre-screening that is not graded yet does not count', () => {
      const card = build({
         dossier: dossier({ prescreens: [graded({ status: 'sent', flags: ['🎰 Betting / game money in their answers: x'] })] })
      });
      expect(cellOf(card, 'gambling').score).toBeNull();
   });

   it('a betting app on the phone never changes the number, only adds to the line', () => {
      const apps = row('apps', 'apps:recording', { status: 'read', via: 'recording', betting: ['TestBetApp'], games: [] });
      const alone = build({ evidence: evidence({ rows: [apps] }) });
      expect(cellOf(alone, 'gambling')).toMatchObject({
         score: null,
         fact: 'No money history read yet · betting app on phone: TestBetApp'
      });
      const clean = build({ evidence: evidence({ rows: [apps], statements: [statement()] }) });
      expect(cellOf(clean, 'gambling')).toMatchObject({
         score: 100,
         fact: 'None found in a month or more of money history · betting app on phone: TestBetApp'
      });
   });
});

describe('must 2: job and income held (proposed points)', () => {
   const payslip = dossierDoc({ metrics: { net_pay: 18_000 } });

   it('nothing said and no paper = null', () => {
      expect(cellOf(build(), 'job')).toMatchObject({ score: null, fact: 'No job or income given yet' });
      expect(cellOf(build(), 'job').ai).toBeUndefined();
   });

   it('said only = 30; a paper says it = 50; pay seen landing = 70', () => {
      const said = build({ dossier: dossier({}, { monthly_income: 18_000 }) });
      expect(cellOf(said, 'job')).toMatchObject({
         score: JOB_POINTS.statedOnly,
         fact: 'time in this work not known · only said, no paper yet'
      });
      const says = build({ dossier: dossier({ income_docs: [payslip] }) });
      expect(cellOf(says, 'job')).toMatchObject({ score: JOB_POINTS.paperSays, fact: 'time in this work not known · payslip says it' });
      const lands = build({ dossier: dossier({ income_docs: [payslip] }), evidence: evidence({ statements: [statement()] }) });
      expect(cellOf(lands, 'job')).toMatchObject({
         score: JOB_POINTS.payLands,
         fact: 'time in this work not known · payslip says it, money history on file'
      });
   });

   it('numbers that do not add up (pay claim off) = 20', () => {
      const card = build({
         dossier: dossier({ income_docs: [dossierDoc({ metrics: { net_pay: 10_000 } })] }),
         evidence: evidence({ prescreen: { intake: { band: 'b20' }, draft_intake: null, intake_reads: null } })
      });
      expect(cellOf(card, 'job')).toMatchObject({
         score: JOB_POINTS.doesNotAddUp,
         fact: 'time in this work not known · what they said and the papers do not add up'
      });
   });

   it('time held: a paper’s 14 months (+20) wins over the tapped band', () => {
      const card = build({
         dossier: dossier({ income_docs: [payslip] }),
         evidence: evidence({
            statements: [statement()],
            rows: [
               row('job_start', 'job_start:band', { band: 'lt4' }),
               row('job_start', 'job_start:paper', { months: 14, date: '2025-10-01' })
            ]
         })
      });
      expect(cellOf(card, 'job')).toMatchObject({ score: 90, fact: '14 months · payslip says it, money history on file' });
   });

   it('time held: 4 to 12 months tapped = +10', () => {
      const card = build({
         dossier: dossier({ income_docs: [payslip] }),
         evidence: evidence({ rows: [row('job_start', 'job_start:band', { band: '4to12' })] })
      });
      expect(cellOf(card, 'job')).toMatchObject({ score: 60, fact: '4 to 12 months · payslip says it' });
   });

   it('under 4 months caps the total at 40 (tapped or printed on a paper)', () => {
      const tapped = build({
         dossier: dossier({ income_docs: [payslip] }),
         evidence: evidence({ statements: [statement()], rows: [row('job_start', 'job_start:band', { band: 'lt4' })] })
      });
      expect(cellOf(tapped, 'job')).toMatchObject({
         score: JOB_POINTS.under4Cap,
         fact: 'under 4 months · payslip says it, money history on file'
      });
      const paper = build({
         dossier: dossier({ income_docs: [payslip] }),
         evidence: evidence({
            statements: [statement()],
            rows: [row('job_start', 'job_start:band', { band: 'gt12' }), row('job_start', 'job_start:paper', { months: 2 })]
         })
      });
      expect(cellOf(paper, 'job')).toMatchObject({ score: 40, fact: '2 months, under 4 months · payslip says it, money history on file' });
   });
});

describe('must 2: an income band picked on the profile counts as said', () => {
   // users.monthly_income holds the band's code, not a number.
   it.each(['200_400', 'under_200', '14_20k', '25k_plus'])('profile band %s alone = said only (30)', (band) => {
      expect(cellOf(build({ dossier: dossier({}, { monthly_income: band }) }), 'job')).toMatchObject({
         score: JOB_POINTS.statedOnly,
         fact: 'time in this work not known · only said, no paper yet'
      });
   });

   it('an empty or zero profile income is not said', () => {
      for (const v of ['', '  ', '0', 0, null])
         expect(cellOf(build({ dossier: dossier({}, { monthly_income: v as never }) }), 'job').score).toBeNull();
   });

   it('profile band plus the host’s "over a year" tap = 50; "under 4 months" stays 30', () => {
      const sheet = (jobTime: string) =>
         dossier(
            {
               call_screenings: [{ answers: { jobTime }, score: 4, created_at: iso(DAY) } as unknown as Dossier['call_screenings'][number]]
            },
            { monthly_income: '200_400' }
         );
      expect(cellOf(build({ dossier: sheet('gt12') }), 'job')).toMatchObject({
         score: JOB_POINTS.statedOnly + JOB_POINTS.held12Plus,
         fact: 'over a year, said on the call · only said, no paper yet'
      });
      expect(cellOf(build({ dossier: sheet('lt4') }), 'job').score).toBe(JOB_POINTS.statedOnly);
   });
});

describe('must 2: how long in this job, the host’s tap on the call sheet', () => {
   const payslip = dossierDoc({ metrics: { net_pay: 18_000 } });
   /** A saved call sheet with a "How long in this job?" tap and a payslip (base 50), unless told otherwise. */
   const sheet = (jobTime: unknown, over: Partial<Dossier> = {}) =>
      dossier({
         income_docs: [payslip],
         call_screenings: [{ answers: { jobTime }, score: 4, created_at: iso(DAY) } as unknown as Dossier['call_screenings'][number]],
         ...over
      });
   const signupBand = (band: string) => evidence({ rows: [row('job_start', 'job_start:band', { band })] });

   it('each band from the host’s tap alone: over a year +20, 4 to 12 months +10, under 4 months caps at 40', () => {
      expect(cellOf(build({ dossier: sheet('gt12') }), 'job')).toMatchObject({
         score: 70,
         fact: 'over a year, said on the call · payslip says it'
      });
      expect(cellOf(build({ dossier: sheet('4to12') }), 'job')).toMatchObject({
         score: 60,
         fact: '4 to 12 months, said on the call · payslip says it'
      });
      const under = build({ dossier: sheet('lt4'), evidence: evidence({ statements: [statement()] }) });
      expect(cellOf(under, 'job')).toMatchObject({
         score: JOB_POINTS.under4Cap,
         fact: 'under 4 months, said on the call · payslip says it, money history on file'
      });
   });

   it('a start date printed on a paper beats the host’s tap', () => {
      const card = build({
         dossier: sheet('lt4'),
         evidence: evidence({ statements: [statement()], rows: [row('job_start', 'job_start:paper', { months: 14, date: '2025-10-01' })] })
      });
      expect(cellOf(card, 'job')).toMatchObject({ score: 90, fact: '14 months · payslip says it, money history on file' });
   });

   it('host’s tap and their own sign-up band agree: the host’s words', () => {
      const card = build({ dossier: sheet('4to12'), evidence: signupBand('4to12') });
      expect(cellOf(card, 'job')).toMatchObject({ score: 60, fact: '4 to 12 months, said on the call · payslip says it' });
   });

   it('host’s tap and their own band differ: the shorter counts and the line names both', () => {
      const hostShorter = build({ dossier: sheet('lt4'), evidence: signupBand('gt12') });
      expect(cellOf(hostShorter, 'job')).toMatchObject({
         score: 40,
         fact: 'under 4 months, said on the call (they tapped over a year at sign-up) · payslip says it'
      });
      const signupShorter = build({ dossier: sheet('gt12'), evidence: signupBand('4to12') });
      expect(cellOf(signupShorter, 'job')).toMatchObject({
         score: 60,
         fact: '4 to 12 months, tapped at sign-up (on the call they said over a year) · payslip says it'
      });
   });

   it('the open sheet’s live tap: null hides the saved one, a value replaces it, undefined reads it', () => {
      expect(cellOf(build({ dossier: sheet('gt12'), jobTimeOverride: null }), 'job')).toMatchObject({
         score: 50,
         fact: 'time in this work not known · payslip says it'
      });
      expect(cellOf(build({ dossier: sheet('gt12'), jobTimeOverride: '4to12' }), 'job')).toMatchObject({
         score: 60,
         fact: '4 to 12 months, said on the call · payslip says it'
      });
      expect(cellOf(build({ dossier: sheet('gt12'), jobTimeOverride: undefined }), 'job').score).toBe(70);
      // Cleared on the sheet still leaves their own sign-up band.
      const cleared = build({ dossier: sheet('gt12'), evidence: signupBand('4to12'), jobTimeOverride: null });
      expect(cellOf(cleared, 'job')).toMatchObject({ score: 60, fact: '4 to 12 months · payslip says it' });
   });

   it('an odd saved value counts as not tapped', () => {
      for (const odd of ['forever', 5, '', null, { band: 'gt12' }]) {
         expect(cellOf(build({ dossier: sheet(odd) }), 'job')).toMatchObject({
            score: 50,
            fact: 'time in this work not known · payslip says it'
         });
      }
      const oddOverride = build({ dossier: sheet('gt12'), jobTimeOverride: 'forever' as unknown as ScorecardInput['jobTimeOverride'] });
      expect(cellOf(oddOverride, 'job').score).toBe(50);
   });

   it('no income given yet but a time tapped: still no number, the line shows the time', () => {
      const card = build({ dossier: sheet('gt12', { income_docs: [] }) });
      expect(cellOf(card, 'job')).toMatchObject({ score: null, fact: 'No income given yet · over a year, said on the call' });
      expect(cellOf(build({ dossier: sheet(undefined, { income_docs: [] }) }), 'job')).toMatchObject({
         score: null,
         fact: 'No job or income given yet'
      });
   });

   it('under 4 months tapped with pay seen landing (70) = 40, a weak must', () => {
      const card = build({ dossier: sheet('lt4'), evidence: evidence({ statements: [statement()] }) });
      expect(cellOf(card, 'job').score).toBe(40);
      expect(card.weakMusts).toContain('job and income');
   });
});

describe('must 3: ambition', () => {
   const sheet = (ambition: unknown) =>
      dossier({
         call_screenings: [{ answers: { ambition }, score: 4, created_at: iso(DAY) } as unknown as Dossier['call_screenings'][number]]
      });

   it('the host’s tap × 20, read from the newest call sheet', () => {
      expect(cellOf(build({ dossier: sheet(4) }), 'ambition')).toMatchObject({
         score: 80,
         fact: 'Host tapped 4 of 5 · Working on it'
      });
      expect(cellOf(build({ dossier: sheet(4) }), 'ambition').ai).toBeUndefined();
      expect(cellOf(build({ dossier: sheet(1) }), 'ambition')).toMatchObject({ score: 20, fact: 'Host tapped 1 of 5 · No plan' });
   });

   it('not tapped (or nonsense) = null', () => {
      expect(cellOf(build({ dossier: sheet(undefined) }), 'ambition')).toMatchObject({ score: null, fact: 'Host has not rated it yet' });
      expect(cellOf(build({ dossier: sheet(7) }), 'ambition').score).toBeNull();
   });

   it('the open call sheet’s live tap wins; cleared there (null) means not rated even if one was saved', () => {
      expect(cellOf(build({ dossier: sheet(2), ambitionOverride: 5 }), 'ambition').score).toBe(100);
      expect(cellOf(build({ dossier: sheet(2), ambitionOverride: null }), 'ambition').score).toBeNull();
      expect(cellOf(build({ dossier: sheet(2), ambitionOverride: undefined }), 'ambition').score).toBe(40);
   });
});

describe('AI reads (public.borrower_ai_reads): used only where nobody tapped, never a weak must', () => {
   const ai = (over: Partial<AiRead> = {}): AiRead => ({
      user_id: 'u-test-1',
      who: 'Test cashier, 2 years, sells test snacks from home',
      job: 'Test cashier',
      ambition: null,
      ambition_quote: null,
      ambition_from: null,
      job_time: null,
      job_time_quote: null,
      job_time_from: null,
      model: 'test-model',
      read_at: iso(DAY),
      ...over
   });
   const payslip = dossierDoc({ metrics: { net_pay: 18_000 } });
   const sheet = (answers: Record<string, unknown>, over: Partial<Dossier> = {}) =>
      dossier({
         call_screenings: [{ answers, score: 4, created_at: iso(DAY) } as unknown as Dossier['call_screenings'][number]],
         ...over
      });

   it('the rules version went up (AI reads = 2, overdue counts once = 3, income numbers stored = 4, which paper is read = 6, other names = 7, proof link betting = 8)', () => {
      expect(SCORECARD_RULES_VERSION).toBe(8);
   });

   it('ambition: no host tap, AI read 2 = 40, labelled with the quote, and NOT a weak must', () => {
      const card = build({ aiRead: ai({ ambition: 2, ambition_quote: 'Maybe save a little, test plan', ambition_from: 'call notes' }) });
      expect(cellOf(card, 'ambition')).toMatchObject({
         score: 40,
         ai: true,
         fact: 'AI read 2 of 5 · Vague · “Maybe save a little, test plan” (call notes)'
      });
      expect(card.weakMusts).toEqual([]);
      expect(weakMustText(card.weakMusts)).toBeNull();
   });

   it('ambition: AI 1 under a Go verdict still shows Go (an AI read never hides it)', () => {
      const card = build({ aiRead: ai({ ambition: 1 }), risk: risk([], 'go') });
      expect(cellOf(card, 'ambition')).toMatchObject({ score: 20, ai: true, fact: 'AI read 1 of 5 · No plan' });
      expect(card.showVerdict).toBe(true);
   });

   it('ambition: the host’s tap beats the AI read (saved or live), and is not marked AI', () => {
      const read = ai({ ambition: 5, ambition_quote: 'Test quote' });
      const saved = cellOf(build({ dossier: sheet({ ambition: 2 }), aiRead: read }), 'ambition');
      expect(saved).toMatchObject({ score: 40, fact: 'Host tapped 2 of 5 · Vague' });
      expect(saved.ai).toBeUndefined();
      expect(build({ dossier: sheet({ ambition: 2 }), aiRead: read }).weakMusts).toEqual(['ambition']);
      expect(cellOf(build({ aiRead: read, ambitionOverride: 3 }), 'ambition')).toMatchObject({ score: 60 });
      // Cleared on the open sheet: the AI read fills in again.
      expect(cellOf(build({ dossier: sheet({ ambition: 2 }), aiRead: read, ambitionOverride: null }), 'ambition')).toMatchObject({
         score: 100,
         ai: true
      });
   });

   it('ambition: a long quote is cut to about 110 characters with …', () => {
      const long = 'I want to open a small test shop near the test market and later hire two test helpers so my family can rest more often';
      const fact = cellOf(
         build({ aiRead: ai({ ambition: 4, ambition_quote: long, ambition_from: 'pre-screening answers' }) }),
         'ambition'
      ).fact;
      const quote = fact.slice(fact.indexOf('“') + 1, fact.indexOf('”'));
      expect(quote.endsWith('…')).toBe(true);
      expect(quote.length).toBeLessThanOrEqual(111);
      expect(fact.endsWith('(pre-screening answers)')).toBe(true);
      expect(shortQuote('short one')).toBe('short one');
   });

   it('job: AI time under 4 months caps a paper-backed job at 40 and is NOT a weak must', () => {
      const card = build({
         dossier: dossier({ income_docs: [payslip] }),
         evidence: evidence({ statements: [statement()] }),
         aiRead: ai({ job_time: 'lt4', job_time_from: 'call notes' })
      });
      expect(cellOf(card, 'job')).toMatchObject({
         score: JOB_POINTS.under4Cap,
         ai: true,
         fact: 'under 4 months, AI read from call notes · payslip says it, money history on file'
      });
      expect(card.weakMusts).toEqual([]);
   });

   it('job: AI time over a year = the same +20 as a said band', () => {
      const card = build({ dossier: dossier({ income_docs: [payslip] }), aiRead: ai({ job_time: 'gt12', job_time_from: 'call notes' }) });
      expect(cellOf(card, 'job')).toMatchObject({ score: 70, ai: true, fact: 'over a year, AI read from call notes · payslip says it' });
   });

   it('job: "only said" (30) already fails the must without the AI time, so the AI time never hides the chip', () => {
      const card = build({ dossier: dossier({}, { monthly_income: '200_400' }), aiRead: ai({ job_time: 'gt12' }) });
      expect(cellOf(card, 'job')).toMatchObject({ score: 50, ai: true, fact: 'over a year, AI read · only said, no paper yet' });
      const low = build({ dossier: dossier({}, { monthly_income: '200_400' }), aiRead: ai({ job_time: 'lt4' }) });
      expect(cellOf(low, 'job')).toMatchObject({ score: 30, ai: true });
      expect(low.weakMusts).toEqual(['job and income']);
      expect(card.weakMusts).toEqual(['job and income']);
   });

   it('job: a payslip (50) capped to 40 only by an AI "under 4 months" is not a weak must', () => {
      const card = build({ dossier: dossier({ income_docs: [payslip] }), aiRead: ai({ job_time: 'lt4' }) });
      expect(cellOf(card, 'job')).toMatchObject({ score: 40, ai: true });
      expect(card.weakMusts).toEqual([]);
   });

   it('job: a paper, the host’s tap and their own sign-up band each beat the AI time', () => {
      const read = ai({ job_time: 'gt12', job_time_from: 'call notes' });
      const paper = build({
         dossier: dossier({ income_docs: [payslip] }),
         evidence: evidence({ rows: [row('job_start', 'job_start:paper', { months: 2 })] }),
         aiRead: read
      });
      expect(cellOf(paper, 'job')).toMatchObject({ score: 40, fact: '2 months, under 4 months · payslip says it' });
      expect(cellOf(paper, 'job').ai).toBeUndefined();
      expect(paper.weakMusts).toEqual(['job and income']);
      const host = build({ dossier: sheet({ jobTime: 'lt4' }, { income_docs: [payslip] }), aiRead: read });
      expect(cellOf(host, 'job')).toMatchObject({ score: 40, fact: 'under 4 months, said on the call · payslip says it' });
      expect(cellOf(host, 'job').ai).toBeUndefined();
      const signup = build({
         dossier: dossier({ income_docs: [payslip] }),
         evidence: evidence({ rows: [row('job_start', 'job_start:band', { band: '4to12' })] }),
         aiRead: read
      });
      expect(cellOf(signup, 'job')).toMatchObject({ score: 60, fact: '4 to 12 months · payslip says it' });
      expect(cellOf(signup, 'job').ai).toBeUndefined();
   });

   it('job: no income at all stays null even with an AI time (the line shows it, nothing is marked AI)', () => {
      const cell = cellOf(build({ aiRead: ai({ job_time: 'gt12', job_time_from: 'call notes' }) }), 'job');
      expect(cell).toMatchObject({ score: null, fact: 'No income given yet · over a year, AI read from call notes' });
      expect(cell.ai).toBeUndefined();
   });

   it('AI cells still count as seen; the who line comes from the read', () => {
      const card = build({ aiRead: ai({ ambition: 3 }) });
      expect(card.seen.n).toBe(build().seen.n + 1);
      expect(card.who).toBe('Test cashier, 2 years, sells test snacks from home');
      expect(build().who).toBeNull();
   });

   it('no AI read = exactly today’s output (null, undefined, or a read with nothing in it)', () => {
      const cases: Array<Partial<ScorecardInput>> = [
         {},
         { dossier: sheet({ ambition: 2, jobTime: 'lt4' }, { income_docs: [payslip] }) },
         { dossier: dossier({}, { monthly_income: '200_400' }), evidence: evidence({ statements: [statement({ bet_total_php: 9000 })] }) }
      ];
      for (const c of cases) {
         const plain = build(c);
         expect(build({ ...c, aiRead: null })).toEqual(plain);
         expect(build({ ...c, aiRead: undefined })).toEqual(plain);
         expect(build({ ...c, aiRead: ai({ who: null }) })).toEqual(plain);
         expect(plain.cells.some((x) => 'ai' in x)).toBe(false);
      }
   });

   it('funded: a real loan (not a test, not only asked for) counts; nothing else does', () => {
      expect(build().funded).toBe(false);
      expect(build({ dossier: dossier({ loans: [loan('l1')] }) }).funded).toBe(true);
      expect(build({ dossier: dossier({ loans: [loan('l1', { is_test: true })] }) }).funded).toBe(false);
      expect(build({ dossier: dossier({ loans: [loan('l1', { loan_status: 'Requested', funded_at: null })] }) }).funded).toBe(false);
   });
});

describe('money', () => {
   it('income proof: the document the Truth funnel reads (a decided one beats a newer undecided one; redos skipped)', () => {
      const card = build({
         incomeDocs: [
            doc({ id: 'd3', verdict: 'resend', score: 10, created_at: iso(DAY) }),
            doc({ id: 'd2', score: 55, created_at: iso(2 * DAY) }),
            doc({ id: 'd1', score: 81, decision: 'approved', metrics: { net_pay: 18_000 }, created_at: iso(3 * DAY) })
         ]
      });
      expect(cellOf(card, 'income_proof')).toMatchObject({ score: 81, fact: 'Payslip · team approved · ₱18,000/month' });
   });

   it('income proof: none = null; every send a redo = null; documents failing to load fall back to the dossier copy', () => {
      expect(cellOf(build(), 'income_proof')).toMatchObject({ score: null, fact: 'No income document yet' });
      expect(cellOf(build({ incomeDocs: [doc({ verdict: 'resend' })] }), 'income_proof')).toMatchObject({
         score: null,
         fact: '1 send, all asked to send again'
      });
      const fallback = build({ incomeDocs: null, dossier: dossier({ income_docs: [dossierDoc({ score: 66 })] }) });
      expect(cellOf(fallback, 'income_proof').score).toBe(66);
   });

   it('story adds up: paper and money landing agree = 100', () => {
      const card = build({
         dossier: dossier({
            income_docs: [
               dossierDoc({ metrics: { net_pay: 18_000 } }),
               dossierDoc({ doc_type: 'gcash_history', metrics: { pay: { monthly: 17_500 } } })
            ]
         })
      });
      expect(cellOf(card, 'adds_up')).toMatchObject({ score: 100, fact: 'The paper and the money landing agree' });
   });

   it('story adds up: the amounts disagree = 20; a payslip whose sum is wrong = 20', () => {
      const apart = build({
         dossier: dossier({
            income_docs: [
               dossierDoc({ metrics: { net_pay: 18_000 } }),
               dossierDoc({ doc_type: 'gcash_history', metrics: { pay: { monthly: 9_000 } } })
            ]
         })
      });
      expect(cellOf(apart, 'adds_up')).toMatchObject({ score: 20, fact: 'Payslip says ₱18,000, the account shows ₱9,000 landing.' });
      const scan: ScanRow = {
         id: 's1',
         origin: 'income_doc',
         slot: null,
         paths: ['test-user/payslip.pdf'],
         doc_type: 'payslip',
         readable: true,
         facts: { payslip: { gross_pay: 20_000, net_pay: 18_000, total_deductions: 500, deductions: [] } },
         model: null,
         created_at: iso(DAY)
      };
      const badSum = build({ evidence: evidence({ scans: [scan] }) });
      expect(cellOf(badSum, 'adds_up').score).toBe(20);
   });

   it('story adds up: not compared yet = null (a payslip alone)', () => {
      expect(cellOf(build({ dossier: dossier({ income_docs: [dossierDoc()] }) }), 'adds_up').score).toBeNull();
   });
});

describe('answers and call', () => {
   it('recorded answers: the newest GRADED pre-screening, verdict and flag count', () => {
      const card = build({
         dossier: dossier({
            prescreens: [graded({ status: 'open', score: null, created_at: iso(DAY) }), graded({ flags: ['talks fast'] })]
         })
      });
      expect(cellOf(card, 'answers')).toMatchObject({ score: 78, fact: 'Good · 1 flag' });
      expect(
         cellOf(build({ dossier: dossier({ prescreens: [graded({ team_decision: 'not_fit', score: 30 })] }) }), 'answers')
      ).toMatchObject({
         score: 30,
         fact: 'Not a fit · no flags'
      });
   });

   it('recorded answers: none, or only one still open = null', () => {
      expect(cellOf(build(), 'answers')).toMatchObject({ score: null, fact: 'No pre-screening yet' });
      expect(cellOf(build({ dossier: dossier({ prescreens: [graded({ status: 'open', score: null })] }) }), 'answers')).toMatchObject({
         score: null,
         fact: 'Started, not graded yet'
      });
   });

   const held = (score: number | null, riskLevel: string | null = null) =>
      dossier({
         call_screenings: [{ answers: {}, score, created_at: iso(DAY) } as unknown as Dossier['call_screenings'][number]],
         call_transcripts: riskLevel ? [{ risk_level: riskLevel } as Dossier['call_transcripts'][number]] : []
      });

   it('call: host score n → (n − 1) × 25, capped by the AI’s risk (high 40, medium 69)', () => {
      expect(cellOf(build({ dossier: held(5, 'low') }), 'call')).toMatchObject({ score: 100, fact: 'Host 5 of 5 · AI: low risk' });
      expect(cellOf(build({ dossier: held(5, 'high') }), 'call')).toMatchObject({ score: 40, fact: 'Host 5 of 5 · AI: high risk' });
      expect(cellOf(build({ dossier: held(4, 'medium') }), 'call').score).toBe(69);
      expect(cellOf(build({ dossier: held(2, 'medium') }), 'call').score).toBe(25);
      expect(cellOf(build({ dossier: held(3) }), 'call')).toMatchObject({ score: 50, fact: 'Host 3 of 5' });
   });

   it('call: an active no-show with no held call = 0; booked ahead or nothing = null', () => {
      const noShow = dossier({ no_shows: [{ kind: 'no_show', recorded_at: iso(DAY), active: true }] });
      expect(cellOf(build({ dossier: noShow }), 'call')).toMatchObject({ score: 0, fact: 'No-show' });
      const old = dossier({ no_shows: [{ kind: 'no_show', recorded_at: iso(9 * DAY), active: false }] });
      expect(cellOf(build({ dossier: old }), 'call').score).toBeNull();
      const booked = dossier({}, { video_call_starts_at: '2026-12-14T03:00:00.000Z' });
      expect(cellOf(build({ dossier: booked }), 'call')).toMatchObject({ score: null, fact: 'Booked Dec 14, 2026' });
      expect(cellOf(build({ dossier: held(null) }), 'call').score).toBeNull();
   });
});

describe('real person', () => {
   it('ID and face: the Truth funnel’s real-person layer (proven 100, check 60, flag 0, none null)', () => {
      const proven = dossier({}, { is_didit: 'ACTIVE', messenger_verified_at: iso(DAY) });
      expect(cellOf(build({ dossier: proven }), 'identity')).toMatchObject({ score: 100, fact: 'ID check ✓ · Facebook ✓' });
      expect(cellOf(build({ dossier: dossier({}, { is_didit: 'ACTIVE' }) }), 'identity').score).toBe(60);
      const declined = dossier({ kyc_declines: [{ kind: 'id', declined_at: iso(DAY), voided_at: null }] });
      expect(cellOf(build({ dossier: declined }), 'identity').score).toBe(0);
      expect(cellOf(build(), 'identity').score).toBeNull();
   });

   it('other accounts: any stop = 0; −20 a watch, never under 40; all clear = 100; no risk checks = null', () => {
      const ok = ACCOUNT_CHECKS.map((k) => check(k, 'ok'));
      expect(cellOf(build({ risk: risk(ok) }), 'accounts')).toMatchObject({ score: 100, fact: 'Nothing shared with another account' });
      expect(
         cellOf(build({ risk: risk([...ok.slice(1), check('shared', 'stop', ['Same phone as a test account'])]) }), 'accounts')
      ).toMatchObject({
         score: 0,
         fact: 'Same phone as a test account'
      });
      const twoWatch = [check('shared', 'watch', ['Same home internet']), check('device', 'watch'), check('mule', 'ok')];
      expect(cellOf(build({ risk: risk(twoWatch) }), 'accounts')).toMatchObject({ score: 60, fact: 'Same home internet' });
      const fourWatch = ['shared', 'linked_bad', 'linked_new', 'device'].map((k) => check(k, 'watch'));
      expect(cellOf(build({ risk: risk(fourWatch) }), 'accounts').score).toBe(40);
      expect(cellOf(build({ risk: null }), 'accounts')).toMatchObject({ score: null, fact: 'Risk check did not load' });
      // A check the card does not read (the AI read) never moves it.
      expect(cellOf(build({ risk: risk([...ok, check('ai_read', 'stop')]) }), 'accounts').score).toBe(100);
   });

   it('fraud signals: 100 minus the risk score; no score = null', () => {
      expect(cellOf(build({ dossier: dossier({}, { current_risk_score: 12, current_risk_band: 'Low' }) }), 'fraud')).toMatchObject({
         score: 88,
         fact: 'Risk score 12 (Low)'
      });
      expect(cellOf(build({ dossier: dossier({}, { current_risk_score: 0 }) }), 'fraud').score).toBe(100);
      expect(cellOf(build(), 'fraud').score).toBeNull();
   });
});

describe('track record', () => {
   const six = [
      paidOnTime('l1', '2026-07-01T00:00:00Z', '2026-07-30', '2026-07-28T02:00:00Z'),
      paidOnTime('l2', '2026-08-01T00:00:00Z', '2026-08-30', '2026-08-28T02:00:00Z'),
      paidOnTime('l3', '2026-09-01T00:00:00Z', '2026-09-30', '2026-09-28T02:00:00Z'),
      paidOnTime('l4', '2026-10-01T00:00:00Z', '2026-10-30', '2026-10-28T02:00:00Z'),
      paidOnTime('l5', '2026-10-15T00:00:00Z', '2026-11-13', '2026-11-11T02:00:00Z'),
      // Paid 3 days after the due day: late.
      paidOnTime('l6', '2026-11-15T00:00:00Z', '2026-12-01', '2026-12-04T02:00:00Z')
   ];

   it('repays on time: on time ÷ (on time + late)', () => {
      const card = build({ dossier: dossier({ loans: six }) });
      expect(cellOf(card, 'repays')).toMatchObject({ score: 83, fact: '5 of 6 on time · pays 1d early' });
   });

   it('a loan overdue right now counts as one missed loan against the history, not as 0', () => {
      const overdue = loan('l7', { created_at: '2026-11-20T00:00:00Z', funded_at: '2026-11-20T00:00:00Z', due_date: '2026-12-10' });
      expect(cellOf(build({ dossier: dossier({ loans: [...six, overdue] }) }), 'repays')).toMatchObject({
         score: 71,
         fact: '5 of 7 on time · 1 overdue now'
      });
      // Only loan ever is overdue: 0 of 1.
      expect(cellOf(build({ dossier: dossier({ loans: [overdue] }) }), 'repays')).toMatchObject({
         score: 0,
         fact: '0 of 1 on time · 1 overdue now'
      });
   });

   it('no loans = null; only an open first loan = null', () => {
      expect(cellOf(build(), 'repays')).toMatchObject({ score: null, fact: 'No loans yet' });
      const open = loan('l1', { created_at: '2026-12-01T00:00:00Z', funded_at: '2026-12-01T00:00:00Z', due_date: '2026-12-30' });
      expect(cellOf(build({ dossier: dossier({ loans: [open] }) }), 'repays')).toMatchObject({ score: null, fact: 'First loan open' });
   });

   it('last 5 loans: newest last, refunded and requested skipped, empty slots after', () => {
      const open = loan('l8', { created_at: '2026-12-05T00:00:00Z', funded_at: '2026-12-05T00:00:00Z', due_date: '2026-12-30' });
      const refunded = loan('l9', { refunded_at: '2026-12-06T00:00:00Z', created_at: '2026-12-06T00:00:00Z' });
      expect(lastFive(dossier({ loans: [...six, open, refunded] }), NOW).map((x) => x.outcome)).toEqual([
         'on_time',
         'on_time',
         'on_time',
         'late',
         'open'
      ]);
      expect(lastFive(dossier({ loans: six.slice(0, 2) }), NOW).map((x) => x.outcome)).toEqual(['on_time', 'on_time', null, null, null]);
   });
});

describe('header', () => {
   it('a weak must hides "Go" (card only); Careful and Stop still show beside it', () => {
      const gambler = { evidence: evidence({ statements: [statement({ bet_total_php: 9000, bet_names: ['TestBingo'] })] }) };
      const go = build({ ...gambler, risk: risk([], 'go') });
      expect(cellOf(go, 'gambling').score).toBe(0);
      expect(go.verdict).toBe('go');
      expect(go.showVerdict).toBe(false);
      expect(weakMustText(go.weakMusts)).toBe('Fails a must: gambling');
      const careful = build({ ...gambler, risk: risk([], 'careful') });
      expect(careful.showVerdict).toBe(true);
   });

   it('nothing known yet: a grey "Nothing yet" in place of Go; Stop and Careful always show', () => {
      const empty = build({ risk: risk([], 'go') });
      expect(empty).toMatchObject({ verdict: 'go', showVerdict: false, nothingYet: true });
      expect(build({ risk: risk([], 'careful') })).toMatchObject({ showVerdict: true, nothingYet: false });
      expect(build({ risk: risk([], 'stop') })).toMatchObject({ showVerdict: true, nothingYet: false });
      // One answers number is enough for the Go chip.
      expect(build({ dossier: dossier({ prescreens: [graded()] }), risk: risk([], 'go') })).toMatchObject({
         showVerdict: true,
         nothingYet: false
      });
   });

   it('several weak musts are listed together', () => {
      const d = dossier({
         call_screenings: [{ answers: { ambition: 1 }, created_at: iso(DAY) } as unknown as Dossier['call_screenings'][number]]
      });
      const card = build({ dossier: d, evidence: evidence({ statements: [statement({ bet_total_php: 9000 })] }) });
      expect(weakMustText(card.weakMusts)).toBe('Fails musts: gambling, ambition');
      expect(weakMustText(['job and income'])).toBe('Fails a must: job and income');
      expect(weakMustText(['ambition'])).toBe('Fails a must: ambition');
      expect(weakMustText([])).toBeNull();
   });

   it('no risk checks = no verdict chip', () => {
      expect(build({ risk: null }).verdict).toBeNull();
   });

   it('name, then job title · joined … · loans; the call sheet’s job when the profile has none', () => {
      const card = build({
         dossier: dossier(
            { loans: [paidOnTime('l1', '2026-11-01T00:00:00Z', '2026-11-30', '2026-11-29T00:00:00Z')] },
            { profession: 'Test rider' }
         )
      });
      expect(card.line).toBe('Test rider · joined 3 weeks ago · 1 loan');
      const fromCall = build({
         dossier: dossier({
            call_screenings: [{ answers: { role: 'Test cashier' }, created_at: iso(DAY) } as unknown as Dossier['call_screenings'][number]]
         })
      });
      expect(fromCall.line.startsWith('Test cashier · ')).toBe(true);
   });

   it('N of M numbers seen counts the scored cells', () => {
      const d = dossier(
         {
            income_docs: [dossierDoc()],
            prescreens: [graded()],
            call_screenings: [{ answers: { ambition: 3 }, score: 4, created_at: iso(DAY) } as unknown as Dossier['call_screenings'][number]]
         },
         { is_didit: 'ACTIVE', messenger_verified_at: iso(DAY), current_risk_score: 20, current_risk_band: 'Low' }
      );
      const card = build({
         dossier: d,
         incomeDocs: [doc()],
         evidence: evidence({ statements: [statement()] }),
         risk: risk(ACCOUNT_CHECKS.map((k) => check(k, 'ok')))
      });
      // Everything but "story adds up" (a payslip and a statement can't be compared: no pay figure on the statement)
      // and "repays" (no loans yet).
      expect(card.cells.filter((c) => c.score === null).map((c) => c.key)).toEqual(['adds_up', 'repays']);
      expect(card.seen).toEqual({ n: 9, m: 11 });
   });
});

describe('small helpers', () => {
   it('stripEmoji only takes a leading emoji', () => {
      expect(stripEmoji('🎰 Gambling in the history')).toBe('Gambling in the history');
      expect(stripEmoji('⚠️ Watch this')).toBe('Watch this');
      expect(stripEmoji('3 lines 🎰')).toBe('3 lines 🎰');
   });

   it('agoText', () => {
      expect(agoText(iso(2 * 3_600_000), NOW)).toBe('today');
      expect(agoText(iso(DAY), NOW)).toBe('1 day ago');
      expect(agoText(iso(21 * DAY), NOW)).toBe('3 weeks ago');
      expect(agoText(iso(200 * DAY), NOW)).toBe('6 months ago');
      expect(agoText(iso(800 * DAY), NOW)).toBe('2 years ago');
      expect(agoText(null, NOW)).toBeNull();
   });
});

describe('withMetrics', () => {
   const send = {
      id: 'd1',
      created_at: '2026-12-01T03:04:05.12+00:00',
      score: 70,
      risk: null,
      flags: [],
      verdict: 'looks_good',
      decision: null,
      doc_type: 'payslip'
   };
   it('matches the dossier copy by instant even when the timestamp is written differently', () => {
      const out = withMetrics([send], [{ created_at: '2026-12-01T10:04:05.120000+07:00', metrics: { net_pay: 15000 } }]);
      expect(out[0].metrics).toEqual({ net_pay: 15000 });
      expect(out[0].flags).toEqual([]);
   });
   it('leaves metrics empty when the dossier has no copy of that send', () => {
      expect(withMetrics([send], [{ created_at: '2026-12-02T00:00:00Z', metrics: { net_pay: 1 } }])[0].metrics).toBeNull();
      expect(withMetrics([send], null)[0].metrics).toBeNull();
      // The loans the server found on a payslip reach the "What doesn't add up" box (dropped here until 2026-12-24).
      expect(withMetrics([{ ...send, doc_checks: { loans: { taken: 1 } } }], null)[0].doc_checks).toEqual({ loans: { taken: 1 } });
   });
});

describe('real person', () => {
   it('ID and face stays empty with no ID check, even with no shared accounts', () => {
      const card = build({ dossier: dossier(), risk: risk([check('shared', 'ok')]) });
      expect(cellOf(card, 'identity').score).toBeNull();
      expect(cellOf(card, 'accounts').score).toBe(100);
   });

   it('ID and face 0 says why, not only "ID check ✓ · Facebook ✓"', () => {
      const d = dossier({}, { is_didit: 'ACTIVE', messenger_verified_at: iso(20 * DAY) });
      const card = build({ dossier: d, risk: risk([check('linked_bad', 'stop', ['Same phone as an account we turned down'])], 'stop') });
      expect(cellOf(card, 'identity')).toMatchObject({
         score: 0,
         fact: 'ID check ✓ · Facebook ✓ · Same phone as an account we turned down'
      });
      // A check with no line of its own is named by its title.
      expect(cellOf(build({ dossier: d, risk: risk([check('device', 'watch')], 'careful') }), 'identity').fact).toContain('Check device');
   });
});

describe('which paper is read for the pay', () => {
   const file = (path: string) => ({ files: [{ path, name: path, mime: 'image/jpeg', size: 1 }] });
   // Said ₱20k-25k; at sign-up they sent a two-day wallet history.
   const signup = (monthly_php: number) =>
      evidence({
         prescreen: {
            intake: { work: 'job', band: 'b25', proof: file('p1') },
            draft_intake: null,
            intake_reads: {
               proof: { path: 'p1', status: 'read', readable: true, doc_type: 'gcash_history', monthly_php, currency: 'PHP', warnings: [] }
            }
         }
      });
   const withDoc = (
      metrics: Record<string, unknown>,
      over: Partial<Dossier['income_docs'][number]> = {},
      extracted: unknown = { currency: 'PHP' }
   ) => ({
      dossier: dossier({ income_docs: [dossierDoc({ metrics, ...over })] }),
      incomeDocs: [doc({ metrics, extracted, ...over })]
   });

   it('the wallet history alone does not add up: 20', () => {
      expect(cellOf(build({ evidence: signup(60) }), 'job').score).toBe(JOB_POINTS.doesNotAddUp);
   });

   it('a full-month payslip beats it', () => {
      const card = build({ ...withDoc({ net_pay: 22_000, months_covered: 1 }), evidence: signup(60) });
      expect(cellOf(card, 'job').score).toBe(JOB_POINTS.payLands);
      expect(card.weakMusts).toEqual([]);
   });

   it('half a month of pay is written for its days and never compared with what they said', () => {
      const card = build({
         ...withDoc({ net_pay: 10_000, months_covered: 0.49, pay_month: { status: 'part', count: 1 } }),
         evidence: signup(5_000)
      });
      expect(cellOf(card, 'income_proof').fact).toBe('Payslip · ₱10,000 for 15 days');
      expect(cellOf(card, 'job').score).toBe(JOB_POINTS.payLands);
      expect(cellOf(card, 'adds_up').score).toBeNull();
   });

   it('payslips joined into a full month stay a month, even at 27 days', () => {
      const card = build(withDoc({ net_pay: 21_000, months_covered: 0.89, pay_month: { status: 'full', count: 2 } }));
      expect(cellOf(card, 'income_proof').fact).toBe('Payslip · ₱21,000/month');
   });

   it('a full-month payslip far under what they said is still off: 20', () => {
      const card = build({ ...withDoc({ net_pay: 9_000, months_covered: 1 }), evidence: signup(60) });
      expect(cellOf(card, 'job').score).toBe(JOB_POINTS.doesNotAddUp);
   });

   it('a payslip asked to send again, or red-flagged, does not take the place of the sign-up read', () => {
      for (const over of [{ verdict: 'resend' }, { risk: 'red' }, { decision: 'declined' }])
         expect(
            cellOf(build({ ...withDoc({ net_pay: 22_000, months_covered: 1 }, over as never), evidence: signup(60) }), 'job').score
         ).toBe(JOB_POINTS.doesNotAddUp);
   });

   it('pay in another currency is written in it and not compared with pesos', () => {
      const card = build({ ...withDoc({ net_pay: 400, months_covered: 1 }, {}, { currency: 'USD' }), evidence: signup(60) });
      expect(cellOf(card, 'income_proof').fact).toBe('Payslip · USD 400/month');
      expect(cellOf(card, 'job').score).toBe(JOB_POINTS.payLands);
   });

   it('a payslip inside a history is a paper that says the pay, not pay landing', () => {
      const card = build(withDoc({ net_pay: 18_000, monthly_in: 30_000, months_covered: 1 }, { doc_type: 'gcash_history' }));
      expect(cellOf(card, 'income_proof').fact).toBe('GCash history · a payslip in it says ₱18,000');
      expect(cellOf(card, 'job').fact).toContain('payslip says it, money history on file');
      expect(cellOf(card, 'adds_up').score).toBeNull();
   });

   it('"pay seen landing" only with a line named as pay; the points are the same', () => {
      const lines = (description: string) =>
         build(
            withDoc(
               { monthly_in: 20_000, months_covered: 1 },
               { doc_type: 'gcash_history' },
               { currency: 'PHP', transactions: [{ date: '2026-12-01', description, amount: 9_000 }] }
            )
         );
      expect(cellOf(lines('TEST PAYROLL'), 'job')).toMatchObject({ score: 70, fact: 'time in this work not known · pay seen landing' });
      expect(cellOf(lines('From a friend'), 'job')).toMatchObject({
         score: 70,
         fact: 'time in this work not known · money history on file'
      });
   });
});
