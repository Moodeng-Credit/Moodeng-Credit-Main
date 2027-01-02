import type { Plugin } from 'vite';

// Three things that gave a built file a new name though nothing in it had changed. Together they renamed some 440 files in most releases (2027-01-01).
//
// 1. What a file hands to others gets short names (a, b, c …), dealt out in the order in which the others ask. So a page that used one more function
//    of app-shared swapped three letters there, and every page names app-shared. Now the build keeps the real names (output.minifyInternalExports
//    false), and here they become short again: a name's place in the alphabet. Just as short, and the same whoever asks.
// 2. And what it hands out at all follows the others: when the last page stops using a function of app-shared, that name leaves the list, and the file
//    is a new one. Now app-shared and app-loaders hand out everything of theirs that is in them, used outside or not.
// 3. The first style file has a script file next to it while the build runs. Its name changes with every new style, and everything that imports a
//    style of the first load named it. Vite takes that file out at the end, but the new names had been given by then. Only the start of the app needs
//    it: index.html asks for the style file before any page is opened.
//
// src/test/steadyNames.test.ts builds small apps and compares.

/** Groups of scripts/stableChunks.ts: the first style file, and our own code that many pages name. */
const STYLES = 'styles';
const SHARED = ['app-shared', 'app-loaders', 'app-more'];

type Chunk = {
   name: string;
   fileName: string;
   isEntry: boolean;
   isDynamicEntry: boolean;
   exports: string[];
   imports: string[];
   dynamicImports: string[];
   facadeModuleId: string | null;
   importedBindings: Record<string, string[]>;
};

const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const shortName = (n: number): string => (n < 52 ? '' : shortName(Math.floor(n / 52) - 1)) + LETTERS[n % 52];
/** Real name → short name: its place in the alphabet. Pure. */
export const shortNames = (names: readonly string[]): Map<string, string> =>
   new Map([...names].sort().map((name, n) => [name, shortName(n)]));

const isStart = (chunk: Chunk) => chunk.isEntry && !!chunk.facadeModuleId?.endsWith('.html');
const baseName = (file: string) => file.split('/').pop()!;
const pairsOf = (list: string) =>
   list
      .split(',')
      .map((one) => one.trim())
      .filter(Boolean)
      .map((one) => one.split(/\s+as\s+/))
      .map(([from, to = from]) => [from, to]);

/**
 * The code with short names where it takes from and hands to other files. Throws when it finds less than the build says there is: a name that is
 * short on one side only would stop the app. Pure.
 */
export const withShortNames = (code: string, chunk: Chunk, namesIn: (file: string) => Map<string, string> | null): string => {
   const files = new Map([...chunk.imports, ...Object.keys(chunk.importedBindings)].map((file) => [baseName(file), file]));
   const own = namesIn(chunk.fileName);
   const taken = new Set<string>();
   const handed = new Set<string>();
   const short = (names: Map<string, string> | null | undefined, name: string) => {
      if (!names) return name;
      const found = names.get(name);
      if (!found) throw new Error(`steadyNames: ${chunk.name} asks for ${name}, which is not handed out`);
      return found;
   };
   const out = code.replace(
      /\b(import|export)\s*\{([^{}]*)\}(?:\s*from\s*(["'])\.\/([^"']+)\3)?/g,
      (all, kind: string, list: string, quote: string | undefined, target: string | undefined) => {
         const file = target && files.get(target);
         const pairs = pairsOf(list);
         // Else it is a piece of text that looks like one.
         if (target ? !file : kind === 'import' || !pairs.every(([, to]) => chunk.exports.includes(to))) return all;
         const names = file ? namesIn(file) : null;
         const written = pairs.map(([from, to]) => {
            if (file) taken.add(`${file} ${from}`);
            if (kind === 'export') handed.add(to);
            const left = short(names, from);
            const right = kind === 'export' ? short(own, to) : to;
            return left === right ? left : `${left} as ${right}`;
         });
         return `${kind}{${written.join(',')}}${file ? `from${quote}./${target}${quote}` : ''}`;
      }
   );
   for (const [file, names] of Object.entries(chunk.importedBindings))
      for (const name of names)
         if (namesIn(file) && name !== '*' && !taken.has(`${file} ${name}`))
            throw new Error(`steadyNames: ${chunk.name} takes ${name} from ${file}, but not in a way this knows`);
   if (own && handed.size !== chunk.exports.length) throw new Error(`steadyNames: ${chunk.name} hands out more than was found`);
   return out;
};

/**
 * What a module exports and is in the built file, by the names it has in there: a name that two modules use has $1 behind it in one of them. Pure.
 */
export const exportsInside = (declared: readonly string[], rendered: readonly string[], source: string): string[] => {
   const byDefault = /\bexport\s+default\s+(?:async\s+)?(?:function\s*\*?\s*|class\s+)?([A-Za-z_$][\w$]*)/.exec(source)?.[1];
   const wanted = new Set(rendered.flatMap((name) => (name !== 'default' ? [name] : byDefault ? [byDefault] : [])));
   return declared.filter((name) => wanted.has(name) || wanted.has(name.replace(/\$\d+$/, '')));
};

/** The names a piece of code declares at its top. */
const declaredIn = (program: { body: readonly unknown[] }): string[] =>
   (
      program.body as Array<{ type: string; id?: { name: string } | null; declarations?: Array<{ id: { type: string; name: string } }> }>
   ).flatMap((one) =>
      one.type === 'VariableDeclaration'
         ? one.declarations!.filter(({ id }) => id.type === 'Identifier').map(({ id }) => id.name)
         : (one.type === 'FunctionDeclaration' || one.type === 'ClassDeclaration') && one.id
           ? [one.id.name]
           : []
   );

const ownExports = /\bexport\s*\{([^{}]*)\};?\s*$/;
/** The code with these names handed out too, as far as they are not yet, and which ones those are. Pure. */
export const withAllExports = (code: string, inside: readonly string[]): { code: string; added: string[] } => {
   const found = ownExports.exec(code);
   if (!found) return { code, added: [] };
   const pairs = pairsOf(found[1]);
   const local = new Set(pairs.map(([from]) => from));
   const outside = new Set(pairs.map(([, to]) => to));
   const added = [...new Set(inside)].filter((name) => !local.has(name) && !outside.has(name));
   const all = [...pairs, ...added.map((name) => [name, name])].sort(([, a], [, b]) => (a < b ? -1 : 1));
   return { code: `${code.slice(0, found.index)}export { ${all.map(([from, to]) => `${from} as ${to}`).join(', ')} };\n`, added };
};

const stylesImport = /\bimport\s*(["'])\.\/styles-[^"']+\.js\1;?\n?/g;

export const steadyNamesPlugin = (): Plugin[] => {
   /** What withAllExports added to a shared file. Who takes something from that file waits for it: the files are made side by side. */
   const added = new Map<string, { ready: Promise<string[]>; tell: (names: string[]) => void }>();
   const addedTo = (name: string) => {
      if (!added.has(name)) {
         let tell: (names: string[]) => void = () => {};
         const ready = new Promise<string[]>((done) => (tell = done));
         added.set(name, { ready, tell });
      }
      return added.get(name)!;
   };
   const exports: Plugin = {
      name: 'steady-exports',
      apply: 'build',
      renderStart: () => added.clear(),
      renderChunk: {
         order: 'pre', // while the names are still readable
         handler(code, chunk) {
            if (!SHARED.includes(chunk.name)) return null;
            const inside = Object.entries(chunk.modules).flatMap(([id, module]) =>
               module.code && !id.startsWith('\0')
                  ? exportsInside(declaredIn(this.parse(module.code)), module.renderedExports, this.getModuleInfo(id)?.code ?? '')
                  : []
            );
            const out = withAllExports(code, inside);
            addedTo(chunk.name).tell(out.added);
            return { code: out.code, map: null };
         }
      }
   };
   const shortened: Plugin = {
      name: 'steady-names',
      apply: 'build',
      outputOptions: (options) => ({ ...options, minifyInternalExports: false }),
      renderChunk: {
         order: 'post', // after it is made small, before it gets its name
         async handler(code, chunk, _options, { chunks }) {
            const all = Object.values(chunks) as Chunk[];
            const exportsOf = new Map<string, string[]>();
            for (const one of all)
               exportsOf.set(one.fileName, SHARED.includes(one.name) ? [...one.exports, ...(await addedTo(one.name).ready)] : one.exports);
            // A file that is opened by itself, or with import(), is asked for what it has by its real names.
            const opened = new Set(all.flatMap((one) => one.dynamicImports));
            const namesIn = (file: string) => {
               const one = chunks[file] as Chunk | undefined;
               return !one || one.isEntry || one.isDynamicEntry || opened.has(file) ? null : shortNames(exportsOf.get(file)!);
            };
            const out = withShortNames(code, { ...(chunk as Chunk), exports: exportsOf.get(chunk.fileName)! }, namesIn);
            return { code: isStart(chunk as Chunk) ? out : out.replace(stylesImport, ''), map: null };
         }
      },
      generateBundle: {
         order: 'pre', // before Vite hands the styles to everything that names them
         handler(_options, bundle) {
            const chunks = Object.values(bundle).filter((one) => one.type === 'chunk');
            const styles = new Set(chunks.filter((one) => one.name === STYLES).map((one) => one.fileName));
            if (!styles.size) return;
            if (!chunks.some((one) => isStart(one as Chunk) && one.imports.some((file) => styles.has(file))))
               this.error('The start of the app no longer imports the first style file: see scripts/steadyNames.ts');
            for (const one of chunks) if (!isStart(one as Chunk)) one.imports = one.imports.filter((file) => !styles.has(file));
         }
      }
   };
   return [exports, shortened];
};
