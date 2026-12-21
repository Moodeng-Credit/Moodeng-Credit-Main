import { describe, expect, it } from 'vitest';

import { __setMicFilterTest, currentMicGroup, micConstraintsFor, pickGroup } from '@/lib/micFilterTest';
import { MIC_CONSTRAINTS } from '@/lib/videoRecorder';

const memory = () => {
   const m = new Map<string, string>();
   return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe('choppy audio test (mic_filter_test)', () => {
   it('only the filter-off group changes the microphone, and only its noise filter', () => {
      expect(micConstraintsFor(null)).toEqual(MIC_CONSTRAINTS);
      expect(micConstraintsFor('filter_on')).toEqual(MIC_CONSTRAINTS);
      expect(micConstraintsFor('filter_off')).toEqual({ echoCancellation: true, noiseSuppression: false, autoGainControl: true });
   });
   it('splits 50/50 and a phone keeps its group', () => {
      const s = memory();
      expect(pickGroup(s, 0.2)).toBe('filter_off');
      expect(pickGroup(s, 0.9)).toBe('filter_off');
      expect(pickGroup(memory(), 0.7)).toBe('filter_on');
      expect(pickGroup(null, 0.1)).toBe('filter_off');
   });
   it('records as before while the switch is off', () => {
      __setMicFilterTest(false);
      expect(currentMicGroup()).toBeNull();
      __setMicFilterTest(true);
      expect(['filter_on', 'filter_off']).toContain(currentMicGroup());
      __setMicFilterTest(false);
   });
});
