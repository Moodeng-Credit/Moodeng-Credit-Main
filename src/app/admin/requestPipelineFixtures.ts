// Made-up people for the pipeline's tests and its look check (no real borrower data: names and amounts are invented).
// Each one is a case seen on live on 2026-12-18.
import type { PipelineFacts } from '@/app/admin/requestPipeline';

export const FIXTURE_NOW = Date.parse('2026-12-18T05:00:00Z');

const blank: Omit<PipelineFacts, 'user_id' | 'username' | 'name'> = {
   access: 'approved',
   limit: 25,
   market: null,
   rule_on: true,
   park: true,
   pass: null,
   papers: null,
   draft: null,
   request: null,
   link: null,
   funded: null,
   removed: null,
   out: null
};
const paper = (id: string, label: string, state: string, extra: Record<string, unknown> = {}) => ({ id, label, state, ...extra });
const H = paper('papers_history', 'One month of GCash or bank history', 'done');
const P = paper('papers_payslips', 'Payslips for the whole month', 'done');
const G = paper('papers_gscore', 'Your GScore', 'done');

export const PIPELINE_FIXTURES: PipelineFacts[] = [
   // Filled everything but the electric bill; never sent.
   {
      ...blank,
      user_id: 'u-ana',
      username: 'ana.reyes',
      name: 'Ana Reyes',
      papers: [H, P, paper('papers_electric', 'Your electric bill', 'missing', { none: 'offer' }), G],
      draft: {
         amount: 25,
         repay: 27.5,
         reason: 'Extra money for the new year',
         due_date: '2027-01-16',
         stopped_at: 'papers',
         started_at: '2026-12-17T16:55:00Z',
         updated_at: '2026-12-17T18:40:00Z'
      }
   },
   // Sent, parked: payslip read failed, they answered the link, nobody looked.
   {
      ...blank,
      user_id: 'u-bea',
      username: 'bea.cruz',
      name: 'Bea Cruz',
      limit: 15,
      papers: [H, paper('papers_payslips', 'Payslips for the whole month', 'waiting_team'), G],
      request: {
         id: 'L-bea',
         amount: 14.9,
         repay: 16.39,
         reason: 'Stock for my small store',
         due_date: '2027-01-17',
         created_at: '2026-12-17T11:43:00Z',
         hold: 'awaiting_proof',
         hold_since: '2026-12-17T11:43:00Z'
      },
      link: {
         id: 'pr-bea',
         status: 'submitted',
         review: null,
         created_at: '2026-12-17T11:43:00Z',
         sent_at: '2026-12-17T11:43:00Z',
         opened_at: '2026-12-17T12:10:00Z',
         submitted_at: '2026-12-17T15:44:00Z',
         reviewed_at: null,
         reviewed_by: null,
         reminded_at: null,
         declined_at: null,
         removed_at: null,
         items: 2
      }
   },
   // Sent, parked: the payslip is in another name, a year old, and lists loans.
   {
      ...blank,
      user_id: 'u-ivy',
      username: 'ivy.mercado',
      name: 'Ivy Mercado',
      limit: 40,
      papers: [H, paper('papers_payslips', 'Payslips for the whole month', 'waiting_team'), G],
      checks: [
         {
            type: 'payslip',
            sent_at: '2026-12-17T04:33:00Z',
            doc: 'd-ivy-2',
            settled: false,
            checks: {
               v: 1,
               hold: [],
               name: { on: 'IVY S MERCADO', id: 'Ivy Santos Mercado', level: 'same' },
               loans: { taken: 18000, not_taken: 12500, lines: [] }
            }
         },
         {
            type: 'payslip',
            sent_at: '2026-12-16T04:33:00Z',
            doc: 'd-ivy-1',
            settled: false,
            checks: {
               v: 1,
               hold: ['name_other', 'old'],
               name: { on: 'CARLO M TORRES', id: 'Ivy Santos Mercado', level: 'different' },
               ends: '2025-11-30'
            }
         }
      ],
      request: {
         id: 'L-ivy',
         amount: 40,
         repay: 44,
         reason: 'Tuition',
         due_date: '2027-01-15',
         created_at: '2026-12-17T03:00:00Z',
         hold: 'awaiting_proof',
         hold_since: '2026-12-17T03:00:00Z'
      }
   },
   // Sent, parked: we asked on a link, not answered, and our AI has a question about the payslip.
   {
      ...blank,
      user_id: 'u-cris',
      username: 'cris.dela',
      name: 'Cris Dela Paz',
      limit: 40,
      papers: [
         H,
         paper('papers_payslips', 'Payslips for the whole month', 'done', { ask: { open: [{ q: 'Is this your newest payslip?' }] } })
      ],
      request: {
         id: 'L-cris',
         amount: 40,
         repay: 44,
         reason: 'My salary is late this month',
         due_date: '2027-01-15',
         created_at: '2026-12-17T09:57:00Z',
         hold: 'awaiting_proof',
         hold_since: '2026-12-17T15:04:00Z'
      },
      link: {
         id: 'pr-cris',
         status: 'open',
         review: null,
         created_at: '2026-12-17T15:04:00Z',
         sent_at: '2026-12-17T15:04:00Z',
         opened_at: null,
         submitted_at: null,
         reviewed_at: null,
         reviewed_by: null,
         reminded_at: '2026-12-17T19:05:00Z',
         declined_at: null,
         removed_at: null,
         items: 1
      }
   },
   // On the board since July, sent before the papers rule.
   {
      ...blank,
      user_id: 'u-dan',
      username: 'dan.lim',
      name: 'Dan Lim',
      limit: 15,
      papers: [
         paper('papers_history', 'One month of GCash or bank history', 'missing'),
         paper('papers_payslips', 'Payslips for the whole month', 'missing')
      ],
      request: {
         id: 'L-dan',
         amount: 15,
         repay: 16.5,
         reason: 'Bills and an emergency at home',
         due_date: '2026-08-24',
         created_at: '2026-07-24T11:40:00Z',
         hold: null,
         hold_since: null
      }
   },
   // Waiting for a call since October, never approved.
   {
      ...blank,
      user_id: 'u-eli',
      username: 'eli.santos',
      name: 'Eli Santos',
      access: 'none',
      limit: 5,
      request: {
         id: 'L-eli',
         amount: 5,
         repay: 5.5,
         reason: 'Home repair',
         due_date: null,
         created_at: '2026-10-29T09:15:00Z',
         hold: 'awaiting_call',
         hold_since: '2026-10-29T09:15:00Z'
      }
   },
   // Funded this week.
   {
      ...blank,
      user_id: 'u-fe',
      username: 'fe.tan',
      name: 'Fe Tan',
      funded: { id: 'L-fe', amount: 20, created_at: '2026-12-15T05:50:00Z', funded_at: '2026-12-15T06:10:00Z' }
   },
   // Started a new one while a loan is still out.
   {
      ...blank,
      user_id: 'u-gil',
      username: 'gil.ramos',
      name: 'Gil Ramos',
      limit: 15,
      papers: [paper('papers_history', 'One month of GCash or bank history', 'missing')],
      draft: {
         amount: 20,
         repay: 22,
         reason: null,
         due_date: '2026-12-31',
         stopped_at: 'terms',
         started_at: '2026-12-14T08:52:00Z',
         updated_at: '2026-12-14T08:52:00Z'
      },
      out: { id: 'L-gil0', amount: 15, repay: 16.5, due_date: '2026-12-27' }
   },
   // Removed by the guard.
   {
      ...blank,
      user_id: 'u-hana',
      username: 'hana.go',
      name: 'Hana Go',
      removed: { at: '2026-12-16T09:00:00Z', amount: '30', why: 'Nothing sent in 24 hours', via: 'internal' }
   },
   // Rejected, with a form they started.
   {
      ...blank,
      user_id: 'u-jun',
      username: 'jun.ocampo',
      name: 'Jun Ocampo',
      access: 'rejected',
      draft: {
         amount: 10,
         repay: 11,
         reason: 'Groceries',
         due_date: null,
         stopped_at: 'terms',
         started_at: '2026-12-15T08:52:00Z',
         updated_at: '2026-12-15T08:52:00Z'
      }
   },
   // Sent before the papers rule; a link asked for one thing, they answered it, and two papers were never asked for.
   {
      ...blank,
      user_id: 'u-gia',
      username: 'gia.torres',
      name: 'Gia Torres',
      limit: 60,
      papers: [
         H,
         paper('papers_payslips', 'Payslips for the whole month', 'missing'),
         paper('papers_bill', 'The prescription or hospital bill', 'missing', { kind: 'medical' })
      ],
      request: {
         id: 'L-gia',
         amount: 60,
         repay: 66,
         reason: 'Medicine for my mother',
         due_date: '2027-01-15',
         created_at: '2026-12-15T08:07:00Z',
         hold: 'awaiting_proof',
         hold_since: '2026-12-15T13:26:00Z'
      },
      link: {
         id: 'pr-gia',
         status: 'submitted',
         review: null,
         created_at: '2026-12-15T13:26:00Z',
         sent_at: '2026-12-15T13:26:00Z',
         opened_at: '2026-12-15T17:59:00Z',
         submitted_at: '2026-12-15T18:02:00Z',
         reviewed_at: null,
         reviewed_by: null,
         reminded_at: null,
         declined_at: null,
         removed_at: null,
         items: 1
      }
   }
];
