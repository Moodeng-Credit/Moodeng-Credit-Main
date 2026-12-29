'use client';

import { useMemo } from 'react';

import '@/app/admin/bento/home.css';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';
import PersonLink from '@/app/admin/trail/PersonLink';
import { readRecentPeople } from '@/app/admin/trail/recentPeople';

// Admin → Home: the people opened last in this browser, one tap away. Nothing at all until somebody was opened.

export default function RecentPeopleStrip() {
   const people = useMemo(readRecentPeople, []);
   if (!people.length) return null;
   const ids = people.map((person) => person.id);
   return (
      <div className="home-recent">
         <h3>
            <BentoIcon inline name="people" size={24} />
            Recently opened
         </h3>
         {people.map((person) => (
            <PersonLink className="bento-chip" key={person.id} trail={{ label: 'Recently opened', ids }} userId={person.id}>
               {person.name}
            </PersonLink>
         ))}
      </div>
   );
}
