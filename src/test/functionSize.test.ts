import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { importsOf, reach, resolveRelative } from '../../scripts/upload-function/plan';

// Supabase uploads whole files: a function carries every file it imports, and every file those import.
// In December 2026 about 47 shared files of the paper checks imported each other in a ring, and ten functions
// carried all of it (4.5 to 5 MB each) although eight of them used a small part. Past about 4.6 MB Supabase no
// longer packs a function on its server, and a little above that it no longer gives it back for a check.
//
// The functions named here were freed from the paper checks on purpose. This test fails when one of them
// carries them again, or grows past its line. If it fails for you: do not raise the line to get past it.
// Take what you need from a small file (or move it into one, as proofSend.ts shows) so the function stays small.

const ROOT = path.resolve(__dirname, '../../supabase/functions');
const read = (file: string): string | undefined => {
   const full = path.join(ROOT, file);
   return fs.existsSync(full) && fs.statSync(full).isFile() ? fs.readFileSync(full, 'utf8') : undefined;
};

/** The heart of the paper checks. A function that carries one of these carries nearly all of them. */
const PAPER_CHECKS = ['_shared/incomeDocs.ts', '_shared/preScreening.ts', '_shared/preScreeningAsk.ts', '_shared/proofRequests.ts'];

/** Freed functions, and the most each may carry (bytes of the files it runs). Measured when freed, with room to grow. */
const FREED: Record<string, number> = {
   'person-update': 1_500_000,
   'close-people': 1_600_000,
   'loan-request-telegram-notification': 1_500_000,
   'admin-fund-loan': 2_100_000,
   'loan-weekly-digest': 2_000_000
};

/** The chain of imports from a function's index.ts to one file, so the failure names the import to change. */
function chainTo(fn: string, target: string): string {
   const start = `${fn}/index.ts`;
   const from = new Map<string, string | null>([[start, null]]);
   const queue = [start];
   while (queue.length) {
      const file = queue.shift()!;
      if (file === target) break;
      for (const ref of importsOf(read(file) ?? '')) {
         if (ref.typeOnly) continue;
         const next = resolveRelative(file, ref.spec);
         if (!from.has(next) && read(next) !== undefined) {
            from.set(next, file);
            queue.push(next);
         }
      }
   }
   const chain: string[] = [];
   for (let file: string | null | undefined = target; file; file = from.get(file)) chain.unshift(file);
   return chain.join(' > ');
}

describe('server functions that were freed from the paper checks stay small', () => {
   for (const [fn, line] of Object.entries(FREED)) {
      it(`${fn} does not carry the paper checks and stays under ${(line / 1_000_000).toFixed(1)} MB`, () => {
         const runs = reach(`${fn}/index.ts`, read).runtime;
         expect(runs.size).toBeGreaterThan(0);
         const carried = PAPER_CHECKS.filter((file) => runs.has(file));
         expect(
            carried.map((file) => chainTo(fn, file)),
            `${fn} carries the paper checks again. The import chain is shown: change the first import that leads there.`
         ).toEqual([]);
         const bytes = [...runs].reduce((sum, file) => sum + Buffer.byteLength(read(file) ?? ''), 0);
         expect(bytes, `${fn} carries ${(bytes / 1_000_000).toFixed(2)} MB in ${runs.size} files`).toBeLessThan(line);
      });
   }
});
