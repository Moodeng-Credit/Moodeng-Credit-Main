// Emma's list and the papers-rule gaps (20261215250000): a lending app seen in their own history, the medical bill,
// "I'm paid in cash", and the bill-reason twin of app_private.papers_reason_is_bill on the shared example reasons.
// Everyone here is made up.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { buildEmmaChecklist, type ChecklistInput, isBillReason, isMedicalReason, missingText } from '@/app/admin/scorecard/emmaChecklist';
import { papersReason, WHAT_HAPPENED } from '@/lib/sickReason';

const examples = JSON.parse(readFileSync('src/test/fixtures/papersBillReasons.json', 'utf8')) as {
   medical: string[];
   bill: string[];
   not_bill: string[];
};

const papersAll = { history: true, history_days: 31, pay_paper: true, income_kind: 'payslip', bill: false, landing: null };
const user = (signUp: Record<string, unknown>, papers: Record<string, unknown> = {}) => ({
   id: 'u1',
   monthly_income: null,
   market: null,
   payday_days: [15, 31],
   pay_answers: { gross: 20000, net: 15000, loans: [], loan_month: 0, months_left: null, advance: 0, paluwagan: 0, remit: 0 },
   loan_checkin: { from: 'sign_up', answers: signUp, sign_up: signUp },
   screening_papers: { ...papersAll, ...papers }
});
const input = (u: Record<string, unknown>, reason = 'Groceries until payday'): ChecklistInput => ({
   dossier: { user: u, prescreens: [{ payslip_month: { status: 'full' } }], loans: [{ reason }], call_screenings: [] } as never,
   income: null,
   evidenceRows: []
});
const byKey = (items: Array<{ key: string }>, k: string) =>
   items.find((x) => x.key === k) as never as {
      status: string;
      text: string;
      label: string;
      ask?: string;
      source?: string;
      note?: { text: string; warn: boolean };
   };

describe('bill reasons: the same examples the SQL test reads', () => {
   it('medical examples are medical bills', () => {
      expect(examples.medical.filter((r) => !(isBillReason(r) && isMedicalReason(r)))).toEqual([]);
   });
   it('bill examples are bills, not medical', () => {
      expect(examples.bill.filter((r) => !isBillReason(r) || isMedicalReason(r))).toEqual([]);
   });
   it('not-a-bill examples (school allowance, fare, …) are not bills', () => {
      expect(examples.not_bill.filter((r) => isBillReason(r))).toEqual([]);
   });
});

describe('"Emergency" and what they tapped on "What happened?"', () => {
   const bill = (what?: string | null, reason = 'Emergency') =>
      byKey(buildEmmaChecklist({ ...input(user({ work: 'job' }), reason), whatHappened: what }).papers, 'bill');
   it('"A bill that can\u2019t wait" is a bill loan; any other tap, or none, is not', () => {
      expect(WHAT_HAPPENED.options.find((o) => o.value === 'bill')?.label).toMatch(/bill that can/i);
      expect(bill('bill')).toMatchObject({ status: 'missing', ask: 'Please send a photo of the bill this loan is for.' });
      for (const what of ['income', 'sick', 'death', null, undefined]) expect(bill(what).status, String(what)).toBe('not_needed');
   });
   it('the same words as the database adds', () => {
      const sql = readFileSync('supabase/migrations/20261216170000_papers_last_check.sql', 'utf8').replaceAll("''", "'");
      expect(papersReason('Emergency', { what_happened: 'bill' })).toBe("Emergency / a bill that can't wait");
      expect(sql).toContain("concat_ws(' / ', p_reason,");
      expect(sql).toContain("select 'a bill that can't wait' from public.loan_sick_answers");
      expect(isBillReason(papersReason('Emergency', { what_happened: 'bill' }))).toBe(true);
      expect(papersReason('Emergency', null)).toBe('Emergency');
   });
});

describe("Emma's list: lending apps seen in their history", () => {
   it('said never, but GLoan is in their history: a warning, and q10, q11 and the GScore paper are needed', () => {
      const signUp = { work: 'job', debts: { has: 'no', who: [] }, apphist: { used: 'no' } };
      const c = buildEmmaChecklist(input(user(signUp, { apps_seen: ['GLoan'] })));
      expect(byKey(c.answers, 'apps').note).toEqual({ text: 'Said never, but GLoan is in their history', warn: true });
      expect(byKey(c.answers, 'appwhy').status).toBe('missing');
      expect(byKey(c.answers, 'gscore').status).toBe('missing');
      expect(byKey(c.papers, 'gscore_shot')).toMatchObject({ status: 'missing', text: 'Missing' });
      // What is pasted to the borrower never names what we saw.
      const text = missingText(c) as string;
      expect(text).not.toContain('GLoan');
      expect(text).toContain('- Please send a screenshot of your GScore in GCash.');
   });
   it('never asked: "GLoan and Atome seen in their history", and the rest is asked without "If yes"', () => {
      const c = buildEmmaChecklist(input(user({ work: 'job' }, { apps_seen: ['GLoan', 'Atome'] })));
      expect(byKey(c.answers, 'apps')).toMatchObject({ status: 'ok', text: 'GLoan and Atome seen in their history' });
      expect(byKey(c.answers, 'appwhy').ask).toBe('Why not borrow from that lending app now?');
      expect(byKey(c.papers, 'gscore_shot').status).toBe('missing');
   });
   it('said never and nothing seen: as before (not needed)', () => {
      const signUp = { work: 'job', debts: { has: 'no', who: [] }, apphist: { used: 'no' } };
      const c = buildEmmaChecklist(input(user(signUp, { apps_seen: [] })));
      expect(byKey(c.answers, 'apps')).toMatchObject({ text: 'Never used one' });
      expect(byKey(c.answers, 'apps').note).toBeUndefined();
      expect(byKey(c.papers, 'gscore_shot').status).toBe('not_needed');
   });
});

describe("Emma's list: paid in cash and the medical bill", () => {
   it('says paid in cash: the payslips note is a warning with the day', () => {
      const c = buildEmmaChecklist(input(user({ work: 'job' }, { landing: { status: 'not_landed' }, paid_in_cash: '2026-12-15' })));
      expect(byKey(c.papers, 'payslips').note).toEqual({ text: 'Says paid in cash (15 Dec): confirm with the employer', warn: true });
      const landed = buildEmmaChecklist(input(user({ work: 'job' }, { landing: { status: 'landed' }, paid_in_cash: '2026-12-15' })));
      expect(byKey(landed.papers, 'payslips').note?.warn).toBe(false);
   });
   it('a medicine loan: the prescription or hospital bill, and an electricity bill on file is not it', () => {
      const c = buildEmmaChecklist(input(user({ work: 'job' }, { bill: true, medical_paper: false }), 'Medicine for my mother'));
      expect(byKey(c.papers, 'bill')).toMatchObject({
         status: 'missing',
         label: 'The prescription or hospital bill',
         ask: 'Please send a photo of the prescription or hospital bill this loan is for.'
      });
      const done = buildEmmaChecklist(input(user({ work: 'job' }, { bill: false, medical_paper: true }), 'Medicine for my mother'));
      expect(byKey(done.papers, 'bill')).toMatchObject({ status: 'ok', text: 'On file' });
   });
});

describe("Emma's list: the same result as the borrower's form (papers_states, review item 9)", () => {
   it('a paper sent and waiting for the team is neither on file nor asked again', () => {
      const c = buildEmmaChecklist(
         input(
            user(
               { work: 'job' },
               { history: false, pay_paper: false, papers_states: { history: 'waiting_team', payslips: 'reading', bill: 'missing' } }
            )
         )
      );
      expect(byKey(c.papers, 'history')).toMatchObject({ status: 'unknown', text: 'Sent: waiting for the team to look' });
      expect(byKey(c.papers, 'payslips')).toMatchObject({ status: 'unknown', text: 'Sent: waiting for the team to look' });
      const text = missingText(c) ?? '';
      expect(text).not.toContain('GCash or bank history');
      expect(text).not.toContain('payslips');
   });
   it('a medicine loan: the medical row decides, not the utility bill row', () => {
      const c = buildEmmaChecklist(
         input(
            user({ work: 'job' }, { bill: true, medical_paper: false, papers_states: { bill: 'done', medical: 'waiting_team' } }),
            'Medicine for my mother'
         )
      );
      expect(byKey(c.papers, 'bill')).toMatchObject({ status: 'unknown', label: 'The prescription or hospital bill' });
   });
   it('the papers rule says the payslips are the whole month: on file, even when our slip read is one half', () => {
      const u = user({ work: 'job' }, { pay_paper: true, pay_month_rule: true });
      const half: ChecklistInput = {
         dossier: { user: u, prescreens: [], loans: [{ reason: 'Groceries' }], call_screenings: [] } as never,
         income: null,
         evidenceRows: []
      };
      expect(byKey(buildEmmaChecklist(half).papers, 'payslips').status).toBe('ok');
      const noRule = {
         ...half,
         dossier: { ...half.dossier, user: user({ work: 'job' }, { pay_paper: true, pay_month_rule: false }) } as never
      };
      expect(byKey(buildEmmaChecklist(noRule).papers, 'payslips').status).toBe('missing');
   });
   it('no request yet: the sign-up purpose decides, "school" asks for the bill and "health" for the prescription', () => {
      const noLoan = (purpose: string, other?: string): ChecklistInput => ({
         dossier: {
            user: user({ work: 'job', purpose: { v: purpose, other } }, { medical_paper: false }),
            prescreens: [{ payslip_month: { status: 'full' } }],
            loans: [],
            call_screenings: []
         } as never,
         income: null,
         evidenceRows: []
      });
      expect(byKey(buildEmmaChecklist(noLoan('school')).papers, 'bill')).toMatchObject({ status: 'missing', label: 'The bill' });
      expect(byKey(buildEmmaChecklist(noLoan('health')).papers, 'bill')).toMatchObject({
         status: 'missing',
         label: 'The prescription or hospital bill'
      });
      expect(byKey(buildEmmaChecklist(noLoan('food')).papers, 'bill').status).toBe('not_needed');
      // the same word as papers_for_prescreen ("medicine"), so more words next to it change nothing on either side
      expect(byKey(buildEmmaChecklist(noLoan('health', 'and food')).papers, 'bill').label).toBe('The prescription or hospital bill');
   });
});

// The app goes out before the migration: screening_papers without apps_seen, paid_in_cash, medical_paper, papers_states
// and pay_month_rule.
describe("Emma's list on the older database", () => {
   it('what it cannot know is "not checked", never missing and never asked; the rest as before', () => {
      const c = buildEmmaChecklist(
         input(user({ work: 'job', debts: { has: 'no', who: [] }, apphist: { used: 'no' } }), 'Medicine for my mother')
      );
      expect(byKey(c.papers, 'bill')).toMatchObject({ status: 'unknown', text: 'Not checked' });
      expect(byKey(c.papers, 'history')).toMatchObject({ status: 'ok', text: '31 days on file' });
      expect(byKey(c.papers, 'payslips').status).toBe('ok');
      expect(byKey(c.papers, 'payslips').note).toBeUndefined();
      expect(byKey(c.papers, 'gscore_shot').status).toBe('not_needed');
      expect(byKey(c.answers, 'apps').note).toBeUndefined();
      expect(missingText(c) ?? '').not.toMatch(/prescription|GScore/);
      const bill = buildEmmaChecklist(input(user({ work: 'job' }, { bill: true }), 'Meralco bill'));
      expect(byKey(bill.papers, 'bill')).toMatchObject({ status: 'ok', label: 'The bill' });
   });
});

describe("Emma's list: the electric bill (20261217220000)", () => {
   const list = (papers: Record<string, unknown>) => buildEmmaChecklist(input(user({ work: 'job' }, papers)));
   const row = (papers: Record<string, unknown>) => list(papers).papers.find((p) => p.key === 'electric_bill');
   it('not asked of them = no row', () => {
      expect(row({ papers_states: { bill: 'missing' } })).toBeUndefined();
      expect(row({})).toBeUndefined();
   });
   it('missing, on file, waiting', () => {
      expect(row({ papers_states: { electric: 'missing' } })).toMatchObject({
         status: 'missing',
         ask: 'Please send a photo of your newest electric bill.'
      });
      expect(row({ papers_states: { electric: 'not_enough' } })?.status).toBe('missing');
      expect(row({ papers_states: { electric: 'done' } })).toMatchObject({ status: 'ok', text: 'On file' });
      expect(row({ papers_states: { electric: 'waiting_team' } })).toMatchObject({
         status: 'unknown',
         text: 'Sent: waiting for the team to look'
      });
   });
   it('they have none: says so, and is not asked again', () => {
      const papers = { papers_states: { electric: 'waiting_team' }, no_electric_bill: '2026-12-17' };
      expect(row(papers)).toMatchObject({ status: 'unknown', text: 'Says they have none (17 Dec)', note: { warn: true } });
      expect(missingText(list(papers)) ?? '').not.toContain('electric bill');
   });
});
