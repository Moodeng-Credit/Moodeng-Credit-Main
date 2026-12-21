import { describe, expect, it } from 'vitest';

import { limitWhyView, parseLimitWhy, previewLimitWhy } from '@/lib/limitWhy';

describe('parseLimitWhy', () => {
   it('shows nothing for no answer or an unknown reason', () => {
      expect(parseLimitWhy(null)).toBeNull();
      expect(parseLimitWhy('top')).toBeNull();
      expect(parseLimitWhy({ reason: 'early' })).toBeNull();
   });

   it('reads the server numbers (numeric comes back as strings too)', () => {
      expect(parseLimitWhy({ reason: 'small', borrowed: '20.000000', limit: 40 })).toMatchObject({
         reason: 'small',
         borrowed: 20,
         limit: 40
      });
   });

   it('falls back to "check" when the small-loan numbers are missing or not small', () => {
      expect(parseLimitWhy({ reason: 'small', limit: 40 })?.reason).toBe('check');
      expect(parseLimitWhy({ reason: 'small', borrowed: 40, limit: 40 })?.reason).toBe('check');
   });
});

describe('limitWhyView', () => {
   it('at the top: show income, one button to /documents', () => {
      const view = limitWhyView({ reason: 'top' }, 'en');
      expect(view.button).toEqual({ label: 'Show my income', action: 'documents' });
      expect(view.body).toContain('Show your income');
      expect(view.art).toBe('/limit-why/top-v2.webp');
   });

   it('team top and check go to Messenger', () => {
      expect(limitWhyView({ reason: 'team_top' }, 'en').button?.action).toBe('messenger');
      expect(limitWhyView({ reason: 'check' }, 'fil').button?.action).toBe('messenger');
   });

   it('small loan names both amounts and has no button when games are closed', () => {
      const view = limitWhyView({ reason: 'small', borrowed: 20, limit: 40 }, 'en');
      expect(view.title).toBe('Borrow your full $40 to grow it');
      expect(view.body).toContain('$20');
      expect(view.body).not.toContain('Games');
      expect(view.button).toBeNull();
   });

   it('small loan offers games when they are open; at the top never does (games stop at the top)', () => {
      const small = limitWhyView({ reason: 'small', borrowed: 20, limit: 40 }, 'en', true);
      expect(small.button).toEqual({ label: 'Play now', action: 'play' });
      expect(small.body).toContain('Games can add a little too.');
      expect(limitWhyView({ reason: 'top' }, 'en', true).button?.action).toBe('documents');
   });

   it('never compares incomes or names a step size', () => {
      for (const reason of ['top', 'team_top', 'small', 'check'] as const) {
         for (const language of ['en', 'fil'] as const) {
            const view = limitWhyView({ reason, borrowed: 20, limit: 40 }, language, true);
            expect(`${view.title} ${view.body}`).not.toMatch(/\+\$|lower income|higher income|other people/i);
         }
      }
   });

   it('Filipino copy for Filipino', () => {
      expect(limitWhyView({ reason: 'top' }, 'fil').title).toBe('Nasa pinakamataas ka na sa ngayon');
   });
});

describe('previewLimitWhy', () => {
   it('gives sample answers', () => {
      expect(previewLimitWhy('small')).toMatchObject({ reason: 'small', borrowed: 20, limit: 40 });
      expect(previewLimitWhy('top')?.reason).toBe('top');
      expect(previewLimitWhy('nope')).toBeNull();
      expect(previewLimitWhy(null)).toBeNull();
   });
});
