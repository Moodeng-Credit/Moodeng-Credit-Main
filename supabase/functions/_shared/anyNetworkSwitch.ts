// Any-network pay-in address on Repay (owner 2026-12-06, after two borrowers sent USDC on Ethereum).
//
// Each borrower's Stableyard address is ONE 0x address that takes USDC / USDT on Base, Ethereum, Polygon,
// Arbitrum and BNB and settles it as USDC on Base into their own Moodeng wallet. Showing that address on
// Repay, instead of the wallet's own, means a wrong network no longer loses or delays the money.
//
// Switch: telegram_bot_settings.any_network_address = {"mode":"off"|"test"|"on","user_ids":[...]}
//   off  (or no row, or unreadable): nobody. Repay is exactly as before.
//   test: only the listed user ids.
//   on:   everyone.
// Read by stableyard-deposit-address; the app asks it with { anyNetwork: true }.
export type AnyNetworkSwitch = { mode: 'off' | 'test' | 'on'; userIds: string[] };

export const ANY_NETWORK_SETTING_KEY = 'any_network_address';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Anything unreadable is "off": a typo in the setting must never open this to everyone. */
export const parseAnyNetworkSwitch = (raw: string | null | undefined): AnyNetworkSwitch => {
   const off: AnyNetworkSwitch = { mode: 'off', userIds: [] };
   if (!raw || !raw.trim()) return off;
   let parsed: unknown;
   try {
      parsed = JSON.parse(raw);
   } catch {
      return off;
   }
   if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return off;
   const record = parsed as { mode?: unknown; user_ids?: unknown };
   const mode = record.mode === 'on' || record.mode === 'test' ? record.mode : 'off';
   const userIds = Array.isArray(record.user_ids)
      ? record.user_ids.filter((id): id is string => typeof id === 'string' && UUID.test(id)).map((id) => id.toLowerCase())
      : [];
   return { mode, userIds };
};

export const anyNetworkCovers = (cfg: AnyNetworkSwitch, userId: string | null | undefined): boolean => {
   if (!userId) return false;
   if (cfg.mode === 'on') return true;
   return cfg.mode === 'test' && cfg.userIds.includes(userId.toLowerCase());
};
