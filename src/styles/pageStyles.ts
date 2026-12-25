// The page stylesheets, all in the main CSS file and in the order they had before pages became separate files
// (2026-12-23). Two things depend on it:
//  - they come BEFORE globals.css, so Tailwind classes still win ties against them. A stylesheet that arrives with
//    its page is added last and would win instead, which quietly changes how pages look.
//  - some classes are used by pages that never imported the stylesheet themselves.
// A new page stylesheet can load with its own page. src/test/routeSplit.test.ts checks this list.
import '@/views/borrowerBenefits/styles/BorrowerBenefits.css';
import '@/views/blogs/MoodengBlogs.css';
import '@/views/academy/AcademyGuide.css';
import '@/views/creditLevelingGuide/CreditLevelingGuide.css';
import '@/components/papersGuide/papersGuide.css';
import '@/views/support/HowCreditLevelsWork.css';
import '@/views/support/PublicGuide.css';
import '@/views/support/WhyUsdc.css';
import '@/views/signup/styles/signup.css';
import '@/components/cards2/cards2.css';
import 'react-day-picker/dist/style.css';
import '@/views/lenderBenefits/styles/LenderBenefits.css';
import '@/components/creditRecord/recordSeal.css';
import '@/views/dashboard/components/requestStatus.css';
import '@/components/nextStep.css';
import '@/views/baseLessons/baseLessons.css';
import '@/views/withdraw/withdraw-theme.css';
