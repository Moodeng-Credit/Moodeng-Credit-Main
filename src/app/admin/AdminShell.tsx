'use client';

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { ChevronDown, Ellipsis, House, Landmark, type LucideIcon, Menu, ShieldAlert, TrendingUp, UserCheck, Users, X } from 'lucide-react';

// The admin panel's frame, modelled on Stripe / Linear: a sidebar of work areas, each dropping down to
// its tools (hover on a computer, tap on a phone), so you can see what's inside every area without
// opening it. The open area stays dropped down. Tools can show a count of items waiting
// ("Requests 3"), and each area remembers the tool you last used.

export type AdminNavGroup = { id: string; label: string; items: Array<{ id: string; label: string; section?: string }> };

/** One kind of decision waiting, for the Key decisions bar across the top of every admin page. */
export type AdminDecision = { id: string; count: number; label: string; tab: string; tone: 'bad' | 'warn' | 'info' };

const DECISION_DOT: Record<AdminDecision['tone'], string> = { bad: 'bg-red-400', warn: 'bg-amber-400', info: 'bg-[#8336f0]' };

const AREA_ICONS: Record<string, LucideIcon> = {
   home: House,
   approvals: UserCheck,
   money: Landmark,
   people: Users,
   risk: ShieldAlert,
   growth: TrendingUp,
   other: Ellipsis
};

const LAST_TAB_KEY = 'moodeng.admin.lastTab.';
const NO_COUNTS: Record<string, number> = {};

// Per-browser convenience only — storage can be unavailable (private mode, blocked site data).
const readLastTab = (areaId: string): string | null => {
   try {
      return window.localStorage.getItem(LAST_TAB_KEY + areaId);
   } catch {
      return null;
   }
};
const writeLastTab = (areaId: string, tab: string) => {
   try {
      window.localStorage.setItem(LAST_TAB_KEY + areaId, tab);
   } catch {
      // ignore
   }
};

interface AdminShellProps {
   adminName: string;
   adminInitial: string;
   groups: AdminNavGroup[];
   activeTab: string;
   onSelectTab: (tab: string) => void;
   // Items waiting per sub-tab id, shown as a badge on the tab and summed on its area.
   counts?: Record<string, number>;
   /** What is waiting on a decision; null while it loads. Shown centred at the top of every page. */
   decisions?: AdminDecision[] | null;
   search: ReactNode;
   /** A plain white work page: no tinted background behind the tables. */
   plain?: boolean;
   children: ReactNode;
}

function CountBadge({ value, active }: { value: number; active?: boolean }) {
   return (
      <span
         className={`min-w-[20px] rounded-full px-1.5 py-px text-center text-[11px] font-black tabular-nums ${active ? 'bg-[#8336f0] text-white' : 'bg-[#2a1453] text-[#c9a7ff]'}`}
      >
         {value > 99 ? '99+' : value}
      </span>
   );
}

export default function AdminShell({
   adminName,
   adminInitial,
   groups,
   activeTab,
   onSelectTab,
   counts = NO_COUNTS,
   decisions = null,
   search,
   plain = false,
   children
}: AdminShellProps) {
   const [mobileOpen, setMobileOpen] = useState(false);
   // Areas dropped down besides the open one: by tap (stays until tapped again) or by hover (desktop).
   const [tapped, setTapped] = useState<Record<string, boolean>>({});
   const [hovered, setHovered] = useState<string | null>(null);
   const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
   const navRef = useRef<HTMLElement>(null);

   const areas = groups.filter((group) => group.items.length > 0);
   const activeArea = areas.find((area) => area.items.some((item) => item.id === activeTab)) ?? areas[0];
   const activeItem = activeArea?.items.find((item) => item.id === activeTab);
   const areaCount = (area: AdminNavGroup) => area.items.reduce((sum, item) => sum + (counts[item.id] ?? 0), 0);

   const activeAreaId = activeArea?.id;
   useEffect(() => {
      if (activeAreaId) writeLastTab(activeAreaId, activeTab);
   }, [activeAreaId, activeTab]);

   // Keep the open tool in view in the sidebar.
   useEffect(() => {
      navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' });
   }, [activeTab]);

   useEffect(
      () => () => {
         if (hoverTimer.current) clearTimeout(hoverTimer.current);
      },
      []
   );

   // Hover only where there is a real pointer (not a phone's emulated hover after a tap).
   const canHover = () => typeof window !== 'undefined' && window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;
   const hoverIn = (areaId: string) => {
      if (!canHover()) return;
      if (hoverTimer.current) clearTimeout(hoverTimer.current);
      hoverTimer.current = setTimeout(() => setHovered(areaId), 120);
   };
   const hoverOut = () => {
      if (hoverTimer.current) clearTimeout(hoverTimer.current);
      hoverTimer.current = setTimeout(() => setHovered(null), 200);
   };

   const isOpen = (area: AdminNavGroup) =>
      area.items.length > 1 && (area.id === activeArea?.id ? tapped[area.id] !== false : tapped[area.id] === true || hovered === area.id);

   const openTool = (tab: string) => {
      onSelectTab(tab);
      setMobileOpen(false);
   };

   // Tapping an area name drops it down or folds it up; a one-tool area opens straight away. On a computer
   // a click also opens the area's last-used tool, as before.
   const clickArea = (area: AdminNavGroup) => {
      if (area.items.length === 1) {
         openTool(area.items[0].id);
         return;
      }
      if (canHover()) {
         if (area.id !== activeArea?.id) {
            const remembered = readLastTab(area.id);
            onSelectTab(area.items.some((item) => item.id === remembered) ? (remembered as string) : area.items[0].id);
            setTapped((t) => ({ ...t, [area.id]: true }));
         } else {
            setTapped((t) => ({ ...t, [area.id]: t[area.id] === false }));
         }
         return;
      }
      const open = isOpen(area);
      setTapped((t) => ({ ...t, [area.id]: !open }));
   };

   return (
      <main className={`min-h-screen bg-[#120429] text-white lg:grid lg:grid-cols-[240px_minmax(0,1fr)] ${plain ? 'admin-plain' : ''}`}>
         {mobileOpen ? (
            <button
               type="button"
               aria-label="Close menu"
               onClick={() => setMobileOpen(false)}
               className="fixed inset-0 z-40 bg-black/60 lg:hidden"
            />
         ) : null}

         <aside
            className={`fixed inset-y-0 left-0 z-50 flex w-[240px] flex-col border-r border-[#2a1453] bg-[#0d0320] transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}
         >
            <div className="flex h-16 shrink-0 items-center gap-3 border-b border-[#2a1453] px-4">
               <a
                  href="/account/settings"
                  title="Account settings"
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#8336f0] text-base font-black text-white no-underline"
               >
                  {adminInitial}
               </a>
               <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-black leading-tight">{adminName}</p>
                  <p className="truncate text-xs text-[#a89bb8]">Moodeng Credit admin</p>
               </div>
               <button
                  type="button"
                  aria-label="Close menu"
                  onClick={() => setMobileOpen(false)}
                  className="grid h-8 w-8 place-items-center rounded-lg text-[#a89bb8] hover:bg-[#1c0a3a] hover:text-white lg:hidden"
               >
                  <X className="h-4 w-4" />
               </button>
            </div>

            <nav ref={navRef} className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Admin areas">
               {areas.map((area) => {
                  const Icon = AREA_ICONS[area.id] ?? Ellipsis;
                  const active = area.id === activeArea?.id;
                  const count = areaCount(area);
                  const open = isOpen(area);
                  const multi = area.items.length > 1;
                  return (
                     <div key={area.id} onMouseEnter={() => hoverIn(area.id)} onMouseLeave={hoverOut}>
                        <button
                           type="button"
                           onClick={() => clickArea(area)}
                           aria-expanded={multi ? open : undefined}
                           className={`flex h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-[15px] font-bold transition-colors ${active ? 'bg-[#2a1453] text-white shadow-[inset_2px_0_0_#8336f0]' : 'text-[#c4b8d6] hover:bg-[#1c0a3a] hover:text-white'}`}
                        >
                           <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? 'text-[#b98cff]' : 'text-[#8f82a6]'}`} />
                           <span className="flex-1 truncate">{area.label}</span>
                           {count > 0 && !open ? <CountBadge value={count} active={active} /> : null}
                           {multi ? (
                              <ChevronDown className={`h-4 w-4 shrink-0 text-[#8f82a6] transition-transform ${open ? 'rotate-180' : ''}`} />
                           ) : null}
                        </button>
                        {open ? (
                           <ul
                              className="mb-2 ml-[22px] mt-1 space-y-0.5 border-l border-[#2a1453] pl-3"
                              aria-label={`${area.label} sections`}
                           >
                              {area.items.map((item, index) => {
                                 const current = item.id === activeTab;
                                 const itemCount = counts[item.id] ?? 0;
                                 // A short heading wherever the section changes, so a long list reads in small chunks.
                                 const heading = item.section && item.section !== area.items[index - 1]?.section ? item.section : null;
                                 return (
                                    <li key={item.id}>
                                       {heading ? (
                                          <p
                                             className={`px-2.5 pb-1 text-[11px] font-black uppercase tracking-wider text-[#8f82a6] ${index === 0 ? 'pt-1' : 'pt-3'}`}
                                          >
                                             {heading}
                                          </p>
                                       ) : null}
                                       <button
                                          type="button"
                                          onClick={() => openTool(item.id)}
                                          aria-current={current ? 'page' : undefined}
                                          className={`relative flex min-h-[34px] w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors ${current ? 'bg-[#1c0a3a] font-black text-white before:absolute before:-left-[13px] before:bottom-1.5 before:top-1.5 before:w-[2px] before:rounded-full before:bg-[#8336f0]' : 'font-semibold text-[#a89bb8] hover:bg-[#1c0a3a] hover:text-white'}`}
                                       >
                                          <span className="flex-1">{item.label}</span>
                                          {itemCount > 0 ? <CountBadge value={itemCount} active={current} /> : null}
                                       </button>
                                    </li>
                                 );
                              })}
                           </ul>
                        ) : null}
                     </div>
                  );
               })}
            </nav>

            <div className="shrink-0 border-t border-[#2a1453] px-4 py-3">
               <p className="flex items-center gap-2 text-xs font-bold text-[#a89bb8]">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]" />
                  Live Supabase data
               </p>
            </div>
         </aside>

         <div className="min-w-0">
            <header className="sticky top-0 z-30 border-b border-[#2a1453] bg-[#120429]/90 backdrop-blur">
               <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
                  <button
                     type="button"
                     aria-label="Open menu"
                     onClick={() => setMobileOpen(true)}
                     className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-[#c4b8d6] hover:bg-[#1c0a3a] lg:hidden"
                  >
                     <Menu className="h-5 w-5" />
                  </button>
                  <p className="hidden min-w-0 shrink truncate text-lg font-black md:block">
                     {activeArea?.label}
                     {activeItem && activeArea && activeArea.items.length > 1 ? (
                        <span className="font-bold text-[#a89bb8]"> › {activeItem.label}</span>
                     ) : null}
                  </p>
                  <div className="ml-auto w-full max-w-xl">{search}</div>
               </div>
               {decisions ? (
                  <div className="overflow-x-auto border-t border-[#2a1453] px-4 py-2 sm:px-6 lg:px-8">
                     <div className="mx-auto flex w-max items-center gap-2" aria-label="Key decisions">
                        <span className="mr-1 shrink-0 text-[11px] font-black uppercase tracking-wider text-[#8f82a6]">Key decisions</span>
                        {decisions.length ? (
                           decisions.map((decision) => {
                              const current = decision.tab === activeTab;
                              return (
                                 <button
                                    type="button"
                                    key={decision.id}
                                    onClick={() => onSelectTab(decision.tab)}
                                    aria-current={current ? 'page' : undefined}
                                    className={`flex h-8 shrink-0 items-center gap-2 rounded-full border px-3 text-sm font-bold transition-colors ${current ? 'border-[#8336f0] bg-[#2a1453] text-white' : 'border-[#2a1453] text-[#c4b8d6] hover:border-[#8336f0] hover:text-white'}`}
                                 >
                                    <span className={`h-2 w-2 rounded-full ${DECISION_DOT[decision.tone]}`} />
                                    <span className="font-black tabular-nums text-white">{decision.count}</span>
                                    {decision.label}
                                 </button>
                              );
                           })
                        ) : (
                           <span className="text-sm font-bold text-emerald-300">All clear ✓</span>
                        )}
                     </div>
                  </div>
               ) : null}
            </header>

            <div className="p-4 sm:p-6 lg:p-8">{children}</div>
         </div>
      </main>
   );
}
