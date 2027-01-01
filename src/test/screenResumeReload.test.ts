// The interview page after a reload (src/app/screen/page.tsx + resumeMark.ts), as a borrower goes through it: jsdom,
// made-up server answers. A reload must land where they were, and anything that goes wrong must show the first screen.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import PreScreeningPage from '@/app/screen/page';
import { writeKept } from '@/lib/keptField';
import { firstOpenCard, type IntakeAnswers } from '@/lib/intake/cards';
import { resetSignupStuck } from '@/lib/signupStuck';

const TOKEN = 'a'.repeat(32);
const VIDEOS = [{ id: 'vid1', title: 'Hello' }];
const QUESTIONS = [
   { id: 'borrowed', text: 'Have you borrowed before?', kind: 'text' },
   { id: 'purpose', text: 'What is this loan for?', kind: 'text' }
];
const READY = { status: 'ready', videos: VIDEOS, questions: QUESTIONS, proof: false };
const OPEN = { ...READY, status: 'open', token: TOKEN, draft: [], draft_docs: null, draft_videos: null };

const server = vi.hoisted(() => ({
   started: { data: null as unknown, error: null as unknown, throws: false },
   ready: null as unknown,
   note: 'ok' as 'ok' | 'reject' | 'hang',
   interview: null as unknown,
   statement: null as unknown,
   calls: [] as Array<[string, Record<string, unknown> | undefined]>
}));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      functions: { invoke: async () => ({ data: null, error: null }) },
      auth: { getSession: async () => ({ data: { session: { user: { id: 'borrower-a' } } } }) },
      rpc: async (fn: string, args?: Record<string, unknown>) => {
         server.calls.push([fn, args]);
         if (fn === 'report_signup_stuck') {
            if (server.note === 'reject') throw new Error('offline');
            if (server.note === 'hang') return new Promise(() => undefined);
         }
         if (fn === 'pre_screening_interview_start') return { data: server.interview, error: null };
         if (fn === 'my_statement_state') return { data: server.statement, error: null };
         if (fn !== 'pre_screening_start') return { data: null, error: null };
         if (!args?.p_name) return { data: server.ready, error: null };
         if (server.started.throws) throw new Error('offline');
         return { data: server.started.data, error: server.started.error };
      },
      storage: { from: () => ({ upload: async () => ({ error: null }) }) }
   })
}));
vi.mock('@/i18n/LocalizationProvider', async (real) => ({
   ...(await real<object>()),
   useLocalization: () => ({ locale: 'en', t: (k: string) => k, setLocale: () => undefined })
}));
vi.mock('react-redux', async (real) => ({
   ...(await real<object>()),
   useSelector: (pick: (s: unknown) => unknown) =>
      pick({
         auth: { user: { id: 'borrower-a', displayName: 'Ana Reyes', hasVerifiedContact: true, hasReferral: true }, isAuthChecked: true }
      })
}));
vi.mock('@/hooks/usePreKycGate', async (real) => ({
   ...(await real<object>()),
   fetchPrescreenPath: async () => ({ on_path: true, status: 'open', decision: null }),
   readPrescreenPath: async () => ({ on_path: true, status: 'open', decision: null })
}));
vi.mock('@/lib/privacyConsent', () => ({ usePrivacyConsent: () => ({ needed: false, on: false, version: '', done: () => undefined }) }));
vi.mock('@/lib/aboutYou', async (real) => ({
   ...(await real<object>()),
   aboutYouDoneHere: () => true,
   aboutYouDoneOnAccount: async () => true
}));
vi.mock('@/lib/householdPledge', async (real) => ({
   ...(await real<object>()),
   householdPledgeDoneHere: () => true,
   householdPledgeDoneOnAccount: async () => true
}));

// The two steps after the last income card, named only (their own tests cover them).
vi.mock('@/app/screen/intake/InterviewFlow', () => ({ default: () => 'THE FOLLOW-UP INTERVIEW' }));
vi.mock('@/components/statement/StatementStep', () => ({ default: () => 'THE STATEMENT STEP' }));

let container: HTMLDivElement;
let root: Root;
const text = () => container.textContent ?? '';
const open = async (mark: Record<string, unknown> | null) => {
   window.localStorage.setItem('md_prescreen', JSON.stringify({ token: TOKEN, done: false }));
   if (mark) window.localStorage.setItem('md_prescreen_resume', JSON.stringify(mark));
   await act(async () =>
      root.render(
         h(QueryClientProvider, { client: new QueryClient() }, h(MemoryRouter, { initialEntries: ['/screen'] }, h(PreScreeningPage)))
      )
   );
   await act(async () => {
      await new Promise((r) => setTimeout(r, 120));
   });
};
const mark = (o: Record<string, unknown> = {}) => ({
   userId: 'borrower-a',
   token: TOKEN,
   name: 'Ana Reyes',
   at: Date.now() - 60_000,
   pastVideos: true,
   ...o
});
/** A part of the page that loads on its own (the statement step, the interview) may need a moment. */
const shows = async (words: string) => {
   for (let i = 0; i < 100 && !text().includes(words); i++)
      await act(async () => {
         await new Promise((r) => setTimeout(r, 50));
      });
   expect(text()).toContain(words);
};
const starts = () => server.calls.filter(([fn, a]) => fn === 'pre_screening_start' && a?.p_name).length;

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   // The same note is not sent twice within 30 seconds: forget the test before this one.
   resetSignupStuck();
   server.calls = [];
   server.note = 'ok';
   server.interview = { on: true, steps: [], engine: 1 };
   server.statement = { required: false, stale: false };
   server.ready = READY;
   server.started = { data: OPEN, error: null, throws: false };
   vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
   vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
   window.scrollTo = (() => undefined) as typeof window.scrollTo;
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   window.localStorage.clear();
   window.sessionStorage.clear();
   vi.restoreAllMocks();
});

describe('the interview after a reload', () => {
   it('goes straight back to the question, past the videos', async () => {
      await open(mark());
      expect(text()).toContain('Have you borrowed before?');
      expect(text()).not.toContain('Your full name');
      expect(starts()).toBe(1);
   });

   it('picks up at the first question without a saved answer', async () => {
      server.started.data = { ...OPEN, draft: [{ q: 'borrowed', text: 'Yes, once from a friend last year.' }] };
      await open(mark());
      expect(text()).toContain('What is this loan for?');
   });

   it.each([['nothing saved yet', []], ['one answer saved', [{ q: 'grow', text: 'No' }]]])(
      'the words they had typed are in the box again (%s)',
      async (_what, draft) => {
         server.started.data = { ...OPEN, draft };
         writeKept(`screen:${TOKEN}`, { typed: { borrowed: 'Yes, once from a friend.' }, choices: {} });
         await open(mark());
         expect(text()).toContain('Have you borrowed before?');
         expect(container.querySelector('textarea')?.value).toBe('Yes, once from a friend.');
      }
   );

   it('no note, or the note of another account on this phone: the first screen, nothing started', async () => {
      await open(mark({ userId: 'borrower-b' }));
      expect(text()).toContain('Your full name');
      expect(starts()).toBe(0);
   });

   it('the server fails or the line drops: the first screen, never a stuck page', async () => {
      server.started = { data: null, error: { message: 'boom' }, throws: false };
      await open(mark());
      expect(text()).toContain('Your full name');
   });

   it('an unexpected error: the first screen too', async () => {
      server.started = { data: null, error: null, throws: true };
      await open(mark());
      expect(text()).toContain('Your full name');
   });

   it.each(['reject', 'hang'] as const)('the note for the team may %s: the interview goes on', async (how) => {
      server.note = how;
      await open(mark());
      await act(async () => {
         await new Promise((r) => setTimeout(r, 2_700));
      });
      expect(server.calls.some(([fn]) => fn === 'report_signup_stuck')).toBe(true);
      expect(text()).toContain('Have you borrowed before?');
   });
});

// Every income card answered (made up): what is left is the statement step, the follow-up interview, the health question.
const CARDS = {
   work: 'job',
   payday: 'd1530',
   worktime: { type: 'full', days: 6 },
   band: 'b25',
   side: { has: 'no' },
   proof: { files: [], skipped: true },
   debts: { has: 'no' },
   purpose: { v: 'bills' },
   payback: 'payday'
} as unknown as IntakeAnswers;
const HEALTH = 'Do you or your family have a medical problem?';
const INCOME = {
   ...OPEN,
   v2: true,
   intake: true,
   interview: true,
   questions: [...QUESTIONS, { id: 'medical', text: HEALTH, kind: 'medical' }],
   draft: [
      { q: 'borrowed', text: 'Yes, once from a friend last year.' },
      { q: 'purpose', text: 'Rice and the electric bill.' }
   ],
   draft_intake: CARDS,
   intake_reads: {}
};
const sent = () => server.calls.some(([fn]) => fn === 'pre_screening_submit');

describe('a reload after the last income card', () => {
   beforeEach(() => {
      server.started.data = INCOME;
   });

   it('the made-up answers really are every card', () => expect(firstOpenCard(CARDS, {})?.id ?? null).toBeNull());

   it('in the follow-up interview: back to it, not to the health question, nothing sent', async () => {
      await open(mark());
      await shows('THE FOLLOW-UP INTERVIEW');
      expect(text()).not.toContain(HEALTH);
      expect(sent()).toBe(false);
   });

   it('in the statement step at the end: back to it first', async () => {
      server.statement = { required: true, stale: true, last_at: null, reason: 'never', min_days: 28, refresh_days: 30, open_id: null };
      await open(mark());
      await shows('THE STATEMENT STEP');
      expect(text()).not.toContain(HEALTH);
      expect(sent()).toBe(false);
   });

   it('at the health question, with the income part done: the health question again', async () => {
      await open(mark({ pastIncome: true }));
      expect(text()).toContain(HEALTH);
      expect(text()).not.toContain('THE FOLLOW-UP INTERVIEW');
   });

   it('the interview off and no statement asked: on to the health question by itself', async () => {
      server.started.data = { ...INCOME, interview: false };
      await open(mark());
      await shows(HEALTH);
      expect(JSON.parse(window.localStorage.getItem('md_prescreen_resume') ?? '{}')).toMatchObject({ pastIncome: true });
   });

   it('answers that say "Not yet" (a student) never open the interview', async () => {
      server.started.data = { ...INCOME, draft_intake: { work: 'student' } };
      await open(mark());
      expect(text()).not.toContain('THE FOLLOW-UP INTERVIEW');
   });

   it('says no minutes left while the income part is still ahead', async () => {
      server.started.data = { ...INCOME, draft: [], draft_intake: {} };
      await open(mark());
      expect(text()).toContain('Have you borrowed before?');
      expect(text()).not.toContain('min left');
   });
});

describe('after 20 hours the answers are gone', () => {
   const RAN_OUT = 'Your earlier answers ran out after 20 hours.';

   it('the server gave a new interview: the first screen says so, no videos and no questions by themselves', async () => {
      server.started.data = { ...OPEN, token: 'b'.repeat(32) };
      await open(mark());
      expect(text()).toContain(RAN_OUT);
      expect(text()).toContain('Your full name');
      expect(text()).not.toContain('Have you borrowed before?');
   });

   it('the phone knows it is over 20 hours: the same line, nothing started', async () => {
      await open(mark({ at: Date.now() - 21 * 3_600_000 }));
      expect(text()).toContain(RAN_OUT);
      expect(starts()).toBe(0);
   });

   it('not for someone new', async () => {
      await open(null);
      expect(text()).toContain('Your full name');
      expect(text()).not.toContain(RAN_OUT);
   });
});
