import { createElement } from 'react';

import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';

import { SickAnswersView } from '@/components/funding/SickAnswersPanel';

import { filipinoScreenTranslations } from '@/i18n/screenTranslations';
import { isHealthAnswerUrl } from '@/lib/analytics/replayMasking';
import {
   clearSickAnswers,
   isVagueReason,
   keepSickAnswers,
   keptSickAnswers,
   mentionsSickness,
   nextSickQuestion,
   SICK_QUESTIONS,
   SICK_SUBTITLE,
   type SickAnswers,
   sickLevel,
   sickTitle,
   WHAT_HAPPENED
} from '@/lib/sickReason';
import SickStep from '@/views/dashboard/components/SickStep';

import * as server from '../../supabase/functions/_shared/sickReason';

const MIGRATION = readFileSync('supabase/migrations/20261215120000_loan_sick_answers.sql', 'utf8');
const WHAT_MIGRATION = readFileSync('supabase/migrations/20261216120000_loan_what_happened.sql', 'utf8');
const bad: SickAnswers = { who: 'parent', severity: 'hospital', more_costs: 'over_10k', payer: 'no_one' };

describe('does the reason mention illness?', () => {
   // Made-up reasons, in the ways people write them.
   it.each([
      'My aunt is hospitalized and I need to buy her medicine',
      'medicines for my baby',
      'For medical bills and other tests',
      'hospital bill for my father, I will repay from my work salary',
      'Doctor check-up for my mother before her next job',
      'Electric bill and meds',
      'Emergency, my son is sick',
      'My wife is ill and I need help',
      'Maintenance meds ng nanay ko',
      'Pambili ng gamot',
      'May sakit ang anak ko',
      'Medicine for my pregnancy',
      'My brother had surgery last week',
      'I need extra funds for additional lab tests and blood work.',
      'Ultrasound for my wife',
      'X-ray and dentist for my son'
   ])('asks: %s', (reason) => expect(mentionsSickness(reason)).toBe(true));
   it.each([
      'Uniform and books for hospital duty',
      'School hospital materials and emergency fund',
      'Medical requirements for my new job',
      'Fare to my work in a hospital',
      'Ill pay on time, for groceries',
      'I will use it for my store, operational capital',
      'Groceries and transport for the week',
      'Skill training fee',
      'Bills while waiting for my salary',
      'Laboratory fee for school',
      ''
   ])('does not ask: %s', (reason) => expect(mentionsSickness(reason)).toBe(false));
});

describe('does the reason only say "emergency"?', () => {
   // Made-up reasons, in the ways people write them.
   it.each([
      'I need this loan for an emergency expense.',
      'Emergency expenses - To cover unexpected financial needs.',
      'for paying unexpected bills thank you',
      'urgent personal expenses until my next pay cycle',
      'For emergency purposes and my daily expenses',
      'Biglaang gastos'
   ])('asks what happened: %s', (reason) => expect(isVagueReason(reason)).toBe(true));
   it.each([
      'Emergency, my son is sick', // the sick questions instead
      'Urgent roof repair after the typhoon',
      'Emergency: funeral of my uncle',
      'Unexpected rent increase',
      'Groceries and transport for the week',
      ''
   ])('does not: %s', (reason) => expect(isVagueReason(reason)).toBe(false));
   it('"Someone is sick" goes on to the sick questions; anything else ends it', () => {
      expect(nextSickQuestion({ what_happened: 'death', who: null })).toBeNull();
      expect(nextSickQuestion({ what_happened: 'sick', who: null })).toBe('who');
      expect(nextSickQuestion({ what_happened: 'sick', who: 'nobody' })).toBeNull();
   });
   it('the app, the alert and the database hold the same answers; every word in Filipino', () => {
      const values = WHAT_HAPPENED.options.map((o) => o.value);
      expect(Object.keys(server.SICK_WHAT_HAPPENED).sort()).toEqual([...values].sort());
      expect(WHAT_MIGRATION).toContain(`check (what_happened in (${values.map((v) => `'${v}'`).join(', ')}))`);
      for (const w of [WHAT_HAPPENED.title, ...WHAT_HAPPENED.options.map((o) => o.label)])
         expect(filipinoScreenTranslations[w], w).toBeTruthy();
   });
   it('kept with the reason like the sick answers', () => {
      clearSickAnswers();
      const a: SickAnswers = { what_happened: 'income', who: null, severity: null, more_costs: null, payer: null };
      keepSickAnswers('u1', 'Emergency', a);
      expect(keptSickAnswers('u1', 'emergency')).toEqual(a);
      clearSickAnswers();
   });
});

describe('the questions', () => {
   it('"No one is sick" ends them; anyone else answers all four', () => {
      expect(nextSickQuestion({})).toBe('who');
      expect(nextSickQuestion({ who: 'nobody' })).toBeNull();
      expect(nextSickQuestion({ who: 'me' })).toBe('severity');
      expect(nextSickQuestion(bad)).toBeNull();
      expect(sickTitle('severity', 'me')).toBe('How are you now?');
      expect(sickTitle('severity', 'child')).toBe('How are they now?');
   });
   it('every word has a Filipino translation', () => {
      const words = [SICK_SUBTITLE, 'How are you now?', ...SICK_QUESTIONS.flatMap((q) => [q.title, ...q.options.map((o) => o.label)])];
      for (const w of words) expect(filipinoScreenTranslations[w], w).toBeTruthy();
   });
   it('the app, the alert and the database hold the same answers', () => {
      const lists = { who: server.SICK_WHO, severity: server.SICK_SEVERITY, more_costs: server.SICK_COSTS, payer: server.SICK_PAYER };
      for (const q of SICK_QUESTIONS) {
         const values = q.options.map((o) => o.value);
         expect(Object.keys(lists[q.key]).sort()).toEqual([...values].sort());
         expect(MIGRATION).toContain(`check (${q.key} in (${values.map((v) => `'${v}'`).join(', ')}))`);
      }
   });
});

describe('how much cost is still ahead', () => {
   it('same level in the app and in the alert, for every combination', () => {
      const [who, sev, cost, pay] = SICK_QUESTIONS.map((q) => q.options.map((o) => o.value));
      for (const w of who)
         for (const severity of sev)
            for (const more_costs of cost)
               for (const payer of pay) {
                  const a = { who: w, severity, more_costs, payer };
                  expect(sickLevel(a)).toBe(server.sickLevel(a));
               }
   });
   it('a finished bill is low, big costs are high', () => {
      expect(sickLevel({ who: 'me', severity: 'better', more_costs: 'none', payer: 'no_one' })).toBe('low');
      expect(sickLevel({ who: 'parent', severity: 'long_term', more_costs: 'under_2k', payer: 'no_one' })).toBe('some');
      expect(sickLevel(bad)).toBe('high');
   });
});

describe('kept until the request is sent', () => {
   beforeEach(clearSickAnswers);
   it('for the same borrower and the same reason only', () => {
      keepSickAnswers('u1', 'Medicine for my mother', bad);
      expect(keptSickAnswers('u1', ' medicine for my mother ')).toEqual(bad);
      expect(keptSickAnswers('u2', 'Medicine for my mother')).toBeNull();
      expect(keptSickAnswers('u1', 'Hospital bill for my son')).toBeNull();
      clearSickAnswers();
      expect(keptSickAnswers('u1', 'Medicine for my mother')).toBeNull();
   });
});

describe('what the team sees', () => {
   it('one line under the request card', () => {
      expect(server.sickLine(bad)).toBe(
         '🩺 Someone is sick: their parent, in the hospital now · more costs over ₱10,000 · no one else is paying\n🔴 Big cost still ahead'
      );
      expect(server.sickLine({ who: 'nobody', severity: null, more_costs: null, payer: null })).toContain('no one is sick');
      expect(server.sickLine({ what_happened: 'death', who: null, severity: null, more_costs: null, payer: null })).toBe(
         '🆘 Their reason only says "emergency". What happened: a death in the family'
      );
      expect(server.sickLine({ ...bad, what_happened: 'sick' })).toMatch(/^🆘 .*someone is sick or hurt\n🩺 Someone is sick: their parent/);
   });
   const view = (info: Parameters<typeof SickAnswersView>[0]['info']) => renderToStaticMarkup(createElement(SickAnswersView, { info }));
   it('Fund popup: the answers, "No answers" when not asked, nothing for other reasons', () => {
      expect(view({ reason: 'Medicine for my mother', answers: bad })).toContain('Big cost still ahead');
      expect(view({ reason: 'Medicine for my mother', answers: null })).toContain('No answers');
      expect(view({ reason: 'Groceries', answers: null })).toBe('');
   });
   it('Fund popup: "What happened" for a reason that only says "emergency"', () => {
      expect(view({ reason: 'Emergency expenses', answers: null })).toContain('Ask what happened');
      const html = view({
         reason: 'Emergency expenses',
         answers: { what_happened: 'income', who: null, severity: null, more_costs: null, payer: null }
      });
      expect(html).toContain('I lost work or my pay is late');
      expect(html).not.toContain('Someone is sick');
      expect(html).not.toContain('cost');
      expect(view({ reason: 'Emergency expenses', answers: { ...bad, what_happened: 'sick' } })).toContain('Big cost still ahead');
   });
});

describe('never in a session recording', () => {
   it('the calls that carry the answers are dropped, others are not', () => {
      const base = 'https://x.supabase.co/rest/v1/rpc/';
      for (const fn of ['save_loan_sick_answers', 'admin_loan_sick_answers', 'admin_borrower_tier_panel'])
         expect(isHealthAnswerUrl(base + fn)).toBe(true);
      expect(isHealthAnswerUrl(base + 'why_now_card_info')).toBe(false);
   });
   it('the question card and the Fund box are blocked in both recorders', () => {
      const card = renderToStaticMarkup(createElement(SickStep, { onDone: () => undefined, onBack: () => undefined }));
      const box = renderToStaticMarkup(createElement(SickAnswersView, { info: { reason: 'Medicine', answers: bad } }));
      for (const html of [card, box]) {
         expect(html).toMatch(/^<div[^>]*ph-no-capture/);
         expect(html).toMatch(/^<div[^>]*data-clarity-mask="True"/);
      }
   });
});

describe('the alert action', () => {
   const svc = (rows: Record<string, unknown>) => ({
      from: (t: string) => {
         const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: rows[t] ?? null }) };
         return q;
      }
   });
   const run = async (rows: Record<string, unknown>) => {
      const sent: unknown[][] = [];
      const out = await server.sickFollowUp(svc(rows), 'loan-1', { send: async (...a) => sent.push(a), sleep: async () => undefined });
      return { out, sent };
   };
   it('replies under the team card', async () => {
      const { out, sent } = await run({ loan_sick_answers: bad, loan_request_cards: { chat_id: 'c', message_id: 7 } });
      expect(out).toEqual({ posted: 'reply' });
      expect(sent).toEqual([['c', server.sickLine(bad), 7]]);
   });
   it('no card: one line naming the request; no answers: nothing', async () => {
      const { sent } = await run({
         loan_sick_answers: bad,
         loans: { tracking_id: 'T1', loan_amount: 20 },
         telegram_bot_settings: { value: 'team' }
      });
      expect(sent[0][0]).toBe('team');
      expect(sent[0][1]).toContain('Request T1, $20');
      expect((await run({})).sent).toEqual([]);
   });
});

describe('the question card, tapped through', () => {
   const tapThrough = async (askWhatHappened: boolean, taps: string[]) => {
      const { act } = await import('react');
      const { createRoot } = await import('react-dom/client');
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      const el = document.createElement('div');
      document.body.appendChild(el);
      const done: SickAnswers[] = [];
      const root = createRoot(el);
      await act(async () =>
         root.render(createElement(SickStep, { askWhatHappened, onDone: (a) => done.push(a), onBack: () => undefined }))
      );
      const titles: string[] = [];
      for (const label of taps) {
         titles.push(el.querySelector('h3')?.textContent ?? '');
         const button = [...el.querySelectorAll('button[role="radio"]')].find((b) => b.textContent === label) as HTMLButtonElement;
         await act(async () => button.click());
      }
      await act(async () => root.unmount());
      el.remove();
      return { titles, done };
   };
   it('"What happened?" first; anything but sick is the end', async () => {
      const { titles, done } = await tapThrough(true, ['A death in the family']);
      expect(titles).toEqual(['What happened?']);
      expect(done).toEqual([{ what_happened: 'death', who: null, severity: null, more_costs: null, payer: null }]);
   });
   it('"Someone is sick or hurt" goes on to the four questions', async () => {
      const { titles, done } = await tapThrough(true, [
         'Someone is sick or hurt',
         'My parent',
         'In the hospital now',
         'Over ₱10,000',
         'No one, just me'
      ]);
      expect(titles[0]).toBe('What happened?');
      expect(titles[1]).toBe('Who is sick?');
      expect(done).toEqual([{ ...bad, what_happened: 'sick' }]);
   });
   it('a sick reason starts at "Who is sick?" as before', async () => {
      const { titles, done } = await tapThrough(false, ['No one is sick']);
      expect(titles).toEqual(['Who is sick?']);
      expect(done).toEqual([{ who: 'nobody', severity: null, more_costs: null, payer: null }]);
   });
});
