import { filipinoByScreen } from '@/i18n/coverage/byScreen/fil';
import { filipinoCoverageA } from '@/i18n/coverage/filA';
import { filipinoCoverageAccount } from '@/i18n/coverage/filAccount';
import { filipinoCoverageB } from '@/i18n/coverage/filB';
import { filipinoCoverageC } from '@/i18n/coverage/filC';
import { filipinoCoverageDocuments } from '@/i18n/coverage/filDocuments';
import { filipinoCoverageE } from '@/i18n/coverage/filE';
import { filipinoCoverageF } from '@/i18n/coverage/filF';
import { filipinoCoverageG } from '@/i18n/coverage/filG';
import { filipinoCoverageGaps } from '@/i18n/coverage/filGaps';
import { filipinoCoverageH } from '@/i18n/coverage/filH';
import { filipinoCoverageI } from '@/i18n/coverage/filI';
import { filipinoCoverageLanding } from '@/i18n/coverage/filLanding';

export const screenCoverage: Record<string, string> = {
   ...filipinoCoverageA,
   ...filipinoCoverageB,
   ...filipinoCoverageC,
   ...filipinoCoverageE,
   ...filipinoCoverageF,
   ...filipinoCoverageG,
   ...filipinoCoverageH,
   ...filipinoCoverageI,
   ...filipinoCoverageDocuments,
   ...filipinoCoverageGaps,
   ...filipinoCoverageAccount,
   ...filipinoCoverageLanding,
   ...filipinoByScreen
};
