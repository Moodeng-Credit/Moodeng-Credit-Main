// The three questions asked of every photo and PDF, and the answers there are (George, 2026-12-29). Used by the readers
// (fileChecks.ts) and by the big view in the admin (src/app/admin/user/files). Pure.

export const CHECK_KINDS = ['ai', 'numbers', 'dates'] as const;
export type CheckKind = (typeof CHECK_KINDS)[number];
/** ok = looked at, nothing found. look = a person should look. bad = can't be real. cannot = looked at, could not tell. */
export type CheckState = 'ok' | 'look' | 'bad' | 'cannot';
export type OneCheck = { state: CheckState; reason?: string };
