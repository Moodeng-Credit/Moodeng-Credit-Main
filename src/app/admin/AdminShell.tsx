'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { ChevronDown, Menu, X } from 'lucide-react';
import { Link } from 'react-router-dom';

import { ADMIN_ICONS, AREA_ICONS, isAdminTab, type NavGroup } from '@/app/admin/adminNav';
import '@/app/admin/bento/shell.css';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';

// The admin panel's frame, modelled on Stripe / Linear: a sidebar of work areas, each dropping down to
// its tools (hover on a computer, tap on a phone), so you can see what's inside every area without
// opening it. The open area stays dropped down. Tools can show a count of items waiting
// ("Requests 3"), and each area remembers the tool you last used. Every tool and every chip is a real
// link, so Cmd-click opens it in a new browser tab. A `hidden` tool is a page that is not listed here
// (it is on All tools); when it is the open page, its area is still the one lit up.

export type AdminNavGroup = NavGroup;

/** One kind of decision waiting, for the Key decisions bar across the top of every admin page. */
export type AdminDecision = { id: string; count: number; label: string; tab: string; tone: 'bad' | 'warn' | 'info'; href?: string };

/** A page's own address, Home included: /admin/home. */
const hrefOf = (tab: string) => `/admin/${tab}`;
/** A plain click is ours (no page load); with Cmd, Ctrl, Shift or the middle button the browser opens a new tab. */
const plainClick = (event: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }) =>
   event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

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
   children: ReactNode;
}

function CountBadge({ value }: { value: number }) {
   return <span className="bento-side-count">{value > 99 ? '99+' : value}</span>;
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
   children
}: AdminShellProps) {
   const [mobileOpen, setMobileOpen] = useState(false);
   // Areas dropped down besides the open one: by tap (stays until tapped again) or by hover (desktop).
   const [tapped, setTapped] = useState<Record<string, boolean>>({});
   const [hovered, setHovered] = useState<string | null>(null);
   const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
   const navRef = useRef<HTMLElement>(null);

   // What the sidebar lists: every area without its hidden tools.
   const areas = groups
      .map((group) => ({ ...group, items: group.items.filter((item) => !item.hidden) }))
      .filter((group) => group.items.length > 0);
   // The open page may be a hidden tool: its area is still the one lit up, and the bar on top still names it.
   const activeGroup = groups.find((group) => group.items.some((item) => item.id === activeTab));
   const activeArea = areas.find((area) => area.id === activeGroup?.id) ?? areas[0];
   const activeItem = activeGroup?.items.find((item) => item.id === activeTab);
   /** The bar on top says "Area › Page", or only the area when that is its one page. The page's picture stands before its name. */
   const pageNamed = Boolean(activeItem && activeArea && (activeArea.items.length > 1 || activeItem.hidden));
   const pagePicture = activeItem ? <BentoIcon inline name={ADMIN_ICONS[activeItem.id]} size={24} /> : null;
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

   // How tall the part that stays on top is right now, for what sticks or scrolls under it: the whole bar with its chips,
   // on a phone the search row only (the bar itself has no box there, see shell.css).
   const shellRef = useRef<HTMLElement>(null);
   const topRef = useRef<HTMLElement>(null);
   const topRowRef = useRef<HTMLDivElement>(null);
   useLayoutEffect(() => {
      const top = topRef.current;
      const row = topRowRef.current;
      if (!top || !row) return undefined;
      const read = () => shellRef.current?.style.setProperty('--bento-top-h', `${Math.ceil(top.offsetHeight || row.offsetHeight)}px`);
      read();
      if (typeof ResizeObserver === 'undefined') return undefined;
      const seen = new ResizeObserver(read);
      seen.observe(top);
      seen.observe(row);
      return () => seen.disconnect();
   }, []);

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
      <main ref={shellRef} className="bento-shell min-h-screen">
         {mobileOpen ? (
            <button type="button" aria-label="Close menu" onClick={() => setMobileOpen(false)} className="bento-side-veil" />
         ) : null}

         <aside className="bento-side" data-open={mobileOpen ? '' : undefined}>
            <div className="bento-side-brand">
               <span className="bento-side-logo" aria-hidden="true">
                  <img src="/admin/moodeng-hello.webp" alt="" />
               </span>
               <div className="min-w-0 flex-1">
                  <p className="bento-side-name">Moodeng</p>
                  <p className="bento-side-sub">Admin</p>
               </div>
               <button type="button" aria-label="Close menu" onClick={() => setMobileOpen(false)} className="bento-side-icon lg:hidden">
                  <X className="h-5 w-5" />
               </button>
            </div>

            <nav ref={navRef} className="bento-side-nav" aria-label="Admin areas">
               {areas.map((area) => {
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
                           aria-current={active && !multi && !activeItem?.hidden ? 'page' : undefined}
                           data-active={active ? '' : undefined}
                           className="bento-side-area"
                        >
                           <BentoIcon eager name={AREA_ICONS[area.id]} size={24} />
                           <span className="flex-1 truncate">{area.label}</span>
                           {count > 0 && !open ? <CountBadge value={count} /> : null}
                           {multi ? <ChevronDown aria-hidden className={`bento-side-fold ${open ? 'rotate-180' : ''}`} /> : null}
                        </button>
                        {open ? (
                           <ul className="bento-side-tools" aria-label={`${area.label} sections`}>
                              {area.items.map((item, index) => {
                                 const itemCount = counts[item.id] ?? 0;
                                 // A short heading wherever the section changes, so a long list reads in small chunks.
                                 const heading = item.section && item.section !== area.items[index - 1]?.section ? item.section : null;
                                 return (
                                    <li key={item.id}>
                                       {heading ? <p className="bento-side-heading">{heading}</p> : null}
                                       <Link
                                          to={hrefOf(item.id)}
                                          onClick={(event) => {
                                             if (!plainClick(event)) return;
                                             event.preventDefault();
                                             openTool(item.id);
                                          }}
                                          aria-current={item.id === activeTab ? 'page' : undefined}
                                          className="bento-side-tool"
                                       >
                                          <BentoIcon name={ADMIN_ICONS[item.id]} size={20} />
                                          <span className="flex-1">{item.label}</span>
                                          {itemCount > 0 ? <CountBadge value={itemCount} /> : null}
                                       </Link>
                                    </li>
                                 );
                              })}
                           </ul>
                        ) : null}
                     </div>
                  );
               })}
            </nav>

            <a href="/account/settings" title="Account settings" className="bento-side-me">
               <span className="bento-side-initial" aria-hidden="true">
                  {adminInitial}
               </span>
               <span className="min-w-0 flex-1 truncate">{adminName}</span>
            </a>
         </aside>

         <div className="min-w-0">
            <header ref={topRef} className="bento-top">
               <div ref={topRowRef} className="bento-top-row">
                  <button
                     type="button"
                     aria-label="Open menu"
                     aria-expanded={mobileOpen}
                     onClick={() => setMobileOpen(true)}
                     className="bento-side-icon bento-top-menu lg:hidden"
                  >
                     <Menu className="h-5 w-5" />
                  </button>
                  <div className="bento-top-search">{search}</div>
                  <p className="bento-top-where">
                     {pageNamed ? null : pagePicture}
                     {activeArea?.label}
                     {pageNamed ? (
                        <span>
                           {' '}
                           › {pagePicture}
                           {activeItem?.label}
                        </span>
                     ) : null}
                  </p>
               </div>
               {decisions ? (
                  <div className="bento-decisions" role="group" aria-label="Key decisions">
                     {decisions.length ? (
                        decisions.map((decision) => (
                           <Link
                              key={decision.id}
                              to={decision.href ?? hrefOf(decision.tab)}
                              aria-current={decision.tab === activeTab ? 'page' : undefined}
                              data-tone={decision.tone}
                              className="bento-decision"
                           >
                              {isAdminTab(decision.tab) ? <BentoIcon eager name={ADMIN_ICONS[decision.tab]} size={22} /> : null}
                              <b>{decision.count}</b> {decision.label}
                           </Link>
                        ))
                     ) : (
                        <span className="bento-decision" data-tone="good">
                           All clear
                        </span>
                     )}
                  </div>
               ) : null}
            </header>

            <div className="bento-page">{children}</div>
         </div>
      </main>
   );
}
