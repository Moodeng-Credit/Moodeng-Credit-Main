import { useLocalization } from '@/i18n';
import { inviteLang, inviteText } from '@/views/referral/inviteRewardCopy';
import { useInviteReward } from '@/views/referral/useInviteReward';

function PandesalPerk() {
   const { locale } = useLocalization();
   return <>{inviteText(inviteLang(locale), 'perk')}</>;
}

/** "What you get for inviting" in the approval checklist: today's "$2 cash" line, or Pandesal when it is Pandesal. */
export default function InvitePerkText() {
   const reward = useInviteReward();
   if (reward.inviteReward === 'pandesal') return <PandesalPerk />;
   return (
      <>
         <b className="text-[#6b55f7]">$2 cash</b> for every friend who repays on time
      </>
   );
}
