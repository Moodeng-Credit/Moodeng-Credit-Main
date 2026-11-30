// /spin and /spin/CODE for anyone not on the team (Moo-Spin retired for borrowers, spec 6s): a kind "This has moved"
// card with ONE purple button to Home, no wheel. With the campaign lucky try on for them, a campaign link still shows
// its post and question, and the right answer plays ONE lucky try (its result in the lucky try's own words).
import { useState } from 'react';

import { Link } from 'react-router-dom';

import { CAMPAIGN_LUCKY_TEXT, type CampaignLuckyResult, type LuckyCampaign, takeCampaignLuckyTry } from '@/lib/campaignLucky';
import { luckyTryLine } from '@/lib/chompRewards';
import { CONNECT_HIPPOS } from '@/views/dashboard/components/connectKit';

const PURPLE = 'linear-gradient(77.66deg, #9584ff 0.5%, #6b55f7 98.16%)';

export function CampaignLuckyCard({
   campaign,
   take = takeCampaignLuckyTry
}: {
   campaign: LuckyCampaign;
   take?: (code: string, answer: number | null) => Promise<CampaignLuckyResult>;
}) {
   const [busy, setBusy] = useState(false);
   const [line, setLine] = useState<string | null>(campaign.lucky ? luckyTryLine(campaign.lucky) : null);
   const [note, setNote] = useState<string | null>(null);
   const answer = async (choice: number | null) => {
      if (busy) return;
      setBusy(true);
      setNote(null);
      const r = await take(campaign.code, choice);
      setBusy(false);
      if (r.ok) setLine(luckyTryLine(r.lucky));
      else setNote(CAMPAIGN_LUCKY_TEXT[r.reason]);
   };
   return (
      <section
         className="flex flex-col gap-3 rounded-[24px] bg-white p-5 text-left shadow-[0_2px_10px_rgba(80,60,120,0.12)] dark:bg-[#1b1428]"
         data-testid="campaign-lucky"
      >
         <p className="text-[13px] font-bold uppercase tracking-wide text-[#6b55f7]">Read, then try your luck</p>
         <h2 className="text-[20px] font-extrabold leading-6 text-[#3b2f4a] dark:text-[#f5f0ff]">{campaign.title}</h2>
         {campaign.body ? (
            <p className="whitespace-pre-line text-[16px] leading-[22px] text-[#45556c] dark:text-[#cbbfdc]">{campaign.body}</p>
         ) : null}
         {campaign.videoUrl ? (
            <a href={campaign.videoUrl} target="_blank" rel="noreferrer" className="text-[16px] font-bold text-[#6b55f7] underline">
               Watch the video
            </a>
         ) : null}
         {line ? (
            <p className="text-[17px] font-bold text-[#2f7a3a]" role="status" data-testid="campaign-lucky-result">
               {line}
            </p>
         ) : campaign.question ? (
            <div className="flex flex-col gap-2">
               <p className="text-[17px] font-bold text-[#3b2f4a] dark:text-[#f5f0ff]">{campaign.question}</p>
               {campaign.options.map((option, i) => (
                  <button
                     key={option}
                     type="button"
                     disabled={busy}
                     onClick={() => void answer(i)}
                     className="min-h-[52px] rounded-[16px] border-2 border-[#7661f9] bg-[#f8f1ff] px-4 text-left text-[16px] font-semibold text-[#3b2f4a] disabled:opacity-60 dark:bg-[#241a36] dark:text-[#f5f0ff]"
                  >
                     {option}
                  </button>
               ))}
            </div>
         ) : (
            <button
               type="button"
               disabled={busy}
               onClick={() => void answer(null)}
               className="min-h-[48px] rounded-full text-[17px] font-bold text-white disabled:opacity-60"
               style={{ backgroundImage: PURPLE }}
            >
               I read it
            </button>
         )}
         {note ? (
            <p className="text-[15px] font-semibold text-[#7b6b8c]" role="status">
               {note}
            </p>
         ) : null}
      </section>
   );
}

export default function SpinMoved({ campaign = null }: { campaign?: LuckyCampaign | null }) {
   return (
      <main className="min-h-dvh bg-gradient-to-b from-[#f3ecff] via-[#faf7ff] to-white px-5 pb-10 pt-6 dark:from-[#211735] dark:via-[#171024] dark:to-[#100d17]">
         <div className="mx-auto flex w-full max-w-[420px] flex-col gap-4">
            {campaign ? <CampaignLuckyCard campaign={campaign} /> : null}
            <section
               className="flex flex-col items-center gap-3 rounded-[24px] bg-white p-6 text-center shadow-[0_2px_10px_rgba(80,60,120,0.12)] dark:bg-[#1b1428]"
               data-testid="spin-moved"
            >
               <img src={CONNECT_HIPPOS.approved} alt="" className="h-24 w-24 object-contain" />
               <h1 className="text-[24px] font-black leading-7 text-[#3b2f4a] dark:text-[#f5f0ff]">This has moved</h1>
               <p className="text-[16px] leading-[22px] text-[#45556c] dark:text-[#cbbfdc]">
                  At Moodeng, a spin now always means your credit limit. You’ll find it on Home.
               </p>
               <Link
                  to="/dashboard"
                  className="flex min-h-[48px] w-full items-center justify-center rounded-full text-[18px] font-bold text-white"
                  style={{ backgroundImage: PURPLE }}
               >
                  Go to Home
               </Link>
            </section>
         </div>
      </main>
   );
}
