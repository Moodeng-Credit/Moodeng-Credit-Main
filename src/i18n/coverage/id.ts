import { indonesianCoverageA } from '@/i18n/coverage/idA';
import { indonesianCoverageB } from '@/i18n/coverage/idB';
import { indonesianCoverageC } from '@/i18n/coverage/idC';
import { indonesianCoverageD } from '@/i18n/coverage/idD';
import { indonesianCoverageE } from '@/i18n/coverage/idE';
import { indonesianCoverageF } from '@/i18n/coverage/idF';
import { indonesianCoverageG } from '@/i18n/coverage/idG';
import { indonesianCoverageLanding } from '@/i18n/coverage/idLanding';
import { indonesianLadderGateClosed } from '@/i18n/coverage/ladderGateClosed';

export const screenCoverage: Record<string, string> = {
   // Staging's wording while the ladder gate is closed (ladderGateClosed.ts); every entry below wins.
   ...indonesianLadderGateClosed,
   ...indonesianCoverageA,
   ...indonesianCoverageB,
   ...indonesianCoverageC,
   ...indonesianCoverageD,
   ...indonesianCoverageE,
   ...indonesianCoverageF,
   ...indonesianCoverageG,
   ...indonesianCoverageLanding
};
