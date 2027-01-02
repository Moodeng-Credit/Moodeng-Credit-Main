// A tiny stand-in for the Supabase client, for deno tests of handlers (no network, no database).
// rows: table → rows; filters eq / is / gte / lte / in / or / not-null / neq are applied; order + limit too.
// Writes (insert / update / upsert / delete) are recorded in `writes` and applied to `rows`.
type Row = Record<string, unknown>;

export type FakeSvc = {
   from: (table: string) => unknown;
   rpc: (fn: string, args?: unknown) => Promise<{ data: unknown; error: null }>;
   writes: Array<{ table: string; op: string; values: unknown; filters: string[] }>;
   reads: string[];
   rows: Record<string, Row[]>;
};

export const fakeSvc = (rows: Record<string, Row[]>, rpcs: Record<string, unknown> = {}): FakeSvc => {
   const svc: FakeSvc = {
      rows,
      writes: [],
      reads: [],
      rpc: (fn) => Promise.resolve({ data: rpcs[fn] ?? null, error: null }),
      from: (table: string) => {
         const preds: Array<(r: Row) => boolean> = [];
         const filters: string[] = [];
         let order: { col: string; asc: boolean } | null = null;
         let limit: number | null = null;
         let offset = 0;
         let op: 'select' | 'update' | 'insert' | 'upsert' | 'delete' = 'select';
         let values: unknown = null;
         // upsert with ignoreDuplicates: the column whose existing row is left alone
         let ignore: string | null = null;
         const run = () => {
            if (op !== 'select') {
               svc.writes.push({ table, op, values, filters });
               const list = (rows[table] ??= []);
               const onConflict = ignore;
               if (op === 'upsert' && onConflict && list.some((r) => r[onConflict] === (values as Row)[onConflict]))
                  return { data: null, error: null };
               if (op === 'insert' || op === 'upsert') list.push(...((Array.isArray(values) ? values : [values]) as Row[]));
               if (op === 'update') {
                  // Like the real client with .select(): the rows that matched BEFORE the write come back changed.
                  const hit = list.filter((r) => preds.every((p) => p(r)));
                  for (const r of hit) Object.assign(r, values);
                  return { data: hit, error: null };
               }
               if (op === 'delete') {
                  const hit = list.filter((r) => preds.every((p) => p(r)));
                  rows[table] = list.filter((r) => !hit.includes(r));
                  return { data: hit, error: null };
               }
               return { data: null, error: null };
            }
            svc.reads.push(table);
            let out = (rows[table] ?? []).filter((r) => preds.every((p) => p(r)));
            if (order) {
               const { col, asc } = order;
               out = [...out].sort(
                  (a, b) => (String(a[col]) < String(b[col]) ? -1 : String(a[col]) > String(b[col]) ? 1 : 0) * (asc ? 1 : -1)
               );
            }
            if (limit != null) out = out.slice(offset, offset + limit);
            return { data: out, error: null };
         };
         // "auto_check->>at": one key inside a JSON column, as text.
         const at = (r: Row, c: string): unknown => {
            const [col, key] = c.split('->>');
            return key === undefined ? r[c] : (r[col] as Row | null | undefined)?.[key];
         };
         const b: Record<string, unknown> = {
            select: () => b,
            eq: (c: string, v: unknown) => (filters.push(`${c}=${v}`), preds.push((r) => at(r, c) === v), b),
            neq: (c: string, v: unknown) => (preds.push((r) => r[c] !== v), b),
            is: (c: string, v: unknown) => (filters.push(`${c} is ${v}`), preds.push((r) => (at(r, c) ?? null) === v), b),
            gte: (c: string, v: string) => (preds.push((r) => String(r[c] ?? '') >= v), b),
            lte: (c: string, v: string) => (filters.push(`${c}<=${v}`), preds.push((r) => r[c] != null && String(r[c]) <= v), b),
            in: (c: string, v: unknown[]) => (preds.push((r) => v.includes(r[c])), b),
            // "a.is.null,a.eq.x,a.lt.x,a.neq.x": the ones the handlers use.
            or: (text: string) => {
               const tests = text.split(',').map((t) => t.match(/^(\w+)\.(is|eq|neq|lt)\.(.*)$/));
               preds.push((r) =>
                  tests.some((m) => {
                     if (!m) return false;
                     const v = r[m[1]] ?? null;
                     if (m[2] === 'is') return v === null;
                     if (m[2] === 'lt') return v !== null && String(v) < m[3];
                     return m[2] === 'eq' ? v === m[3] : v !== null && v !== m[3];
                  })
               );
               return b;
            },
            not: (c: string, _o: string, _v: unknown) => (preds.push((r) => r[c] != null), b),
            order: (col: string, o?: { ascending?: boolean }) => ((order = { col, asc: o?.ascending !== false }), b),
            limit: (n: number) => ((limit = n), b),
            range: (from: number, to: number) => ((offset = from), (limit = to - from + 1), b),
            insert: (v: unknown) => ((op = 'insert'), (values = v), b),
            upsert: (v: unknown, o?: { onConflict?: string; ignoreDuplicates?: boolean }) => (
               (op = 'upsert'),
               (values = v),
               (ignore = o?.ignoreDuplicates ? (o.onConflict ?? null) : null),
               b
            ),
            delete: () => ((op = 'delete'), b),
            update: (v: unknown) => ((op = 'update'), (values = v), b),
            maybeSingle: () => Promise.resolve(run()).then((r) => ({ ...r, data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data })),
            then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej)
         };
         return b;
      }
   };
   return svc;
};
