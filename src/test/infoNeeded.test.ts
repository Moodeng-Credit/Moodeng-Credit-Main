import { act, createElement } from 'react';

import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({}) }));

import InfoNeededCard, { InfoNeededRows } from '@/components/InfoNeeded';

import WaitingCard from '@/app/screen/WaitingCard';
import { afterRead, INFO_NEEDED_COPY, infoNeededCount, type InfoNeeded, parseInfoNeeded, parseLockedLink } from '@/lib/infoNeeded';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BOTH: InfoNeeded = {
   lockedLink: null,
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
      expect(parseInfoNeeded({ items: 'x', locked: {} })).toEqual({ amount: null, token: null, items: [], locked: null, lockedLink: null });
   });

   it('the button opens their page; the page itself never holds the key (Clarity records every link)', () => {
      const assign = vi.fn();
      vi.stubGlobal('location', { ...window.location, assign });
      const box = document.createElement('div');
      const root = createRoot(box);
      act(() => root.render(createElement(InfoNeededRows, { info: BOTH })));
      expect(box.innerHTML).not.toContain('/proof/');
      const send = Array.from(box.querySelectorAll('button')).find((b) => b.textContent === INFO_NEEDED_COPY.en.send);
      act(() => send?.click());
      expect(assign).toHaveBeenCalledWith('/proof/tok');
      act(() => root.unmount());
      vi.unstubAllGlobals();
   });

   it('the card names each thing, with the button and the password box', () => {
      const out = html(BOTH);
      for (const part of ['We need 2 things from you', '$40 request', 'Your latest payslip', '>Send<', 'Help us open bank.pdf', 'Type your GCash number', 'aria-label="GCash number or file password"'])
         expect(out).toContain(part);
   });

   it('a question is answered, a paper is sent', () => {
      const ask = parseInfoNeeded({ token: 'tok', items: [{ label: 'Who pays you each month?', hint: null, kind: 'question' }] });
      expect(ask?.items).toEqual([{ label: 'Who pays you each month?', hint: null, kind: 'question' }]);
      const out = html(ask as InfoNeeded);
      expect(out).toContain('💬 Who pays you each month?');
      expect(out).toContain('>Answer<');
      expect(html({ ...BOTH, locked: null })).toContain('>Send<');
   });

   it('after the pre-screening: nothing to do, or our question', () => {
      const card = (preview: InfoNeeded | undefined) => renderToStaticMarkup(createElement(WaitingCard, { className: '', language: 'en', preview }));
      expect(card(undefined)).toContain('Our team is looking at them');
      expect(card(undefined)).toContain('Nothing to do now');
      const asked = card({ ...BOTH, amount: null, locked: null, items: [{ label: 'Who pays you each month?', hint: null, kind: 'question' }] });
      expect(asked).toContain('waiting, not rejected');
      expect(asked).toContain('>Answer<');
      expect(asked).not.toContain('/proof/tok');
      expect(asked).not.toContain('Nothing to do now');
   });

   it('only what is missing is asked; nothing missing shows nothing', () => {
      const payslipOnly = html({ ...BOTH, locked: null });
      expect(payslipOnly).toContain('We need 1 thing from you');
      expect(payslipOnly).not.toContain('GCash number');
      const pdfOnly = html({ ...BOTH, amount: null, token: null, items: [] });
      expect(pdfOnly).toContain('Help us open bank.pdf');
      // No single name (none known, or several files in one card): the general words.
      expect(html({ ...BOTH, items: [], locked: { doc: 'd1', files: ['a.pdf', 'b.pdf'], triesLeft: 10 } })).toContain('Help us open your PDF');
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
      expect(out).not.toContain('aria-label="GCash number or file password"');
   });

   it('a new read: failures keep the screen, another person never sees it, a second locked PDF is asked', () => {
      const a = { info: BOTH, user: 'a', pdfOpened: false as const };
      expect(afterRead(a, { user: 'a', info: null }).info).toEqual(BOTH);
      expect(afterRead(a, undefined).info).toEqual(BOTH);
      expect(afterRead(a, { user: 'b', info: null }).info).toBeNull();
      expect(afterRead(a, { user: null, info: null })).toEqual({ info: null, user: null, pdfOpened: false });
      const opened = { info: { ...BOTH, locked: null }, user: 'a', pdfOpened: 'doc' as const };
      expect(afterRead(opened, { user: 'a', info: { ...BOTH, locked: null } }).pdfOpened).toBe('doc');
      expect(afterRead(opened, { user: 'a', info: BOTH })).toEqual({ info: BOTH, user: 'a', pdfOpened: false });
   });

   it('a locked PDF sent through a proof link has its own box, next to the other one', () => {
      const parsed = parseInfoNeeded({ ...BOTH, token: null, items: [], locked_link: { token: 'tok', files: ['Your latest payslip'], tries_left: 10 } });
      expect(parsed?.lockedLink).toEqual({ token: 'tok', files: ['Your latest payslip'], triesLeft: 10 });
      expect(infoNeededCount(parsed)).toBe(2);
      const out = html(parsed as InfoNeeded);
      expect(out).toContain('Help us open bank.pdf');
      expect(out).toContain('Help us open your latest payslip');
      expect(out.match(/type="file"/g)).toHaveLength(1);
      expect(out.match(/ph-no-capture/g)).toHaveLength(2);
      // The bank file may be GCash's; a payslip never is.
      expect(out.match(/aria-label="GCash number or file password"/g)).toHaveLength(1);
      expect(out.match(/aria-label="File password"/g)).toHaveLength(1);
      expect(parseLockedLink(null, 'tok')).toBeNull();
      expect(parseLockedLink({ checking: true }, 'tok')).toBeNull();
      const opened = { info: { ...BOTH, lockedLink: null }, user: 'a', pdfOpened: 'link' as const };
      expect(afterRead(opened, { user: 'a', info: BOTH }).pdfOpened).toBe('link');
      expect(afterRead(opened, { user: 'a', info: parsed }).pdfOpened).toBe(false);
   });

   it('a wrong password says how many tries are left', () => {
      expect(INFO_NEEDED_COPY.en.wrong(4)).toContain('4 tries left');
      expect(INFO_NEEDED_COPY.en.wrong(1)).toContain('1 try left');
      expect(INFO_NEEDED_COPY.en.wrong(0)).toContain('screenshots');
   });
});
