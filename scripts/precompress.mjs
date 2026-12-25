// Compresses every code and style file of the build as strongly as brotli can: about a fifth smaller to download than
// what the host makes itself. The copies go to dist/assets-br under the same names; vercel.json sends them to browsers
// that take brotli. The plain files stay for everyone else.
//
// Runs last in the build, when no file changes any more. Every file must get its copy: vercel.json does not look back
// at the plain one, so anything wrong here stops the build and the site stays on the version before.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, brotliDecompress, constants } from 'node:zlib';

const compress = promisify(brotliCompress);
const decompress = promisify(brotliDecompress);

const from = path.resolve(process.argv[2] ?? 'dist/assets');
const to = path.resolve(process.argv[3] ?? 'dist/assets-br');

const files = (await readdir(from, { recursive: true, withFileTypes: true }))
   .filter((f) => f.isFile() && /\.(?:js|mjs|css)$/.test(f.name))
   .map((f) => path.relative(from, path.join(f.parentPath, f.name)));
if (!files.length) throw new Error(`precompress: no code files in ${from}`);

let plain = 0;
let small = 0;
const queue = [...files];
const worker = async () => {
   for (let name = queue.pop(); name; name = queue.pop()) {
      const body = await readFile(path.join(from, name));
      const packed = await compress(body, {
         params: {
            [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
            [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
            [constants.BROTLI_PARAM_SIZE_HINT]: body.length
         }
      });
      if (!body.equals(await decompress(packed))) throw new Error(`precompress: ${name} does not unpack to itself`);
      await mkdir(path.dirname(path.join(to, name)), { recursive: true });
      await writeFile(path.join(to, name), packed);
      plain += body.length;
      small += packed.length;
   }
};
// zlib works in 4 threads of its own.
await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, worker));

const kb = (n) => `${Math.round(n / 1024)} KB`;
console.log(`precompress: ${files.length} files, ${kb(plain)} -> ${kb(small)}`);
