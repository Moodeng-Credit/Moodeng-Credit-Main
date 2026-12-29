// Who of the quiet people may be offered a call: most of their papers are here (public.quiet_call_ready, which also reads the
// switch telegram_bot_settings.quiet_call_offer). Used by the check itself (quietCheckRun.ts) and by the cards on Home
// (closeWork.ts), so a card never says something else than what will happen.
import type { QuietRow } from './quietCheck.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

/** The steps where their papers are in and our yes or no is still to come. */
const STAGES = new Set(['asked', 'decision']);

/** Fills in `call_missing`. `look` = a dry look, also while the switch is off. An error leaves it empty: then they get the usual reminder. Never throws. */
export const withCallOffer = async (svc: Svc, rows: QuietRow[], look = false): Promise<QuietRow[]> => {
   const ids = rows.filter((r) => STAGES.has(r.stage ?? '') && (!r.skip || r.skip === 'team_in_chat') && !r.paused_id).map((r) => r.user_id);
   if (!ids.length) return rows;
   try {
      const { data, error } = await svc.rpc('quiet_call_ready', { p_users: ids, p_look: look });
      if (error) throw new Error(error.message);
      const of = new Map(((data ?? []) as Array<{ user_id: string; missing: string[] }>).map((d) => [d.user_id, d.missing]));
      return rows.map((r) => ({ ...r, call_missing: of.get(r.user_id) ?? null }));
   } catch (err) {
      console.error('[quiet check] call offer not read', err instanceof Error ? err.message : err);
      return rows;
   }
};
