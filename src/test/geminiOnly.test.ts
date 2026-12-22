import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// George, 2026-12-22: Gemini does every AI job ("deepseek is wrong too often"). The rule is in AGENTS.md. This fails
// when new code calls another AI company by itself instead of going through mainAi.ts or geminiModel.ts.
const FUNCTIONS = join(__dirname, '../../supabase/functions');

const OTHER_AI =
   /api\.deepseek\.com|api\.openai\.com|openrouter\.ai|api\.mistral\.ai|api\.groq\.com|dashscope[\w.-]*\.aliyuncs\.com|api\.anthropic\.com|new Anthropic\(/;

/** Kept from before, each behind a switch that is off (or a balance check). Never add to this list without George's word. */
const KEPT: Record<string, string> = {
   '_shared/mainAi.ts': 'the switch itself: DeepSeek only when main_ai is not gemini',
   '_shared/deepseekAlert.ts': 'balance check, silent when Gemini is the main AI',
   '_shared/billingAlerts.ts': 'balance check',
   'deepseek-balance-watch/index.ts': 'balance check, off when Gemini is the main AI',
   '_shared/preScreening.ts': 'old speech-to-text, not reached when Gemini is the main AI',
   '_shared/statementOcr.ts': 'text reader of the gambling backup, switched off',
   '_shared/statementPhotoRead.ts': 'Test lab only: counts the cost of a try',
   '_shared/claudeClient.ts': 'the backup for proof links'
};

const files = (dir: string): string[] =>
   readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      if (e.name === 'node_modules') return [];
      const path = join(dir, e.name);
      if (e.isDirectory()) return files(path);
      return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [path] : [];
   });
/** Comments may name an address (links to docs). Only lines of code count. */
const code = (text: string) =>
   text
      .split('\n')
      .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
      .join('\n');

const calling = files(FUNCTIONS)
   .filter((path) => OTHER_AI.test(code(readFileSync(path, 'utf8'))))
   .map((path) => relative(FUNCTIONS, path).split('\\').join('/'));

describe('Gemini does every AI job', () => {
   it('no new code calls another AI company', () => {
      const added = calling.filter((path) => !(path in KEPT));
      expect(added, 'Use chatFetch (_shared/mainAi.ts) or geminiFetch (_shared/geminiModel.ts). See "AI: use Gemini" in AGENTS.md').toEqual(
         []
      );
   });

   it('the list of kept ones has nothing that is gone', () => {
      expect(Object.keys(KEPT).filter((path) => !calling.includes(path))).toEqual([]);
   });
});
