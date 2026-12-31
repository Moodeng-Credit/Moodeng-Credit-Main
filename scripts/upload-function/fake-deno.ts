// A stand-in for `deno check`, for the tests of the upload script (src/test/uploadFunction.test.ts).
// Called like the real one: check [--config <file>] supabase/functions/<fn>/index.ts, in the folder of a copy.
// It "finds" a type error on every line of the function's files (the ones it imports, type-only ones too) that says
//    // FAKE-TYPE-ERROR TS2305: Module '"<functions>/_shared/x.ts"' has no exported member 'gone'.
// and prints it the way deno does: the whole address of the copy in the "at" line, and in the message too where
// the line says <functions> (= the address of supabase/functions in THIS copy). So the same error comes out with
// '…/build/…' in one copy and '…/check-live/…' in the other, which is what the real deno does.
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

import { reach } from './plan.ts';

const entry = process.argv[process.argv.length - 1];
const here = pathToFileURL(process.cwd()).href;
const read = (p: string): string | undefined => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : undefined);

const errors: string[] = [];
for (const file of [...reach(entry, read).all].sort()) {
   (read(file) ?? '').split('\n').forEach((line, i) => {
      const m = /\/\/ FAKE-TYPE-ERROR (TS\d+): (.*)$/.exec(line);
      if (!m) return;
      const message = m[2].split('<functions>').join(`${here}/supabase/functions`);
      errors.push(`${m[1]} [ERROR]: ${message}\n${line}\n~~~~\n    at ${here}/${file}:${i + 1}:1\n`);
   });
}

console.error(`Check ${here}/${entry}`);
if (errors.length) {
   console.error(`${errors.join('\n')}\nFound ${errors.length} error${errors.length > 1 ? 's' : ''}.\n\nerror: Type checking failed.`);
   process.exit(1);
}
