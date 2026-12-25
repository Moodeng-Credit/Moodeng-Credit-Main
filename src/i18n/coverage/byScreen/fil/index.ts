// Gathers the per-screen Filipino lists in this folder. Loaded with the rest of the language (see ../../fil.ts).
import { filAboutYou } from '@/i18n/coverage/byScreen/fil/aboutYou';
import { filAccount } from '@/i18n/coverage/byScreen/fil/account';
import { filAffiliate } from '@/i18n/coverage/byScreen/fil/affiliate';
import { filBoardRequest } from '@/i18n/coverage/byScreen/fil/boardRequest';
import { filCreator } from '@/i18n/coverage/byScreen/fil/creator';
import { filErrors } from '@/i18n/coverage/byScreen/fil/errors';
import { filGames } from '@/i18n/coverage/byScreen/fil/games';
import { filHelp } from '@/i18n/coverage/byScreen/fil/help';
import { filHome } from '@/i18n/coverage/byScreen/fil/home';
import { filIndonesia } from '@/i18n/coverage/byScreen/fil/indonesia';
import { filLender } from '@/i18n/coverage/byScreen/fil/lender';
import { filMisc } from '@/i18n/coverage/byScreen/fil/misc';
import { filPapers } from '@/i18n/coverage/byScreen/fil/papers';
import { filPublic } from '@/i18n/coverage/byScreen/fil/public';
import { filRepay } from '@/i18n/coverage/byScreen/fil/repay';
import { filScreen } from '@/i18n/coverage/byScreen/fil/screen';
import { filSignup } from '@/i18n/coverage/byScreen/fil/signup';
import { filWaiting } from '@/i18n/coverage/byScreen/fil/waiting';
import { filWithdraw } from '@/i18n/coverage/byScreen/fil/withdraw';

export const filipinoByScreen: Record<string, string> = {
   ...filAboutYou,
   ...filAccount,
   ...filAffiliate,
   ...filBoardRequest,
   ...filCreator,
   ...filErrors,
   ...filGames,
   ...filHelp,
   ...filHome,
   ...filIndonesia,
   ...filLender,
   ...filMisc,
   ...filPapers,
   ...filPublic,
   ...filRepay,
   ...filScreen,
   ...filSignup,
   ...filWaiting,
   ...filWithdraw
};
