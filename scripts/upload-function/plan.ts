// The thinking part of scripts/upload-function.sh, with no file or network access, so it can be tested
// (src/test/uploadFunction.test.ts). What it decides:
//   - which files a function really uses (its imports, followed from index.ts),
//   - what to do with a file that my change touched, given what is live now,
//   - what the login check (verify_jwt) of a function must be,
//   - which type errors are new.
// The rule behind all of it: an upload is the LIVE copy plus only my own change. Never a copy of my branch.

export type ImportRef = { spec: string; typeOnly: boolean };

// A statement may run over several lines, but never past the start of the next import / export.
const STATIC_IMPORT = /^[ \t]*(import|export)\b((?:(?!^[ \t]*(?:import|export)\b)[^'";])*?)\bfrom\s*['"]([^'"]+)['"]/gm;
const SIDE_EFFECT_IMPORT = /^[ \t]*import\s*['"]([^'"]+)['"]/gm;
const DYNAMIC_IMPORT = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

const isRelative = (spec: string): boolean => spec.startsWith('./') || spec.startsWith('../');

/** The relative imports of one file. `typeOnly` = `import type … from` / `export type … from`: the bundler leaves such a file out. */
export function importsOf(source: string): ImportRef[] {
   const found = new Map<string, boolean>(); // spec -> typeOnly (false wins)
   const add = (spec: string, typeOnly: boolean): void => {
      if (!isRelative(spec)) return;
      found.set(spec, (found.get(spec) ?? true) && typeOnly);
   };
   for (const m of source.matchAll(STATIC_IMPORT)) add(m[3], /^\s+type\b(?!\s*(,|from\b))/.test(m[2]));
   for (const m of source.matchAll(SIDE_EFFECT_IMPORT)) add(m[1], false);
   for (const m of source.matchAll(DYNAMIC_IMPORT)) add(m[1], false);
   return [...found].map(([spec, typeOnly]) => ({ spec, typeOnly }));
}

/** 'a/b/c.ts' + '../d.ts' = 'a/d.ts'. Paths use '/', as git does. */
export function resolveRelative(fromFile: string, spec: string): string {
   const parts = fromFile.split('/').slice(0, -1);
   for (const piece of spec.split('/')) {
      if (piece === '.' || piece === '') continue;
      if (piece === '..') parts.pop();
      else parts.push(piece);
   }
   return parts.join('/');
}

export type Reach = {
   /** Files the running function needs. */
   runtime: Set<string>;
   /** Runtime files plus files that are only read for their types. */
   all: Set<string>;
   /** Imported but not there. typeOnly = nothing but `import type` leads to it. */
   missing: Map<string, { typeOnly: boolean; from: string }>;
};

/** Follow the imports from `entry`. `read` gives a file's text, or undefined when the file is not there. */
export function reach(entry: string, read: (path: string) => string | undefined): Reach {
   const runtime = new Set<string>();
   const all = new Set<string>();
   const missing = new Map<string, { typeOnly: boolean; from: string }>();
   const queue: Array<{ path: string; typeOnly: boolean; from: string }> = [{ path: entry, typeOnly: false, from: '' }];
   while (queue.length) {
      const item = queue.shift()!;
      if (item.typeOnly ? all.has(item.path) : runtime.has(item.path)) continue;
      const text = read(item.path);
      if (text === undefined) {
         const before = missing.get(item.path);
         missing.set(item.path, { typeOnly: (before?.typeOnly ?? true) && item.typeOnly, from: before?.from || item.from });
         continue;
      }
      all.add(item.path);
      if (!item.typeOnly) runtime.add(item.path);
      for (const ref of importsOf(text)) {
         queue.push({ path: resolveRelative(item.path, ref.spec), typeOnly: item.typeOnly || ref.typeOnly, from: item.path });
      }
   }
   return { runtime, all, missing };
}

export type OwnFileAction =
   /** The function does not have this file: nothing to do here (the import walk adds it if my change needs it). */
   | 'not-in-bundle'
   /** Live already has my version. */
   | 'already-live'
   /** Live has exactly the version my change was made on: my version goes in. */
   | 'take-change'
   /** Live has another version (older, or patched by hand): only my change is put on top of it. */
   | 'merge-on-top'
   /** My change deletes the file: it stays in the copy, the bundler drops it when nothing imports it. */
   | 'removed-by-change'
   /** My change adds this file, but live already has a file of that name with other content: a person must look. */
   | 'added-but-live-differs';

/** What to do with one file my change touched. live = in the live function now, base = before my change, next = after it. */
export function ownFileAction(live: string | undefined, base: string | undefined, next: string | undefined): OwnFileAction {
   if (live === undefined) return 'not-in-bundle';
   if (next === undefined) return 'removed-by-change';
   if (live === next) return 'already-live';
   if (base === undefined) return 'added-but-live-differs';
   if (live === base) return 'take-change';
   return 'merge-on-top';
}

/** verify_jwt of `[functions.<fn>]` in supabase/config.toml. Not written there = true, as the Supabase CLI has it. */
export function expectedVerifyJwt(configToml: string, fn: string): boolean {
   let inSection = false;
   for (const raw of configToml.split('\n')) {
      const line = raw.trim();
      if (line.startsWith('[')) {
         inSection = line === `[functions.${fn}]`;
         continue;
      }
      if (!inSection) continue;
      const m = /^verify_jwt\s*=\s*(true|false)\b/.exec(line);
      if (m) return m[1] === 'true';
   }
   return true;
}

/**
 * The same text without the folder the copy sits in. The copy to upload is checked in '<work>/<fn>/build' and the
 * live copy in '<work>/<fn>/check-live', and deno writes the whole address into some messages, for example
 * TS2305: Module '"file:///…/build/supabase/functions/_shared/x.ts"' has no exported member 'y'.
 * Left like that, the same error reads differently in the two copies and counts as new. What stays is the path
 * from supabase/functions/ on ('_shared/x.ts'), like the file name in front of every error.
 * Every address or path that ends in supabase/functions/ is cut, with file:// in front or not. An address on the web stays.
 */
export function withoutCopyFolder(text: string): string {
   return text.replace(/(?:file:\/\/|(?<![\w:/.%-]))\/[^\s"'`]*\/supabase\/functions\//g, '');
}

/**
 * Type errors in the output of `deno check`, as 'file|TS1234|message', without line numbers (a merge moves lines)
 * and without the folder the copy sits in (see withoutCopyFolder), so two copies of the same code give the same list.
 */
export function typeErrors(denoOutput: string): string[] {
   // eslint-disable-next-line no-control-regex
   const lines = denoOutput.replace(/\u001b\[[0-9;]*m/g, '').split('\n');
   const out = new Set<string>();
   let open: { code: string; message: string } | null = null;
   for (const line of lines) {
      const head = /^(TS\d+) \[ERROR\]: (.*)$/.exec(line.trim());
      if (head) {
         open = { code: head[1], message: withoutCopyFolder(head[2]) };
         continue;
      }
      const at = /^\s*at (file:\/\/\S+?):\d+:\d+\s*$/.exec(line);
      if (at && open) {
         const file = at[1].includes('/supabase/functions/') ? at[1].split('/supabase/functions/').pop()! : at[1];
         out.add(`${file}|${open.code}|${open.message}`);
         open = null;
      }
   }
   return [...out].sort();
}

/** Errors the copy to upload has and the live copy did not have. */
export function newErrors(before: string[], after: string[]): string[] {
   const had = new Set(before);
   return after.filter((e) => !had.has(e));
}

export const hasConflictMarkers = (text: string): boolean => /^(<<<<<<< |>>>>>>> )/m.test(text);

export const isTestFile = (path: string): boolean => /(\.test|_test|\.spec)\.tsx?$/.test(path);

/** 'abc123' = that commit against its first parent. 'a..b' = everything from a to b. */
export function parseChange(arg: string): { base: string; next: string } {
   const range = /^(.+?)\.\.\.?(.+)$/.exec(arg);
   if (range) return { base: range[1], next: range[2] };
   return { base: `${arg}^`, next: arg };
}

/** Functions (folders with an index.ts, not starting with '_') that use at least one of `changed` when they run. */
export function functionsUsing(
   functionNames: string[],
   changed: string[],
   read: (path: string) => string | undefined,
   root = 'supabase/functions'
): string[] {
   const wanted = new Set(changed);
   return functionNames
      .filter((fn) => !fn.startsWith('_'))
      .filter((fn) => {
         const r = reach(`${root}/${fn}/index.ts`, read);
         for (const file of r.runtime) if (wanted.has(file)) return true;
         return false;
      })
      .sort();
}
