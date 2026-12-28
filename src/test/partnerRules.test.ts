import { createElement } from 'react';

import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import AffiliateDashboardPage from '@/app/affiliate/page';
import { parseAgreement } from '@/app/screen/deal/agreementText';
import { claimErrorMessage } from '@/lib/affiliateInvite';
import { fetchPartnerRules, PARTNER_RULES_TEXT, readPartnerRules, signPartnerRules } from '@/lib/partnerRules';

const server = vi.hoisted(() => ({ answer: { data: null as unknown, error: null as unknown }, calls: [] as unknown[][] }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: (...args: unknown[]) => {
         server.calls.push(args);
         return Promise.resolve(server.answer);
      }
   })
}));
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: 'en' }) }));

const store = configureStore({ reducer: { auth: () => ({ user: { id: '', userRole: 'affiliate' } }) } });
const page = (path: string) =>
   renderToStaticMarkup(
      createElement(
         Provider,
         { store } as never,
         createElement(
            QueryClientProvider,
            { client: new QueryClient() },
            createElement(MemoryRouter, { initialEntries: [path] }, createElement(AffiliateDashboardPage, { sample: true }))
         )
      )
   );

describe('partner rules', () => {
   beforeEach(() => {
      server.calls.length = 0;
      server.answer = { data: null, error: null };
   });

   it('the words on the page are the words in the database', () => {
      const sql = readFileSync('supabase/migrations/20261226040000_partner_money_only.sql', 'utf8');
      const words = /partner_rules_text\(p_lang text\)[\s\S]*?then\n'([^']+)'\s+else\n'([^']+)'/.exec(sql);
      expect(words?.[1]).toBe(PARTNER_RULES_TEXT.fil);
      expect(words?.[2]).toBe(PARTNER_RULES_TEXT.en);
   });

   it('says the three rules and what happens, the same in both languages', () => {
      for (const text of [PARTNER_RULES_TEXT.en, PARTNER_RULES_TEXT.fil]) {
         const groups = parseAgreement(text);
         expect(groups.map((g) => g.points.length)).toEqual([3, 2]);
         expect(text).toContain('moodeng.app');
         expect(text).not.toContain("'");
      }
   });

   it('asks only when the server says so', async () => {
      server.answer = { data: { needed: true, text: PARTNER_RULES_TEXT }, error: null };
      expect(await fetchPartnerRules()).toEqual(PARTNER_RULES_TEXT);
      server.answer = { data: { needed: false, text: PARTNER_RULES_TEXT }, error: null };
      expect(await fetchPartnerRules()).toBeNull();
      server.answer = { data: null, error: { message: 'x' } };
      await expect(fetchPartnerRules()).rejects.toBeTruthy();
      expect(readPartnerRules({ en: ' ' })).toEqual(PARTNER_RULES_TEXT);
   });

   it('signs with the typed name, and says what is wrong', async () => {
      server.answer = { data: { ok: true }, error: null };
      expect(await signPartnerRules('Ana Cruz', 'fil')).toEqual({ ok: true });
      expect(server.calls[0]).toEqual(['partner_rules_sign', { p_name: 'Ana Cruz', p_lang: 'fil' }]);
      server.answer = { data: { ok: false, reason: 'name' }, error: null };
      expect(await signPartnerRules('Ana', 'en')).toEqual({ ok: false, problem: 'name' });
      server.answer = { data: null, error: { message: 'x' } };
      expect(await signPartnerRules('Ana Cruz', 'en')).toEqual({ ok: false, problem: 'other' });
      expect(claimErrorMessage('invite_rules_first')).toMatch(/rules first/);
   });

   it('shows only the rules until they are signed: no code, no money', () => {
      const html = page('/affiliate-preview?as=belle&rules=1');
      expect(html).toContain('Partner rules');
      expect(html).toContain('I never take a payment from a borrower');
      expect(html).not.toContain('BELLE');
      expect(html).not.toContain('partner-totals');
   });
});

describe('a partner’s page shows money and counts, never people', () => {
   // Every name, contact and loan word in the made-up friends, late list and due-soon list.
   const people =
      /Marco|Joy|Rica|Dan\b|Ana|Lea|Ben\b|Jun|Maria|Paolo|Cruz|Reyes|Santos|Garcia|facebook\.com|wa\.me|Has a loan|days late|Was due|Overdue|Due in|Joined /;
   it.each(['?as=belle', '?as=belle&sent=1&invoice=1&overdue=1&duesoon=1', '', '?pandesal=1', '?paused=1', '?locked=1'])('%s', (q) => {
      const html = page(`/affiliate-preview${q}`);
      expect(html).toContain('partner-totals');
      expect(html).toContain('Never take a friend’s payment');
      expect(html).toMatch(/ID [0-9A-F]{8}</);
      expect(html).not.toMatch(/Friend \d/);
      expect(html).not.toMatch(people);
   });
   it('the team still sees who (admin view)', () => {
      const html = page('/affiliate-preview?as=belle&team=1&overdue=1&duesoon=1');
      expect(html).toContain('Marco');
      expect(html).toContain('Overdue Friends');
      expect(html).toContain('Maria Santos');
      expect(html).not.toContain('partner-totals');
   });
});
