import { withToday } from './aiToday.ts';
import { chatTokens, logAiUsage } from './aiUsage.ts';
import { ASK_PROMPT, type AskDraft, type AskFacts, PLAIN_MESSAGE, toAskDraft } from './askPapersDraft.ts';

const MODEL = 'deepseek-v4-pro';

/** Never throws: with the AI down the plain words are used and nothing is said about their files. */
export const draftAsk = async (apiKey: string | undefined, facts: AskFacts): Promise<AskDraft> => {
   if (!apiKey) return { ai: false, message: PLAIN_MESSAGE, notes: [] };
   try {
      const res = await fetch('https://api.deepseek.com/chat/completions', {
         method: 'POST',
         headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
         signal: AbortSignal.timeout(20_000),
         body: JSON.stringify({
            model: MODEL,
            thinking: { type: 'disabled' },
            max_tokens: 700,
            response_format: { type: 'json_object' },
            messages: [
               { role: 'system', content: withToday(ASK_PROMPT) },
               { role: 'user', content: JSON.stringify(facts) }
            ]
         })
      });
      if (!res.ok) throw new Error(`DeepSeek ${res.status}`);
      const body = await res.json();
      logAiUsage('ask_papers', MODEL, chatTokens(body));
      return toAskDraft(JSON.parse(body?.choices?.[0]?.message?.content ?? ''), facts);
   } catch (err) {
      console.error('ask papers draft failed', err instanceof Error ? err.message : err);
      return { ai: false, message: PLAIN_MESSAGE, notes: [] };
   }
};
