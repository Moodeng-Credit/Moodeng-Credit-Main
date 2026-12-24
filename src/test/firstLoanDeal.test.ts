import { createElement } from 'react';

import { readFileSync } from 'fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import AgreementCard from '@/app/screen/deal/AgreementCard';
import { AGREEMENT_TEXT } from '@/app/screen/deal/agreementText';
import FirstLoanCard from '@/app/screen/deal/FirstLoanCard';
import { fetchDeal, readDeal, signDeal } from '@/lib/firstLoanDeal';

const server = vi.hoisted(() => ({ answer: { data: null as unknown, error: null as unknown }, calls: [] as unknown[][] }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: (...args: unknown[]) => {
         server.calls.push(args);
         return Promise.resolve(server.answer);
      }
   })
}));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));

const text = { en: 'We agree\nMy papers are mine', fil: 'Kasunduan\nAkin ang papel ko' };
const visible = (html: string) =>
   html
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#x27;/g, "'")
      .replace(/\s+/g, ' ');

describe('the first loan card and the papers agreement', () => {
   beforeEach(() => {
      server.calls.length = 0;
      server.answer = { data: null, error: null };
   });

   it('asks only when the server says so, with words to sign', () => {
      expect(readDeal({ needed: true, rate: 58.12, text })).toEqual({ rate: 58.12, text });
      for (const raw of [null, 'x', {}, { needed: false, text }, { needed: true }, { needed: true, text: { en: ' ' } }])
         expect(readDeal(raw)).toBeNull();
   });

   it('shows no pesos when the rate is missing or odd, and English when the Filipino is missing', () => {
      expect(readDeal({ needed: true, rate: null, text })?.rate).toBeNull();
      expect(readDeal({ needed: true, rate: 5812, text })?.rate).toBeNull();
      expect(readDeal({ needed: true, rate: 58, text: { en: text.en } })?.text.fil).toBe(text.en);
   });

   it('a failed read lets them go on to the papers', async () => {
      server.answer = { data: null, error: { message: 'down' } };
      expect(await fetchDeal()).toBeNull();
   });

   it('signs with the typed name and tells a short name from a problem on our side', async () => {
      server.answer = { data: { ok: true }, error: null };
      expect(await signDeal('Ana Cruz', 'fil')).toEqual({ ok: true });
      expect(server.calls[0]).toEqual(['first_loan_agreement_sign', { p_name: 'Ana Cruz', p_lang: 'fil' }]);
      server.answer = { data: { ok: false, reason: 'name' }, error: null };
      expect(await signDeal('Ana', 'en')).toEqual({ ok: false, problem: 'name' });
      server.answer = { data: null, error: { message: 'down' } };
      expect(await signDeal('Ana Cruz', 'en')).toEqual({ ok: false, problem: 'other' });
   });

   it('the card says the loan, the fee and what comes back, in both languages', () => {
      for (const lang of ['en', 'fil'] as const) {
         const page = visible(renderToStaticMarkup(createElement(FirstLoanCard, { rate: 58, lang, onNext: () => {} })));
         for (const s of ['$15', '10%', '$16.50', '₱870', '₱957']) expect(page).toContain(s);
         const noRate = visible(renderToStaticMarkup(createElement(FirstLoanCard, { rate: null, lang, onNext: () => {} })));
         expect(noRate).toContain('$16.50');
         expect(noRate).not.toContain('₱');
      }
   });

   it('the agreement shows every line it was given and never fills in the name for them', () => {
      const props = { text, initialLang: 'en' as const, onSign: async () => ({ ok: true as const }), onSigned: () => {}, onBack: () => {} };
      const html = renderToStaticMarkup(createElement(AgreementCard, props));
      for (const line of text.en.split('\n')) expect(visible(html)).toContain(line);
      expect(html).toContain('value=""');
   });

   it('the words on the page and the words in the database are the same', () => {
      const sql = readFileSync('supabase/migrations/20261224230000_first_loan_agreement.sql', 'utf8');
      for (const lang of ['en', 'fil'] as const) expect(sql).toContain(`'${AGREEMENT_TEXT[lang].replace(/'/g, "''")}'`);
      for (const words of Object.values(AGREEMENT_TEXT)) for (const s of ['$15', '10%', '$16.50']) expect(words).toContain(s);
   });
});
