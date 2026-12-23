// "Lives with": who else in this person's home is on Moodeng, said to the team on the pre-screening card, once in
// the admin chat and on the loan request card (George 2026-12-15: an applicant had named their housemate, a borrower
// in good standing, and nobody was told). It only informs: nobody is held or turned down here, and the borrower and
// lenders never see it. Facts: SQL public.household_links (migration 20261216110000). What bad or still-new
// borrowers in the home lead to stays in linkedAccounts.ts / linkedHold.ts.

// deno-lint-ignore no-explicit-any
type Svc = any;

export type HouseholdLink = {
   user_id: string;
   username: string | null;
   status: string | null;
   via: string[];
   bad: boolean;
   /** This person typed that account's name / that account typed this person's name. */
   i_said: boolean;
   they_said: boolean;
   /** Tied to them and carrying the same name: maybe a second account, not a housemate. */
   same_name: boolean;
   funded: number;
   on_time: number;
   late: number;
   owed: number;
   due: string | null;
   overdue: boolean;
   requested: number;
   applying: boolean;
};
/** started = they began the pre-screening; an empty extra account has not. */
export type Household = { said: string | null; self: boolean; started: boolean; links: HouseholdLink[] };

/** Null when it can't be read: the messages go out without the line. Never throws. */
export const loadHousehold = async (svc: Svc, userId: string | null | undefined): Promise<Household | null> => {
   if (!userId) return null;
   try {
      const { data, error } = await svc.rpc('household_links', { p_user: userId });
      if (error) throw new Error(error.message);
      const h = data as Partial<Household> | null;
      return { said: h?.said ?? null, self: Boolean(h?.self), started: Boolean(h?.started), links: Array.isArray(h?.links) ? h.links : [] };
   } catch (err) {
      console.error('household links not read', userId, err instanceof Error ? err.message : err);
      return null;
   }
};

const usd = (n: number) => `$${Number(n).toFixed(2).replace(/\.00$/, '')}`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const HOME_VIA = /home internet|address/i;

/** "approved · 2 loans, 2 repaid on time · owes $28.60, due Jan 13". Pure. */
export const householdRecord = (l: HouseholdLink): string =>
   [
      l.status && l.status !== 'none' ? l.status : null,
      l.funded ? `${plural(l.funded, 'loan')}, ${l.on_time} repaid on time${l.late ? `, ${l.late} late` : ''}` : 'no loans',
      Number(l.owed) > 0 ? `owes ${usd(l.owed)}${l.overdue ? ', PAST DUE' : l.due ? `, due ${day(l.due)}` : ''}` : null,
      Number(l.requested) > 0 ? `asking for ${usd(l.requested)} now` : null,
      l.applying ? 'applying now' : null
   ]
      .filter(Boolean)
      .join(' · ');

/** "🏠 Lives with @x (said so + same home internet) · approved · 2 loans, 2 on time · owes $28.60, due Jan 13". Pure. */
export const householdLine = (l: HouseholdLink): string => {
   const who = l.username ? `@${l.username}` : l.user_id.slice(0, 8);
   const said = l.i_said || l.they_said;
   const how = [
      ...(l.i_said ? ['said so'] : l.they_said ? [`${who} said so`] : []),
      ...l.via,
      ...(said && !l.via.length ? ['name match only'] : [])
   ].join(' + ');
   const lead = l.same_name
      ? `Same name as ${who}, maybe a second account`
      : said
        ? `Lives with ${who}`
        : `${l.via.some((v) => HOME_VIA.test(v)) ? 'Same home as' : 'Shares details with'} ${who}`;
   return `🏠 ${lead} (${how}) · ${householdRecord(l)}`;
};

/** They named someone and no account goes by that name. Their own name is not a housemate. Pure. */
const unmatched = (h: Household): string | null => (h.said && !h.self && !h.links.some((l) => l.i_said) ? h.said.slice(0, 60) : null);
const unmatchedLine = (name: string) => `🏠 Says they live with “${name}”. No single account goes by that name.`;

const MAX_LINES = 3;
const capped = (lines: string[]) =>
   lines.length > MAX_LINES ? [...lines.slice(0, MAX_LINES), `🏠 …and ${lines.length - MAX_LINES} more in the same home`] : lines;

/** Everyone in the home, for the pre-screening card. Pure. */
export const householdCardLines = (h: Household | null): string[] => {
   if (!h) return [];
   const name = unmatched(h);
   return capped([...(name ? [unmatchedLine(name)] : []), ...h.links.map(householdLine)]);
};

/**
 * The loan request card: only people in the home with an open loan, a request up, or an application running.
 * `shown` = accounts the 🚨 SAME PERSON? block already lists. Pure.
 */
export const householdRequestLines = (h: Household | null, shown: string[] = []): string[] =>
   capped(
      (h?.links ?? [])
         .filter((l) => !shown.includes(l.user_id) && (Number(l.owed) > 0 || Number(l.requested) > 0 || l.applying))
         .map(householdLine)
   );

/**
 * What the admin chat hears about a new account: anyone they named, or who named them, and current borrowers. An empty
 * account that named nobody is left out until they start the questions. Pure.
 */
export const householdNews = (h: Household | null): { key: string; line: string }[] => {
   if (!h || (!h.started && (!h.said || h.self))) return [];
   const name = unmatched(h);
   return [
      ...(name ? [{ key: `said:${name.toLowerCase()}`, line: unmatchedLine(name) }] : []),
      ...h.links.filter((l) => l.i_said || l.they_said || l.funded > 0).map((l) => ({ key: l.user_id, line: householdLine(l) }))
   ];
};

/**
 * Tells the admin chat once per housemate of a new account (linked sweep). The caller skips people who already got a
 * ⏸️ / ⚠️ / 🚫 message. dry = only says what it would send. A failed send is tried again next sweep. Never throws.
 */
export const tellHousehold = async (
   svc: Svc,
   u: { id: string; username: string | null; display_name: string | null },
   opts: { dry?: boolean; send: (text: string) => Promise<unknown> }
): Promise<{ user: string; lines: string[] } | null> => {
   try {
      const news = householdNews(await loadHousehold(svc, u.id));
      if (!news.length) return null;
      const { data, error } = await svc.from('household_alerts').select('other_key').eq('user_id', u.id);
      if (error) throw new Error(error.message);
      const told = new Set(((data ?? []) as Array<{ other_key: string }>).map((r) => r.other_key));
      const fresh = news.filter((n) => !told.has(n.key));
      if (!fresh.length) return null;
      const who = u.username ? `@${u.username}` : (u.display_name ?? u.id.slice(0, 8));
      const lines = capped(fresh.map((n) => n.line));
      if (opts.dry) return { user: who, lines };
      await opts.send(
         [`🏠 Same home check: new account ${who}`, ...lines.map((l) => `• ${l.replace(/^🏠 /u, '')}`), '', `Just so you know, nothing was held. Admin: https://moodeng.app/admin?user=${u.id}`].join('\n')
      );
      const { error: markError } = await svc.from('household_alerts').upsert(fresh.map((n) => ({ user_id: u.id, other_key: n.key })));
      if (markError) console.error('household alert not marked', u.id, markError.message);
      return { user: who, lines };
   } catch (err) {
      console.error('household alert failed', u.id, err instanceof Error ? err.message : err);
      return null;
   }
};
