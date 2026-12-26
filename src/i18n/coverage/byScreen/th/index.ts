// Gathers the per-screen Thai lists in this folder. Loaded with the rest of the language (see ../../th.ts).
import { thAboutYou } from '@/i18n/coverage/byScreen/th/aboutYou';
import { thAccount } from '@/i18n/coverage/byScreen/th/account';
import { thAffiliate } from '@/i18n/coverage/byScreen/th/affiliate';
import { thBoardRequest } from '@/i18n/coverage/byScreen/th/boardRequest';
import { thCreator } from '@/i18n/coverage/byScreen/th/creator';
import { thErrors } from '@/i18n/coverage/byScreen/th/errors';
import { thGames } from '@/i18n/coverage/byScreen/th/games';
import { thHelp } from '@/i18n/coverage/byScreen/th/help';
import { thHome } from '@/i18n/coverage/byScreen/th/home';
import { thIndonesia } from '@/i18n/coverage/byScreen/th/indonesia';
import { thInterview } from '@/i18n/coverage/byScreen/th/interview';
import { thLender } from '@/i18n/coverage/byScreen/th/lender';
import { thMisc } from '@/i18n/coverage/byScreen/th/misc';
import { thNextStep } from '@/i18n/coverage/byScreen/th/nextStep';
import { thPapers } from '@/i18n/coverage/byScreen/th/papers';
import { thPublic } from '@/i18n/coverage/byScreen/th/public';
import { thRepay } from '@/i18n/coverage/byScreen/th/repay';
import { thScreen } from '@/i18n/coverage/byScreen/th/screen';
import { thSignup } from '@/i18n/coverage/byScreen/th/signup';
import { thStatement } from '@/i18n/coverage/byScreen/th/statement';
import { thWaiting } from '@/i18n/coverage/byScreen/th/waiting';
import { thWithdraw } from '@/i18n/coverage/byScreen/th/withdraw';

export const thaiByScreen: Record<string, string> = {
   ...thAboutYou,
   ...thAccount,
   ...thAffiliate,
   ...thBoardRequest,
   ...thCreator,
   ...thErrors,
   ...thGames,
   ...thHelp,
   ...thHome,
   ...thIndonesia,
   ...thInterview,
   ...thLender,
   ...thMisc,
   ...thNextStep,
   ...thPapers,
   ...thPublic,
   ...thRepay,
   ...thScreen,
   ...thSignup,
   ...thStatement,
   ...thWaiting,
   ...thWithdraw
};
