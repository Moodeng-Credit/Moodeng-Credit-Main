// Which guides work (George, 2026-12-30: "lets just try it out"): what the guides on the loan form and /proof tell PostHog.
// Only ids of ours: never a name, a file, or a word they typed. The guides: @/lib/papersHowTo.
import posthog from 'posthog-js';

import type { GuideId, GuideWay, PickGroup, PickId } from '@/lib/papersHowTo';
import type { PaperCode, PaperId } from '@/lib/papersStep';

/** Where the guide is, and what was wrong with the paper. */
export type GuideAt = {
   place: 'loan_request' | 'proof' | 'documents' | 'send_link' | 'home';
   paper: PaperId;
   /** The fix card's code; web_pay = the ask on /proof that is not a paper row; payslips_before = nothing was sent yet; cant_get = "I can't get this". */
   code: PaperCode | 'web_pay' | 'payslips_before' | 'cant_get';
   variant: string;
};
type GuideEvents = {
   /** The guide is on the screen. step = the one it opened on (1 = the first), null = ways to choose from, none marked. */
   paper_guide_open: { guide: GuideId; step: number | null; steps: number; way?: GuideWay };
   /** They changed between the PDF and the screenshots; `way` = the one they start now. */
   paper_guide_way: { guide: GuideId; way: GuideWay };
   /** "Easier: get the PDF from …" on a fix card. */
   paper_easier_pdf: { guide: GuideId };
   /** This step was on the screen: once a step each time a guide opens. */
   paper_guide_step: { guide: GuideId; step: number; steps: number };
   /** The guide's one button. */
   paper_guide_send: { guide: GuideId; button: 'send' | 'password' };
   /** "Which app …?": pick null = it shows, else what they tapped. */
   paper_guide_pick: { group: PickGroup; pick: PickId | null };
};

export function trackGuide<E extends keyof GuideEvents>(event: E, at: GuideAt, props: GuideEvents[E]): void {
   try {
      const { place, paper, code, variant } = at;
      posthog.capture(event, { place, paper, code, variant, ...props });
   } catch {
      // Analytics unavailable: the guide still works.
   }
}
