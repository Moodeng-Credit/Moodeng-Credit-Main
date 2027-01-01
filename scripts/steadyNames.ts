import type { Plugin } from 'vite';

// Two things that gave a built file a new name though nothing in it had changed. Together they renamed some 440 files in most releases (2027-01-01).
//
// 1. What a file hands to others gets short names (a, b, c …), dealt out in the order in which the others ask. So a page that used one more function
//    of app-shared swapped three letters there, and every page names app-shared. Now the build keeps the real names (output.minifyInternalExports
//    false), and here they become short again: a name's place in the alphabet. Just as short, and the same whoever asks.
// 2. The first style file has a script file next to it while the build runs. Its name changes with every new style, and everything that imports a
//    style of the first load named it. Vite takes that file out at the end, but the new names had been given by then. Only the start of the app needs
//    it: index.html asks for the style file before any page is opened.
//
// src/test/steadyNames.test.ts builds small apps and compares.

/** The name of the first style file's group in scripts/stableChunks.ts. */
const STYLES = 'styles';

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

const stylesImport = /\bimport\s*(["'])\.\/styles-[^"']+\.js\1;?\n?/g;

export const steadyNamesPlugin = (): Plugin => {
   return {
      name: 'steady-names',
      apply: 'build',
      outputOptions: (options) => ({ ...options, minifyInternalExports: false }),
      renderChunk: {
         order: 'post', // after it is made small, before it gets its name
         handler(code, chunk, _options, { chunks }) {
            const all = Object.values(chunks) as Chunk[];
            // A file that is opened by itself, or with import(), is asked for what it has by its real names.
            const opened = new Set(all.flatMap((one) => one.dynamicImports));
            const namesIn = (file: string) => {
               const one = chunks[file] as Chunk | undefined;
               return !one || one.isEntry || one.isDynamicEntry || opened.has(file) ? null : shortNames(one.exports);
            };
            const out = withShortNames(code, chunk as Chunk, namesIn);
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
};
