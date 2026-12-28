'use client';

import { useState } from 'react';

import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';
import PersonLink from '@/app/admin/trail/PersonLink';
import { readRecentPeople } from '@/app/admin/trail/recentPeople';

// Admin → Home: the people opened last in this browser, one tap away. Nothing at all until somebody was opened.

export default function RecentPeopleStrip() {
   const [people] = useState(readRecentPeople);
   if (!people.length) return null;
   const ids = people.map((person) => person.id);
   return (
      <div className="flex flex-wrap items-center gap-2">
         <h3 className="text-sm font-black text-white">
            <BentoIcon inline name="people" size={24} />
            Recently opened
         </h3>
         {people.map((person) => (
            <PersonLink
               className="rounded-full border border-[#2a1453] px-4 py-2 text-sm font-bold text-[#a89bb8] hover:text-white"
               key={person.id}
               trail={{ label: 'Recently opened', ids }}
               userId={person.id}
            >
               {person.name}
            </PersonLink>
         ))}
      </div>
   );
}
