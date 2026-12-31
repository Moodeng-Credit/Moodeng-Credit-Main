import { Link } from 'react-router-dom';

import { ADMIN_ICONS, adminTabPath, type NavGroup, type NavItem } from '@/app/admin/adminNav';
import { tabAbout } from '@/app/admin/adminSearchHints';
import { Panel } from '@/app/admin/creditLineUi';
import { PageIcon } from '@/app/admin/PageIcon';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';

// Admin → All tools: every page that is not in the menu, in one list, each with a line saying what it is for.
// These are opened a few times a month at most, but each does something only it can do. The search (⌘K) finds
// them too. At the bottom: where the pages that were merged or removed on 2026-12-25 went. Team only.

const DISCORD_SUPPORT_URL = 'https://discord.com/channels/1447833618771611741';

/** Old menu names, and where their work is now. */
const MOVED: ReadonlyArray<{ was: string; now: string; to: string }> = [
   { was: 'Overdue, Coming due, Call today', now: 'Collect', to: '/admin/collect' },
   { was: 'Extensions', now: 'Collect, Extend a loan', to: '/admin/collect?view=extend' },
   { was: 'Refunds', now: 'Collect, Refund or close', to: '/admin/collect?view=refund' },
   { was: 'Waiting to book', now: 'Calls, Waiting to book', to: '/admin/calls?view=waiting' },
   { was: 'Calendar', now: 'Calls, Calendar and hours', to: '/admin/calls?view=hours' },
   { was: 'Sign-up sources, Borrower profile', now: 'Who signs up', to: '/admin/audience' },
   { was: 'Mule risk, Self-lending', now: 'Fraud alerts', to: '/admin/self-lending' },
   { was: 'Credit line real cost', now: 'What loans really cost', to: '/admin/real-cost?scope=credit-line' },
   { was: 'IOU points, Pandesal points', now: 'Users, a person, Manage', to: '/admin/users' }
];

const GONE =
   'Analytics, UX health, On-chain, Progress and the three demo pages were removed: nobody had opened them in two months and they changed nothing.';

function sections(items: NavItem[]): Array<{ title: string; items: NavItem[] }> {
   const out: Array<{ title: string; items: NavItem[] }> = [];
   for (const item of items) {
      const title = item.section ?? 'Other';
      const found = out.find((entry) => entry.title === title);
      if (found) found.items.push(item);
      else out.push({ title, items: [item] });
   }
   return out;
}

export default function ToolsSection({ groups }: { groups: NavGroup[] }) {
   const tools = groups.flatMap((group) => group.items).filter((item) => item.hidden);
   return (
      <section className="space-y-6">
         <div>
            <h2 className="break-words text-2xl font-black sm:text-3xl">
               <PageIcon tab="tools" />
               All tools
            </h2>
            <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
               Tools you need now and then. What you use every day is in the menu, and the search at the top finds any of these by name.
            </p>
         </div>

         {sections(tools).map((section) => (
            <Panel key={section.title} title={section.title}>
               <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {section.items.map((item) => (
                     <li key={item.id}>
                        <Link
                           to={adminTabPath(item.id)}
                           className="block h-full rounded-2xl border border-[#3d1f6e] bg-[#241044] p-4 transition hover:border-[#8336f0]"
                        >
                           <strong className="block text-base font-black text-white">
                              <BentoIcon inline name={ADMIN_ICONS[item.id]} size={26} />
                              {item.label}
                           </strong>
                           <span className="mt-1 block text-sm text-[#a89bb8]">{tabAbout(item.id)}</span>
                        </Link>
                     </li>
                  ))}
               </ul>
            </Panel>
         ))}

         <Panel title="Messages from the website">
            <p className="max-w-3xl text-sm text-[#a89bb8]">
               The chat box on the website was removed on 1 January 2027. Help buttons now open Messenger, and the team answers in the Page
               inbox. Emails to support@moodeng.app are posted to the team&apos;s Telegram.
            </p>
            <a
               href={DISCORD_SUPPORT_URL}
               target="_blank"
               rel="noreferrer"
               className="mt-3 inline-flex min-h-11 items-center font-semibold text-[#b99cff] underline underline-offset-2"
            >
               See the old messages in Discord
            </a>
         </Panel>

         <Panel title="Looking for a page that used to be in the menu?">
            <ul className="space-y-2 text-sm text-[#a89bb8]">
               {MOVED.map((row) => (
                  <li key={row.was}>
                     {row.was} →{' '}
                     <Link to={row.to} className="font-semibold text-[#b99cff] underline underline-offset-2">
                        {row.now}
                     </Link>
                  </li>
               ))}
            </ul>
            <p className="mt-3 max-w-3xl text-sm text-[#a89bb8]">{GONE} Old links to any of them still open the right place.</p>
         </Panel>
      </section>
   );
}
