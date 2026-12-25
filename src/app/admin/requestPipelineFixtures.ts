// Made-up people for the pipeline's tests and its look check (no real borrower data: names and amounts are invented).
// Each one is a kind of case, never a real request.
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
         amount: 23.4,
         repay: 25.74,
         reason: 'Extra money for the new year',
         due_date: '2027-01-16',
         stopped_at: 'papers',
         started_at: '2026-12-17T14:22:00Z',
         updated_at: '2026-12-17T16:37:00Z'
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
         created_at: '2026-12-17T10:16:00Z',
         hold: 'awaiting_proof',
         hold_since: '2026-12-17T10:16:00Z'
      },
      link: {
         id: 'pr-bea',
         status: 'submitted',
         review: null,
         created_at: '2026-12-17T10:16:00Z',
         sent_at: '2026-12-17T10:16:00Z',
         opened_at: '2026-12-17T11:29:00Z',
         submitted_at: '2026-12-17T13:52:00Z',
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
         amount: 35.9,
         repay: 39.49,
         reason: 'Shoes for work',
         due_date: '2027-01-15',
         created_at: '2026-12-17T06:41:00Z',
         hold: 'awaiting_proof',
         hold_since: '2026-12-17T12:33:00Z'
      },
      link: {
         id: 'pr-cris',
         status: 'open',
         review: null,
         created_at: '2026-12-17T12:33:00Z',
         sent_at: '2026-12-17T12:33:00Z',
         opened_at: null,
         submitted_at: null,
         reviewed_at: null,
         reviewed_by: null,
         reminded_at: '2026-12-17T16:48:00Z',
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
         amount: 13.2,
         repay: 14.52,
         reason: 'A new phone screen',
         due_date: '2026-08-11',
         created_at: '2026-07-09T01:34:00Z',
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
      limit: 10,
      request: {
         id: 'L-eli',
         amount: 9.4,
         repay: 10.34,
         reason: 'A new uniform for my training',
         due_date: null,
         created_at: '2026-10-06T02:26:00Z',
         hold: 'awaiting_call',
         hold_since: '2026-10-08T07:51:00Z'
      }
   },
   // Funded this week.
   {
      ...blank,
      user_id: 'u-fe',
      username: 'fe.tan',
      name: 'Fe Tan',
      funded: { id: 'L-fe', amount: 19.7, created_at: '2026-12-15T02:27:00Z', funded_at: '2026-12-15T03:18:00Z' }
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
         amount: 18.6,
         repay: 20.46,
         reason: null,
         due_date: '2026-12-31',
         stopped_at: 'terms',
         started_at: '2026-12-14T07:19:00Z',
         updated_at: '2026-12-14T07:19:00Z'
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
         amount: 56.8,
         repay: 62.48,
         reason: 'A check-up for my mother',
         due_date: '2027-01-15',
         created_at: '2026-12-15T04:44:00Z',
         hold: 'awaiting_proof',
         hold_since: '2026-12-15T11:36:00Z'
      },
      link: {
         id: 'pr-gia',
         status: 'submitted',
         review: null,
         created_at: '2026-12-15T11:36:00Z',
         sent_at: '2026-12-15T11:36:00Z',
         opened_at: '2026-12-15T14:21:00Z',
         submitted_at: '2026-12-15T14:39:00Z',
         reviewed_at: null,
         reviewed_by: null,
         reminded_at: null,
         declined_at: null,
         removed_at: null,
         items: 1
      }
   }
];
