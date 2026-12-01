import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import LimitStaysCard, { LIMIT_GRACE_COPY, LIMIT_LATE_COPY, limitNoticeKind } from '@/views/dashboard-v2/components/LimitStaysCard';

// public.my_limit_notice (2026-11-30) answers {"show", "limit", "since", "late", "late_since"}. "late" = their
// last full-limit loan was paid after its due day, so the limit did not grow this time. It is its own short
// notice; "show" (repaid too early / reset) keeps its card. Made-up values.

vi.mock('@tanstack/react-query', async (importOriginal) => ({
   ...(await importOriginal<typeof import('@tanstack/react-query')>()),
   useQuery: () => ({ data: undefined }),
   useQueryClient: () => ({})
}));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc: async () => ({ data: null, error: null }) }) }));
vi.mock('@/lib/inAppBrowser', () => ({ detectInAppBrowser: () => ({ os: 'ios' }) }));

const words = (markup: string) =>
   markup
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#x27;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();

describe('which limit notice shows', () => {
   it('nothing to say: no notice (also signed out, loading, or a failed read)', () => {
      expect(limitNoticeKind(undefined)).toBeNull();
      expect(limitNoticeKind(null)).toBeNull();
      expect(limitNoticeKind({ show: false, late: false })).toBeNull();
      expect(limitNoticeKind({ show: false })).toBeNull();
   });
   it('paid late: the late notice; repaid too early: the older card', () => {
      expect(limitNoticeKind({ show: false, limit: 15, late: true, late_since: '2026-12-20T03:00:00+00:00' })).toBe('late');
      expect(limitNoticeKind({ show: true, limit: 15, since: '2026-12-20T03:00:00+00:00', late: false, late_since: null })).toBe('stays');
      // An answer from before the new keys: unchanged.
      expect(limitNoticeKind({ show: true, limit: 15 })).toBe('stays');
   });
   it('only strictly true counts', () => {
      for (const late of ['true', 1, null, undefined] as unknown[]) {
         expect(limitNoticeKind({ show: false, late: late as boolean })).toBeNull();
      }
   });
   it('both at once: the later repayment is the news; times that cannot be compared: the late one', () => {
      const both = { show: true, limit: 15, late: true };
      expect(limitNoticeKind({ ...both, since: '2026-12-01T03:00:00+00:00', late_since: '2026-12-20T03:00:00.123456+00:00' })).toBe('late');
      expect(limitNoticeKind({ ...both, since: '2026-12-21T03:00:00.123456+00:00', late_since: '2026-12-20T03:00:00+00:00' })).toBe(
         'stays'
      );
      expect(limitNoticeKind({ ...both, since: null, late_since: '2026-12-20T03:00:00+00:00' })).toBe('late');
      expect(limitNoticeKind({ ...both })).toBe('late');
   });
});

describe('the "paid late" notice', () => {
   it('the words, in English and Filipino', () => {
      expect(LIMIT_LATE_COPY.en.title).toBe('Paid late, so your limit did not grow this time.');
      expect(LIMIT_LATE_COPY.en.body).toBe('Pay on time next time and it can grow.');
      expect(LIMIT_LATE_COPY.fil.title).toBe('Late ang bayad, kaya hindi lumaki ang limit mo ngayon.');
      expect(LIMIT_LATE_COPY.fil.body).toBe('Magbayad on time sa susunod at puwede itong lumaki.');
   });
   it('renders as its own short card: two lines, no button, no amount', () => {
      const markup = renderToStaticMarkup(createElement(LimitStaysCard, { language: 'en', preview: true, previewLate: true }));
      expect(words(markup)).toBe('Paid late, so your limit did not grow this time. Pay on time next time and it can grow.');
      expect(markup).toContain('data-testid="limit-late-notice"');
      expect(markup).not.toMatch(/<a |<button|\$\d/);
      expect(words(renderToStaticMarkup(createElement(LimitStaysCard, { language: 'fil', preview: true, previewLate: true })))).toBe(
         'Late ang bayad, kaya hindi lumaki ang limit mo ngayon. Magbayad on time sa susunod at puwede itong lumaki.'
      );
   });
   it('repaid too early ("stays"): the "Repaid early, play to grow" card with ONE gold Play now (2026-12-02)', () => {
      const markup = renderToStaticMarkup(createElement(LimitStaysCard, { language: 'en', preview: true }));
      expect(words(markup)).toBe(
         "Repaid early 🎉 Your limit doesn't jump yet, but you can grow it: play today's games and spins to earn Pandesal and small raises. Play now"
      );
      expect(markup).toContain('data-testid="early-repay-play-card"');
      expect(markup).toContain('href="/game"');
      expect(markup).not.toContain('limit-late-notice');
      expect(markup).not.toMatch(/Messenger|\$\d/);
      expect(words(renderToStaticMarkup(createElement(LimitStaysCard, { language: 'fil', preview: true })))).toMatch(
         /^Maagang nabayaran 🎉 .* Maglaro na$/
      );
   });
   it('says nothing about a tier, an amount per step, or other borrowers', () => {
      expect(JSON.stringify(LIMIT_LATE_COPY)).not.toMatch(/\btier\b|STARTER|CORE|GROWTH|PRIME|NO LOAN|\$\d|₱|level \d|others/i);
   });
});

// Since 2026-12-01 (migration 20261201180000, gate open): "grace": true / "grace_since" (sent only when true):
// their latest repayment was late but within 48 hours after the end of the due day, so the limit grew HALF
// the usual step. The server leaves such a loan out of "late".
describe('the "paid a little late" (48-hour grace) notice', () => {
   it('grace alone: the grace notice; only strictly true counts; an answer without the key never shows it', () => {
      expect(limitNoticeKind({ show: false, late: false, grace: true, grace_since: '2026-12-20T03:00:00+00:00' })).toBe('grace');
      for (const grace of ['true', 1, null, undefined, false] as unknown[]) {
         expect(limitNoticeKind({ show: false, late: false, grace: grace as boolean })).toBeNull();
      }
   });
   it('with another notice: the later repayment wins; times that cannot be compared: late, then grace, then stays', () => {
      expect(
         limitNoticeKind({ show: false, late: true, late_since: '2026-12-01T00:00:00Z', grace: true, grace_since: '2026-12-20T00:00:00Z' })
      ).toBe('grace');
      expect(
         limitNoticeKind({ show: false, late: true, late_since: '2026-12-21T00:00:00Z', grace: true, grace_since: '2026-12-20T00:00:00Z' })
      ).toBe('late');
      expect(limitNoticeKind({ show: true, since: '2026-12-25T00:00:00Z', grace: true, grace_since: '2026-12-20T00:00:00Z' })).toBe(
         'stays'
      );
      expect(limitNoticeKind({ show: true, since: '2026-12-01T00:00:00Z', grace: true, grace_since: '2026-12-20T00:00:00Z' })).toBe(
         'grace'
      );
      expect(limitNoticeKind({ show: true, grace: true })).toBe('grace');
      expect(limitNoticeKind({ show: false, late: true, grace: true })).toBe('late');
   });
   it('the words, in English and Filipino (Filipino marked for a native check)', () => {
      expect(LIMIT_GRACE_COPY.en.title).toBe('You paid a little late, so your Moodeng grew half as much this time.');
      expect(LIMIT_GRACE_COPY.fil.title.length).toBeGreaterThan(0);
      const markup = renderToStaticMarkup(createElement(LimitStaysCard, { language: 'en', preview: true, previewGrace: true }));
      expect(words(markup)).toBe(`${LIMIT_GRACE_COPY.en.title} ${LIMIT_GRACE_COPY.en.body}`);
      expect(markup).toContain('data-testid="limit-grace-notice"');
      expect(markup).not.toMatch(/<a |<button|\$\d/);
      expect(JSON.stringify(LIMIT_GRACE_COPY)).not.toMatch(/\btier\b|STARTER|CORE|GROWTH|PRIME|NO LOAN|\$\d|₱|level \d|others|48/i);
   });
});
