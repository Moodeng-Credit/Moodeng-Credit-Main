import { describe, expect, it } from 'vitest';

import type { InfoNeeded } from '@/lib/infoNeeded';
import {
   CLOSED_ON_PAPERS_TTL_MS,
   draftIsResumable,
   loadLoanRequestDraft,
   type LoanRequestDraft,
   saveLoanRequestDraft
} from '@/lib/loanRequestDraft';
import type { MyPapers, Paper } from '@/lib/papersStep';
import {
   cardAsks,
   cardOnlyAsks,
   continueRequest,
   type DraftRequest,
   parseMyRequestStatus,
   requestCard,
   requestCardPolls,
   sentPopupCard,
   type SentRequest,
   sentRequestCard
} from '@/lib/requestStatus';
import { REQUEST_COPY, requestStepsRead, requestWords } from '@/lib/requestStatusCopy';
import { helpTopicsFor } from '@/views/help/helpTopics';

const draft = (over: Partial<DraftRequest> = {}): DraftRequest => ({
   stage: 'draft',
   amount: 20,
   repay: 23,
   reason: 'Electric bill',
   at: '2026-12-21T05:00:00Z',
   dueDate: '2027-01-10',
   step: 'papers',
   ...over
});
const sent = (hold: SentRequest['hold']): SentRequest => ({
   stage: 'sent',
   loanId: 'loan-1',
   amount: 20,
   repay: 23,
   reason: 'Electric bill',
   at: '2026-12-21T05:00:00Z',
   hold
});
const paper = (over: Partial<Paper>): Paper => ({
   id: 'papers_history',
   label: 'One month of GCash or bank history',
   hint: '',
   state: 'done',
   code: null,
   days: null,
   doc: null,
   ...over
});
const papers = (list: Paper[], park = true): MyPapers => ({ on: true, park, papers: list });
const none: InfoNeeded = { amount: null, token: null, items: [], locked: null, lockedLink: null };

describe('what the server says', () => {
   it('reads an unsent and a sent request', () => {
      expect(
         parseMyRequestStatus({
            on: true,
            stage: 'draft',
            amount: 20,
            repay: '23.00',
            reason: ' Electric bill ',
            due_date: '2027-01-10',
            stopped_at: 'papers',
            at: '2026-12-21T05:00:00Z'
         })
      ).toEqual({ on: true, request: draft() });
      expect(
         parseMyRequestStatus({
            on: true,
            stage: 'sent',
            loan_id: 'loan-1',
            amount: 20,
            repay: 23,
            reason: 'Electric bill',
            hold: null,
            at: '2026-12-21T05:00:00Z'
         })
      ).toEqual({ on: true, request: sent(null) });
   });
   it('off, nothing in motion, and answers it can’t read', () => {
      expect(parseMyRequestStatus({ on: false })).toEqual({ on: false });
      expect(parseMyRequestStatus({ on: true, stage: null })).toEqual({ on: true, request: null });
      expect(parseMyRequestStatus({ on: true, stage: 'draft', amount: 20, stopped_at: 'terms' })).toEqual({ on: true, request: null });
      expect(parseMyRequestStatus(null)).toBeNull();
      expect(parseMyRequestStatus([])).toBeNull();
      expect(parseMyRequestStatus({})).toBeNull();
   });
   it('a hold it doesn’t know is "we are checking", never "on the board"', () => {
      const s = parseMyRequestStatus({ on: true, stage: 'sent', loan_id: 'x', amount: 5, hold: 'brand_new' });
      expect(s).toMatchObject({ on: true, request: { hold: 'checking' } });
   });
});

describe('the one state of an unsent request', () => {
   it('nothing is said until the papers are known', () => {
      expect(requestCard(draft(), undefined, null)).toBeNull();
      expect(requestCard(draft(), null, null)).toBeNull();
   });
   it('names what is missing, before what is being read', () => {
      const card = requestCard(
         draft(),
         papers([paper({ state: 'missing' }), paper({ id: 'papers_electric', label: 'Your electric bill', state: 'reading' })]),
         null
      );
      expect(card).toEqual({ key: 'needs_you', now: 0, items: [{ kind: 'paper', label: 'One month of GCash or bank history' }] });
   });
   it.each([
      ['a fix', paper({ state: 'not_enough', code: 'short_history', days: 9 })],
      ['a question from us', paper({ ask: { doc: 'd', total: 1, open: [{ id: 'q', q: 'What is this?', kind: 'text' }] } })],
      ['whose bill it is', paper({ id: 'papers_electric', whose: { key: 'k', name: 'X', who: null } as unknown as Paper['whose'] })]
   ])('%s waits for the borrower', (_what, p) => {
      expect(requestCard(draft(), papers([p]), null)?.key).toBe('needs_you');
   });
   it('reading → checking, and only then does it keep looking', () => {
      const card = requestCard(draft(), papers([paper({ state: 'reading' })]), null);
      expect(card).toEqual({ key: 'checking', now: 1, items: [] });
      expect(requestCardPolls(card)).toBe(true);
      expect(requestCardPolls(requestCard(draft(), papers([paper({})]), null))).toBe(false);
   });
   it('a newer send of a ticked paper is still being read', () => {
      expect(requestCard(draft(), papers([paper({ checking: true })]), null)?.key).toBe('checking');
   });
   it('everything in → one tap sends it, a paper we couldn’t read included (a person reads it after)', () => {
      expect(requestCard(draft(), papers([paper({})]), null)).toEqual({ key: 'ready', now: 2, items: [] });
      // "Check" isn't ticked yet: the row must not step back once it is sent.
      expect(requestCard(draft(), papers([paper({ state: 'waiting_team' })]), null)).toEqual({ key: 'ready', now: 1, items: [] });
      expect(requestCard(draft(), { on: false }, null)?.key).toBe('ready');
      // Nobody has read the paper yet, so the form would stop it: with us, never "Send my request".
      expect(requestCard(draft(), papers([paper({}), paper({ id: 'papers_payslips', label: 'Payslips', state: 'waiting_team' })]), null, false, true)).toEqual({
         key: 'team',
         now: 1,
         items: [{ kind: 'paper', label: 'Payslips' }],
         noResend: true
      });
      expect(requestCard(draft(), papers([paper({ state: 'missing' })]), null, false, true)?.key).toBe('needs_you');
   });
   it('with the proof guard off, a paper we couldn’t read has to be sent again', () => {
      expect(requestCard(draft(), papers([paper({ state: 'waiting_team' })], false), null)?.key).toBe('needs_you');
      expect(requestCard(draft(), papers([paper({ id: 'papers_pay_lands', state: 'waiting_team', cash: 'said' })], false), null)?.key).toBe(
         'ready'
      );
   });
   it('stopped on the video questions: that is what is missing', () => {
      expect(requestCard(draft({ step: 'video_answers' }), papers([paper({})]), null)).toEqual({
         key: 'needs_you',
         now: 0,
         items: [{ kind: 'video' }]
      });
   });
});

describe('the one state of a sent request', () => {
   it('no hold: on the board', () => {
      expect(requestCard(sent(null), null, null)).toEqual({ key: 'on_board', now: 3, items: [] });
   });
   it('parked with something to send: names it', () => {
      const info = {
         ...none,
         token: 't',
         items: [{ label: 'Your electric bill', hint: null }],
         locked: { doc: 'd', files: [], triesLeft: 5 }
      };
      expect(requestCard(sent('info'), null, info)).toEqual({
         key: 'needs_you',
         now: 0,
         items: [{ kind: 'info', label: 'Your electric bill' }, { kind: 'pdf_password' }]
      });
   });
   it('parked with nothing to send: a person looks, and the paper they check is named', () => {
      const p = papers([
         paper({ state: 'waiting_team' }),
         paper({ id: 'papers_pay_lands', label: 'Where your pay arrives', state: 'waiting_team', cash: 'said' })
      ]);
      expect(requestCard(sent('info'), p, none)).toEqual({
         key: 'team',
         now: 1,
         items: [{ kind: 'paper', label: 'One month of GCash or bank history' }],
         noResend: true
      });
      // Guard off: the form lets them send it again, so the card must not say "no need".
      expect(requestCard(sent('info'), papers([paper({ state: 'waiting_team' })], false), none)).not.toHaveProperty('noResend');
      expect(requestCard(sent('info'), null, none)).toEqual({ key: 'team', now: 1, items: [] });
   });
   it('everything sent, but we asked a question about a paper: their turn', () => {
      const p = papers([paper({ state: 'waiting_team' })]);
      const card = requestCard(sent('info'), p, none, true);
      expect(card).toEqual({ key: 'needs_you', now: 1, items: [{ kind: 'question' }] });
      expect(cardOnlyAsks(card)).toBe(true);
      expect(requestWords(card!, 'en')).toMatchObject({
         turn: 'Your turn',
         title: 'Your request isn’t complete yet',
         line: 'Answer our question to finish it.'
      });
      // Together with something to send: one list, and the row stays on Papers.
      const both = requestCard(sent('info'), p, { ...none, token: 't', items: [{ label: 'Your electric bill', hint: null }] }, true);
      expect(both).toMatchObject({
         key: 'needs_you',
         now: 0,
         items: [{ kind: 'info', label: 'Your electric bill' }, { kind: 'question' }]
      });
      expect([cardAsks(both), cardOnlyAsks(both)]).toEqual([true, false]);
      expect(requestWords(both!, 'en')).toMatchObject({
         title: 'Your request isn’t complete yet',
         line: 'We still need 2 things from you.'
      });
      // Answered: our turn again. Couldn't look: no guess.
      expect(requestCard(sent('info'), p, none, false)?.key).toBe('team');
      expect(requestCard(sent('info'), p, none, null)).toBeNull();
   });
   it('a question open on any sent request: it is not complete (George, 2026-12-24)', () => {
      // On the board already: still their turn, and never "Only you see this".
      const card = requestCard(sent(null), null, null, true);
      expect(card).toEqual({ key: 'needs_you', now: 1, items: [{ kind: 'question' }], seen: true });
      expect(requestWords(card!, 'fil').title).toBe('Hindi pa kumpleto ang request mo');
      for (const hold of ['checking', 'amount'] as const) {
         expect(requestCard(sent(hold), null, null, true)).toEqual({ key: 'needs_you', now: 1, items: [{ kind: 'question' }] });
      }
      // A call has its own thing to tap; the question keeps its own card.
      expect(requestCard(sent('call'), null, null, true)?.key).toBe('call');
      // Couldn't look: the card says where the request is.
      expect(requestCard(sent(null), null, null, null)?.key).toBe('on_board');
      // The popup right after Send never says "Moo-lenders can't see it yet" about one they can see.
      expect(sentPopupCard({ request: sent(null), papers: null, info: null, asks: true }, 'loan-1')?.key).toBe('on_board');
   });
   it('what we need could not be read: no guess', () => {
      expect(requestCard(sent('info'), papers([]), null)).toBeNull();
      expect(requestCard(sent('info'), undefined, none)).toBeNull();
   });
   it('the other holds', () => {
      expect(requestCard(sent('amount'), null, null)?.key).toBe('amount');
      expect(requestCard(sent('call'), null, null)?.key).toBe('call');
      expect(requestCard(sent('missed_call'), null, null)?.key).toBe('missed_call');
      expect(requestCard(sent('checking'), null, null)?.key).toBe('team');
   });
});

const local = (over: Partial<LoanRequestDraft> = {}): LoanRequestDraft => ({
   terms: { loanAmount: '20', totalRepaymentAmount: '23', reason: 'Electric bill', days: '2027-01-10', payInParts: true },
   referral: null,
   flow: {
      showReferralStep: false,
      showBorrowerContextStep: false,
      bioPage: 1,
      showContactsStep: false,
      showVideoCallStep: false,
      contactsStepDone: true,
      videoCallStepDone: false,
      borrowerContextPromptSeen: true,
      showPapersStep: true
   },
   borrowerContext: { incomeSetup: '', paydayWindow: '', cashGaps: [] },
   profileName: 'Sample',
   ...over
});

describe('going on from the card', () => {
   const now = Date.parse('2026-12-21T07:00:00Z');
   it('this phone’s own copy brings everything back', () => {
      const l = local();
      expect(continueRequest(draft(), l, now)).toEqual({ terms: l.terms, draft: l });
   });
   it('another phone or browser, or another request: the team’s copy, straight to the papers', () => {
      const terms = { loanAmount: '20', totalRepaymentAmount: '23', reason: 'Electric bill', days: '2027-01-10' };
      for (const other of [null, local({ terms: { ...local().terms, loanAmount: '40' } })]) {
         const back = continueRequest(draft(), other, now);
         expect(back.terms).toEqual(terms);
         expect(back.draft?.flow).toMatchObject({ showPapersStep: true, contactsStepDone: false, borrowerContextPromptSeen: false });
         expect(back.draft?.referral).toBeNull();
      }
   });
   it('a pay-back day that has passed is picked again', () => {
      const l = local({ terms: { ...local().terms, days: '2026-12-20' } });
      expect(continueRequest(draft({ dueDate: '2026-12-20' }), l, now)).toEqual({
         terms: { loanAmount: '20', totalRepaymentAmount: '23', reason: 'Electric bill', days: '', payInParts: true },
         draft: null
      });
      // 22:00 UTC on the 21st is already the 22nd in Manila.
      expect(continueRequest(draft({ dueDate: '2026-12-22' }), null, Date.parse('2026-12-21T22:00:00Z')).terms.days).toBe('');
   });
});

describe('a form closed on the papers step', () => {
   it('is kept for the card for a week, and never opens by itself', () => {
      window.localStorage.clear();
      saveLoanRequestDraft('u1', local({ closedOnPapers: true }));
      const back = loadLoanRequestDraft('u1');
      expect(back?.closedOnPapers).toBe(true);
      expect(draftIsResumable(back!)).toBe(false);
      expect(draftIsResumable(local())).toBe(true);
      const key = 'moodeng-loan-request-draft';
      const raw = JSON.parse(window.localStorage.getItem(key)!);
      window.localStorage.setItem(key, JSON.stringify({ ...raw, savedAt: Date.now() - CLOSED_ON_PAPERS_TTL_MS + 60_000 }));
      expect(loadLoanRequestDraft('u1')).not.toBeNull();
      window.localStorage.setItem(key, JSON.stringify({ ...raw, savedAt: Date.now() - CLOSED_ON_PAPERS_TTL_MS - 1 }));
      expect(loadLoanRequestDraft('u1')).toBeNull();
   });
});

describe('the popup right after Send', () => {
   const none: InfoNeeded = { amount: 20, token: null, items: [], locked: null, lockedLink: null };
   it('held but unread: the popup still says we have it, the card falls back to the plain line', () => {
      const read = { request: sent('info'), papers: null, info: null };
      expect(sentRequestCard(read, 'loan-1')).toBeNull();
      expect(sentPopupCard(read, 'loan-1')).toEqual({ key: 'team', now: 1, items: [] });
   });
   it('the plain popup for another request, an unsent one, or the card off', () => {
      expect(sentPopupCard({ request: sent(null), papers: null, info: none }, 'loan-2')).toBeNull();
      expect(sentPopupCard({ request: draft(), papers: null, info: none }, 'loan-1')).toBeNull();
      expect(sentPopupCard(null, 'loan-1')).toBeNull();
      expect(sentPopupCard({ request: sent(null), papers: null, info: none }, 'loan-1')?.key).toBe('on_board');
   });
});

describe('the words', () => {
   const cards = (['needs_you', 'checking', 'ready', 'team', 'amount', 'call', 'missed_call', 'on_board'] as const).flatMap((key) =>
      [0, 1, 3].map((n) => ({
         key,
         now: 1 as const,
         noResend: true,
         items: Array.from({ length: n }, () => ({ kind: 'paper' as const, label: 'Your electric bill' }))
      }))
   );
   it('never a decision, a reason, a time, or "we couldn’t read it"', () => {
      for (const language of ['en', 'fil'] as const)
         for (const card of cards) {
            const w = requestWords(card, language);
            const all = [w.turn, w.title, w.line, w.action?.label].join(' ');
            expect(all).not.toMatch(/reject|declin|fail|error|approv|couldn|nabasa|\bAI\b|hour|minute|\bday|tomorrow|soon/i);
         }
   });
   it('says "no need to send it again" only when that is true', () => {
      const team = { key: 'team', now: 1, items: [{ kind: 'paper', label: 'Your electric bill' }] } as const;
      expect(requestWords({ ...team, items: [...team.items], noResend: true }, 'en').line).toBe('Sent. No need to send it again.');
      expect(requestWords({ ...team, items: [...team.items] }, 'en').line).toBeUndefined();
   });
   it('on the board, "Funded" is read as waited for, never as reached', () => {
      expect(requestStepsRead(3, false, 'en')).toBe('Done: Papers, Check, On the board. Waiting for: Funded');
      expect(requestStepsRead(0, true, 'en')).toBe('Step 1 of 4: Papers, needs you');
   });
});

describe('help: "Where is my request?"', () => {
   const id = 'where-is-my-request';
   it('is there only for someone who has the card', () => {
      expect(helpTopicsFor(false).some((t) => t.id === id)).toBe(false);
      expect(helpTopicsFor(true).some((t) => t.id === id)).toBe(true);
      expect(helpTopicsFor(true).length).toBe(helpTopicsFor(false).length + 1);
   });
   it('names the same steps, turn and button as the card', () => {
      const topic = helpTopicsFor(true).find((t) => t.id === id)!;
      for (const language of ['en', 'fil'] as const) {
         expect(topic.steps![language].map((s) => s.split(':')[0])).toEqual([...REQUEST_COPY[language].steps]);
         expect(topic.steps![language][0]).toContain(`"${REQUEST_COPY[language].you}"`);
         expect(topic.intro![language]).toContain(`"${REQUEST_COPY[language].name}"`);
         expect(topic.watchOut![language]).toContain(requestWords({ key: 'ready', now: 2, items: [] }, language).action!.label);
      }
   });
});
