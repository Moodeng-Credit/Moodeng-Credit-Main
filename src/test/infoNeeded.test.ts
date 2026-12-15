import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({}) }));

import InfoNeededCard from '@/components/InfoNeeded';
import { INFO_NEEDED_COPY, infoNeededCount, type InfoNeeded, parseInfoNeeded } from '@/lib/infoNeeded';

const BOTH: InfoNeeded = {
   amount: 40,
   token: 'tok',
   items: [{ label: 'Your latest payslip', hint: null }],
   locked: { doc: 'd1', files: ['bank.pdf'], triesLeft: 5 }
};
const html = (preview: InfoNeeded) => renderToStaticMarkup(createElement(InfoNeededCard, { preview }));

describe('what we still need from a borrower', () => {
   it('reads the server answer; items without an open link do not count', () => {
      expect(parseInfoNeeded(BOTH)).toEqual(BOTH);
      expect(infoNeededCount(parseInfoNeeded(BOTH))).toBe(2);
      expect(infoNeededCount(parseInfoNeeded({ ...BOTH, token: null }))).toBe(1);
      expect(parseInfoNeeded({ ...BOTH, amount: '60.00' })?.amount).toBe(60);
      for (const bad of [null, 'x', [], undefined]) expect(infoNeededCount(parseInfoNeeded(bad))).toBe(0);
      expect(parseInfoNeeded({ items: 'x', locked: {} })).toEqual({ amount: null, token: null, items: [], locked: null });
   });

   it('the card names each thing, with the link and the password box', () => {
      const out = html(BOTH);
      for (const part of ['We need 2 things from you', '$40 request', 'Your latest payslip', 'href="/proof/tok"', 'bank.pdf is locked', 'aria-label="PDF password"'])
         expect(out).toContain(part);
   });

   it('only what is missing is asked; nothing missing shows nothing', () => {
      const payslipOnly = html({ ...BOTH, locked: null });
      expect(payslipOnly).toContain('We need 1 thing from you');
      expect(payslipOnly).not.toContain('PDF password');
      const pdfOnly = html({ ...BOTH, amount: null, token: null, items: [] });
      expect(pdfOnly).toContain('Your PDF password');
      expect(pdfOnly).not.toContain('/proof/');
      expect(pdfOnly).not.toContain('request');
      expect(html({ amount: 40, token: null, items: [], locked: null })).toBe('');
   });

   it('no password tries left: screenshots are asked for, still counted as needed', () => {
      const parsed = parseInfoNeeded({ ...BOTH, locked: { doc: 'd1', files: [], tries_left: 0 } });
      expect(parsed?.locked?.triesLeft).toBe(0);
      expect(infoNeededCount(parsed)).toBe(2);
      const out = html(parsed as InfoNeeded);
      expect(out).toContain('/documents?again=1&amp;send=bank_statement');
      expect(out).not.toContain('aria-label="PDF password"');
   });

   it('a wrong password says how many tries are left', () => {
      expect(INFO_NEEDED_COPY.en.wrong(4)).toContain('4 tries left');
      expect(INFO_NEEDED_COPY.en.wrong(1)).toContain('1 try left');
      expect(INFO_NEEDED_COPY.en.wrong(0)).toContain('screenshots');
   });
});
