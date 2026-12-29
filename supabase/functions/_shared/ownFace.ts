// Didit's DUPLICATED_FACE also comes when somebody does a second check on their OWN account (2026-12-29: a borrower with
// 3 loans paid on time was shown as "same person as another account?"; his face had matched his own check of 3 minutes
// before). Didit keeps whose check it matched, so we ask: only when every match is this same person is the warning
// dropped. No answer, or one match we can't place = it stays.
// deno-lint-ignore no-explicit-any
type Svc = any;
// deno-lint-ignore no-explicit-any
type Obj = Record<string, any>;

const DUPLICATED_FACE = 'DUPLICATED_FACE';
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

/** Did this check match only the person's own earlier ones? `own` = the ids of all their checks. Pure. */
export const matchedOnlyThemselves = (decision: unknown, userId: string, own: Set<string>): boolean => {
   const liveness = arr((decision as Obj | null)?.liveness_checks);
   const mine = (vendor: unknown, session: unknown) => vendor === userId || (typeof session === 'string' && own.has(session));
   const flagged = liveness.flatMap((c) => arr(c.warnings)).filter((w) => w.risk === DUPLICATED_FACE);
   const matches = liveness.flatMap((c) => arr(c.matches));
   if (!flagged.length || !matches.length) return false;
   const vendorOf = new Map(matches.map((m) => [m.session_id, m.vendor_data]));
   return (
      matches.every((m) => mine(m.vendor_data, m.session_id)) &&
      flagged.every((w) => {
         const id = w.additional_data?.duplicated_session_id;
         return mine(vendorOf.get(id), id);
      })
   );
};

const decisionOf = async (sessionId: string): Promise<unknown> => {
   const key = Deno.env.get('DIDIT_API_KEY');
   if (!key) throw new Error('DIDIT_API_KEY not configured');
   const base = (Deno.env.get('DIDIT_API_BASE')?.trim() || 'https://verification.didit.me/v3').replace(/\/$/, '');
   const res = await fetch(`${base}/session/${sessionId}/decision/`, {
      headers: { 'x-api-key': key, Accept: 'application/json' },
      signal: AbortSignal.timeout(6_000)
   });
   if (!res.ok) throw new Error(`Didit ${res.status}`);
   return await res.json();
};

/** The facts without DUPLICATED_FACE when each check that has it matched only this same person. Never throws. */
export const withoutOwnFace = async (svc: Svc, userId: string, facts: Obj, load = decisionOf): Promise<Obj> => {
   const warnings: unknown[] = Array.isArray(facts.didit_warnings) ? facts.didit_warnings : [];
   if (!warnings.includes(DUPLICATED_FACE)) return facts;
   try {
      const { data, error } = await svc.from('kyc_identities').select('session_id, warnings').eq('user_id', userId);
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as Array<{ session_id: string; warnings: string[] | null }>;
      const own = new Set(rows.map((r) => r.session_id));
      const flagged = rows.filter((r) => r.warnings?.includes(DUPLICATED_FACE));
      if (!flagged.length) return facts;
      const answers = await Promise.all(flagged.map(async (r) => matchedOnlyThemselves(await load(r.session_id), userId, own)));
      if (!answers.every(Boolean)) return facts;
      return { ...facts, didit_warnings: warnings.filter((w) => w !== DUPLICATED_FACE) };
   } catch (err) {
      console.warn('own face not checked', err instanceof Error ? err.message : err);
      return facts;
   }
};
