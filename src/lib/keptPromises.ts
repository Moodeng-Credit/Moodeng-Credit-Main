// "What you keep up" — one card (two short screens) asked once over the loan request form (switch kept_promises_card,
// default off): the payments they make every month, how long they have kept the longest one up, and whether they help out
// in a local group. Self-reported. Team only on the way out (the person page); nothing here approves, rejects, grades or
// changes a limit.
//
// We never ask or save WHICH group it is: it could tell someone's faith, and every kind of group counts the same. So there
// is no box for its name, no donation and no "how often do you go".
// Server: kept_promises_state() / save_kept_promises() (migration 20261230060000). The server checks the same shape.
import { ACCEPTED, MAX_BYTES } from '@/app/documents/incomeDocUpload';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { forgetKept, keptUpload } from '@/lib/upload/keptUpload';

export const KEPT_PAYS = ['rent', 'bills', 'family', 'paluwagan', 'savings', 'other'] as const;
export type KeptPay = (typeof KEPT_PAYS)[number];
export const KEPT_FOR = ['lt6', '6to12', 'gt12'] as const;
export type KeptFor = (typeof KEPT_FOR)[number];
/** When they last paid it: something we can look up in their history, where "were you late?" would be only a word. */
export const KEPT_LAST = ['week', 'month', 'older'] as const;
export type KeptLast = (typeof KEPT_LAST)[number];
/** Their turn to take the pot: still to come, taken and still paying in, taken and the round is over. */
export const POT_TURNS = ['waiting', 'paying', 'finished'] as const;
export type PotTurn = (typeof POT_TURNS)[number];
/** What they do in the group. Never which group. */
export const GROUP_ROLES = ['organise', 'help', 'teach', 'money', 'join'] as const;
export type GroupRole = (typeof GROUP_ROLES)[number];
export const MAX_PROOF = 3;

export type KeptPromises = {
   /** What they pay every month; empty = nothing regular. */
   pays: KeptPay[];
   /** The one they have kept up longest, how long, and when they last paid it. Null when `pays` is empty. */
   longest: KeptPay | null;
   kept_for: KeptFor | null;
   last_paid: KeptLast | null;
   /** Only when they pay into a paluwagan. */
   pot: PotTurn | null;
   helps: boolean;
   /** Only when they help out. */
   role: GroupRole | null;
   role_for: KeptFor | null;
};

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => (list as readonly unknown[]).includes(v);

/** Pure: the whole answer makes sense (the same checks as save_kept_promises on the server). */
export const validKeptPromises = (a: Partial<KeptPromises> | null | undefined): a is KeptPromises => {
   if (!a || !Array.isArray(a.pays) || typeof a.helps !== 'boolean') return false;
   if (new Set(a.pays).size !== a.pays.length || !a.pays.every((p) => oneOf(KEPT_PAYS, p))) return false;
   if (a.pays.length === 0) {
      if (a.longest != null || a.kept_for != null || a.last_paid != null) return false;
   } else if (!a.longest || !a.pays.includes(a.longest) || !oneOf(KEPT_FOR, a.kept_for) || !oneOf(KEPT_LAST, a.last_paid)) return false;
   if (a.pays.includes('paluwagan') ? !oneOf(POT_TURNS, a.pot) : a.pot != null) return false;
   return a.helps ? oneOf(GROUP_ROLES, a.role) && oneOf(KEPT_FOR, a.role_for) : a.role == null && a.role_for == null;
};

const PAY_WORDS: Record<KeptPay, string> = {
   rent: 'rent',
   bills: 'bills or load',
   family: 'money to family',
   paluwagan: 'paluwagan',
   savings: 'savings',
   other: 'something else'
};
const FOR_WORDS: Record<KeptFor, string> = { lt6: 'under 6 months', '6to12': '6 to 12 months', gt12: 'over a year' };
const LAST_WORDS: Record<KeptLast, string> = {
   week: 'last paid within 7 days',
   month: 'last paid within a month',
   older: 'last paid over a month ago'
};
const POT_WORDS: Record<PotTurn, string> = {
   waiting: 'their turn is still to come',
   paying: 'had their turn, still paying in',
   finished: 'had their turn, round finished'
};
const ROLE_WORDS: Record<GroupRole, string> = {
   organise: 'organises things',
   help: 'helps at events',
   teach: 'teaches or coaches',
   money: 'keeps the group’s money',
   join: 'joins in'
};

/** Pure: a saved answer in plain words for the team; null when there is none. */
export const keptPromisesWords = (v: unknown): { pays: string; pot: string | null; group: string } | null => {
   const a = v && typeof v === 'object' && !Array.isArray(v) ? (v as Partial<KeptPromises>) : null;
   if (!validKeptPromises(a)) return null;
   return {
      pays:
         a.longest && a.kept_for && a.last_paid
            ? `${a.pays.map((p) => PAY_WORDS[p]).join(', ')}. Longest: ${PAY_WORDS[a.longest]}, ${FOR_WORDS[a.kept_for]}, ${LAST_WORDS[a.last_paid]}`
            : 'Nothing every month',
      pot: a.pot ? POT_WORDS[a.pot] : null,
      group: a.role && a.role_for ? `Yes, ${ROLE_WORDS[a.role]}, ${FOR_WORDS[a.role_for]}` : 'No'
   };
};

/** Signed in: should the card show? Any failure (offline, older server) = no. */
export async function keptPromisesShow(): Promise<boolean> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('kept_promises_state' as never);
      return !error && (data as { show?: unknown } | null)?.show === true;
   } catch {
      return false;
   }
}

/** Is this a file we can take as proof? */
export const proofFileOk = (f: Pick<File, 'type' | 'size'>): boolean => ACCEPTED.has(f.type) && f.size > 0 && f.size <= MAX_BYTES;

/** Saves the answer and any proof. Never throws; false when it didn't save, and files that are up are not sent again. */
export async function saveKeptPromises(answers: KeptPromises, proof: readonly File[]): Promise<boolean> {
   if (!validKeptPromises(answers)) return false;
   try {
      const supabase = getSupabaseBrowserClient();
      const paths: string[] = [];
      if (answers.helps && proof.length) {
         const { data } = await supabase.auth.getUser();
         const userId = data.user?.id;
         if (!userId) return false;
         for (const file of proof.slice(0, MAX_PROOF)) {
            // The file's own name stays on the phone: it can name the group.
            const ext = file.type === 'application/pdf' ? 'pdf' : (file.type.split('/')[1] ?? 'jpg');
            const path = await keptUpload(`${userId}/community`, {
               bucket: 'income-docs',
               file,
               makePath: () => `${userId}/community/${crypto.randomUUID()}.${ext}`,
               contentType: file.type
            });
            if (!path) return false;
            paths.push(path);
         }
      }
      const { data, error } = await supabase.rpc('save_kept_promises' as never, { p_answers: answers, p_proof: paths } as never);
      if (error || data !== true) return false;
      forgetKept(proof);
      return true;
   } catch {
      return false;
   }
}
