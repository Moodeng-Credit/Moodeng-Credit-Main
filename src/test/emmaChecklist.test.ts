// Emma's list on the scorecard: 13 answers and the papers, from the check-in, sign-up, the pay card, a payslip, the
// call sheet and (weakest) the first profile. Everyone and every number here is made up.
import { describe, expect, it } from 'vitest';

import { buildEmmaChecklist, type ChecklistInput, missingText } from '@/app/admin/scorecard/emmaChecklist';
import type { IncomePicture } from '@/app/admin/scorecard/incomePicture';

const checkin = {
   work: 'job',
   jobstart: 'gt12',
   worktime: { type: 'full', days: 6, hours: 8 },
   side: { has: 'yes', from: ['ride'], amount: 2000 },
   rent: { mode: 'share', amount: 2500 },
   bills: { none: false, amount: 1200 },
   debts: { has: 'yes', who: ['app', 'p56'], monthly: 1500, late: 'no' },
   app: { used: 'yes', total: 4000, why: 'limit', gscore: 610 },
   payback: 'payday',
   backup: 'wait'
};
const papersAll = { history: true, history_days: 31, pay_paper: true, income_kind: 'payslip', bill: false, landing: null };

const user = (over: Record<string, unknown> = {}) => ({
   id: 'u1',
   monthly_income: null,
   market: null,
   payday_days: [15, 31],
   payday_type: null,
   payday_start: null,
   payday_end: null,
   other_income: null,
   pay_answers: { gross: 20000, net: 15000, loans: [], loan_month: 0, months_left: null, advance: 0, paluwagan: 0, remit: 0 },
   loan_checkin: { from: 'loan', at: '2026-12-10T00:00:00Z', same: false, answers: checkin, sign_up: null },
   screening_papers: papersAll,
   ...over
});
const input = (u: Record<string, unknown>, more: Partial<ChecklistInput> = {}): ChecklistInput => ({
   dossier: {
      user: u,
      prescreens: [{ payslip_month: { status: 'full' } }],
      loans: [{ reason: 'Groceries until payday' }],
      call_screenings: []
   } as never,
   income: null,
   evidenceRows: [{ claim: 'debts', key: 'debts:gscore', value: { status: 'read', score: 640 }, source: 'x' }] as never,
   ...more
});
const byKey = (items: Array<{ key: string }>, k: string) =>
   items.find((x) => x.key === k) as never as { status: string; text: string; source?: string; note?: { text: string; warn: boolean } };

describe('buildEmmaChecklist', () => {
   it('everything answered: 13 of 13, the bill not needed', () => {
      const c = buildEmmaChecklist(input(user()));
      expect(c.header).toBe("Emma's list: 13 of 13 answers, 3 of 3 papers");
      expect(byKey(c.answers, 'pay').text).toBe('₱20,000 pay, ₱15,000 received');
      expect(byKey(c.answers, 'payday').text).toBe('15th and last day of the month');
      expect(byKey(c.answers, 'hours').text).toBe('6 days a week, 8 hours a day');
      expect(byKey(c.answers, 'home').text).toBe('Rent ₱2,500 (shared) · Water and electricity ₱1,200');
      expect(byKey(c.answers, 'reason').text).toBe('Groceries until payday');
      // The screenshot read beats what they typed.
      expect(byKey(c.answers, 'gscore').text).toBe('GScore 640 · owes ₱4,000 there');
      expect(byKey(c.answers, 'gscore').source).toBe('GScore screenshot');
      expect(byKey(c.papers, 'bill').status).toBe('not_needed');
      expect(missingText(c)).toBeNull();
   });

   it('nothing known: every answer missing, never counted', () => {
      const c = buildEmmaChecklist(
         input(user({ pay_answers: null, payday_days: null, loan_checkin: null, screening_papers: null }), { evidenceRows: [] })
      );
      const d = c as never as { answers: Array<{ status: string }> };
      // The newest loan reason is the one thing on file.
      expect(d.answers.filter((a) => a.status === 'missing')).toHaveLength(12);
      // The papers check sent nothing: not checked, so neither on file nor asked for.
      expect(c.header).toBe("Emma's list: 1 of 13 answers, 0 of 3 papers (2 not checked)");
      const text = missingText(c) as string;
      expect(text).toContain('1. How much is your pay in a month, before and after deductions?');
      expect(text).toContain('If yes: Why not borrow from that lending app now?');
      expect(text).not.toContain('history');
      expect(text).toContain('- Please send a screenshot of your GScore in GCash.');
      expect(byKey(c.papers, 'gscore_shot').text).toBe('Missing (ask first if they used a lending app)');
   });

   it('a range counts as answered but reads as a range; the first profile is labelled', () => {
      const signUp = { work: 'job', band: 'b14' };
      const c = buildEmmaChecklist(input(user({ pay_answers: null, loan_checkin: { from: 'sign_up', answers: signUp, sign_up: signUp } })));
      expect(byKey(c.answers, 'pay')).toMatchObject({ status: 'ok', text: '₱14,001 – 20,000 (a range)', source: 'at sign-up' });
      const p = buildEmmaChecklist(input(user({ pay_answers: null, loan_checkin: null, monthly_income: '200_400' })));
      expect(byKey(p.answers, 'pay').source).toBe('from first profile');
      expect(byKey(p.answers, 'pay').text).toContain('(a range)');
   });

   it('the only payslip is in another name: not on file, and the ask is for their own', () => {
      const payslips = (holder: string) => {
         const x = input(user());
         const docs = [{ created_at: '2026-12-10T00:00:00Z', doc_type: 'payslip', extracted: { holder_name: holder } }];
         (x.dossier as unknown as { kyc: unknown }).kyc = [{ session_status: 'Approved', full_name: 'Andres Demo Reyes' }];
         return byKey(buildEmmaChecklist({ ...x, checks: { docs, now: Date.parse('2026-12-12T00:00:00Z') } }).papers, 'payslips');
      };
      expect(payslips('ANDRES REYES').status).toBe('ok');
      expect(payslips('LORNA S CRUZ')).toMatchObject({ status: 'missing', text: 'The payslip on file is in another person’s name' });
   });

   it('payslips of one send: two halves are a month; three brought back to a month by averaging are not', () => {
      const text = (count: number) => {
         const payslip = { net: 7000, gross: 8000, periodDays: 15, month: { net: 15000, count } };
         const income = { payslip, payslips: [], currency: 'PHP' } as unknown as IncomePicture;
         return byKey(buildEmmaChecklist(input(user({ pay_answers: null }), { income })).answers, 'pay').text;
      };
      expect(text(2)).toBe('₱15,000 after deductions a month (2 payslips added up)');
      expect(text(3)).toBe('₱7,000 after deductions per payslip (15 days)');
   });
   it('a half-month payslip is not called a month', () => {
      const income = { payslip: { net: 7000, gross: 8000, periodDays: 15 }, currency: 'PHP' } as unknown as IncomePicture;
      const c = buildEmmaChecklist(
         input(user({ pay_answers: null }), {
            income,
            dossier: { user: user({ pay_answers: null }), prescreens: [], loans: [], call_screenings: [] } as never
         })
      );
      expect(byKey(c.answers, 'pay').text).toBe('₱7,000 after deductions per payslip (15 days)');
      expect(byKey(c.papers, 'payslips')).toMatchObject({
         status: 'missing',
         text: 'On file, whole month not confirmed: the one we read covers 15 days'
      });
      // Payslips that add up to a month (the pre-screening's payslip_month) do get the tick.
      const full = buildEmmaChecklist(
         input(user({ pay_answers: null }), {
            income,
            dossier: {
               user: user({ pay_answers: null }),
               prescreens: [{ payslip_month: { status: 'full' } }],
               loans: [],
               call_screenings: []
            } as never
         })
      );
      expect(byKey(full.papers, 'payslips').status).toBe('ok');
   });

   it('sign-up worktime without hours: days shown, hours missing', () => {
      const signUp = { work: 'job', worktime: { type: 'part', days: 5 }, jobstart: 'lt4' };
      const c = buildEmmaChecklist(input(user({ loan_checkin: { from: 'sign_up', answers: signUp, sign_up: signUp } })));
      expect(byKey(c.answers, 'worktype')).toMatchObject({ status: 'ok', text: 'Part-time', source: 'at sign-up' });
      expect(byKey(c.answers, 'hours')).toMatchObject({ status: 'missing', text: '5 days a week · hours missing' });
      expect(byKey(c.answers, 'jobstart').text).toBe('Less than 4 months');
   });

   it('never used a lending app: why and GScore count as answered, the GScore paper is not needed', () => {
      const signUp = { work: 'family', debts: { has: 'no', who: [] }, apphist: { used: 'no', why: null, gscore: null } };
      const c = buildEmmaChecklist(
         input(user({ loan_checkin: { from: 'sign_up', answers: signUp, sign_up: signUp } }), { evidenceRows: [] })
      );
      expect(byKey(c.answers, 'apps').text).toBe('Never used one');
      expect(byKey(c.answers, 'appwhy').status).toBe('not_needed');
      expect(byKey(c.answers, 'gscore').status).toBe('not_needed');
      expect(byKey(c.papers, 'gscore_shot').status).toBe('not_needed');
      // Family money: no job questions, no payslips.
      expect(byKey(c.answers, 'hours').status).toBe('not_needed');
      expect(byKey(c.papers, 'payslips').status).toBe('not_needed');
      expect(c.papersNeeded).toBe(1);
   });

   it('"I don\'t know my GScore" is not a GScore', () => {
      const c = buildEmmaChecklist(
         input(user({ loan_checkin: { from: 'loan', answers: { ...checkin, app: { ...checkin.app, gscore: null } } } }), {
            evidenceRows: []
         })
      );
      expect(byKey(c.answers, 'gscore')).toMatchObject({
         status: 'missing',
         text: 'Said they don’t know their GScore · owes ₱4,000 there'
      });
      expect(byKey(c.papers, 'gscore_shot').status).toBe('missing');
   });

   it('an old sign-up appdebt with no GScore asked: missing, not "don\'t know"', () => {
      const signUp = { work: 'job', debts: { has: 'yes', who: ['app'], monthly: 900, late: 'no' }, appdebt: { total: 3000, why: 'lower' } };
      const c = buildEmmaChecklist(
         input(user({ loan_checkin: { from: 'sign_up', answers: signUp, sign_up: signUp } }), { evidenceRows: [] })
      );
      expect(byKey(c.answers, 'appwhy').text).toBe('Lower interest here');
      expect(byKey(c.answers, 'gscore')).toMatchObject({ status: 'missing', text: 'GScore missing · owes ₱3,000 there' });
   });

   it('rent known, bills not asked: missing, never zero', () => {
      const c = buildEmmaChecklist(
         input(user({ loan_checkin: { from: 'sign_up', answers: { work: 'job', rent: { mode: 'none', amount: null } } } }))
      );
      expect(byKey(c.answers, 'home')).toMatchObject({ status: 'missing', text: 'No rent · water and electricity missing' });
   });

   it('a loan for a bill needs the bill; the reason from sign-up when no request has one', () => {
      const c = buildEmmaChecklist(
         input(user(), {
            dossier: {
               user: user(),
               prescreens: [{ payslip_month: { status: 'full' } }],
               loans: [{ reason: 'Meralco bill' }],
               call_screenings: []
            } as never
         })
      );
      expect(byKey(c.papers, 'bill').status).toBe('missing');
      expect(c.header).toContain('3 of 4 papers');
      const signUp = { work: 'job', purpose: { v: 'school' } };
      const s = buildEmmaChecklist(
         input(
            user({ loan_checkin: { from: 'sign_up', answers: signUp, sign_up: signUp }, screening_papers: { ...papersAll, bill: true } }),
            {
               dossier: {
                  user: user({
                     loan_checkin: { from: 'sign_up', answers: signUp, sign_up: signUp },
                     screening_papers: { ...papersAll, bill: true }
                  }),
                  prescreens: [],
                  loans: [],
                  call_screenings: []
               } as never
            }
         )
      );
      expect(byKey(s.answers, 'reason')).toMatchObject({ text: 'School', source: 'at sign-up' });
      expect(byKey(s.papers, 'bill').status).toBe('ok');
   });

   it('the call sheet tap answers time in the job when nothing else does', () => {
      const signUp = { work: 'job' };
      const c = buildEmmaChecklist(
         input(user({ loan_checkin: { from: 'sign_up', answers: signUp, sign_up: signUp } }), { jobTimeOverride: '4to12' })
      );
      expect(byKey(c.answers, 'jobstart')).toMatchObject({ status: 'ok', text: '4 to 12 months', source: 'from the call' });
   });

   it('does the pay land: a warning under the payslips when it was not seen', () => {
      const c = buildEmmaChecklist(input(user({ screening_papers: { ...papersAll, landing: { status: 'not_landed' } } })));
      expect(byKey(c.papers, 'payslips').note).toEqual({ text: 'Pay not seen in the history on payday: ask where it arrives', warn: true });
      const l = buildEmmaChecklist(
         input(user({ screening_papers: { ...papersAll, landing: { status: 'landed', landed_on: '2026-11-30' } } }))
      );
      expect(byKey(l.papers, 'payslips').note?.warn).toBe(false);
   });

   it('papers not known (an older server, a failed check) are not checked: never on file, never asked', () => {
      const c = buildEmmaChecklist(input(user({ screening_papers: undefined })));
      expect(byKey(c.papers, 'history')).toMatchObject({ status: 'unknown', text: 'Not checked' });
      expect(byKey(c.papers, 'payslips').status).toBe('unknown');
      expect(c.papersHave).toBe(1);
      expect(c.header).toBe("Emma's list: 13 of 13 answers, 1 of 3 papers (2 not checked)");
      expect(missingText(c)).toBeNull();
      const noEvidence = buildEmmaChecklist(input(user(), { evidenceRows: null }));
      expect(byKey(noEvidence.papers, 'gscore_shot').status).toBe('unknown');
   });

   it('answers not loaded (no loan_checkin key: an older server) are not checked, not missing', () => {
      const u = user();
      delete (u as Record<string, unknown>).loan_checkin;
      const c = buildEmmaChecklist(input(u));
      expect(byKey(c.answers, 'side')).toMatchObject({ status: 'unknown', text: 'Not checked (answers not loaded)' });
      // What other reads give is still shown.
      expect(byKey(c.answers, 'pay').status).toBe('ok');
      expect(byKey(c.answers, 'reason').status).toBe('ok');
      expect(missingText(c) ?? '').not.toContain('extra income');
   });

   it('hours from the end chips read as the chip words', () => {
      const answers = { ...checkin, worktime: { type: 'full', days: 6, hours: 12 } };
      const c = buildEmmaChecklist(input(user({ loan_checkin: { from: 'loan', answers } })));
      expect(byKey(c.answers, 'hours').text).toBe('6 days a week, 12 hours or more a day');
   });

   it('sign-up answers fill what the check-in does not have', () => {
      const c = buildEmmaChecklist(
         input(
            user({
               payday_days: null,
               loan_checkin: { from: 'loan', answers: checkin, sign_up: { payday: 'd1530', purpose: { v: 'food' } } }
            }),
            {
               dossier: {
                  user: user({ payday_days: null, loan_checkin: { from: 'loan', answers: checkin, sign_up: { payday: 'd1530' } } }),
                  prescreens: [],
                  loans: [],
                  call_screenings: []
               } as never
            }
         )
      );
      expect(byKey(c.answers, 'payday')).toMatchObject({ text: '15th and 30th', source: 'at sign-up' });
   });
});
