// The guide card a fix card opens: how to get the right paper out of the app they already sent from, open at the step that
// fixes what was wrong, with the dates filled in. The steps are the table's own (@/lib/statement/howto): only "30 days" in
// them becomes the days this person still has to send. SAMPLE: GCash only; every other app keeps the example sheet.
// The card: @/components/papersGuide/AppGuide.
import type { FaultVariant } from '@/lib/paperFaults';
import { dayMonthOf, type PapersLanguage, type SawApp } from '@/lib/papersStep';
import { HOWTO, type HowToPic, type HowToRoute, type HowToStep, type ProviderId } from '@/lib/statement/howto';
import { type DayRange, rangeWords } from '@/lib/twoMonths';

export type GuideStep = {
   pic: HowToPic;
   text: string;
   /** The step that fixes what was wrong: shown open. */
   fix: boolean;
   /** Only on the fix step: what the same screen asks before the dates. */
   first?: string;
   /** Only on the last step: the route's own note (how long the email takes). */
   note?: string;
};
export type AppGuideSpec = { app: SawApp; name: string; logo: string; steps: GuideStep[] };

/** The app's id in the how-to table: MariBank still has its old name there. */
export const howToId = (app: SawApp): Exclude<ProviderId, 'other'> => (app === 'maribank' ? 'seabank' : app);

const LOGOS: Partial<Record<SawApp, string>> = { gcash: '/bank-logos/gcash.webp' };
export const hasAppGuide = (app: SawApp | null): app is SawApp => app !== null && app in LOGOS;

/** "Pick the dates: 30 days" → "Pick 15 Dec to today". A step that names no days comes back unchanged. Pure. */
export function stepWithDays(text: string, range: DayRange, today: string, lang: PapersLanguage): string {
   const days = rangeWords(range, today, lang);
   const from = dayMonthOf(range.from);
   return lang === 'fil'
      ? text
           .replace(/Piliin ang petsa: (?:huling )?30 araw/, `Piliin ang ${days}`) // FIL: native check
           .replace(/hanggang makita ang 30 araw/, `hanggang makita ang ${from}`) // FIL: native check
           .replace(/ng huling 30 araw/, `mula ${days}`) // FIL: native check
      : text
           .replace(/Pick the dates: (?:last )?30 days/, `Pick ${days}`)
           .replace(/until you see 30 days/, `until you see ${from}`)
           .replace(/for the last 30 days/, `from ${days}`);
}

/** Two steps in a row on the same kind of screen are one line, so a guide is at most four. Pure. */
const joined = (steps: readonly HowToStep[], lang: PapersLanguage): Array<{ pic: HowToPic; text: string }> => {
   const out: Array<{ pic: HowToPic; text: string }> = [];
   for (const step of steps) {
      const last = out[out.length - 1];
      if (last && last.pic === step.pic) last.text = `${last.text}. ${step[lang]}`;
      else out.push({ pic: step.pic, text: step[lang] });
   }
   return out;
};

/**
 * The guide for one app and one fault, or null when there is none. One screen of a long list = the screenshots way, open at
 * "Load More"; anything else = the file way, open at the dates. Several holes = one file over all of them. Pure.
 */
export function appGuide(
   app: SawApp | null,
   variant: FaultVariant,
   days: { ranges: DayRange[]; today: string },
   lang: PapersLanguage
): AppGuideSpec | null {
   const logo = app ? LOGOS[app] : undefined;
   if (!app || !logo) return null;
   const routes: readonly HowToRoute[] = HOWTO[howToId(app)].routes;
   const shots = variant === 'one_screen';
   const route = routes.find((r) => (r.output === 'screenshots') === shots) ?? routes[0];
   const range = { from: days.ranges[0].from, to: days.ranges[days.ranges.length - 1].to };
   const lines = joined(route.steps, lang);
   const fixAt = lines.findIndex((s) => s.pic === 'range');
   const steps = lines.map((s, i): GuideStep => {
      const text = stepWithDays(s.text, range, days.today, lang);
      const note = i === lines.length - 1 && !shots && route.note ? { note: route.note[lang] } : {};
      if (i !== fixAt) return { pic: s.pic, text, fix: false, ...note };
      // "Check your email address. Pick 15 Dec to today": the dates are the big line, the rest stays above it.
      const cut = text.lastIndexOf('. ');
      return cut < 0
         ? { pic: s.pic, text, fix: true, ...note }
         : { pic: s.pic, text: text.slice(cut + 2), first: text.slice(0, cut), fix: true, ...note };
   });
   return { app, name: HOWTO[howToId(app)].name, logo, steps };
}

export const APP_GUIDE_COPY = {
   en: { from: (app: string) => `How to get it from ${app}`, now: 'Send it now', back: 'Back' },
   // FIL: native check
   fil: { from: (app: string) => `Paano ito kunin sa ${app}`, now: 'I-send na ngayon', back: 'Bumalik' }
} as const satisfies Record<PapersLanguage, unknown>;
