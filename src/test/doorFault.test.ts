// The loan form's fix cards on the other doors: which card a door may show from what it knows (@/lib/doorFault), and each door with it:
// /documents, a proof link, Home, a send link. Made-up rows; "today" is 31 Dec 2026.
import { act, type ComponentType, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as localization from '@/i18n/LocalizationProvider';
import ProofPreview from '@/app/proof/ProofPreview';
import SendPreview from '@/app/send/SendPreview';
import { doorWords, linkCard, rowCard, rowOfDoc, rowOfItem, rowOfLabel } from '@/lib/doorFault';
import { heldMonth, paperFault } from '@/lib/paperFaults';
import type { MyPapers, Paper } from '@/lib/papersStep';
import DocumentsAskPreview from '@/views/dashboard-v2/DocumentsAskPreview';
import { doorPapers, doorRow } from '@/views/dashboard-v2/doorStates';
import InfoNeededPreview from '@/views/dashboard-v2/InfoNeededPreview';
import { FAULT_STATES } from '@/views/dashboard-v2/papersFaultStates';

const NOW = new Date('2026-12-31T04:00:00Z');
const row = (name: string) => doorRow(name) as Paper;

describe('from their own list: the same card as the loan form', () => {
   it('every fault, both languages, word for word; a locked PDF has its own box on these pages', () => {
      for (const [name, state] of Object.entries(FAULT_STATES))
         for (const lang of ['en', 'fil'] as const) {
            const paper = state.paper as Paper;
            const card = rowCard(paper, lang, NOW);
            if (paper.code === 'locked_pdf') expect(card, name).toBeNull();
            else expect(card?.fault, name).toEqual(paperFault(paper, lang, NOW));
         }
   });
   it('a month held in part, and which payslips to send; never the question how often they are paid', () => {
      const held = row('gcash-two-stretches');
      expect(rowCard(held, 'en', NOW)?.fault).toEqual(paperFault(heldMonth(held)!, 'en', NOW));
      expect(doorWords(rowCard(row('twice'), 'en', NOW)!).title).toBe('You are paid twice a month');
      expect(rowCard(row('ask'), 'en', NOW)).toBeNull();
   });
   it('done, with us, or a question first: no card', () => {
      const bad = row('short_history-gap');
      for (const more of [
         { state: 'done' },
         { state: 'reading' },
         { state: 'waiting_team' },
         { checking: true },
         { ask: { doc: 'd', total: 1, open: [] } }
      ] as Partial<Paper>[])
         expect(rowCard({ ...bad, ...more }, 'en', NOW), JSON.stringify(more)).toBeNull();
      expect(rowCard(null, 'en', NOW)).toBeNull();
   });
   it('which row: by id on a link, by its file on /documents, by its words on Home, and only when one fits', () => {
      const papers = doorPapers('short_history-gap') as Extract<MyPapers, { on: true }>;
      const [paper] = papers.papers;
      expect(rowOfItem(papers, 'papers_history')).toBe(paper);
      expect(rowOfItem(papers, 'wallet')).toBeNull();
      expect(rowOfDoc(papers, 'preview')).toBe(paper);
      expect(rowOfDoc(papers, 'an older one')).toBeNull();
      expect(rowOfDoc({ ...papers, papers: [{ ...paper, doc: null }] }, null)).toBeNull();
      expect(rowOfLabel(papers, paper.label)).toBe(paper);
      expect(rowOfLabel({ ...papers, papers: [paper, paper] }, paper.label)).toBeNull();
      for (const list of [null, { on: false } as const]) expect(rowOfItem(list, 'papers_history')).toBeNull();
   });
});

describe('a send link knows the reason only: the plain card, no days, no app', () => {
   it('the paper the link is for, or a paper nobody named', () => {
      expect(linkCard('not_financial', 'papers_payslips', 'en', false, NOW).fault).toMatchObject({
         title: 'This isn’t a payslip',
         picture: 'not_payslip'
      });
      expect(linkCard('not_financial', 'papers_history', 'en', false, NOW).fault.title).toBe('This isn’t a GCash or bank history');
      expect(linkCard('not_financial', null, 'en', false, NOW)).toMatchObject({ row: null, fault: { title: 'This isn’t a money paper' } });
   });
   it('never a date it was not told, for any reason and paper', () => {
      for (const reason of [
         'unreadable',
         'cut_off',
         'not_financial',
         'old_document',
         'short_history',
         'no_income',
         'scanned_pdf',
         'garbled_print',
         'password_protected',
         null,
         'new_one'
      ])
         for (const paper of ['papers_history', 'papers_payslips', 'papers_pay_lands', 'papers_bill', 'papers_gscore', 'something', null])
            for (const lang of ['en', 'fil'] as const) {
               const { title, send } = linkCard(reason, paper, lang, false, NOW).fault;
               expect(`${title} ${send}`, `${reason} ${paper}`).not.toMatch(
                  /\d (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)|GCash number/
               );
            }
   });
   it('a payslip is not called too short or too old: this page cannot tell; a PDF with a password is not "still" locked', () => {
      expect(linkCard('short_history', 'papers_payslips', 'en', false, NOW).row).toBeNull();
      expect(linkCard('password_protected', 'papers_history', 'en', false, NOW).fault.title).toBe('Your PDF has a password');
   });
});

describe('each door', () => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   let host: HTMLDivElement;
   let root: Root;
   const at = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
   const said = () => at('paper-fault')?.textContent?.replaceAll('\u00a0', ' ').replaceAll('\u2060', '') ?? null;
   const show = (path: string, url: string, page: ComponentType) =>
      act(async () => {
         root.render(
            h(
               QueryClientProvider,
               { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
               h(MemoryRouter, { initialEntries: [url], key: url }, h(Routes, null, h(Route, { path, element: h(page) })))
            )
         );
      });
   beforeEach(() => {
      vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
      host = document.createElement('div');
      document.body.append(host);
      root = createRoot(host);
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
      vi.useRealTimers();
   });
   const loaded = async () => {
      for (let i = 0; i < 100 && !at('paper-fault'); i++) await act(async () => new Promise((done) => setTimeout(done, 20)));
   };
   const card = (name: string) => rowCard(row(name), 'en', NOW)!.fault!;

   it.each([
      ['/documents', '/documents-preview', '/documents-preview?phase=in_review&row=', DocumentsAskPreview],
      ['a proof link', '/proof-preview/:name?', '/proof-preview?row=', ProofPreview],
      ['Home', '/info-needed-preview', '/info-needed-preview?row=', InfoNeededPreview]
   ] as const)('%s: the whole card, one guide in its place, and back', async (_name, path, url, page) => {
      for (const name of [
         'short_history-gap',
         'wrong_paper-receipt',
         'wrong_paper-chat',
         'no_money-summary',
         'cut_off-plain',
         'half_month-first_half'
      ]) {
         await show(path, url + name, page);
         // Home loads its cards when something is asked.
         await loaded();
         expect(said(), name).toContain(card(name).title);
         expect(said(), name).toContain(card(name).send);
         expect(host.querySelectorAll('[data-testid=paper-fault]')).toHaveLength(1);
      }
      await show(path, `${url}short_history-gap`, page);
      await loaded();
      expect(at('paper-quiet-days')).not.toBeNull();
      await act(async () => at('paper-how')?.click());
      expect(at('app-guide')).not.toBeNull();
      expect(at('paper-fault')).toBeNull();
      // Only the loan form keeps a request.
      expect(at('app-guide-saved')).toBeNull();
      await act(async () => at('app-guide-back')?.click());
      expect(at('paper-fault')).not.toBeNull();
   });
   it('/documents: sent well but not enough is said there, instead of "the team is reviewing"; its button goes to that paper', async () => {
      await show('/documents-preview', '/documents-preview?phase=in_review&row=short_history-gap', DocumentsAskPreview);
      expect(host.textContent).not.toContain('The team is reviewing');
      await act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Add the missing days')?.click());
      expect(host.textContent).not.toContain('How do you earn?');
      await show('/documents-preview', '/documents-preview?phase=in_review', DocumentsAskPreview);
      expect(host.textContent).toContain('The team is reviewing');
      // On the way to the loan form or their sign-up: that stays the next step.
      await show('/documents-preview', '/documents-preview?phase=in_review&row=short_history-gap&back=loan', DocumentsAskPreview);
      expect(at('paper-fault')).toBeNull();
   });
   it('/documents in another language: a statement page without its list says so; with the reason alone it keeps the reason', async () => {
      const spy = vi.spyOn(localization, 'useOptionalLocalization').mockReturnValue({ locale: 'id' } as never);
      const said = async (more: string) => {
         await show('/documents-preview', `/documents-preview?phase=resend&reason=no_income${more}`, DocumentsAskPreview);
         return host.textContent;
      };
      expect(await said('&row=no_money-summary')).toContain('This page has no list of transactions. Send every page.');
      for (const more of ['&row=no_money-empty', '']) expect(await said(more)).toContain('We couldn’t see money coming in.');
      act(() => root.render(null));
      spy.mockRestore();
   });
   it('a proof link without a sign-in, or a row that is fine: the plain row', async () => {
      await show('/proof-preview/:name?', '/proof-preview/two-months', ProofPreview);
      expect(at('paper-fault')).toBeNull();
      expect(host.textContent).toContain('Two months of GCash or bank history');
   });
   it('a send link', async () => {
      await show('/send-preview/:name', '/send-preview/wrong-payslips', SendPreview);
      expect(said()).toBe('This isn’t a payslipSend your payslips, or a COE with your pay on it.');
      expect(host.textContent).toContain('Choose photos or files');
   });
});
