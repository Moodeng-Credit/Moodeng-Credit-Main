// Harness: a MOCK Supabase. ?mode=due|off|done picks the call_lesson answer. Every call is recorded in window.__calls.
/* eslint-disable @typescript-eslint/no-explicit-any */
type W = Window & { __calls?: Array<[string, unknown]> };
const rec = (k: string, v: unknown) => {
   const w = window as W;
   (w.__calls = w.__calls || []).push([k, v]);
};
const mode = new URLSearchParams(location.search).get('mode') || 'due';
const slots = () => {
   const out: string[] = [];
   const base = new Date();
   base.setMinutes(0, 0, 0);
   for (let d = 1; d <= 2; d++)
      for (const hr of [11, 13, 15, 17, 19]) {
         const t = new Date(base);
         t.setDate(t.getDate() + d);
         t.setHours(hr);
         out.push(t.toISOString());
      }
   return out;
};
const chain: any = new Proxy(function () {} as any, {
   get(_t, p) {
      if (p === 'then') return (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(res);
      if (p === 'maybeSingle' || p === 'single') return () => Promise.resolve({ data: null, error: null });
      return chain;
   },
   apply() {
      return chain;
   }
});
const client = {
   rpc: async (fn: string, args?: unknown) => {
      rec('rpc:' + fn, args ?? null);
      if (fn === 'call_lesson_context') {
         if (mode === 'off') return { data: { on: false }, error: null };
         return { data: { on: true, done: mode === 'done', skipped: false, shown: false, grows: mode !== 'flat' }, error: null };
      }
      if (fn === 'call_lesson_mark') return { data: { ok: true }, error: null };
      return { data: null, error: { message: 'not in harness' } };
   },
   from: (t: string) => {
      rec('from:' + t, null);
      return chain;
   },
   functions: {
      invoke: async (name: string, opts?: { body?: Record<string, unknown> }) => {
         rec('fn:' + name, opts?.body ?? null);
         if (name === 'calcom-round-robin' && opts?.body?.action === 'slots') return { data: { slots: slots(), recommended: [] }, error: null };
         return { data: null, error: { message: 'not in harness' } };
      }
   },
   auth: {
      getSession: async () => ({ data: { session: null } }),
      getUser: async () => ({ data: { user: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } })
   },
   channel: () => ({
      on() {
         return this;
      },
      subscribe() {
         return this;
      }
   }),
   removeChannel() {}
};
export const isSupabaseBrowserConfigured = () => false;
export const getSupabaseBrowserClient = () => client as any;
export default getSupabaseBrowserClient;
