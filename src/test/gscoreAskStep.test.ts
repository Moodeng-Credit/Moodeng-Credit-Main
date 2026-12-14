// The loan form's GScore step as it is drawn: it must be answered (a screenshot, or "I don't have a GScore"), with
// no way to skip, and after three tries that could not be read they may go on. Static markup only (no taps here);
// what each try and each server reply leads to is in gscoreAsk.test.ts.
import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import GscoreAskStep from '@/views/dashboard/components/GscoreAskStep';

vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));

const draw = (props: Partial<Parameters<typeof GscoreAskStep>[0]> = {}) =>
   renderToStaticMarkup(createElement(GscoreAskStep, { language: 'en', onDone: () => undefined, ...props }));

describe('GscoreAskStep', () => {
   it('shows the ask, the how-to and the example, with two answers and no way to skip', () => {
      const html = draw();
      expect(html).toContain('data-testid="gscore-ask-ready"');
      expect(html).toContain('One more thing: your GScore');
      expect(html).toContain('approve you faster');
      expect(html).toContain('Open GCash');
      expect(html).toContain('data-testid="gscore-example"');
      expect(html).toContain('Send screenshot');
      expect(html).toContain('I don’t have a GScore');
      expect(html).not.toMatch(/skip|not now/i);
      // Pictures only, as the server's reader takes them.
      expect(html).toContain('accept="image/jpeg,image/png,image/webp"');
   });

   it('after a try that could not be read: the kind line, and they try again', () => {
      const html = draw({ startTries: 1 });
      expect(html).toContain('data-testid="gscore-ask-retry"');
      expect(html).toContain('I can’t read it');
      expect(html).toContain('Send screenshot');
   });

   it('after three tries: they may send the request, or still say they have none', () => {
      const html = draw({ startTries: 3 });
      expect(html).toContain('data-testid="gscore-ask-stuck"');
      expect(html).toContain('show it to us in your call');
      expect(html).toContain('Send my request');
      expect(html).not.toContain('Send screenshot');
      expect(html).toContain('I don’t have a GScore');
   });

   it('says "latest" when their last answer is old, and speaks Filipino when asked to', () => {
      expect(draw({ old: true })).toContain('Send your latest GScore');
      expect(draw({ language: 'fil' })).toContain('Wala akong GScore');
   });
});
