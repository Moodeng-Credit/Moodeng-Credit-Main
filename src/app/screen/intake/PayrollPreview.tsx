// DEV-only screenshot harness for the sign-up payroll path (switch signup_payroll_path): the real cards with made-up
// answers, one scene per ?s=…, as IntakeFlow draws them (picture, title, the one "we look at" line, the card). ?s=team
// is the team's money-left block. Scenes starting "before-" are what the same person sees today (no payroll rule).
// Never registered in production (src/App.tsx, import.meta.env.DEV). Made-up names and amounts only.
import type { ReactNode } from 'react';

import { CompanyPairsList, PayrollBox, PayrollCountsBlock } from '@/app/admin/payrollPathBits';
import { sameCompanyAsk } from '@/app/admin/payrollPathModel';
import { buildHouseholdBudget } from '@/app/admin/scorecard/householdBudget';
import { MoneyLeftBlock } from '@/app/admin/scorecard/MoneyLeftBlock';
import { cardSub, cardTitle, UI } from '@/app/screen/intake/copy';
import { boldText } from '@/app/screen/intake/EvidenceBits';
import IntakeCard from '@/app/screen/intake/IntakeCard';
import { Progress } from '@/app/screen/intake/IntakeFlow';
import IntakeScene from '@/app/screen/intake/IntakeScene';
import {
   abroadHistoryLine,
   abroadJobLine,
   type AbroadRoute,
   abroadRouteKey,
   type CardId,
   type IntakeAnswers,
   type IntakeRead,
   type IntakeReads,
   payrollRouteKey
} from '@/lib/intake/cards';
import type { PayRoute } from '@/lib/intake/payroll';
import { INTAKE_PICTURES } from '@/lib/intake/pictures';
import { GhostButton } from '@/views/dashboard/components/connectKit';

const T = 'preview-token';
const ON: IntakeReads = { rules: { payroll: true } };
const TODAY: IntakeReads = { rules: { full_list: true } };
const ROUTE: PayRoute = { where: 'bank', account: 'BPI', when: 'twice', days: [15, 31], amount: 9_000, who: 'employer', from: 'Northwind Contact Co.' };
const JOB: IntakeAnswers = { work: 'job', jobkind: { v: 'bpo', company: 'Northwind Contact Co.' }, jobstart: 'gt12', payroute: ROUTE };
// The payslip as the server reads it (Dec 1–15, paid Dec 15, take-home ₱9,000), its paper checks passed.
const SLIP: IntakeRead = {
   path: `${T}/intake-proof-1.jpg`,
   status: 'read',
   readable: true,
   doc_type: 'payslip',
   monthly_php: 22_000,
   period_days: 15,
   currency: 'PHP',
   warnings: [],
   employer: 'NORTHWIND CONTACT CO INC',
   slip: { net: 9_000, gross: 11_000, deductions: 2_000, start: '2026-12-01', end: '2026-12-15', pay_date: '2026-12-15' },
   slip_check: { ok: true, why: [] }
} as never;
const files = (name: string) => ({ files: [{ path: `${T}/${name}`, name: 'photo.jpg', mime: 'image/jpeg', size: 1 }] });
const history = (extra: Partial<IntakeRead>): IntakeRead => ({
   path: `${T}/intake-gcash-1.jpg`,
   status: 'read',
   readable: true,
   doc_type: 'bank_statement',
   monthly_php: 18_000,
   period_days: 32,
   currency: 'PHP',
   warnings: [],
   ...extra
});
const check = (status: 'matched' | 'not_found') =>
   history({
      payroll_check: {
         status,
         rows: status === 'matched' ? [{ date: '2026-12-15', amount: 9_000, sender: 'NORTHWIND CONTACT CO' }] : [],
         from_self: false,
         route: payrollRouteKey(ROUTE),
         payday: '2026-12-15',
         day_ok: status === 'matched',
         amount_ok: status === 'matched',
         sender_ok: status === 'matched'
      }
   });
const unnamedCheck = (unnamed: Record<string, unknown>) =>
   history({
      payroll_check: {
         status: 'matched',
         rows: [{ date: String(unnamed.date ?? '2026-12-15'), amount: 9_000, sender: null }],
         from_self: false,
         route: payrollRouteKey(ROUTE),
         payday: '2026-12-15',
         day_ok: true,
         amount_ok: true,
         sender_ok: null,
         unnamed: {
            date: '2026-12-15',
            amount: 9_000,
            net: 9_000,
            pay_date: '2026-12-15',
            period: { start: '2026-12-01', end: '2026-12-15' },
            cover: { from: '2026-12-16', to: '2026-12-19' },
            ...unnamed
         }
      } as never
   });
// Part 2: a virtual assistant paid by a client abroad (made up).
const ABROAD: AbroadRoute = {
   via: 'wise',
   client: 'Brightline Studio LLC',
   where: 'gcash',
   account: null,
   when: 'twice',
   days: [15, 31],
   amount: 13_500
};
const VA: IntakeAnswers = {
   work: 'job',
   jobkind: { v: 'va', company: 'Brightline Studio LLC' },
   jobstart: 'gt12',
   payer: 'abroad',
   abroad: ABROAD
};
const SELL: IntakeAnswers = { work: 'sell', sales: 30_000, jobstart: 'gt12', band: 'b14', lands: 'gcash' };
const FAMILY: IntakeAnswers = { work: 'family', famwho: 'children', famname: 'Rosa', famoften: 'month', famwhen: 'end', band: 'b10', lands: 'gcash' };

type Scene = { card: CardId; answers: IntakeAnswers; reads: IntakeReads; guess?: { v: 'bpo' | 'va' | 'other'; company: string | null } };
const SCENES: Record<string, Scene> = {
   'job-confirm': { card: 'jobkind', answers: { work: 'job' }, reads: ON, guess: { v: 'bpo', company: 'Northwind Contact Co.' } },
   jobkind: { card: 'jobkind', answers: { work: 'job' }, reads: ON, guess: { v: 'bpo', company: null } },
   payroute: { card: 'payroute', answers: { work: 'job', jobkind: JOB.jobkind, jobstart: 'gt12' }, reads: ON },
   proof: { card: 'proof', answers: JOB, reads: ON },
   gcash: { card: 'gcash', answers: { ...JOB, proof: files('intake-proof-1.jpg') }, reads: ON },
   'paymatch-ok': { card: 'paymatch', answers: { ...JOB, gcash: files('intake-gcash-1.jpg') }, reads: { ...ON, gcash: check('matched') } },
   // Unnamed pay (a line on the payday, no sender printed), as the server's payslip + AI check gives it (made up).
   // The history shows Dec 21–31 (a line on Dec 30), the payslip is for Dec 1–15: another pay period.
   'paymatch-ask': {
      card: 'paymatch',
      answers: { ...JOB, proof: files('intake-proof-1.jpg'), gcash: files('intake-gcash-1.jpg') },
      reads: { ...ON, proof: SLIP, gcash: unnamedCheck({ state: 'other_period', date: '2026-12-30', cover: { from: '2026-12-21', to: '2026-12-31' } }) }
   },
   'paymatch-neutral': {
      card: 'paymatch',
      answers: { ...JOB, gcash: files('intake-gcash-1.jpg') },
      reads: { ...ON, gcash: unnamedCheck({ state: 'payslip_ok', cover: { from: '2026-11-20', to: '2026-12-19' }, ai: { verdict: 'wait', why: null } }) }
   },
   'paymatch-not': { card: 'paymatch', answers: { ...JOB, gcash: files('intake-gcash-1.jpg') }, reads: { ...ON, gcash: check('not_found') } },
   bill: { card: 'bill', answers: JOB, reads: ON },
   payer: { card: 'payer', answers: { work: 'job', jobkind: VA.jobkind, jobstart: 'gt12' }, reads: ON },
   abroad: { card: 'abroad', answers: { work: 'job', jobkind: VA.jobkind, jobstart: 'gt12', payer: 'abroad' }, reads: ON },
   'abroad-filled': { card: 'abroad', answers: VA, reads: ON },
   // Review A6/A8: a client name with no word of its own, and one typed as a link (tap Next to see the line).
   'abroad-general': { card: 'abroad', answers: { ...VA, abroad: { ...ABROAD, client: 'Global Services' } }, reads: ON },
   'abroad-link': { card: 'abroad', answers: { ...VA, abroad: { ...ABROAD, client: 'brightline.io/pay' } }, reads: ON },
   'abroad-proof': { card: 'proof', answers: VA, reads: ON },
   'abroad-gcash': { card: 'gcash', answers: { ...VA, proof: files('intake-proof-1.jpg') }, reads: ON },
   famsend: { card: 'famsend', answers: JOB, reads: ON },
   'sell-lands': { card: 'lands', answers: { ...SELL, lands: undefined }, reads: ON },
   'sell-gcash': { card: 'gcash', answers: SELL, reads: ON },
   'fam-who': { card: 'famwho', answers: { work: 'family' }, reads: ON },
   'fam-name': { card: 'famname', answers: { work: 'family', famwho: 'children' }, reads: ON },
   'fam-lands': { card: 'lands', answers: { ...FAMILY, lands: undefined }, reads: ON },
   'fam-gcash': { card: 'gcash', answers: FAMILY, reads: { ...ON, gcash: undefined } },
   // Today (no payroll rule): what the same person is asked instead.
   'before-payday': { card: 'payday', answers: { work: 'job', jobstart: 'gt12' }, reads: TODAY },
   'before-band': { card: 'band', answers: { work: 'job', jobstart: 'gt12', payday: 'd1530' }, reads: TODAY },
   'before-worktime': { card: 'worktime', answers: { work: 'job', jobstart: 'gt12', payday: 'd1530', band: 'b14' }, reads: TODAY },
   'before-proof': { card: 'proof', answers: { work: 'job', band: 'b14', payday: 'd1530' }, reads: TODAY },
   'before-gcash': { card: 'gcash', answers: { work: 'job', band: 'u10', payday: 'd1530' }, reads: { rules: { full_list: true, history30: true } } },
   'before-famwho': { card: 'famwho', answers: { work: 'family' }, reads: TODAY }
};

// The team's money-left block: a call center worker who sends family ₱3,000 and bets about ₱700 a month (made up).
const teamBlock = (before: boolean) => {
   const signUp = {
      work: 'job',
      rent: { mode: 'pay', amount: 4_000 },
      bills: { none: false, amount: 2_500 },
      debts: { has: 'yes', monthly: 1_500 },
      ...(before ? {} : { jobkind: { v: 'bpo', company: 'Northwind Contact Co.' }, famsend: { has: 'yes', amount: 3_000 } })
   };
   const goes = { paper: 'history', days: 30, lines: 12, outPhp: 15_000, kinds: [{ kind: 'betting', label: 'Betting', php: 700, share: 0.05 }], recipients: [], asks: 0, currency: 'PHP' };
   return buildHouseholdBudget({
      user: { loan_checkin: { from: 'sign_up', answers: signUp, sign_up: signUp }, pay_route: before ? null : ROUTE, pay_route_at: before ? null : '2026-12-20T00:00:00Z', about_kids: 1, about_others: 0 } as never,
      income: null,
      // The same payslip month in both scenes, so BEFORE differs only by the path's new lines.
      payslipMonth: { gross: 20_000, net: 18_000 },
      goes: goes as never
   });
};

export default function PayrollPreview() {
   const q = new URLSearchParams(window.location.search);
   const s = q.get('s') ?? 'job-confirm';
   const lang = q.get('lang') === 'fil' ? 'fil' : 'en';
   const shell = (body: ReactNode) => (
      <div className="min-h-screen bg-dv2-page">
         <div className="mx-auto flex max-w-[440px] flex-col gap-4 px-4 pb-16 pt-4">{body}</div>
      </div>
   );
   if (s === 'abroad-team') {
      // The admin pre-screening page's new parts (team only): the counts block, a client abroad, another employer.
      // The team's two lines as the server saves them (evaluate.ts payrollOf); built here from the same pure helpers, so
      // this DEV page never pulls the evaluator (and its tier table) into the borrower bundle.
      const vaDone: IntakeAnswers = { ...VA, gcash: files('intake-gcash-1.jpg') };
      const vaReads: IntakeReads = {
         ...ON,
         gcash: history({
            doc_type: 'gcash_history',
            abroad_check: {
               route: abroadRouteKey(ABROAD),
               near: true,
               rows: [
                  {
                     date: '2026-12-16',
                     amount: 13_440,
                     sender: 'BRIGHTLINE STUDIO LLC',
                     currency: 'PHP',
                     marks: ['service', 'foreign', 'client']
                  }
               ]
            }
         })
      };
      const abroadResult = {
         outcome: 'held',
         flags: ['Pay check: paid by a client abroad: a person looks'],
         payroll: {
            why: 'abroad',
            abroadLines: [abroadJobLine('va', ABROAD) ?? '', abroadHistoryLine(vaDone, vaReads)] as [string, string]
         }
      };
      const employer = {
         outcome: 'held',
         flags: ['Pay check: the company they typed is not the employer on the payslip'],
         payroll: { why: 'matched', company: 'Northwind Contact Co.', employer: 'HELIX OUTSOURCING SOLUTIONS INC' }
      };
      // Review A10: paid through a remittance center: the mark says where it came from, never "abroad".
      const remit = { ...ABROAD, via: 'remit' as const, client: 'Harbor Lane Media' };
      const remitDone: IntakeAnswers = { ...VA, abroad: remit, gcash: files('intake-gcash-1.jpg') };
      const remitReads: IntakeReads = {
         ...ON,
         gcash: history({
            doc_type: 'gcash_history',
            abroad_check: { route: abroadRouteKey(remit), near: true, rows: [{ date: '2026-12-15', amount: 13_500, sender: 'PALAWAN EXPRESS', currency: 'PHP', marks: ['service'] }] }
         })
      };
      const remitResult = {
         outcome: 'held',
         flags: ['Pay check: paid by a client abroad: a person looks'],
         payroll: { why: 'abroad', abroadLines: [abroadJobLine('va', remit) ?? '', abroadHistoryLine(remitDone, remitReads)] as [string, string] }
      };
      // Review A4: what the "Same company" tap asks (the page's confirm box), drawn here so it can be seen.
      const ask = sameCompanyAsk(employer);
      return shell(
         <div className="flex flex-col gap-3 bg-[#0e0719] p-2 text-white">
            <PayrollCountsBlock
               counts={{
                  signups: 14,
                  found: 6,
                  found_name: 4,
                  found_payslip: 2,
                  waiting: 8,
                  reasons: { not_as_said: 2, cash: 1, no_history: 1, short_history: 1, changed: 0, employer: 1, abroad: 2, other: 0 }
               }}
            />
            <div className="rounded-2xl border-2 border-[#2b1d45] bg-[#150c26] p-4">
               <p className="text-lg font-black">Dana Villanueva</p>
               <PayrollBox id="preview-1" result={abroadResult} rules={{ payroll: true }} />
            </div>
            <div className="rounded-2xl border-2 border-[#2b1d45] bg-[#150c26] p-4">
               <p className="text-lg font-black">Carla Mendoza</p>
               <PayrollBox id="preview-2" result={employer} rules={{ payroll: true }} />
            </div>
            <div className="rounded-2xl border-2 border-dashed border-[#6b5a8c] bg-white p-4 text-[#1b1230]" data-testid="preview-confirm">
               <p className="mb-1 text-xs font-bold uppercase text-[#6b5a8c]">The confirm box after tapping “Same company”</p>
               <p className="whitespace-pre-line text-sm">{'confirm' in ask ? ask.confirm : ask.refused}</p>
            </div>
            <div className="rounded-2xl border-2 border-[#2b1d45] bg-[#150c26] p-4">
               <p className="text-lg font-black">Joy Ramos</p>
               <PayrollBox id="preview-3" result={remitResult} rules={{ payroll: true }} />
            </div>
            <CompanyPairsList
               pairs={[
                  { id: 2, said: 'Northwind Contact Co.', seen: 'HELIX OUTSOURCING SOLUTIONS INC', made_by_name: 'Team member A', made_at: '2026-12-20T05:00:00Z', source_id: null },
                  { id: 1, said: 'Bluepeak Support', seen: 'BLUEPEAK GLOBAL SOLUTIONS CORP', made_by_name: 'Team member B', made_at: '2026-12-18T09:30:00Z', source_id: null }
               ]}
            />
         </div>
      );
   }
   if (s === 'team' || s === 'before-team') {
      const h = teamBlock(s === 'before-team');
      return shell(
         <div className="rounded-[16px] bg-[#170b30] p-4">
            <p className="mb-2 text-[13px] font-bold text-white">Money left each month</p>
            {h ? <MoneyLeftBlock household={h} /> : <p className="text-white">No sum</p>}
         </div>
      );
   }
   const scene = SCENES[s];
   if (!scene) return shell(<p>Scenes: team, before-team, {Object.keys(SCENES).join(', ')}</p>);
   const { card, answers, reads } = scene;
   return shell(
      <div className="flex flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card">
         <IntakeScene
            picture={INTAKE_PICTURES[card]}
            subtitle={cardSub(card, lang, answers, reads)}
            title={boldText(cardTitle(card, answers, lang, reads))}
            trail={<Progress answers={answers} current={card} reads={reads} />}
         />
         <IntakeCard
            answers={answers}
            card={card}
            jobGuess={scene.guess ?? null}
            lang={lang}
            onAddPayShot={() => undefined}
            onChangePayAccount={() => undefined}
            onCommit={() => undefined}
            onSkipUpload={() => undefined}
            onUpload={() => undefined}
            reads={reads}
            uploadError={null}
            uploadState="idle"
         />
         {/* The real page puts Back under every card (IntakeFlow), so the preview shows it too. */}
         <GhostButton onClick={() => undefined}>{UI.back[lang]}</GhostButton>
      </div>
   );
}
