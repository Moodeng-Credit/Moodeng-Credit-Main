// @vitest-environment jsdom
import { act, type FunctionComponent, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MORE_FILMS } from '@/components/waiting/moreFilms';

import { DocumentsPreview } from '@/app/documents/page';
import ProofRequestPage, { type ProofPagePreview } from '@/app/proof/page';
import {
   PROOF_PAGE_LINK_LOCKED_SAMPLE,
   PROOF_PAGE_LOCKED_SENT_SAMPLE,
   PROOF_PAGE_QUESTIONS_SAMPLE,
   PROOF_PAGE_SAMPLE,
   PROOF_PAGE_SENDING_SAMPLE,
   PROOF_PAGE_SENT_SAMPLE
} from '@/app/proof/sample';
import SendPage, { type SendPagePreview } from '@/app/send/page';
import { SEND_PAGE_SAMPLES } from '@/app/send/sample';
import { CONNECT_HIPPOS } from '@/views/dashboard/components/connectKit';

// The lantern film: only when their papers are with us and nothing is asked of them. Made-up samples.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLElement;
beforeEach(() => {
   host = document.body.appendChild(document.createElement('div'));
   root = createRoot(host);
});
afterEach(async () => {
   await act(async () => root.unmount());
   host.remove();
});

const show = (page: FunctionComponent<never>, props: object = {}, url = '/') =>
   act(async () =>
      root.render(
         h(
            QueryClientProvider,
            { client: new QueryClient() },
            h(MemoryRouter, { initialEntries: [url] }, h(page as FunctionComponent<object>, props))
         )
      )
   );
const proof = (preview: ProofPagePreview) => show(ProofRequestPage as FunctionComponent<never>, { preview });
const send = (preview: SendPagePreview) => show(SendPage as FunctionComponent<never>, { preview });
const documents = (query: string) => show(DocumentsPreview as FunctionComponent<never>, {}, `/documents-preview?${query}`);
const lantern = () => host.innerHTML.includes(MORE_FILMS.keep.first);
const stills = () =>
   [...host.querySelectorAll('img')].filter((img) => Object.values(CONNECT_HIPPOS).includes(img.getAttribute('src') as never));

describe('the lantern film', () => {
   it('/proof: sent, and nothing is asked of them', async () => {
      await proof(PROOF_PAGE_SENT_SAMPLE);
      expect(lantern()).toBe(true);
      expect(stills()).toHaveLength(0);
   });

   it.each<[string, ProofPagePreview]>([
      ['still being read', { ...PROOF_PAGE_SENT_SAMPLE, reading: true }],
      ['a question', PROOF_PAGE_QUESTIONS_SAMPLE],
      ['a locked PDF', PROOF_PAGE_LOCKED_SENT_SAMPLE],
      ['a locked PDF, box on the page', PROOF_PAGE_LINK_LOCKED_SAMPLE],
      ['the team is done', { ...PROOF_PAGE_SAMPLE, stage: 'done' }]
   ])('/proof: not with %s', async (_, preview) => {
      await proof(preview);
      expect(lantern()).toBe(false);
      expect(stills().length).toBeGreaterThan(0);
   });

   it.each(['got', 'slow'])('/send: %s', async (name) => {
      await send(SEND_PAGE_SAMPLES[name]);
      // "slow" is set by a timer (0 ms for a send long ago): let it run.
      await act(async () => new Promise<void>((done) => setTimeout(done, 30)));
      expect(lantern()).toBe(true);
   });

   it.each(['checking', 'unclear', 'wrong', 'locked'])('/send: not with %s', async (name) => {
      await send(SEND_PAGE_SAMPLES[name]);
      expect(lantern()).toBe(false);
   });

   it('/send: not when a question waits for them', async () => {
      const { link } = SEND_PAGE_SAMPLES.got;
      await send({ link: { ...link!, last: { ...link!.last!, questions: 2 } } });
      expect(lantern()).toBe(false);
   });

   it('/documents: with the team', async () => {
      await documents('phase=in_review');
      expect(lantern()).toBe(true);
   });

   it.each(['phase=in_review&unfinished=1', 'phase=in_review&q=1', 'phase=in_review&back=loan', 'phase=weak&back=loan'])(
      '/documents: not with %s',
      async (query) => {
         await documents(query);
         expect(lantern()).toBe(false);
      }
   );
});

describe('one hippo while it uploads or is read', () => {
   it('/proof: the upload film, no still picture', async () => {
      await proof(PROOF_PAGE_SENDING_SAMPLE);
      expect(host.textContent).toContain('Sending…');
      expect(host.textContent).toContain('Uploading 1 of 3');
      expect(host.innerHTML).toContain('/hippos/film/');
      expect(stills()).toHaveLength(0);
   });

   it.each(['sending', 'checking'])('/documents: %s has no still picture and no tip on the bubble', async (phase) => {
      await documents(`phase=${phase}`);
      expect(stills()).toHaveLength(0);
      expect(host.querySelector('.connect-bubble-in')).not.toBeNull();
      expect(host.querySelector('.connect-bubble-in .rotate-45')).toBeNull();
   });
});
