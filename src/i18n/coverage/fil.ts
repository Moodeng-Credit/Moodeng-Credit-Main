import { filipinoCoverageA } from '@/i18n/coverage/filA';
import { filipinoCoverageB } from '@/i18n/coverage/filB';
import { filipinoCoverageC } from '@/i18n/coverage/filC';
import { filipinoCoverageE } from '@/i18n/coverage/filE';
import { filipinoCoverageF } from '@/i18n/coverage/filF';
import { filipinoCoverageG } from '@/i18n/coverage/filG';
import { filipinoCoverageH } from '@/i18n/coverage/filH';
import { filipinoCoverageLanding } from '@/i18n/coverage/filLanding';
import { filipinoLadderGateClosed } from '@/i18n/coverage/ladderGateClosed';

export const screenCoverage: Record<string, string> = {
   // Staging's wording while the ladder gate is closed (ladderGateClosed.ts); every entry below wins.
   ...filipinoLadderGateClosed,
   ...filipinoCoverageA,
   ...filipinoCoverageB,
   ...filipinoCoverageC,
   ...filipinoCoverageE,
   ...filipinoCoverageF,
   ...filipinoCoverageG,
   ...filipinoCoverageH,
   ...filipinoCoverageLanding
};
