// Who is linked to a person, and which of those links count against them. Only reads: nothing here rejects, blocks,
// holds or sends (linkedAccounts.ts does). Kept apart so the one risk check (riskVerdict.ts) can use the same rule
// without pulling in all of that.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

export type LinkedAccount = { user_id: string; username: string | null; status: string | null; via: string[]; bad: boolean; why: string };

export const loadLinkedAccounts = async (svc: SupabaseClient, userId: string): Promise<LinkedAccount[]> => {
   const { data, error } = await svc.rpc('linked_accounts', { p_user: userId });
   if (error) throw new Error(error.message);
   return (Array.isArray(data) ? data : []) as LinkedAccount[];
};

// The link itself says it's the same person.
export const PERSON_VIA = new Set(['same Facebook', 'same Facebook profile', 'same wallet', 'ID check: same person', 'ID check: same document']);

/** Same handset AND same WhatsApp number: one person, whatever the names say. Pure. */
export const sameHandset = (via: string[]) => via.includes('same phone/device') && via.includes('same WhatsApp number');
// Name parts too common to tell two people apart (shared by siblings, cousins, half the country).
const COMMON_NAME_PARTS = new Set([
   'mae',
   'ann',
   'anne',
   'marie',
   'maria',
   'mary',
   'jane',
   'joy',
   'grace',
   'rose',
   'john',
   'jay',
   'dela',
   'del',
   'los'
]);

export type NameParts = { parts: Set<string>; firsts: Set<string> };

const splitName = (n: string | null | undefined) =>
   (n ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((p) => p.length >= 3 && !COMMON_NAME_PARTS.has(p));

/** Name parts for matching (lowercase letters only, 3+ letters, not too common) and each name's first part. Pure. */
export const nameParts = (...names: Array<string | null | undefined>): NameParts => {
   const parts = new Set<string>();
   const firsts = new Set<string>();
   for (const n of names) {
      const split = splitName(n);
      split.forEach((p) => parts.add(p));
      if (split[0]) firsts.add(split[0]);
   }
   return { parts, firsts };
};

/**
 * Same first name and surname, in any order: two shared name parts, one of them the first part of a
 * name. Siblings share a middle name (the mother's surname) and a surname, so that alone isn't enough. Pure.
 */
export const sameName = (a: NameParts, b: NameParts) => {
   const shared = [...a.parts].filter((p) => b.parts.has(p));
   return shared.length >= 2 && shared.some((p) => a.firsts.has(p) || b.firsts.has(p));
};

export type NamedLink = LinkedAccount & { names: NameParts; rejectReason?: string | null };

/**
 * The links that show it's the same person (see the top of linkedAccounts.ts): bad accounts, plus any account on the
 * same phone and WhatsApp. An account that is bad only because THIS rule rejected it is not evidence (no
 * chains of automatic rejects; of two new accounts on one phone, the first one checked is rejected and the
 * other stays). Pure.
 */
export const samePersonLinks = (myNames: NameParts, links: NamedLink[]): NamedLink[] =>
   links.filter((a) => {
      const handset = sameHandset(a.via);
      if (!a.bad && !handset) return false;
      if (a.rejectReason === 'linked_account' && a.why === 'rejected') return false;
      // "Not yet" (income questions: no income of their own yet) is not a bad account: a returning person or
      // someone in the same home is never turned down because of it.
      if (a.rejectReason === 'no_income' && a.why === 'rejected') return false;
      if (handset || a.via.some((v) => PERSON_VIA.has(v))) return true;
      return sameName(myNames, a.names);
   });

type LinkedPerson = { id: string; display_name: string | null; facebook_name: string | null; loan_access_reject_reason: string | null };

/**
 * The links as they count against THIS person. Someone turned down automatically only because they sent no papers
 * (reason no_papers) is bad news about nobody else: on a DIFFERENT person in the same home their link is no longer
 * "bad" (no red flag, no block). What happens to them is the one-borrower-per-home hold (linkedHold.ts): they wait,
 * they are told, the team decides. On the same person coming back (samePersonLinks) it stays. Pure.
 */
export const countedLinks = (myNames: NameParts, links: LinkedAccount[], others: LinkedPerson[]): LinkedAccount[] => {
   const byId = new Map(others.map((o) => [o.id, o]));
   return links.map((a) => {
      const o = byId.get(a.user_id);
      if (!a.bad || a.why !== 'rejected' || o?.loan_access_reject_reason !== 'no_papers') return a;
      const named = { ...a, names: nameParts(o.facebook_name, o.display_name), rejectReason: 'no_papers' };
      return samePersonLinks(myNames, [named]).length ? a : { ...a, bad: false, why: '' };
   });
};

/** loadLinkedAccounts, then countedLinks. When the reasons can't be read every link counts, as before. */
export const loadCountedLinks = async (svc: SupabaseClient, userId: string): Promise<LinkedAccount[]> => {
   const links = await loadLinkedAccounts(svc, userId);
   const rejected = links.filter((a) => a.bad && a.why === 'rejected');
   if (!rejected.length) return links;
   const { data, error } = await svc
      .from('users')
      .select('id, display_name, facebook_name, loan_access_reject_reason')
      .in('id', [userId, ...rejected.map((a) => a.user_id)]);
   const people = (data ?? []) as LinkedPerson[];
   const me = people.find((p) => p.id === userId);
   if (error || !me) return links;
   return countedLinks(nameParts(me.facebook_name, me.display_name), links, people);
};

/**
 * The risk check's facts (risk_check_input_for) with the same rule: 'linked_bad' keeps only the links that count, and
 * 'shared_with' shows such an account as "no papers sent" instead of "rejected". Any failure: the facts as they came.
 */
export const countedRiskFacts = async <T extends Record<string, unknown>>(svc: SupabaseClient, userId: string, facts: T): Promise<T> => {
   if (!Array.isArray(facts.linked_bad) || !facts.linked_bad.length) return facts;
   try {
      const links = await loadLinkedAccounts(svc, userId);
      const counted = await loadCountedLinks(svc, userId);
      const bad = counted.filter((a) => a.bad);
      const cleared = new Set(links.filter((a, i) => a.bad && !counted[i]?.bad).map((a) => a.user_id));
      if (!cleared.size) return facts;
      const shared = Array.isArray(facts.shared_with) ? (facts.shared_with as Array<Record<string, unknown>>) : null;
      return {
         ...facts,
         linked_bad: bad.length ? bad.map((a) => ({ other: a.username, via: a.via, why: a.why })) : null,
         ...(shared ? { shared_with: shared.map((s) => (cleared.has(String(s.user_id)) ? { ...s, status: 'no papers sent' } : s)) } : {})
      };
   } catch (err) {
      console.error('linked accounts: risk facts not narrowed', userId, err instanceof Error ? err.message : err);
      return facts;
   }
};
