import { describe, expect, it } from 'vitest';

import { redLabels } from '@/app/admin/incomeDocRedLabel';

const gambling = { code: 'gambling', severity: 'red', detail: '🎰 Gambling in the history: test' };
const edited = { code: 'made_in_editor', severity: 'red', detail: 'test' };
const orange = { code: 'read_slips', severity: 'orange', detail: 'test' };

describe('redLabels', () => {
   it('gambling only: Gambling, no fraud', () => {
      expect(redLabels('red', [gambling])).toEqual({ fraud: false, gambling: true });
      expect(redLabels('red', [gambling, orange])).toEqual({ fraud: false, gambling: true });
   });
   it('gambling plus another red flag: both', () => {
      expect(redLabels('red', [gambling, edited])).toEqual({ fraud: true, gambling: true });
   });
   it('red without a gambling flag: fraud as before', () => {
      expect(redLabels('red', [edited])).toEqual({ fraud: true, gambling: false });
   });
   it('red with flags missing, empty or not an array: fraud as before', () => {
      for (const flags of [undefined, null, [], 'x', {}]) expect(redLabels('red', flags)).toEqual({ fraud: true, gambling: false });
   });
   it('not red: nothing', () => {
      for (const risk of ['green', 'orange', null, undefined]) expect(redLabels(risk, [gambling, edited])).toEqual({ fraud: false, gambling: false });
   });
});
