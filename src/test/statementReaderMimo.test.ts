import { describe, expect, it } from 'vitest';

import { CUTTING_READERS, MIMO_READERS, READER_CHOICES, STATEMENT_READERS, summaryText } from '@/app/admin/statementReaderSummary';

describe('Test lab statement photo reader: MiMo readers, tries, cut off', () => {
   it('lists the four MiMo readers under the first six, and the MiMo strips reader can be cut on either side', () => {
      expect(READER_CHOICES.map((r) => r.label)).toEqual([
         ...STATEMENT_READERS.map((r) => r.label),
         'MiMo Pro, whole photo',
         'MiMo Pro, whole photo, thinking on',
         'MiMo Flash, whole photo',
         'MiMo Pro, cut in strips'
      ]);
      expect(MIMO_READERS.map((r) => r.id)).toEqual(['mimo_pro', 'mimo_pro_thinking', 'mimo_flash', 'mimo_pro_strips']);
      expect(CUTTING_READERS).toEqual(['gemini_bands', 'gemini_bands_2x', 'mimo_pro_strips']);
   });

   it('shows tries and how each answer ended, and says plainly when an answer was cut off', () => {
      const base = { wall_seconds: 50, image_ms: 0, ai_calls: 2, cost_usd: 0.004, model: 'mimo-v2.6-pro', error: null };
      const text = summaryText({ stats: { ...base, tries: 3, finish_reasons: ['stop', 'length'], cut_off: true } });
      expect(text).toContain('Tries: 3 for 2 calls');
      expect(text).toContain('How each answer ended: stop · length');
      expect(text).toContain("Cut off: yes: an answer hit the length limit, so that photo's rows are missing");
      const late = summaryText({ stats: { ...base, tries: 1, finish_reasons: ['stop', null], cut_off: false } });
      expect(late).toContain('How each answer ended: stop · no answer');
      expect(late).not.toContain('Cut off');
      // The older results (no tries recorded) read as before.
      expect(summaryText({ stats: base })).not.toContain('Tries');
   });
});
