import { withToday } from './aiToday.ts';

// The second AI for proof links (George 2026-12-15): Google's was out of credit for days and overloaded for hours,
// and papers went unread. When Gemini can't answer, Claude (Anthropic) gets the same question and the same files.
// Off until the vault has ANTHROPIC_API_KEY: without it nothing is sent there and everything works as before.

export const BACKUP_MODEL = 'claude-opus-5-5';
export const BACKUP_NAME = 'Claude';

export type AiPart = { text: string } | { inlineData: { mimeType: string; data: string } };
type ImageType = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';

/** What the file really is, from its first bytes: phones name a PNG .jpg, and Claude refuses a wrong label. Pure. */
export const realType = (base64: string): ImageType | 'application/pdf' | null =>
   base64.startsWith('/9j/')
      ? 'image/jpeg'
      : base64.startsWith('iVBORw0KGgo')
        ? 'image/png'
        : base64.startsWith('UklGR')
          ? 'image/webp'
          : base64.startsWith('R0lGOD')
            ? 'image/gif'
            : base64.startsWith('JVBERi')
              ? 'application/pdf'
              : null;

/** Our question as Claude takes it. A file it can't open (HEIC) fails the call: never a read that skips one in silence. Pure. */
export const toClaudeContent = (parts: AiPart[]) =>
   parts.map((p) => {
      if ('text' in p) return { type: 'text' as const, text: p.text };
      const type = realType(p.inlineData.data);
      if (!type) throw new Error(`backup reader can't open ${p.inlineData.mimeType}`);
      const { data } = p.inlineData;
      return type === 'application/pdf'
         ? { type: 'document' as const, source: { type: 'base64' as const, media_type: type, data } }
         : { type: 'image' as const, source: { type: 'base64' as const, media_type: type, data } };
   });

/** The JSON in the answer, also when it comes in a ```json block. Throws when there is none. Pure. */
export const jsonIn = (text: string): unknown => {
   const from = text.indexOf('{');
   const to = text.lastIndexOf('}');
   if (from < 0 || to < from) throw new Error('backup reader gave no JSON');
   return JSON.parse(text.slice(from, to + 1));
};

/** Null = no backup set up. Never throws. */
// deno-lint-ignore no-explicit-any
export const backupKey = async (svc: any): Promise<string | null> => {
   try {
      const { data } = await svc.rpc('anthropic_api_key');
      return typeof data === 'string' && data.trim() ? data.trim() : null;
   } catch {
      return null;
   }
};

const claude = async (key: string) => (await import('./claudeClient.ts')).claudeClient(key);

// The small test question is asked the same way as the real ones, so it fails when they would.
const SAME_FOR_ALL = { output_config: { effort: 'low' as const }, betas: ['server-side-fallback-2026-07-01' as const], fallbacks: 'default' as const };

/** used = what it cost, in tokens; also told when the answer is of no use. */
export const askBackup = async (
   key: string,
   system: string,
   parts: AiPart[],
   maxTokens: number,
   until: number,
   used: (input: number, output: number) => void = () => undefined,
   /** The day "today" is for it: a paper that waited in the line (paperLineApi.ts) was sent on an earlier one. */
   asked: number = Date.now()
): Promise<unknown> => {
   const content = toClaudeContent(parts);
   const client = await claude(key);
   const message = await client.beta.messages
      .stream(
         {
            model: BACKUP_MODEL,
            // Its thinking counts as output.
            max_tokens: maxTokens + 8_000,
            ...SAME_FOR_ALL,
            system: withToday(system, asked),
            messages: [{ role: 'user', content }]
         },
         { signal: AbortSignal.timeout(Math.max(1, until - Date.now())) }
      )
      .finalMessage();
   used(message.usage.input_tokens, message.usage.output_tokens);
   // Cut off or refused = not read. Never use half an answer.
   if (message.stop_reason !== 'end_turn') throw new Error(`backup reader stopped: ${message.stop_reason}`);
   return jsonIn((message.content as Array<{ type: string; text?: string }>).map((b) => (b.type === 'text' ? (b.text ?? '') : '')).join(''));
};

/** One tiny question, to know the key works and has credit. */
export const askBackupTiny = async (key: string): Promise<{ status: number; body: string }> => {
   try {
      const client = await claude(key);
      await client.beta.messages.create(
         { model: BACKUP_MODEL, max_tokens: 1000, ...SAME_FOR_ALL, messages: [{ role: 'user', content: 'Say ok' }] },
         { signal: AbortSignal.timeout(20_000) }
      );
      return { status: 200, body: '' };
   } catch (err) {
      return { status: errorStatus(err) ?? 0, body: err instanceof Error ? err.message : String(err) };
   }
};

/** The HTTP status an AI answered with; null = no answer at all (timeout, network). Pure. */
export const errorStatus = (err: unknown): number | null => {
   const s = (err as { status?: unknown } | null)?.status;
   return typeof s === 'number' ? s : null;
};

/** No credit, a spending limit, a refused key or no access to the model: asking again won't help. Pure. */
export const backupUnusable = (status: number | null, message: string): boolean =>
   [401, 402, 403, 404].includes(status ?? 0) || /credit balance|usage limits|spend_limit|spend limit/i.test(message);
