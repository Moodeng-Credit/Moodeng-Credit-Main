import { useEffect, useState } from 'react';

import { fold, isNumberQuery, matchesPerson, type PersonResult, phoneKey, queryWords, whyMatched } from '@/app/admin/adminSearchModel';
import { type PersonCard, searchPeople } from '@/app/admin/adminSupabase';
import { type EmptyTwin, loadEmptyTwins } from '@/app/admin/emptyTwins';

// The admin search's "everyone" half: asks the server (the WhatsApp tab's people search) for people this page has not
// loaded, by name, name on their ID, email, phone, job or town, and joins them with the people it has. Team only.

export const PEOPLE_DEBOUNCE_MS = 250;
export const PEOPLE_MIN_CHARS = 2;
/** The server looks at phone numbers only from this many digits. */
const SERVER_PHONE_DIGITS = 5;
const MAX_PEOPLE = 15;

/**
 * What to ask the server for one typed search. It looks for each ask as one piece of text and gives the 25 newest
 * people, so "reyes ana" is asked as typed and by its longest words; `searchEveryone` then keeps who matches every
 * word. A phone number is asked without 0 or +63, the part that every way of writing it shares. Pure.
 */
export function peopleAsks(query: string): string[] {
   const typed = query.trim().replace(/^@/, '').toLowerCase().replace(/\s+/g, ' ');
   const askNumber = (text: string) => {
      const key = phoneKey(text);
      return key.length >= SERVER_PHONE_DIGITS ? key : text.replace(/\D/g, '');
   };
   if (isNumberQuery(typed)) return [askNumber(typed)].filter((ask) => ask.length >= PEOPLE_MIN_CHARS);
   const words = queryWords(typed);
   const longest = words.length > 1 ? [...words].sort((a, b) => b.length - a.length).slice(0, 2) : [];
   const asks = [typed, fold(typed), ...longest.map((word) => (isNumberQuery(word) ? askNumber(word) : word))];
   return [...new Set(asks)].filter((ask) => ask.length >= PEOPLE_MIN_CHARS);
}

const cardTexts = (c: PersonCard) => [
   c.username,
   c.displayName,
   c.facebookName,
   c.kycName,
   c.email,
   c.application?.profession,
   c.application?.location,
   c.identity?.city,
   c.identity?.province,
   c.identity?.region
];

export const cardMatches = (query: string, card: PersonCard) => matchesPerson(query, { texts: cardTexts(card), phones: [card.phone] });

/** Everyone the server knows who matches. `failed` = some of it could not be searched. */
export async function searchEveryone(query: string): Promise<{ people: PersonCard[]; failed: boolean }> {
   const answers = await Promise.all(
      peopleAsks(query).map(async (ask, index) => {
         const res = await searchPeople(ask).catch(() => null);
         if (!res?.ok) return null;
         // The first ask is the whole search: the server also reads things the card does not carry (an older ID), so
         // its answer stands. The others are single words: keep only people who match all of them.
         return index === 0 ? res.people : res.people.filter((card) => cardMatches(query, card));
      })
   );
   const byId = new Map(answers.flatMap((people) => people ?? []).map((card) => [card.userId, card]));
   return { people: [...byId.values()], failed: answers.includes(null) };
}

/** One server person as a search row. Pure. */
export function cardResult(card: PersonCard, query: string): PersonResult {
   const name = card.displayName?.trim() || card.facebookName?.trim() || null;
   const why = whyMatched(query, [name, card.username], {
      idName: card.kycName,
      facebookName: card.facebookName,
      phone: card.phone,
      email: card.email,
      job: card.application?.profession,
      places: [card.identity?.city, card.identity?.province, card.identity?.region, card.application?.location]
   });
   return {
      kind: 'user',
      id: card.userId,
      title: name ?? card.username ?? card.kycName ?? 'No name yet',
      detail: [
         why,
         name ? card.username : null,
         !card.role || card.role === 'unset' ? 'no role' : card.role,
         why?.startsWith('email ') ? null : card.email,
         card.accountStatus && card.accountStatus !== 'active' ? card.accountStatus : null
      ]
         .filter(Boolean)
         .join(' · '),
      hasCall: Boolean(card.call) || undefined,
      hasRequest: card.loans?.requested > 0 || undefined
   };
}

/**
 * One row per person, the ones this page has loaded first. An empty second account counts as the person's real one,
 * as everywhere in the admin (emptyTwins.ts). Pure.
 */
export function mergePeople(local: PersonResult[], cards: PersonCard[], query: string, twins: EmptyTwin[]): PersonResult[] {
   const twinOf = new Map(twins.map((t) => [t.empty_id, t]));
   const found = [...local, ...cards.map((card) => cardResult(card, query))];
   const cameUp = new Set(found.map((row) => row.id));
   const rows = new Map<string, PersonResult>();
   for (const row of found) {
      const twin = twinOf.get(row.id);
      if (twin) {
         // The empty account only stands in when the real one did not come up itself.
         if (cameUp.has(twin.main_id) || rows.has(twin.main_id)) continue;
         rows.set(twin.main_id, {
            kind: 'user',
            id: twin.main_id,
            title: twin.main_username ?? row.title,
            detail: [`also has the empty account ${row.title}`, twin.main_email].filter(Boolean).join(' · ')
         });
         continue;
      }
      const had = rows.get(row.id);
      rows.set(row.id, had ? { ...had, hasCall: had.hasCall || row.hasCall, hasRequest: had.hasRequest || row.hasRequest } : row);
   }
   return [...rows.values()].slice(0, MAX_PEOPLE);
}

export interface PeopleSearch {
   people: PersonCard[];
   twins: EmptyTwin[];
   status: 'idle' | 'loading' | 'done' | 'failed';
}

const NOBODY: PersonCard[] = [];
const NO_TWINS: EmptyTwin[] = [];

/** The server's people for what is typed now. An answer to an older search is dropped. */
export function usePeopleSearch(rawQuery: string): PeopleSearch {
   const query = rawQuery.trim();
   const asks = query.length >= PEOPLE_MIN_CHARS && peopleAsks(query).length > 0;
   const [answer, setAnswer] = useState<{ query: string; people: PersonCard[]; failed: boolean } | null>(null);
   const [twins, setTwins] = useState<EmptyTwin[]>(NO_TWINS);

   // Which accounts are empty doubles: read once, at the first search.
   useEffect(() => {
      if (!asks) return;
      let alive = true;
      void loadEmptyTwins().then((list) => alive && setTwins(list));
      return () => {
         alive = false;
      };
   }, [asks]);

   useEffect(() => {
      if (!asks) return;
      let alive = true;
      const timer = window.setTimeout(() => {
         void searchEveryone(query).then((res) => alive && setAnswer({ query, ...res }));
      }, PEOPLE_DEBOUNCE_MS);
      return () => {
         alive = false;
         window.clearTimeout(timer);
      };
   }, [query, asks]);

   if (!asks) return { people: NOBODY, twins, status: 'idle' };
   if (answer?.query === query) return { people: answer.people, twins, status: answer.failed ? 'failed' : 'done' };
   // Still typing: people already found who also match the longer search stay on screen.
   return { people: answer ? answer.people.filter((card) => cardMatches(query, card)) : NOBODY, twins, status: 'loading' };
}
