// Choppy answer audio test (owner, 2026-12-01: "Yes, run the test"). Some cheap phones' own noise filter cuts the
// pauses between words to total silence, so each word pops in and out. Half of the phones that record an answer
// turn that filter OFF (echo cancellation and gain control stay on); the other half record as before. We then
// compare how the two groups' clips sound.
//
// Server switch: telegram_bot_settings 'mic_filter_test' (on | off), read through public.mic_filter_test_on()
// once when the page loads (20261202130000_mic_filter_test). Off, not loaded yet, or any error = everyone records
// exactly as before (MIC_CONSTRAINTS). The group is per phone (localStorage), so a person keeps one group.
// Every recorded answer sends a PostHog "prescreen_step" event, step 'mic_test', with the group and the file path.
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { MIC_CONSTRAINTS } from '@/lib/videoRecorder';

export type MicGroup = 'filter_on' | 'filter_off';

const GROUP_KEY = 'moodeng_mic_test_group';

/** The microphone settings for a group. Pure. */
export const micConstraintsFor = (group: MicGroup | null): MediaTrackConstraints =>
   group === 'filter_off' ? { ...MIC_CONSTRAINTS, noiseSuppression: false } : MIC_CONSTRAINTS;

/** This phone's group: kept once picked, else picked 50/50 (random in [0, 1) below 0.5 = filter off). Pure apart from the store. */
export const pickGroup = (store: Pick<Storage, 'getItem' | 'setItem'> | null, roll: number): MicGroup => {
   try {
      const kept = store?.getItem(GROUP_KEY);
      if (kept === 'filter_on' || kept === 'filter_off') return kept;
   } catch {
      /* private mode: a group for this visit only */
   }
   const group: MicGroup = roll < 0.5 ? 'filter_off' : 'filter_on';
   try {
      store?.setItem(GROUP_KEY, group);
   } catch {
      /* not saved: fine */
   }
   return group;
};

let testOn = false;
let asked = false;

/** Ask the server once (page load). Never throws; off until it answers yes. */
export const loadMicFilterTest = () => {
   if (asked || typeof window === 'undefined') return;
   asked = true;
   void (async () => {
      try {
         const { data, error } = await getSupabaseBrowserClient().rpc('mic_filter_test_on');
         testOn = !error && data === true;
      } catch {
         testOn = false;
      }
   })();
};

/** The group for this recording (null = the test is off: record as before). Synchronous: safe inside a tap. */
export const currentMicGroup = (): MicGroup | null => {
   if (!testOn || typeof window === 'undefined') return null;
   let store: Storage | null = null;
   try {
      store = window.localStorage;
   } catch {
      store = null;
   }
   return pickGroup(store, Math.random());
};

// They recorded and our AI made out no words (2026-12-16: one phone recorded 5 muffled answers in a row with the
// noise filter on). The next recordings on this page use the OTHER setting: the same one would likely muffle her again.
let swapped = false;
/** Record with the other filter setting from now on (this page only). Safe to call again. */
export const swapMicFilter = () => {
   swapped = true;
};
/**
 * The microphone for this recording: its settings, the filter it uses, and its test group. A swapped recording is
 * in no group (null), so it never counts in the 50/50 test. Synchronous: safe inside a tap.
 */
export const micForRecording = (): { audio: MediaTrackConstraints; filter: MicGroup; group: MicGroup | null } => {
   const group = currentMicGroup();
   const usual: MicGroup = group ?? 'filter_on';
   const filter: MicGroup = !swapped ? usual : usual === 'filter_on' ? 'filter_off' : 'filter_on';
   return { audio: micConstraintsFor(filter), filter, group: swapped ? null : group };
};

/** For tests only. */
export const __setMicFilterTest = (on: boolean) => {
   testOn = on;
   asked = true;
   swapped = false;
};
