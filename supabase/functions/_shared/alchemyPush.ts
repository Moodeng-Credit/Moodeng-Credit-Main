// Alchemy "Address Activity" webhook helpers (webhook/index.ts). Pure apart from Web Crypto, so vitest
// covers them (src/test/alchemyPush.test.ts).

export type UsdcDeposit = { to: string; from: string; amount: number; hash: string };

/** Lowercase hex HMAC-SHA256 of the raw body with the webhook's signing key, compared in constant time. */
export const verifyAlchemySignature = async (rawBody: string, signature: string, signingKey: string): Promise<boolean> => {
   const enc = new TextEncoder();
   const key = await crypto.subtle.importKey('raw', enc.encode(signingKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
   const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(rawBody)));
   const expected = [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
   const got = signature.trim().toLowerCase();
   if (got.length !== expected.length) return false;
   let diff = 0;
   for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ got.charCodeAt(i);
   return diff === 0;
};

/** USDC transfers in an ADDRESS_ACTIVITY payload (any other asset or event type is ignored). */
export const alchemyUsdcDeposits = (payload: unknown, usdcAddress: string): UsdcDeposit[] => {
   const p = payload as { type?: string; event?: { activity?: unknown[] } } | null;
   if (!p || p.type !== 'ADDRESS_ACTIVITY' || !Array.isArray(p.event?.activity)) return [];
   const usdc = usdcAddress.toLowerCase();
   const out: UsdcDeposit[] = [];
   for (const raw of p.event!.activity!) {
      const a = raw as {
         fromAddress?: string;
         toAddress?: string;
         value?: number;
         hash?: string;
         rawContract?: { address?: string };
      };
      if ((a.rawContract?.address ?? '').toLowerCase() !== usdc) continue;
      const to = (a.toAddress ?? '').toLowerCase();
      if (!/^0x[0-9a-f]{40}$/.test(to)) continue;
      out.push({ to, from: (a.fromAddress ?? '').toLowerCase(), amount: Number(a.value ?? 0), hash: a.hash ?? '' });
   }
   return out;
};
