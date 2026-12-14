// The team's "+1 level / -1 level" button (admin-call-approvals 'credit_level'), fix round 2026-11-30:
//   - ladder gate CLOSED (ladder_deploy_state.functions_deployed_at not set): exactly staging's button —
//     staging's ladder (creditAndPointsStaging.ts) and a compare-and-set write of users.cs, no ceiling read and
//     no admin_shift_limit (whose 10–135 range is the new ladder's);
//   - gate OPEN (or unreadable): the new ladder via public.admin_shift_limit; anything it refuses or any error
//     is an ok:false answer with a reason, never a 500.
// Pure helpers here (deno tests: adminCreditLevel.test.ts); the function does the reads and writes.
import * as NEW from './creditAndPoints.ts';
import * as STAGING from './creditAndPointsStaging.ts';

export type LadderGate = 'open' | 'closed' | 'unknown';

/**
 * ladder_deploy_state's row → the gate. No such table (the ladder migration not applied yet) = closed: staging's
 * button. Any other read error, or no row = unknown (the new path, which the database guards). Pure.
 */
export const ladderGateOf = (row: { functions_deployed_at?: string | null } | null, error: unknown): LadderGate => {
   if (error) {
      const e = error as { code?: string; message?: string };
      return e.code === '42P01' || e.code === 'PGRST205' || /does not exist|could not find the table/i.test(e.message ?? '')
         ? 'closed'
         : 'unknown';
   }
   return !row ? 'unknown' : row.functions_deployed_at ? 'open' : 'closed';
};

/** Staging's button: what it shows and where one step goes (gate closed). Pure. */
export const stagingStep = (cs: number | null | undefined, direction: 'up' | 'down', joinedAt: string | null) => ({
   shown: STAGING.getEffectiveCreditLimit(cs, true),
   next: STAGING.shiftCreditLevel(cs, direction, joinedAt)
});

/** The new ladder's step (gate open), kept inside admin_shift_limit's whole 10–135. Pure. */
export const newStep = (cs: number | null | undefined, direction: 'up' | 'down', joinedAt: string | null) => {
   const shown = NEW.getEffectiveCreditLimit(cs, true);
   const step = NEW.shiftCreditLevel(cs, direction, joinedAt);
   return { shown, next: Math.min(NEW.MAX_CREDIT_LIMIT, Math.max(NEW.MIN_CREDIT_LIMIT, Math.floor(step))) };
};

/** admin_shift_limit refused or failed: a kind answer for the admin, nothing changed. Pure. */
export const shiftRefused = (message: string, cs: number | null) => ({
   ok: false as const,
   reason: 'shift_refused',
   summary: `The new ladder refused this change (${message.slice(0, 120)}). Nothing changed.`,
   cs
});
