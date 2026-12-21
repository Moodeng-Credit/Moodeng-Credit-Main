import { type ReactNode, StrictMode, useState } from 'react';

import { createRoot } from 'react-dom/client';

import AtTopCard from '@/components/cards2/AtTopCard';
import { cards2Copy } from '@/components/cards2/copy';
import EarlyPayerCard from '@/components/cards2/EarlyPayerCard';
import EarnCard from '@/components/cards2/EarnCard';
import FeeLineCard from '@/components/cards2/FeeLineCard';
import LimitGrewCard, { type LimitGrewView } from '@/components/cards2/LimitGrewCard';
import ShareCard from '@/components/cards2/ShareCard';
import { shareInvite } from '@/components/cards2/shareInvite';
import SpinCard from '@/components/cards2/SpinCard';
import SpinRestingCard from '@/components/cards2/SpinRestingCard';

import { useLocalization } from '@/i18n';
import { shortDollars } from '@/lib/feeDiscount';
import { whichLoanView } from '@/lib/whichLoan';
import { FIRST_LADDER_SLICE_VALUES } from '@/views/dashboard-v2/components/LimitSpinWheel';
import { getLostSpinView, tierWheelSlices } from '@/views/dashboard-v2/limitSpinDisplay';
import WhichLoanCard from '@/views/dashboard/components/WhichLoanCard';

import './harness.css';

// Made-up props only. Each card sits in a [data-h] box the Playwright pass looks at.

const Box = ({ id, children }: { id: string; children: ReactNode }) => (
   <div data-h={id}>
      <p className="h-lab">{id}</p>
      {children}
   </div>
);

function ClaimDemo() {
   const { locale } = useLocalization();
   const copy = cards2Copy(locale);
   const [view, setView] = useState<LimitGrewView>({
      kind: 'claim',
      amount: 10,
      title: copy.earned(10),
      button: copy.claim(10),
      busy: false,
      error: null
   });
   const [closed, setClosed] = useState(false);
   if (closed) return <p data-testid="claim-closed">closed</p>;
   return (
      <LimitGrewCard
         view={view}
         top={45}
         copy={copy}
         onClaim={() => setView({ kind: 'claimed', from: 15, to: 25, line: `New limit: $25` })}
         onNice={() => setClosed(true)}
      />
   );
}

function SpinDemo(props: {
   amount: number;
   toLimit: number;
   ceiling: number;
   own?: number[];
   lost?: boolean;
   teaser?: boolean;
   bonus?: number;
}) {
   const { locale } = useLocalization();
   const [key, setKey] = useState(0);
   const lost = props.lost ? getLostSpinView({ notches: 2, notchesFor: 5, sureWaiting: false, locale }) : null;
   return (
      <div>
         <SpinCard
            key={key}
            copy={cards2Copy(locale)}
            amount={props.amount}
            bonus={props.bonus}
            toLimit={props.toLimit}
            ceiling={props.ceiling}
            sliceValues={props.own ? tierWheelSlices(props.own, props.amount) : null}
            fallbackSlices={FIRST_LADDER_SLICE_VALUES}
            teaser={props.teaser ?? false}
            lost={lost}
            sharkOffer={!props.own}
            onDone={() => {
               setKey((k) => k + 1);
               return true;
            }}
         />
      </div>
   );
}

function App() {
   const { locale } = useLocalization();
   const copy = cards2Copy(locale);
   const noop = () => undefined;
   return (
      <div className="h-wrap">
         <Box id="A1">
            <ClaimDemo />
         </Box>
         <Box id="A2-b2">
            <AtTopCard copy={copy} variant="steps" limit={60} banked={2} showIncome onIncome={noop} onLater={noop} />
         </Box>
         <Box id="B4-b0">
            <AtTopCard copy={copy} variant="flag" limit={35} banked={0} showIncome onIncome={noop} onLater={noop} />
         </Box>
         <Box id="B4-b5">
            <AtTopCard copy={copy} variant="flag" limit={35} banked={5} showIncome={false} onIncome={noop} onLater={noop} />
         </Box>
         <Box id="B1-own">
            <SpinDemo amount={2} toLimit={17} ceiling={25} own={[1, 2]} />
         </Box>
         <Box id="B1-first">
            <SpinDemo amount={5} toLimit={20} ceiling={35} bonus={0} />
         </Box>
         <Box id="B2-lost">
            <SpinDemo amount={0} toLimit={15} ceiling={25} own={[1, 2]} lost />
         </Box>
         <Box id="B3">
            <SpinRestingCard copy={copy} wait="countdown" label={locale === 'fil' ? 'Biy, Dis 4' : 'Fri, Dec 4'} bonus onPlay={noop} />
         </Box>
         <Box id="C1">
            <EarlyPayerCard amount={1} copy={copy} />
         </Box>
         <Box id="D1">
            <EarnCard
               copy={copy}
               rewardUsd={2}
               bonusEvery={10}
               bonusUsd={20}
               stamps={3}
               link="https://moodeng.app/invite/SAMPLE00000"
               onShare={() =>
                  shareInvite({
                     copy,
                     code: 'SAMPLE00000',
                     link: 'https://moodeng.app/invite/SAMPLE00000',
                     caption: 'Join me https://moodeng.app/invite/SAMPLE00000'
                  })
               }
            />
         </Box>
         <Box id="D2">
            <ShareCard copy={copy} code="SAMPLE00000" />
         </Box>
         <Box id="E1">
            <WhichLoanCard view={whichLoanView({ amount: 20, full: 'grow' }, locale === 'fil' ? 'fil' : 'en')} onChoose={noop} />
         </Box>
         <Box id="E3">
            <WhichLoanCard view={whichLoanView({ amount: 35, full: 'top' }, locale === 'fil' ? 'fil' : 'en')} onChoose={noop} />
         </Box>
         <Box id="F1">
            <div className="rounded-[20px] bg-white p-3">
               <FeeLineCard fee={2} feeToPay={1} off={1} copy={copy} format={shortDollars} />
            </div>
         </Box>
      </div>
   );
}

createRoot(document.getElementById('root') as HTMLElement).render(
   <StrictMode>
      <App />
   </StrictMode>
);
