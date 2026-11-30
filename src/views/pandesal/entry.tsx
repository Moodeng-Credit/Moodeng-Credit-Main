// The ways into the bakery and the hub, for the existing screens (dashboard, paid screen, limit card, a missed
// spin). Light on purpose: no page code, no CSS, no art beyond one roll, so the dashboard chunk does not pull the
// bakery in. Each one reads my_pandesal once (useEntryState) and renders NOTHING while it loads, when the read
// fails, or when its server switch is off: the host screen's markup is then exactly what it was.
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { useLocalization } from '@/i18n';
import { useEntryState } from '@/views/pandesal/apiContext';
import { PDL_ART } from '@/views/pandesal/art';
import { chipView, SHELF_DOLLARS } from '@/views/pandesal/bakeryModel';
import { bt, ht, money, pdlLang } from '@/views/pandesal/strings';

export const BAKERY_PATH = '/bakery';
export const WAIT_HUB_PATH = '/while-you-wait';

/** Dashboard: the Pandesal basket chip "42 · Trade" with a "+$1 ready" / "Claim" badge. */
export function PandesalBasketChip({ className = '' }: { className?: string }) {
   const { locale } = useLocalization();
   const navigate = useNavigate();
   const chip = chipView(useEntryState(), pdlLang(locale));
   if (!chip) return null;
   return (
      <div className={`flex justify-end ${className}`} data-testid="pandesal-chip-row">
         <button
            type="button"
            onClick={() => navigate(BAKERY_PATH)}
            aria-label={chip.aria}
            data-testid="pandesal-chip"
            className="relative inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border-2 border-[#d9b77c] bg-[#fff4dc] py-1 pl-2 pr-3 text-[15px] font-extrabold text-[#5a3a12] shadow-[0_3px_0_#d9b77c] transition-transform active:translate-y-[2px] active:shadow-[0_1px_0_#d9b77c]"
         >
            <img src={PDL_ART('roll')} alt="" className="h-[21px] w-[26px] object-contain" draggable={false} />
            <span>{chip.label}</span>
            {chip.badge ? (
               <span
                  className="absolute -right-1.5 -top-3.5 rounded-full border-2 border-white bg-[#ffd34d] px-1.5 py-px text-[11px] font-black text-[#5b3a06] shadow-[0_1px_0_#9a6a12]"
                  data-badge={chip.badgeKind ?? undefined}
               >
                  {chip.badge}
               </span>
            ) : null}
         </button>
      </div>
   );
}

const QUIET_LINK =
   'inline-flex min-h-[44px] items-center justify-center px-2 text-[15px] font-semibold text-[#6010D2] underline underline-offset-[3px] dark:text-[#C4B8FF]';

/** Paid screen: "Visit the bakery", a secondary link (the limit Claim card stays the main button). */
export function BakeryVisitLink({ enabled = true }: { enabled?: boolean }) {
   const { locale } = useLocalization();
   const entry = useEntryState(enabled);
   if (!entry?.bakery) return null;
   return (
      <Link to={BAKERY_PATH} className={QUIET_LINK} data-testid="bakery-visit-link">
         {bt(pdlLang(locale), 'visit')}
      </Link>
   );
}

/** Limit card: the quiet "Want +$1? Trade Pandesal". */
export function TradePandesalLink() {
   const { locale } = useLocalization();
   const entry = useEntryState();
   if (!entry?.bakery) return null;
   return (
      <Link to={BAKERY_PATH} className={`${QUIET_LINK} self-start px-0 text-[14px]`} data-testid="trade-pandesal-link">
         {bt(pdlLang(locale), 'want', { a: money(SHELF_DOLLARS) })}
      </Link>
   );
}

/**
 * A missed spin (spec 6q): with the hub on, the wheel's one button becomes "While you wait" and hands off to the
 * hub, which opens on the bar with the notch this spin just filled. `before` runs first (the wheel marks the
 * spin seen); the hand-off happens only when it answers true. Hub off / unknown: `children` exactly as before.
 */
type HandoffRender = (go: { label: string; onGo: (before: () => Promise<boolean>) => Promise<void> }) => ReactNode;

function WhileYouWaitButton({ render }: { render: HandoffRender }) {
   const { locale } = useLocalization();
   const navigate = useNavigate();
   return (
      <>
         {render({
            label: ht(pdlLang(locale), 'wyw'),
            onGo: async (before) => {
               if (await before()) navigate(WAIT_HUB_PATH, { state: { from: 'spin' } });
            }
         })}
      </>
   );
}

export function WhileYouWaitGate({ children, render }: { children: ReactNode; render: HandoffRender }) {
   const entry = useEntryState();
   if (!entry?.hub) return <>{children}</>;
   return <WhileYouWaitButton render={render} />;
}

/** The wheel's hook: inactive (any spin that was not missed) = `children` untouched, with no read at all. */
export function LostSpinHandoff({
   active,
   children,
   render
}: {
   active: boolean;
   children: ReactNode;
   render: HandoffRender;
}) {
   return active ? <WhileYouWaitGate render={render}>{children}</WhileYouWaitGate> : <>{children}</>;
}
