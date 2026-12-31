// The three questions asked of every photo and PDF, and the answers there are (George, 2026-12-29). Used by the readers
// (fileChecks.ts) and by the big view in the admin (src/app/admin/user/files). Pure.

export const CHECK_KINDS = ['ai', 'numbers', 'dates'] as const;
export type CheckKind = (typeof CHECK_KINDS)[number];
/** ok = looked at, nothing found. look = a person should look. bad = can't be real. cannot = looked at, could not tell. */
export type CheckState = 'ok' | 'look' | 'bad' | 'cannot';
export type OneCheck = { state: CheckState; reason?: string };

/** What each answer says, in the admin (fileChecksModel.ts) and in the team's post (fileFindPosts.ts). */
export const CHECK_SAYS: Record<CheckKind, Record<CheckState, string>> = {
   ai: {
      ok: 'No AI stamp found',
      look: 'AI or editing: look at it',
      bad: 'Made with AI',
      cannot: 'AI: can’t tell'
   },
   numbers: {
      ok: 'No fake address or number found',
      look: 'Address or number: look at it',
      bad: 'A name, address or number can’t be real',
      cannot: 'Address and numbers: can’t tell'
   },
   dates: {
      ok: 'No fake date found',
      look: 'Dates: look at them',
      bad: 'A date can’t be real',
      cannot: 'Dates: can’t tell'
   }
};
