// Gathers the per-screen Vietnamese lists in this folder. Loaded with the rest of the language (see ../../vi.ts).
import { viAboutYou } from '@/i18n/coverage/byScreen/vi/aboutYou';
import { viAccount } from '@/i18n/coverage/byScreen/vi/account';
import { viAffiliate } from '@/i18n/coverage/byScreen/vi/affiliate';
import { viBoardRequest } from '@/i18n/coverage/byScreen/vi/boardRequest';
import { viCreator } from '@/i18n/coverage/byScreen/vi/creator';
import { viErrors } from '@/i18n/coverage/byScreen/vi/errors';
import { viGames } from '@/i18n/coverage/byScreen/vi/games';
import { viHelp } from '@/i18n/coverage/byScreen/vi/help';
import { viHome } from '@/i18n/coverage/byScreen/vi/home';
import { viIndonesia } from '@/i18n/coverage/byScreen/vi/indonesia';
import { viInterview } from '@/i18n/coverage/byScreen/vi/interview';
import { viLender } from '@/i18n/coverage/byScreen/vi/lender';
import { viMisc } from '@/i18n/coverage/byScreen/vi/misc';
import { viNextStep } from '@/i18n/coverage/byScreen/vi/nextStep';
import { viPapers } from '@/i18n/coverage/byScreen/vi/papers';
import { viPublic } from '@/i18n/coverage/byScreen/vi/public';
import { viRepay } from '@/i18n/coverage/byScreen/vi/repay';
import { viScreen } from '@/i18n/coverage/byScreen/vi/screen';
import { viSignup } from '@/i18n/coverage/byScreen/vi/signup';
import { viStatement } from '@/i18n/coverage/byScreen/vi/statement';
import { viWaiting } from '@/i18n/coverage/byScreen/vi/waiting';
import { viWithdraw } from '@/i18n/coverage/byScreen/vi/withdraw';

export const vietnameseByScreen: Record<string, string> = {
   ...viAboutYou,
   ...viAccount,
   ...viAffiliate,
   ...viBoardRequest,
   ...viCreator,
   ...viErrors,
   ...viGames,
   ...viHelp,
   ...viHome,
   ...viIndonesia,
   ...viInterview,
   ...viLender,
   ...viMisc,
   ...viNextStep,
   ...viPapers,
   ...viPublic,
   ...viRepay,
   ...viScreen,
   ...viSignup,
   ...viStatement,
   ...viWaiting,
   ...viWithdraw
};
