// Tests only: a made-up database with one person in it, for the bot's "where is this person" reads.
// deno-lint-ignore-file no-explicit-any
export type FakeBotDb = { user?: Record<string, unknown> | null; gated?: boolean; settings?: Record<string, string>; settingsDown?: boolean };

export const fakeBotDb = ({ user = null, gated = false, settings = {}, settingsDown = false }: FakeBotDb) => {
   const reads: string[] = [];
   const from = (table: string) => {
      let key = '';
      const answer = () => {
         reads.push(key ? `${table}:${key}` : table);
         if (table === 'telegram_bot_settings')
            return settingsDown ? { data: null, error: { message: 'down' } } : { data: key in settings ? { value: settings[key] } : null, error: null };
         if (table === 'users') return { data: user, error: null };
         return { data: null, error: null };
      };
      const q: any = {
         select: () => q,
         eq: (column: string, value: string) => {
            if (column === 'key') key = value;
            return q;
         },
         or: () => q,
         order: () => q,
         limit: () => q,
         maybeSingle: () => Promise.resolve(answer()),
         then: (done: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(done)
      };
      return q;
   };
   const svc: any = { from, rpc: (fn: string) => Promise.resolve({ data: fn === 'needs_pre_kyc_gate' ? gated : null, error: null }) };
   return { svc, reads };
};
