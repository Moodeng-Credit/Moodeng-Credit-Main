// A link made on the call sheet, right after a call: its rows carry the call sheet's own ids (callFollowups.ts FOLLOWUP_MENU
// "cf_…", the host's own "ask:" lines "cfq_…"). Only such a link speaks of "the call": a link made by hand also goes to
// people who never had one. No imports: the borrower's page reads this file too. Pure.
export const isCallFollowup = (items: unknown): boolean =>
   Array.isArray(items) && items.some((i) => typeof (i as { id?: unknown } | null)?.id === 'string' && /^cfq?_/.test((i as { id: string }).id));
