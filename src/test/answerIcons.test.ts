import { createElement as h } from 'react';

import { existsSync, readdirSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { ChoiceChips } from '@/components/aboutYou/moneyParts';

import IntakeCard from '@/app/screen/intake/IntakeCard';
import { HELPER_SHARES, HELPERS } from '@/lib/familyPeople';
import { BIZ_TYPES } from '@/lib/intake/business';
import { backupOptions, cardById, type CardId, type IntakeAnswers, OPTIONS, paybackOptions } from '@/lib/intake/cards';
import { ANSWER_ICONS, type AnswerIcons, answerIconSrc, BACKUP_ICONS, cardIcons, INCOME_ICONS, paybackIcons } from '@/lib/intake/icons';
import { PAY_LOANS } from '@/lib/payAnswers';
import { PAY_BANKS, PAY_WHEN, PAY_WHERE, PAY_WHO } from '@/lib/payRoute';

const ids = (list: readonly { id: string }[]) => list.map((o) => o.id);
const noop = () => undefined;
const card = (id: CardId, answers: IntakeAnswers, pictures: boolean) =>
   renderToStaticMarkup(
      h(IntakeCard, {
         card: id,
         answers,
         lang: 'en',
         pictures,
         onCommit: noop,
         onUpload: noop,
         onSkipUpload: noop,
         uploadState: 'idle',
         uploadError: null
      })
   );

describe('the pictures before the income answers', () => {
   it('every picture has its file, and no file is left over', () => {
      expect(readdirSync('public/icons/income').sort()).toEqual(INCOME_ICONS.map((n) => `${n}.webp`).sort());
      const logos = Object.values({ ...ANSWER_ICONS.banks, ...ANSWER_ICONS.lands }).filter((p) => p.startsWith('/'));
      for (const logo of logos) expect(existsSync(`public${answerIconSrc(logo)}`), logo).toBe(true);
   });

   // A question where one answer has no picture looks broken: all of them, or none.
   const lists: [string, readonly string[], AnswerIcons | undefined][] = [
      ...(
         ['work', 'famwho', 'famoften', 'famwhen', 'payday', 'worktime', 'billsby', 'mismatch', 'purpose', 'jobstart', 'lands'] as const
      ).map((id): [string, readonly string[], AnswerIcons | undefined] => [id, ids(OPTIONS[id]), cardIcons(id, {})]),
      ['mismatch2', ids(cardById('mismatch2')?.options?.({}) ?? []), cardIcons('mismatch2', {})],
      ['side', ids(OPTIONS.sidefrom), cardIcons('side', {})],
      ['debts', ids(OPTIONS.owe), cardIcons('debts', {})],
      ['biztype', ids(BIZ_TYPES), cardIcons('biztype', {})],
      ['payWhen', PAY_WHEN, ANSWER_ICONS.payWhen],
      ['payWho', PAY_WHO, ANSWER_ICONS.payWho],
      ['payWhere', PAY_WHERE, ANSWER_ICONS.lands],
      ['familyHelper', ['me', ...HELPERS], ANSWER_ICONS.familyHelper],
      ['familyShare', HELPER_SHARES, ANSWER_ICONS.familyShare],
      ['payLoans', [...PAY_LOANS, 'none'], ANSWER_ICONS.payLoans],
      ['banks', [...PAY_BANKS, 'other'], ANSWER_ICONS.banks]
   ];
   it.each(lists)('%s: every answer has one', (_name, answers, icons) => {
      expect(answers.length).toBeGreaterThan(1);
      for (const id of answers) expect(icons?.[id], id).toBeTruthy();
   });

   it.each(['job', 'sell', 'family'] as const)('pay back and backup, for %s', (work) => {
      const a: IntakeAnswers = { work, band: 'b10', side: { has: 'yes', from: ['sell'], amount: 1000 } };
      for (const id of ids(paybackOptions(a))) expect(paybackIcons(work)[id], id).toBeTruthy();
      for (const id of ids(backupOptions(a))) expect(BACKUP_ICONS[id], id).toBeTruthy();
      expect(cardIcons('payback', a)).toEqual(paybackIcons(work));
   });

   it('shows them with the card pictures on, silent for a screen reader, and none with them off', () => {
      const on = card('work', {}, true);
      expect(on.match(/<img alt=""[^>]*\/icons\/income\//g)).toHaveLength(OPTIONS.work.length);
      expect(on).toContain('I have a job');
      expect(card('work', {}, false)).not.toContain('<img');
      const debts: IntakeAnswers = { debts: { has: 'yes', who: ['app'], monthly: 1000, late: 'no' } };
      expect(card('debts', debts, true).match(/<img alt=""[^>]*\/icons\/income\//g)).toHaveLength(OPTIONS.owe.length);
   });

   it('amounts and plain yes or no stay words only', () => {
      for (const id of ['band', 'g2', 'people', 'late'] as const) expect(card(id, {}, true)).not.toContain('<img');
      const chips = renderToStaticMarkup(
         h(ChoiceChips, { label: 'Days', options: [{ id: 'a', text: 'One' }], value: null, onPick: noop, testId: 'x' } as Parameters<
            typeof ChoiceChips
         >[0])
      );
      expect(chips).not.toContain('<img');
   });
});
