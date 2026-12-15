import { createElement } from 'react';

import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';

import { SickAnswersView } from '@/components/funding/SickAnswersPanel';

import { filipinoScreenTranslations } from '@/i18n/screenTranslations';
import { isHealthAnswerUrl } from '@/lib/analytics/replayMasking';
import {
   clearSickAnswers,
   keepSickAnswers,
   keptSickAnswers,
   mentionsSickness,
   nextSickQuestion,
   SICK_QUESTIONS,
   SICK_SUBTITLE,
   type SickAnswers,
   sickLevel,
   sickTitle
} from '@/lib/sickReason';
import SickStep from '@/views/dashboard/components/SickStep';

import * as server from '../../supabase/functions/_shared/sickReason';

const MIGRATION = readFileSync('supabase/migrations/20261215120000_loan_sick_answers.sql', 'utf8');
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
      'My brother had surgery last week'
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
      ''
   ])('does not ask: %s', (reason) => expect(mentionsSickness(reason)).toBe(false));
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
   });
   const view = (info: Parameters<typeof SickAnswersView>[0]['info']) => renderToStaticMarkup(createElement(SickAnswersView, { info }));
   it('Fund popup: the answers, "No answers" when not asked, nothing for other reasons', () => {
      expect(view({ reason: 'Medicine for my mother', answers: bad })).toContain('Big cost still ahead');
      expect(view({ reason: 'Medicine for my mother', answers: null })).toContain('No answers');
      expect(view({ reason: 'Groceries', answers: null })).toBe('');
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
