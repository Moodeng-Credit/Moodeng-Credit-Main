import { withToday } from './aiToday.ts';
import { ASK_PROMPT, type AskDraft, type AskFacts, PLAIN_MESSAGE, toAskDraft } from './askPapersDraft.ts';
import { aiName, chatFetch } from './mainAi.ts';

export const ASK_MODEL = 'deepseek-flash';

/**
 * Never throws: with the AI down the plain words are used and nothing is said about their files.
 * used = told about every answer we pay for (the caller writes it down, aiUsage.ts).
 */
export const draftAsk = async (
   apiKey: string | undefined,
   facts: AskFacts,
   used: (answer: unknown) => void = () => {}
): Promise<AskDraft> => {
   if (!apiKey) return { ai: false, message: PLAIN_MESSAGE, notes: [] };
   try {
      const res = await chatFetch({
         method: 'POST',
         headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
         signal: AbortSignal.timeout(20_000),
         body: JSON.stringify({
            model: ASK_MODEL,
            thinking: { type: 'disabled' },
            max_tokens: 700,
            response_format: { type: 'json_object' },
            messages: [
               { role: 'system', content: withToday(ASK_PROMPT) },
               { role: 'user', content: JSON.stringify(facts) }
            ]
         })
      });
      if (!res.ok) throw new Error(`${aiName(res)} ${res.status}`);
      const body = await res.json();
      used(body);
      return toAskDraft(JSON.parse(body?.choices?.[0]?.message?.content ?? ''), facts);
   } catch (err) {
      console.error('ask papers draft failed', err instanceof Error ? err.message : err);
      return { ai: false, message: PLAIN_MESSAGE, notes: [] };
   }
};
