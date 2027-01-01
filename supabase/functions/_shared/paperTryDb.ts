// The stand-in database of the try door (paperTry.ts): tables in memory, answered the way supabase-js answers. Everything the paper
// flow writes lands here and is forgotten with the answer. It never opens a connection.
// A filter or a select it does not know throws: a wrong answer would look like a right one.

// deno-lint-ignore no-explicit-any
type Any = any;
export type Row = Record<string, Any>;
export type Write = { table: string; op: 'insert' | 'upsert' | 'update' | 'delete' | 'rpc' | 'storage'; rows: number; keys: string[] };

/** "extracted->accounts->0->>doc_type" on a row, as PostgREST reads it. Pure. */
export const valueAt = (row: Row, path: string): unknown => {
   const parts = path.split(/(->>|->)/);
   let v: Any = row[parts[0].trim()];
   let text = false;
   for (let i = 1; i < parts.length; i += 2) {
      text = parts[i] === '->>';
      v = v == null ? null : v[parts[i + 1].trim()];
   }
   return text && v != null && typeof v !== 'string' ? JSON.stringify(v) : (v ?? null);
};

const holds = (has: Any, want: Any): boolean => {
   if (Array.isArray(want)) return Array.isArray(has) && want.every((w) => has.some((h) => holds(h, w)));
   if (want && typeof want === 'object') return !!has && typeof has === 'object' && !Array.isArray(has) && Object.entries(want).every(([k, v]) => holds(has[k], v));
   return has === want;
};
const like = (v: unknown, pattern: string, flags = ''): boolean =>
   v != null && new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\*|%/g, '[\\s\\S]*').replace(/_/g, '[\\s\\S]')}$`, flags).test(String(v));
/** Dates as moments (the saved text can be "+00:00" or "Z"), anything else as it is. */
const order = (v: Any): Any => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) ? Date.parse(v) : v);
const parsed = (v: Any): Any => {
   if (typeof v !== 'string') return v;
   if (v.startsWith('{') && !v.startsWith('{"')) return v.slice(1, -1).split(',').filter(Boolean).map((x) => x.replace(/^"|"$/g, ''));
   try {
      return JSON.parse(v);
   } catch {
      return v;
   }
};
const OPS: Record<string, (has: Any, want: Any) => boolean> = {
   eq: (h, w) => h != null && String(order(h)) === String(order(w)),
   neq: (h, w) => h != null && String(order(h)) !== String(order(w)),
   gt: (h, w) => h != null && order(h) > order(w),
   gte: (h, w) => h != null && order(h) >= order(w),
   lt: (h, w) => h != null && order(h) < order(w),
   lte: (h, w) => h != null && order(h) <= order(w),
   like: (h, w) => like(h, String(w)),
   ilike: (h, w) => like(h, String(w), 'i'),
   is: (h, w) => (h ?? null) === (w === 'null' ? null : w === 'true' ? true : w === 'false' ? false : w),
   in: (h, w) => h != null && (Array.isArray(w) ? w : String(w).replace(/^\(|\)$/g, '').split(',').map((x) => x.replace(/^"|"$/g, ''))).map(String).includes(String(h)),
   contains: (h, w) => holds(h, parsed(w)),
   cs: (h, w) => holds(h, parsed(w)),
   overlaps: (h, w) => Array.isArray(h) && (parsed(w) as Any[]).some((x) => h.includes(x)),
   ov: (h, w) => Array.isArray(h) && (parsed(w) as Any[]).some((x) => h.includes(x))
};
const test = (op: string, has: Any, want: Any): boolean => {
   const go = OPS[op];
   if (!go) throw new Error(`paper_try: the stand-in database does not know the filter "${op}"`);
   return go(has, want);
};
/** Commas outside brackets and quotes. */
const pieces = (s: string): string[] => {
   const out: string[] = [];
   let depth = 0;
   let quoted = false;
   let at = 0;
   for (let i = 0; i <= s.length; i++) {
      const c = s[i];
      if (c === '"') quoted = !quoted;
      else if (!quoted && c === '(') depth++;
      else if (!quoted && c === ')') depth--;
      if (i === s.length || (c === ',' && !depth && !quoted)) {
         out.push(s.slice(at, i).trim());
         at = i + 1;
      }
   }
   return out.filter(Boolean);
};
/** One condition of .or(): "review.is.null", "facts->web_pays.not.is.null", "and(a.eq.1,b.eq.2)". */
const condition = (text: string): ((r: Row) => boolean) => {
   const group = /^(and|or)\((.*)\)$/s.exec(text);
   if (group) {
      const list = pieces(group[2]).map(condition);
      return (r) => (group[1] === 'and' ? list.every((t) => t(r)) : list.some((t) => t(r)));
   }
   const m = /^(.+?)\.(not\.)?(\w+)\.(.*)$/s.exec(text);
   if (!m || !OPS[m[3]]) throw new Error(`paper_try: the stand-in database does not know "${text}"`);
   const want = m[4].replace(/^"|"$/g, '');
   return (r) => {
      const has = valueAt(r, m[1]);
      const ok = test(m[3], has, want);
      return m[2] ? !ok && (m[3] === 'is' || has != null) : ok;
   };
};

export type Memory = {
   tables: Record<string, Row[]>;
   writes: Write[];
   /** Tables that were asked and have nothing here. */
   empty: Set<string>;
   rpcs: Set<string>;
   svc: Any;
   /** The last time anything was asked: when it is quiet, the work is over. */
   touched: () => number;
};

/** `rpc`: answers for database functions; any other gets null. `file`: the bytes behind a path. `link`: which key of a row leads to another table. */
export const memoryDb = (
   tables: Record<string, Row[]>,
   opts: { rpc?: Record<string, (args: Row, tables: Record<string, Row[]>) => unknown>; file?: (path: string) => { bytes: Uint8Array<ArrayBuffer>; mime: string } | null }
): Memory => {
   const writes: Write[] = [];
   const empty = new Set<string>();
   const rpcs = new Set<string>();
   let last = Date.now();
   const copy = <T>(v: T): T => (v === undefined ? v : structuredClone(v));

   /** The columns asked for: "id, from:extracted->>period_start, user:users!key(market)". */
   const pick = (row: Row, cols: string | null): Row => {
      if (!cols || cols.trim() === '*') return copy(row);
      const out: Row = {};
      for (const c of pieces(cols.replace(/\s+/g, ' '))) {
         const join = /^(?:(\w+):)?(\w+)(?:!\w+)?\((.*)\)$/s.exec(c);
         if (join) {
            const key = row.user_id ?? row.borrower_user_id;
            const other = join[2] === 'users' ? (tables.users ?? []).find((u) => u.id === key) : undefined;
            if (join[2] !== 'users') empty.add(join[2]);
            out[join[1] ?? join[2]] = other ? pick(other, join[3]) : null;
            continue;
         }
         if (c === '*') {
            Object.assign(out, copy(row));
            continue;
         }
         const named = /^(\w+):(.+)$/s.exec(c);
         const path = (named ? named[2] : c).replace(/::\w+$/, '');
         out[named ? named[1] : (path.split(/->>?/).pop() as string)] = copy(valueAt(row, path));
      }
      return out;
   };

   const from = (table: string) => {
      const tests: Array<(r: Row) => boolean> = [];
      const sorts: Array<{ by: string; up: boolean; nullsFirst: boolean }> = [];
      let cols: string | null = null;
      let read = false;
      let one: 'single' | 'maybe' | null = null;
      let limit: [number, number] | null = null;
      let counted = false;
      let headOnly = false;
      let act: { op: 'insert' | 'upsert' | 'update' | 'delete'; rows: Row[]; onConflict?: string; ignore?: boolean } | null = null;
      const run = () => {
         last = Date.now();
         const rows = (tables[table] ??= []);
         let hit: Row[];
         if (act?.op === 'insert' || act?.op === 'upsert') {
            const keys = (act.onConflict ?? 'id').split(',').map((k) => k.trim());
            hit = [];
            for (const given of act.rows) {
               const old = act.op === 'upsert' ? rows.find((r) => keys.every((k) => given[k] !== undefined && r[k] === given[k])) : undefined;
               if (old) {
                  if (act.ignore) continue;
                  hit.push(Object.assign(old, copy(given)));
               } else {
                  const made = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...copy(given) };
                  rows.push(made);
                  hit.push(made);
               }
            }
         } else {
            hit = rows.filter((r) => tests.every((t) => t(r)));
            if (act?.op === 'update') for (const r of hit) Object.assign(r, copy(act.rows[0]));
            if (act?.op === 'delete') tables[table] = rows.filter((r) => !hit.includes(r));
         }
         if (act) writes.push({ table, op: act.op, rows: hit.length, keys: Object.keys(act.rows[0] ?? {}) });
         else if (!rows.length) empty.add(table);
         const count = counted ? hit.length : null;
         for (const s of [...sorts].reverse())
            hit = [...hit].sort((a, b) => {
               const [x, y] = [order(valueAt(a, s.by)), order(valueAt(b, s.by))];
               if (x == null || y == null) return x == null && y == null ? 0 : (x == null) === s.nullsFirst ? -1 : 1;
               return x === y ? 0 : x < y === s.up ? -1 : 1;
            });
         if (limit) hit = hit.slice(limit[0], limit[1]);
         if (act && !read) return { data: null, error: null, count, status: 204 };
         if (headOnly) return { data: null, error: null, count, status: 200 };
         const data = hit.map((r) => pick(r, cols));
         if (one === 'single' && data.length !== 1) return { data: null, error: { message: `${data.length} rows`, code: 'PGRST116' }, count, status: 406 };
         return { data: one ? (data[0] ?? null) : data, error: null, count, status: 200 };
      };
      const known: Record<string, (...a: Any[]) => void> = {
         select: (c?: string, o?: { count?: string; head?: boolean }) => {
            cols = c ?? '*';
            read = true;
            counted = !!o?.count;
            headOnly = o?.head === true;
         },
         insert: (r: Row | Row[]) => void (act = { op: 'insert', rows: [r].flat() }),
         upsert: (r: Row | Row[], o?: { onConflict?: string; ignoreDuplicates?: boolean }) =>
            void (act = { op: 'upsert', rows: [r].flat(), onConflict: o?.onConflict, ignore: o?.ignoreDuplicates }),
         update: (r: Row) => void (act = { op: 'update', rows: [r] }),
         delete: () => void (act = { op: 'delete', rows: [] }),
         match: (o: Row) => void Object.entries(o).forEach(([k, v]) => tests.push((r) => test('eq', valueAt(r, k), v))),
         not: (k: string, op: string, v: unknown) =>
            void tests.push((r) => {
               const has = valueAt(r, k);
               return !test(op, has, v) && (op === 'is' || has != null);
            }),
         filter: (k: string, op: string, v: unknown) =>
            void tests.push((r) => (op.startsWith('not.') ? !test(op.slice(4), valueAt(r, k), v) : test(op, valueAt(r, k), v))),
         or: (s: string) => {
            const any = pieces(s).map(condition);
            tests.push((r) => any.some((t) => t(r)));
         },
         order: (by: string, o?: { ascending?: boolean; nullsFirst?: boolean }) => {
            const up = o?.ascending !== false;
            sorts.push({ by, up, nullsFirst: o?.nullsFirst ?? !up });
         },
         limit: (n: number) => void (limit = [0, n]),
         range: (a: number, b: number) => void (limit = [a, b + 1]),
         single: () => void (one = 'single'),
         maybeSingle: () => void (one = 'maybe'),
         abortSignal: () => undefined,
         returns: () => undefined,
         throwOnError: () => undefined
      };
      for (const op of ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'is', 'in', 'contains', 'overlaps'])
         known[op] = (k: string, v: unknown) => void tests.push((r) => test(op, valueAt(r, k), v));
      let done: Promise<Any> | null = null;
      const b: Any = new Proxy(
         {},
         {
            get: (_t, prop: string) => {
               if (prop === 'then') {
                  done ??= Promise.resolve().then(run);
                  return done.then.bind(done);
               }
               if (prop === 'catch' || prop === 'finally') {
                  done ??= Promise.resolve().then(run);
                  return (done as Any)[prop].bind(done);
               }
               const go = known[prop];
               if (!go) throw new Error(`paper_try: the stand-in database does not know .${String(prop)}()`);
               return (...args: Any[]) => (go(...args), b);
            }
         }
      );
      return b;
   };

   const svc = {
      from,
      rpc: (fn: string, args: Row = {}) => {
         last = Date.now();
         rpcs.add(fn);
         const answer = Promise.resolve().then(async () => ({ data: opts.rpc?.[fn] ? ((await opts.rpc[fn](args, tables)) ?? null) : null, error: null, count: null }));
         // supabase-js lets a call be narrowed after it: nothing here needs it.
         return Object.assign(answer, { abortSignal: () => answer, maybeSingle: () => answer, single: () => answer });
      },
      auth: { admin: { getUserById: () => Promise.resolve({ data: { user: null }, error: null }) } },
      storage: {
         from: (bucket: string) => {
            const put = (path: string) => {
               last = Date.now();
               writes.push({ table: `storage:${bucket}`, op: 'storage', rows: 1, keys: [] });
               return Promise.resolve({ data: { path }, error: null });
            };
            return {
               download: (path: string) => {
                  last = Date.now();
                  const f = opts.file?.(path);
                  return Promise.resolve(f ? { data: new Blob([f.bytes], { type: f.mime }), error: null } : { data: null, error: { message: 'not found' } });
               },
               upload: put,
               update: put,
               remove: (paths: string[]) => put(paths[0] ?? ''),
               list: () => Promise.resolve({ data: [], error: null }),
               createSignedUrl: () => Promise.resolve({ data: { signedUrl: 'https://example.invalid/file' }, error: null }),
               createSignedUrls: (paths: string[]) => Promise.resolve({ data: paths.map((path) => ({ path, signedUrl: 'https://example.invalid/file' })), error: null }),
               getPublicUrl: () => ({ data: { publicUrl: 'https://example.invalid/file' } })
            };
         }
      }
   };
   return { tables, writes, empty, rpcs, svc, touched: () => last };
};
