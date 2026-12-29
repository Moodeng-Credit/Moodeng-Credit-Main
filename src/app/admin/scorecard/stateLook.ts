import { Circle, CircleCheck, CircleDot, CircleHelp, Clock3, Minus, OctagonAlert, TriangleAlert } from 'lucide-react';

import type { EvidenceState } from '@/app/admin/scorecard/evidenceRows';
import type { TileTone } from '@/app/admin/scorecard/StatTiles';

export type Look = { Icon: typeof Circle; tone?: 'good' | 'warn' | 'bad'; box: TileTone };

/** How each state looks: on the row, and on top of the window with its papers (PaperWindow.tsx). */
export const STATE_LOOK: Record<EvidenceState, Look> = {
   covered: { Icon: CircleCheck, tone: 'good', box: 'rice' },
   partly: { Icon: CircleDot, box: 'rice' },
   ask: { Icon: TriangleAlert, tone: 'warn', box: 'butter' },
   found: { Icon: OctagonAlert, tone: 'bad', box: 'blush' },
   missing: { Icon: Circle, box: 'white' },
   not_asked: { Icon: CircleHelp, box: 'white' },
   waiting: { Icon: Clock3, box: 'white' },
   not_needed: { Icon: Minus, box: 'white' }
};
