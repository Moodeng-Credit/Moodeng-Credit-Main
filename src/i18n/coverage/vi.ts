import { vietnameseLadderGateClosed } from '@/i18n/coverage/ladderGateClosed';
import { vietnameseCoverageA } from '@/i18n/coverage/viA';
import { vietnameseCoverageB } from '@/i18n/coverage/viB';
import { vietnameseCoverageC } from '@/i18n/coverage/viC';
import { vietnameseCoverageE } from '@/i18n/coverage/viE';
import { vietnameseCoverageF } from '@/i18n/coverage/viF';
import { vietnameseCoverageG } from '@/i18n/coverage/viG';
import { vietnameseCoverageLanding } from '@/i18n/coverage/viLanding';

export const screenCoverage: Record<string, string> = {
   // Staging's wording while the ladder gate is closed (ladderGateClosed.ts); every entry below wins.
   ...vietnameseLadderGateClosed,
   ...vietnameseCoverageA,
   ...vietnameseCoverageB,
   ...vietnameseCoverageC,
   ...vietnameseCoverageE,
   ...vietnameseCoverageF,
   ...vietnameseCoverageG,
   ...vietnameseCoverageLanding
};
