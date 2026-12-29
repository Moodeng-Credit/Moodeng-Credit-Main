import { ADMIN_ICONS, type AdminTab } from '@/app/admin/adminNav';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';

/** The page's own picture (the one it has in the menu) in front of its title. It hangs on the line and does not make it taller. */
export function PageIcon({ tab }: { tab: AdminTab }) {
   return (
      <span className="relative -top-0.5 -my-2 mr-2 inline-block align-middle">
         <BentoIcon eager name={ADMIN_ICONS[tab]} size={36} />
      </span>
   );
}
