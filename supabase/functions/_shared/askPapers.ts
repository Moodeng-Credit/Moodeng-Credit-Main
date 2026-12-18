import { ASK_PROMPT, type AskDraft, type AskFacts, PLAIN_MESSAGE, toAskDraft } from './askPapersDraft.ts';
import { deepseekJson } from './incomeDocs.ts';

/** Never throws: with the AI down the plain words are used and nothing is said about their files. */
export const draftAsk = async (apiKey: string | undefined, facts: AskFacts): Promise<AskDraft> => {
   if (!apiKey) return { ai: false, message: PLAIN_MESSAGE, notes: [] };
   try {
      return toAskDraft(
         await deepseekJson<unknown>(apiKey, ASK_PROMPT, JSON.stringify(facts), 700, { timeoutMs: 20_000, feature: 'ask_papers' }),
         facts
      );
   } catch (err) {
      console.error('ask papers draft failed', err instanceof Error ? err.message : err);
      return { ai: false, message: PLAIN_MESSAGE, notes: [] };
   }
};
