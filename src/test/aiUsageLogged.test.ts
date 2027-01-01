import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// George, 2027-01-01: our own count of the AI bill (table ai_usage) was about a fifth lower than what Google charged,
// because 17 places asked Gemini and wrote nothing down. This fails when new code asks the AI and does not count it.
const FUNCTIONS = join(__dirname, '../../supabase/functions');

const ASKS = /\b(chatFetch|geminiFetch)\(/;
const COUNTS = /\blogAiUsage\(/;

/** Files that ask without counting, each for a reason. */
const KEPT: Record<string, string> = {
   '_shared/mainAi.ts': 'the door itself, and its "Say ok" before a queue (about 20 tokens)',
   '_shared/askPapers.ts': 'hands every answer to its caller, who counts it (admin-call-approvals)'
};

const files = (dir: string): string[] =>
   readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      if (e.name === 'node_modules') return [];
      const path = join(dir, e.name);
      if (e.isDirectory()) return files(path);
      return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [path] : [];
   });
/** Only lines of code count, not comments. */
const code = (text: string) =>
   text
      .split('\n')
      .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
      .join('\n');

const silent = files(FUNCTIONS)
   .filter((path) => {
      const text = code(readFileSync(path, 'utf8'));
      return ASKS.test(text) && !COUNTS.test(text);
   })
   .map((path) => relative(FUNCTIONS, path).split('\\').join('/'));

describe('every AI call is counted', () => {
   it('no file asks the AI without writing down what it cost', () => {
      const added = silent.filter((path) => !(path in KEPT));
      expect(
         added,
         'After the answer: logAiUsage(<feature>, <model>, geminiTokens(json) or chatTokens(body)). See _shared/aiUsage.ts'
      ).toEqual([]);
   });

   it('the list of kept ones has nothing that is gone', () => {
      expect(Object.keys(KEPT).filter((path) => !silent.includes(path))).toEqual([]);
   });
});
