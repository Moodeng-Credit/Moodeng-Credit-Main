// SIGN-UP PAYROLL PATH, part 2, review round A (#2411): the phone's side of each fix, for made-up people only.
//   A3 a changed "Who pays you?" asks the history again (both ways) · A4 the confirm box names both, the "Company pairs"
//   list with Remove · A5 no file names the old migration version · A6/A8 a refused company or client name says why on
//   the card and stays · A8 the cards refuse only a legal form, the own-word list is the team's (same lists, same cases) · A10 the remittance mark's words
//   · A11 the client-abroad paper card's own three lines.
import { act, createElement as h, type ReactElement } from 'react';

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CompanyPairsList, PayrollBox } from '@/app/admin/payrollPathBits';
import { type CompanyPairItem, companyPairLine, PAIR_TOO_GENERAL, sameCompanyAsk } from '@/app/admin/payrollPathModel';
import { PAYROLL, PROOF_COPY } from '@/app/screen/intake/copy';
import IntakeCard from '@/app/screen/intake/IntakeCard';
import { AbroadCard, JobKindCard } from '@/app/screen/intake/PayrollBits';
import {
   abroadHistoryLine,
   type AbroadRoute,
   abroadRouteKey,
   afterPayerAnswer,
   firstOpenCard,
   type IntakeAnswers,
   type IntakeReads,
   payCheckState,
   PAYSLIP_EMPLOYER_OFF,
   payrollRouteKey,
   validAbroad,
   visibleCards
} from '@/lib/intake/cards';
import { companyKey, GENERIC_WORDS, hasNameLeft, hasOwnWord, LEGAL_FORM_WORDS, LEGAL_WORDS, nameLeft, type PayRoute, sameCompany } from '@/lib/intake/payroll';

import * as srvPayroll from '../../supabase/functions/_shared/intakePayroll';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const rpc = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc: rpc.fn }), isSupabaseBrowserConfigured: () => false }));

const ROOT = join(__dirname, '..', '..');
const T = 'b'.repeat(32);
const ON: IntakeReads = { rules: { payroll: true } };
const file = (name: string) => ({ files: [{ path: `${T}/${name}`, name, mime: 'image/jpeg', size: 1 }] });
const ROUTE: PayRoute = {
   who: 'employer',
   from: 'Northwind Contact Co.',
   where: 'gcash',
   account: null,
   when: 'twice',
   days: [15, 31],
   amount: 9_000
};
const ABROAD: AbroadRoute = {
   via: 'wise',
   client: 'Brightline Studio LLC',
   where: 'gcash',
   account: null,
   when: 'twice',
   days: [15, 31],
   amount: 27_000
};
const history = (extra: Record<string, unknown> = {}) => ({
   path: `${T}/intake-gcash-1.jpg`,
   status: 'read',
   readable: true,
   doc_type: 'gcash_history',
   monthly_php: 27_000,
   period_days: 32,
   currency: 'PHP',
   warnings: [],
   ...extra
});
const JOB: IntakeAnswers = { work: 'job', jobkind: { v: 'va', company: 'Northwind Contact Co.' }, jobstart: 'gt12' } as IntakeAnswers;

describe('A3: a changed "Who pays you?" asks the history again, both ways', () => {
   it('company here → client abroad: the history and "Your pay" go; the history card is open again (not "could not be read")', () => {
      const prev: IntakeAnswers = {
         ...JOB,
         payer: 'here',
         payroute: ROUTE,
         gcash: file('intake-gcash-1.jpg'),
         paymatch: { v: 'ok', path: `${T}/intake-gcash-1.jpg` }
      };
      const reads: IntakeReads = {
         ...ON,
         gcash: history({
            payroll_check: { status: 'matched', rows: [], from_self: false, route: payrollRouteKey(ROUTE), sender_ok: true }
         }) as never
      };
      const { next, dropHistory } = afterPayerAnswer(prev, { ...prev, payer: 'abroad' }, reads);
      expect(dropHistory).toBe(true);
      expect(next.gcash).toBeUndefined();
      expect(next.paymatch).toBeUndefined();
      expect(next.payroute).toBeUndefined();
      // The reviewer's probe: before the fix the team line said "not looked at (the history could not be read)".
      const after = { ...next, abroad: ABROAD };
      const left = { ...reads };
      delete left.gcash;
      expect(abroadHistoryLine(after, left)).toBe('Pay in history: no history sent');
      expect(visibleCards(after, left).some((c) => c.id === 'gcash')).toBe(true);
   });
   it('client abroad → company here: the history goes; held for no history (asked), never "not read" for good', () => {
      const prev: IntakeAnswers = { ...JOB, payer: 'abroad', abroad: ABROAD, gcash: file('intake-gcash-1.jpg') };
      const reads: IntakeReads = {
         ...ON,
         gcash: history({ abroad_check: { route: abroadRouteKey(ABROAD), near: true, rows: [] } }) as never
      };
      const { next, dropHistory } = afterPayerAnswer(prev, { ...prev, payer: 'here' }, reads);
      expect(dropHistory).toBe(true);
      expect(next.abroad).toBeUndefined();
      expect(next.gcash).toBeUndefined();
      const after = { ...next, payroute: ROUTE };
      const left = { ...reads };
      delete left.gcash;
      expect(payCheckState(after, left)?.why).not.toBe('not_read');
      expect(visibleCards(after, left).some((c) => c.id === 'gcash')).toBe(true);
      // On a reload the server still holds the old read (as after a changed pay answer): with no history answer it is
      // never used: the card is open and nothing is checked from it.
      expect(visibleCards(after, reads).some((c) => c.id === 'gcash') && after.gcash === undefined).toBe(true);
      expect(payCheckState(after, reads)?.why).not.toBe('not_read');
      // Before the fix the history answer stayed: "not_read" for good, and the card was never asked again.
      const before = { ...after, gcash: prev.gcash };
      expect(payCheckState(before, reads)?.why).toBe('not_read');
   });
   it('the same answer again, a first answer that keeps "here", or an unstamped row: nothing more goes', () => {
      const prev: IntakeAnswers = { ...JOB, payer: 'here', payroute: ROUTE, gcash: file('intake-gcash-1.jpg') };
      expect(afterPayerAnswer(prev, { ...prev }, ON)).toEqual({ next: prev, dropHistory: false });
      const old: IntakeAnswers = { ...JOB, payroute: ROUTE, gcash: file('intake-gcash-1.jpg') };
      expect(afterPayerAnswer(old, { ...old, payer: 'here' }, ON).dropHistory).toBe(false);
      expect(afterPayerAnswer(prev, { ...prev, payer: 'abroad' }, { rules: { full_list: true } })).toEqual({
         next: { ...prev, payer: 'abroad' },
         dropHistory: false
      });
   });
});

describe('A4: "Same company": the box names both; the pairs list with Remove', () => {
   const held = {
      flags: ['Pay check: the company they typed is not the employer on the payslip'],
      payroll: { company: 'Northwind Contact Co.', employer: 'HELIX OUTSOURCING SOLUTIONS INC' }
   };
   it('the confirm box: "Same company? {typed} = {on payslip}" from the saved result (the names the RPC pairs)', () => {
      const ask = sameCompanyAsk(held);
      expect('confirm' in ask && ask.confirm.split('\n')[0]).toBe('Same company? Northwind Contact Co. = HELIX OUTSOURCING SOLUTIONS INC');
      expect('confirm' in ask && ask.confirm).toContain(
         'sign-ups started after this tap. This person and anyone already signed up are not changed'
      );
   });
   it('A9: names with no word of their own are not offered: "These names are too general to pair"', () => {
      expect(sameCompanyAsk({ ...held, payroll: { company: 'N. Contact Co.', employer: 'NORTHWIND CONTACT CO INC' } })).toEqual({
         refused: `${PAIR_TOO_GENERAL}: N. Contact Co. / NORTHWIND CONTACT CO INC`
      });
      expect(sameCompanyAsk({ ...held, payroll: { company: 'Northwind Contact Co.', employer: null } })).toEqual({
         refused: 'No names to pair on this row'
      });
   });
   it('a pair line names both, who and the day (Bangkok)', () => {
      expect(
         companyPairLine({
            id: 1,
            said: 'Northwind Contact Co.',
            seen: 'HELIX OUTSOURCING SOLUTIONS INC',
            made_by_name: 'Person 440',
            made_at: '2026-12-20T05:00:00Z',
            source_id: null
         })
      ).toBe('Northwind Contact Co. = HELIX OUTSOURCING SOLUTIONS INC · by Person 440, Dec 20');
   });

   let container: HTMLDivElement;
   let root: Root;
   const mount = async (el: ReactElement) => act(async () => root.render(el));
   beforeEach(() => {
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      container.remove();
      rpc.fn.mockReset();
      vi.restoreAllMocks();
   });
   it('mounted: the list, Remove asks, calls the admin-only RPC and takes the pair off the list', async () => {
      rpc.fn.mockImplementation(async (name: string) =>
         name === 'intake_company_pairs_list'
            ? {
                 data: [
                    {
                       id: 7,
                       said: 'Northwind Contact Co.',
                       seen: 'HELIX OUTSOURCING SOLUTIONS INC',
                       made_by_name: 'Person 440',
                       made_at: '2026-12-20T05:00:00Z',
                       source_id: null
                    }
                 ],
                 error: null
              }
            : { data: { status: 'removed' }, error: null }
      );
      const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
      await mount(h(CompanyPairsList, {}));
      await act(async () => new Promise((r) => setTimeout(r, 20)));
      expect(container.querySelector('[data-testid="company-pairs"]')?.textContent).toContain('Company pairs');
      expect(container.textContent).toContain('Northwind Contact Co. = HELIX OUTSOURCING SOLUTIONS INC · by Person 440');
      await act(async () => (container.querySelector('[data-testid="company-pair-remove"]') as HTMLButtonElement).click());
      expect(ask.mock.calls[0][0]).toContain('Remove this pair? Northwind Contact Co. = HELIX OUTSOURCING SOLUTIONS INC');
      expect(rpc.fn).toHaveBeenCalledWith('intake_company_pair_remove', { p_pair: 7 });
      expect(container.querySelector('[data-testid="company-pairs"]')).toBeNull();
   });
   it('B6: Remove takes every pair of the same two names off the list (the ids the server removed)', async () => {
      const pair = (id: number, said: string, seen: string) => ({ id, said, seen, made_by_name: 'Person 440', made_at: '2026-12-20T05:00:00Z', source_id: null });
      rpc.fn.mockImplementation(async (name: string) =>
         name === 'intake_company_pairs_list'
            ? { data: [pair(7, 'Northwind Contact Co.', 'HELIX OUTSOURCING SOLUTIONS INC'), pair(8, 'HELIX OUTSOURCING SOLUTIONS', 'NORTHWIND CONTACT CO INC'), pair(9, 'Brightline LLC', 'BRIGHTLINE STUDIO')], error: null }
            : { data: { status: 'removed', ids: [7, 8] }, error: null }
      );
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      await mount(h(CompanyPairsList, {}));
      await act(async () => new Promise((r) => setTimeout(r, 20)));
      await act(async () => (container.querySelector('[data-testid="company-pair-remove"]') as HTMLButtonElement).click());
      expect(container.querySelectorAll('[data-testid="company-pair-remove"]').length).toBe(1);
      expect(container.textContent).toContain('Brightline LLC');
      expect(container.textContent).not.toContain('HELIX');
   });
   it('B6: names too general to pair: no "Same company" button; "already" names the pair as stored', async () => {
      const flagged = { flags: [PAYSLIP_EMPLOYER_OFF], payroll: { company: 'N. Contact Co.', employer: 'NORTHWIND CONTACT CO INC' } } as never;
      await mount(h(PayrollBox, { id: 'row-1', rules: { payroll: true }, result: flagged }));
      expect(container.textContent).toContain(PAYSLIP_EMPLOYER_OFF);
      expect(container.querySelector('[data-testid="same-company"]')).toBeNull();
      rpc.fn.mockResolvedValue({ data: { status: 'already', said: 'Northwind Contact Co.', seen: 'HELIX OUTSOURCING SOLUTIONS INC' }, error: null });
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      const held2 = { flags: [PAYSLIP_EMPLOYER_OFF], payroll: { company: 'NORTHWIND CONTACT CO INC', employer: 'Helix Outsourcing Solutions' } } as never;
      await mount(h(PayrollBox, { id: 'row-2', rules: { payroll: true }, result: held2 }));
      await act(async () => (container.querySelector('[data-testid="same-company"]') as HTMLButtonElement).click());
      expect(rpc.fn).toHaveBeenCalledWith('intake_same_company', { p_id: 'row-2' });
      expect(container.textContent).toContain('✅ Already saved: Northwind Contact Co. = HELIX OUTSOURCING SOLUTIONS INC');
   });
   it('B6: the pairs key is one rule with the database (app_private.intake_company_key holds LEGAL_WORDS)', () => {
      const sql = readFileSync(join(ROOT, 'supabase/migrations/20261220190000_signup_payroll_abroad.sql'), 'utf8');
      const body = sql.slice(sql.indexOf('create or replace function app_private.intake_company_key'));
      expect([...body.slice(body.indexOf('array[') + 6, body.indexOf(']::text[]')).matchAll(/'([^']+)'/g)].map((m) => m[1])).toEqual([...LEGAL_WORDS]);
      expect([companyKey('NORTHWIND CONTACT CO INC'), companyKey('J & T Express Inc')]).toEqual(['northwind contact', 'j&t express']);
   });
   it('mounted: nothing when the RPC is not there yet (before the migration) or no pairs', async () => {
      rpc.fn.mockResolvedValue({ data: null, error: { message: 'function does not exist' } });
      await mount(h(CompanyPairsList, {}));
      await act(async () => new Promise((r) => setTimeout(r, 20)));
      expect(container.innerHTML).toBe('');
      await mount(h(CompanyPairsList, { pairs: [] as CompanyPairItem[] }));
      expect(container.innerHTML).toBe('');
   });
});

describe('A5: no file names the old migration version', () => {
   const walk = (dir: string, out: string[] = []): string[] => {
      for (const n of readdirSync(dir)) {
         if (n === 'node_modules' || n === '.git' || n.startsWith('.')) continue;
         const p = join(dir, n);
         if (statSync(p).isDirectory()) walk(p, out);
         else if (/\.(ts|tsx|sql|sh|md|json)$/.test(n)) out.push(p);
      }
      return out;
   };
   it('the version before the rename is nowhere in src, supabase or e2e (the file is 20261220190000)', () => {
      const old = ['20261220', '140000'].join('');
      // Only this file's old number: staging's call queue (20261220200000) used the same number before its own rename and says so.
      const hits = ['src', 'supabase', 'e2e']
         .flatMap((d) => walk(join(ROOT, d)))
         .filter((p) => !p.endsWith('_call_queue.sql') && readFileSync(p, 'utf8').includes(old));
      expect(hits).toEqual([]);
   });
});

describe('A8 (corrected): the cards refuse only a legal form; the own-word list is for the team only', () => {
   const cases = JSON.parse(readFileSync(join(ROOT, 'supabase/tests/fixtures/own_word_cases.json'), 'utf8')) as {
      refuse: string[];
      accept: string[];
      no_own_word: string[];
      tokens: Record<string, string[]>;
   };
   const sql = readFileSync(join(ROOT, 'supabase/migrations/20261220190000_signup_payroll_abroad.sql'), 'utf8');
   const sqlList = (fn: string) => {
      const body = sql.slice(sql.indexOf(`create or replace function app_private.${fn}`));
      return [...body.slice(body.indexOf('array[') + 6, body.indexOf(']::text[]')).matchAll(/'([^']+)'/g)].map((m) => m[1]);
   };
   it('the shared cases: the phone and the server copy say the same', () => {
      for (const n of cases.refuse) expect([hasNameLeft(n), srvPayroll.hasNameLeft(n)], n).toEqual([false, false]);
      for (const n of cases.accept) expect([hasNameLeft(n), srvPayroll.hasNameLeft(n)], n).toEqual([true, true]);
      for (const n of cases.no_own_word) expect([hasNameLeft(n), hasOwnWord(n), srvPayroll.hasOwnWord(n)], n).toEqual([true, false, false]);
      // Review B1: the words each side takes from a name (the SQL test checks app_private.intake_company_tokens).
      for (const [n, words] of Object.entries(cases.tokens)) expect([nameLeft(n), srvPayroll.nameLeft(n)], n).toEqual([words, words]);
      for (const n of ['J&T', 'P&G', 'S&R', 'H&M', 'A&W', 'D&D', 'E&E Corp', '株式会社', 'Zé', 'HP', '3M', 'LG', 'SM', 'BDO', 'PLDT', 'EY', 'AT&T'])
         expect(cases.accept, n).toContain(n);
      for (const n of ['Inc', 'Corp', 'Philippines Inc', 'A']) expect(cases.refuse, n).toContain(n);
      // The owner's examples are all accepted.
      for (const n of ['Cebu Pacific', 'Global Services', 'Customer Care Asia', 'A/B Trading', 'First Gen', 'Pacific'])
         expect(cases.accept, n).toContain(n);
   });
   it('the database twins hold exactly the same lists (cards: LEGAL_FORM_WORDS; team: GENERIC_WORDS)', () => {
      expect(sqlList('intake_name_left_ok')).toEqual([...LEGAL_FORM_WORDS]);
      expect(sqlList('intake_own_word_ok')).toEqual([...GENERIC_WORDS]);
      // The cards use the narrow check, the "Same company" pair the wide one.
      expect(sql).toContain("if not app_private.intake_name_left_ok(v->>'client')");
      expect(sql).toContain("and app_private.intake_name_left_ok(v->>'company');");
      expect(sql).toContain('if not app_private.intake_own_word_ok(v_said) or not app_private.intake_own_word_ok(v_seen)');
   });
   it('the client and the job card refuse "Inc" and "Philippines Inc", take "Global Services" and "Cebu Pacific"', () => {
      expect(validAbroad({ ...ABROAD, client: 'Inc' })).toBe(false);
      expect(validAbroad({ ...ABROAD, client: 'Philippines Inc' })).toBe(false);
      expect(validAbroad({ ...ABROAD, client: 'Global Services' })).toBe(true);
      expect(validAbroad(ABROAD)).toBe(true);
      const job = (company: string) => firstOpenCard({ work: 'job', jobkind: { v: 'bpo', company } } as IntakeAnswers, ON)?.id;
      expect(job('Inc')).toBe('jobkind');
      expect(job('Co. Ltd')).toBe('jobkind');
      for (const c of [
         'Cebu Pacific',
         'Global Services',
         'Customer Care Asia',
         'A/B Trading',
         'First Gen',
         'Pacific',
         'Northwind Contact Co.'
      ])
         expect(job(c), c).not.toBe('jobkind');
   });
   it('sameCompany: a name with no word of its own matches only the same whole name (legal forms aside), pinned', () => {
      // Typed "Global Services", payslip "Global Services Inc": the same company (same words, same order, "Inc" dropped).
      expect(sameCompany('Global Services', 'Global Services Inc')).toBe(true);
      expect(sameCompany('Global Services', 'GLOBAL SERVICES, INC.')).toBe(true);
      expect(sameCompany('Customer Care Asia', 'Customer Care Asia Corp')).toBe(true);
      // Review P5: one side adding a word that is not descriptive ("Air") is another company; a person looks.
      expect(sameCompany('Cebu Pacific', 'CEBU PACIFIC AIR INC')).toBe(false);
      // Never by the generic words alone: another company, so a person looks.
      expect(sameCompany('Global Services', 'Global Solutions Inc')).toBe(false);
      expect(sameCompany('Global Services', 'Services Global Inc')).toBe(false);
      expect(sameCompany('Customer Care Asia', 'Customer Care Inc')).toBe(false);
      expect(sameCompany('Pacific', 'Pacific Hub Corp')).toBe(false);
      expect(sameCompany('First Gen', 'First Pacific')).toBe(false);
   });
});

describe('A6/A8 mounted: a refused name says why on the card, and the card stays', () => {
   let container: HTMLDivElement;
   let root: Root;
   beforeEach(() => {
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      container.remove();
   });
   const input = (testId: string) =>
      container.querySelector(`[data-testid="${testId}"] input, input[data-testid="${testId}"]`) as HTMLInputElement;
   const type = async (testId: string, text: string) => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      await act(async () => {
         set.call(input(testId), text);
         input(testId).dispatchEvent(new Event('input', { bubbles: true }));
      });
   };
   const press = async (label: string) => {
      const b = [...container.querySelectorAll('button')].find((x) => x.textContent?.trim() === label);
      expect(b, label).toBeTruthy();
      await act(async () => b!.click());
   };
   /** Next, then "Yes, that's right" when the card asks the month back (twice a month). */
   const next = async () => {
      await press('Next');
      if ([...container.querySelectorAll('button')].some((x) => x.textContent?.trim() === 'Yes, that’s right'))
         await press('Yes, that’s right');
   };
   const abroadCard = async (client: string, onCommit = vi.fn()) => {
      await act(async () =>
         root.render(h(AbroadCard, { value: { ...ABROAD, client }, company: 'Northwind Contact Co.', lang: 'en', onCommit } as never))
      );
      return onCommit;
   };
   it('client "Inc": "Type your client’s name." and nothing saved', async () => {
      const onCommit = await abroadCard('Inc');
      await next();
      expect(container.textContent).toContain('Type your client’s name.');
      expect(onCommit).not.toHaveBeenCalled();
   });
   it('client typed as a link: "Type your client’s name, not a link." and nothing saved', async () => {
      const onCommit = await abroadCard('brightline.io/pay');
      await next();
      expect(container.textContent).toContain('Type your client’s name, not a link.');
      expect(onCommit).not.toHaveBeenCalled();
   });
   it('client "Global Services": saved (no word of its own is the team’s question, never the card’s)', async () => {
      const onCommit = await abroadCard('Global Services');
      await next();
      expect(onCommit).toHaveBeenCalledWith({ ...ABROAD, client: 'Global Services' });
   });
   it('client "Brightline Studio LLC": saved', async () => {
      const onCommit = await abroadCard('Brightline Studio LLC');
      await next();
      expect(onCommit).toHaveBeenCalledWith(ABROAD);
   });
   it('job card, "Co. Ltd": "Type the company’s name." and nothing saved; "Cebu Pacific" goes on', async () => {
      const onCommit = vi.fn();
      await act(async () => root.render(h(JobKindCard, { value: { v: 'bpo', company: 'Co. Ltd' }, lang: 'en', onCommit } as never)));
      await press('Next');
      expect(container.textContent).toContain('Type the company’s name.');
      expect(onCommit).not.toHaveBeenCalled();
      await type('intake-company', 'Cebu Pacific');
      await press('Next');
      expect(onCommit).toHaveBeenCalledWith({ v: 'bpo', company: 'Cebu Pacific' });
   });
});

describe('A10: the remittance mark is not evidence of abroad', () => {
   it('a remittance or cash-in center line reads "from a remittance or cash-in service"; Wise stays "names the service"', () => {
      const row = { date: '2026-12-15', amount: 27_000, sender: 'PALAWAN EXPRESS', currency: 'PHP', marks: ['service' as const] };
      const remit = { ...ABROAD, via: 'remit' as const };
      const a = (r: AbroadRoute) => ({ ...JOB, payer: 'abroad', abroad: r, gcash: file('intake-gcash-1.jpg') }) as IntakeAnswers;
      const reads = (r: AbroadRoute) =>
         ({ ...ON, gcash: history({ abroad_check: { route: abroadRouteKey(r), near: true, rows: [row] } }) }) as IntakeReads;
      expect(abroadHistoryLine(a(remit), reads(remit))).toBe(
         'Pay in history: Dec 15 ₱27,000 from PALAWAN EXPRESS (from a remittance or cash-in service)'
      );
      expect(abroadHistoryLine(a(ABROAD), reads(ABROAD))).toContain('(names the service)');
   });
});

describe('A11: the client-abroad paper card has its own three lines', () => {
   let container: HTMLDivElement;
   let root: Root;
   beforeEach(() => {
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      container.remove();
   });
   it('"A photo or a screenshot" · "Shows the client’s name" · "Shows what they pay you"; never "From this month or last month"', async () => {
      expect(PAYROLL.abroadProofNeeds.map((x) => x.en)).toEqual([
         'A photo or a screenshot',
         'Shows the client’s name',
         'Shows what they pay you'
      ]);
      const card = (answers: IntakeAnswers) =>
         h(IntakeCard, {
            answers,
            reads: ON,
            card: 'proof',
            lang: 'en',
            onAddMore: vi.fn(),
            onCommit: vi.fn(),
            onSkipUpload: vi.fn(),
            onUpload: vi.fn(),
            uploadState: 'idle'
         } as unknown as Parameters<typeof IntakeCard>[0]);
      // Paid twice a month (as staging's payslip pictures are shown for): still no payslip pictures on a contract card.
      await act(async () => root.render(card({ ...JOB, payer: 'abroad', abroad: ABROAD, payday: 'd1530' } as IntakeAnswers)));
      for (const l of PAYROLL.abroadProofNeeds) expect(container.textContent).toContain(l.en);
      expect(container.textContent).not.toContain('From this month or last month');
      expect(container.querySelector('[data-testid="guide-strip"]')).toBeNull();
      // A company here keeps the payslip's lines.
      await act(async () => root.render(card({ ...JOB, payer: 'here', payroute: ROUTE, payday: 'd1530' } as IntakeAnswers)));
      for (const l of PROOF_COPY.job.needs) expect(container.textContent).toContain(l.en);
      // …and staging's payslip pictures (papers guide), both halves of the month.
      expect(container.querySelector('[data-testid="guide-strip"]')).not.toBeNull();
   });
});
