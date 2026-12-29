import { type JSX } from 'react';

export default function CommunityHeroSection(): JSX.Element {
   return (
      <main className="lender-community-hero" role="main" aria-labelledby="community-heading">
         <section className="lender-community-hero__content" aria-label="Community information">
            <p className="lender-community-hero__kicker">Why lend</p>
            <h1 id="community-heading">Fund verified workers in the Philippines.</h1>
            <p>
               We start with virtual assistants, call center and BPO workers. A small loan can help with a bill before payday, and paying it
               back builds their credit record.
            </p>
            <span>Repayment is not guaranteed. Only fund an amount you can afford to lose.</span>
         </section>
      </main>
   );
}
