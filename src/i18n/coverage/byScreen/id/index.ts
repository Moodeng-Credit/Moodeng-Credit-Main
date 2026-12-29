// Gathers the per-screen Indonesian lists in this folder. Loaded with the rest of the language (see ../../id.ts).
import { idAboutYou } from '@/i18n/coverage/byScreen/id/aboutYou';
import { idAccount } from '@/i18n/coverage/byScreen/id/account';
import { idAffiliate } from '@/i18n/coverage/byScreen/id/affiliate';
import { idBoardRequest } from '@/i18n/coverage/byScreen/id/boardRequest';
import { idCreator } from '@/i18n/coverage/byScreen/id/creator';
import { idErrors } from '@/i18n/coverage/byScreen/id/errors';
import { idGames } from '@/i18n/coverage/byScreen/id/games';
import { idHelp } from '@/i18n/coverage/byScreen/id/help';
import { idHome } from '@/i18n/coverage/byScreen/id/home';
import { idIndonesia } from '@/i18n/coverage/byScreen/id/indonesia';
import { idInterview } from '@/i18n/coverage/byScreen/id/interview';
import { idLender } from '@/i18n/coverage/byScreen/id/lender';
import { idMisc } from '@/i18n/coverage/byScreen/id/misc';
import { idNextStep } from '@/i18n/coverage/byScreen/id/nextStep';
import { idPapers } from '@/i18n/coverage/byScreen/id/papers';
import { idPublic } from '@/i18n/coverage/byScreen/id/public';
import { idRepay } from '@/i18n/coverage/byScreen/id/repay';
import { idScreen } from '@/i18n/coverage/byScreen/id/screen';
import { idSignup } from '@/i18n/coverage/byScreen/id/signup';
import { idStatement } from '@/i18n/coverage/byScreen/id/statement';
import { idWaiting } from '@/i18n/coverage/byScreen/id/waiting';
import { idWithdraw } from '@/i18n/coverage/byScreen/id/withdraw';

export const indonesianByScreen: Record<string, string> = {
   ...idAboutYou,
   ...idAccount,
   ...idAffiliate,
   ...idBoardRequest,
   ...idCreator,
   ...idErrors,
   ...idGames,
   ...idHelp,
   ...idHome,
   ...idIndonesia,
   ...idInterview,
   ...idLender,
   ...idMisc,
   ...idNextStep,
   ...idPapers,
   ...idPublic,
   ...idRepay,
   ...idScreen,
   ...idSignup,
   ...idStatement,
   ...idWaiting,
   ...idWithdraw
};
