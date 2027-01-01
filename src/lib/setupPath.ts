import { JOURNEY_V2_PATH, type JourneyV2, needsJourneyV2, PRE_KYC_CONNECT_PATH, type PrescreenPath, readPrescreenPath } from '@/hooks/usePreKycGate';
import { hasPrescreenPathFlag } from '@/lib/preScreening';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Where "I want to borrow" leads (until 2027-01-01 the "Start setup" button on the Welcome page led there).

export const WALLET_SETUP_PATH = '/onboarding/wallet';
const WAIT_MS = 8000;

/** The server's answer, or undefined when it did not come (an error, no signal, too slow): not the same as "no". */
const ask = async <T>(call: () => PromiseLike<{ data: unknown; error: unknown }>): Promise<T | undefined> => {
   try {
      const late = new Promise<undefined>((resolve) => window.setTimeout(() => resolve(undefined), WAIT_MS));
      const res = await Promise.race([call(), late]);
      return res && !res.error ? (res.data as T) : undefined;
   } catch {
      return undefined;
   }
};

/**
 * A new borrower's first step. The wallet page only when every answer says so: an answer that did not come leads to
 * connecting Messenger, which asks again by itself (and the request board still asks for a wallet when one is needed).
 *
 * `held` false = nothing holds them before the loan form (usePreKycGate). Connecting then sends them straight back to the board,
 * which sends them here for a wallet: round and round, now that no Welcome button stops it. So: the wallet page.
 */
export async function setupPath(held?: boolean): Promise<string> {
   const db = getSupabaseBrowserClient();
   const [v2, prescreen, walletLast] = await Promise.all([
      ask<JourneyV2 | null>(() => db.rpc('my_journey_v2')),
      ask<PrescreenPath | null>(async () => ({ data: await readPrescreenPath(), error: null })),
      ask<boolean | null>(() => db.rpc('get_wallet_last'))
   ]);
   if (needsJourneyV2(v2)) return JOURNEY_V2_PATH;
   if (walletLast === true) return PRE_KYC_CONNECT_PATH;
   if (held === false) return WALLET_SETUP_PATH;
   const walletFirst = v2 !== undefined && Boolean(prescreen) && walletLast === false && !prescreen?.on_path && !hasPrescreenPathFlag();
   return walletFirst ? WALLET_SETUP_PATH : PRE_KYC_CONNECT_PATH;
}
