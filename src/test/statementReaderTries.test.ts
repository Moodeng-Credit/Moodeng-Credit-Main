import { describe, expect, it } from 'vitest';

import { STATEMENT_READERS, STRIP_READERS, summaryText } from '@/app/admin/statementReaderSummary';

describe('Test lab statement photo reader: the readers, tries, cut off', () => {
   it('lists the readers, and only the two Gemini strip readers can be cut on either side', () => {
      expect(STATEMENT_READERS.map((r) => r.id)).toEqual([
         'current',
         'deepseek_single',
         'gemini_whole',
         'gemini_live',
         'gemini_ultra',
         'gemini_bands',
         'gemini_bands_2x',
         'gemini_lite_31',
         'gemini_lite_35',
         'deepseek_ocr',
         'deepseek_ocr_layout'
      ]);
      expect(STRIP_READERS).toEqual(['gemini_bands', 'gemini_bands_2x']);
   });

   it('shows tries and how each answer ended, and says plainly when an answer was cut off', () => {
      const base = { wall_seconds: 50, image_ms: 0, ai_calls: 2, cost_usd: 0.004, model: 'gemini-3.8-flash', error: null };
      const text = summaryText({ stats: { ...base, tries: 3, finish_reasons: ['STOP', 'MAX_TOKENS'], cut_off: true } });
      expect(text).toContain('Tries: 3 for 2 calls');
      expect(text).toContain('How each answer ended: STOP · MAX_TOKENS');
      expect(text).toContain("Cut off: yes: an answer hit the length limit, so that photo's rows are missing");
      const late = summaryText({ stats: { ...base, tries: 1, finish_reasons: ['STOP', null], cut_off: false } });
      expect(late).toContain('How each answer ended: STOP · no answer');
      expect(late).not.toContain('Cut off');
      // The older results (no tries recorded) read as before.
      expect(summaryText({ stats: base })).not.toContain('Tries');
   });
});
