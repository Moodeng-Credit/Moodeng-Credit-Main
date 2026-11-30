import { useLocalization } from '@/i18n';
import { inviteLang, inviteText } from '@/views/referral/inviteRewardCopy';
import { useInviteReward } from '@/views/referral/useInviteReward';

function PandesalEarn() {
   const { locale } = useLocalization();
   return <>{inviteText(inviteLang(locale), 'earnLabel')}</>;
}

/**
 * The "Earn $… per friend" entry lines (Account menu, Request Board card): exactly the screen's own words in
 * cash mode (`cash`), "Earn Pandesal per friend" when the invite reward is Pandesal for this person.
 */
export default function InviteEarnLabel({ cash }: { cash: string }) {
   const reward = useInviteReward();
   return reward.inviteReward === 'pandesal' ? <PandesalEarn /> : <>{cash}</>;
}
