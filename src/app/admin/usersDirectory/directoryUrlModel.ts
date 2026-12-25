import { CELL_KEYS, type SortDirection, type SortKey } from '@/app/admin/scorecard/scorecardStore';
import { DEFAULT_STAGE, type StageKey, STAGES } from '@/app/admin/usersDirectory/directoryStages';

// Admin → Users: the view (tab, filters, order) as it is written in the address, so a reload, Back and a shared link
// all show the same list. Nothing in the address = the page as it opens. A linked search stays in its own `q`, which
// page.tsx reads; `q`, `user`, `tab` and anything else that is not ours is left alone. Pure: no React, no I/O.

export type PersonRole = 'all' | 'borrower' | 'lender' | 'unset';
export type JoinedFilter = 'any' | '24h' | '7d' | '30d';
export type VerificationFilter = 'all' | 'verified' | 'unverified' | 'didit' | 'world_id';
export type StatusFilter = 'all' | 'active' | 'blocked' | 'banned';

export interface DirectoryFilters {
   role: PersonRole;
   joined: JoinedFilter;
   verification: VerificationFilter;
   /** 'all', 'unknown', or a country code from the login address: "PH". */
   country: string;
   status: StatusFilter;
}

export interface DirectoryView extends DirectoryFilters {
   stage: StageKey;
   /** 'newest' = Smart order. */
   sort: SortKey;
   direction: SortDirection;
}

export const NO_FILTERS: DirectoryFilters = { role: 'all', joined: 'any', verification: 'all', country: 'all', status: 'all' };

const STAGE_KEYS = STAGES.map((s) => s.key);
const SORT_KEYS: readonly SortKey[] = ['newest', ...CELL_KEYS];
const ROLES: readonly PersonRole[] = ['all', 'borrower', 'lender', 'unset'];
const JOINED: readonly JoinedFilter[] = ['any', '24h', '7d', '30d'];
const VERIFICATION: readonly VerificationFilter[] = ['all', 'verified', 'unverified', 'didit', 'world_id'];
const STATUS: readonly StatusFilter[] = ['all', 'active', 'blocked', 'banned'];

/** A linked search shows everyone it found, never one tab of them. */
const defaultStage = (searching: boolean): StageKey => (searching ? 'everyone' : DEFAULT_STAGE);

/** One of the known values, or the default. */
const oneOf = <T extends string>(value: string | null, known: readonly T[], fallback: T): T =>
   known.includes(value as T) ? (value as T) : fallback;

/** The view the address asks for. `searching` = a linked search is on. */
export function readDirectoryView(params: URLSearchParams, searching = false): DirectoryView {
   const country = params.get('country') ?? '';
   const sort = oneOf(params.get('sort'), SORT_KEYS, 'newest');
   return {
      stage: oneOf(params.get('stage'), STAGE_KEYS, defaultStage(searching)),
      sort,
      direction: sort !== 'newest' && params.get('order') === 'low' ? 'low' : 'high',
      role: oneOf(params.get('role'), ROLES, NO_FILTERS.role),
      joined: oneOf(params.get('joined'), JOINED, NO_FILTERS.joined),
      verification: oneOf(params.get('checked'), VERIFICATION, NO_FILTERS.verification),
      country: /^([A-Za-z]{2}|unknown)$/.test(country) ? country : NO_FILTERS.country,
      status: oneOf(params.get('account'), STATUS, NO_FILTERS.status)
   };
}

/** The address for this view: only what differs from the default is written; every parameter that is not ours stays. */
export function writeDirectoryView(current: URLSearchParams, view: DirectoryView, searching = false): URLSearchParams {
   const next = new URLSearchParams(current);
   const put = (key: string, value: string, fallback: string) => {
      next.delete(key);
      if (value !== fallback) next.set(key, value);
   };
   put('stage', view.stage, defaultStage(searching));
   put('sort', view.sort, 'newest');
   put('order', view.sort === 'newest' ? 'high' : view.direction, 'high');
   put('role', view.role, NO_FILTERS.role);
   put('joined', view.joined, NO_FILTERS.joined);
   put('checked', view.verification, NO_FILTERS.verification);
   put('country', view.country, NO_FILTERS.country);
   put('account', view.status, NO_FILTERS.status);
   return next;
}

/** What the person page calls this list: "Users · Owe now", or "Users · “maria”" for a linked search. */
export function directoryTrailLabel(stage: StageKey, search: string): string {
   const label = STAGES.find((s) => s.key === stage)?.label ?? '';
   if (!search) return `Users · ${label}`;
   return stage === 'everyone' ? `Users · “${search}”` : `Users · “${search}”, ${label}`;
}
