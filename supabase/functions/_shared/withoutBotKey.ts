// Telegram's bot key is part of the address we post to (/bot<key>/sendMessage), and a failed fetch names that address
// in its error: in the message on today's edge runtime, in `cause` on newer Deno. Whatever leaves a Telegram call (a log
// line, a saved row, a reply, a team post) goes through here first. Pure, no imports.
export const withoutBotKey = (err: unknown): string => {
   const parts: string[] = [];
   for (let e: unknown = err, depth = 0; e != null && depth < 4; e = e instanceof Error ? e.cause : null, depth++) {
      const text = e instanceof Error ? e.message : String(e);
      if (text && !parts.includes(text)) parts.push(text);
   }
   return parts.join(': ').replace(/bot\d+(?::|%3A)[A-Za-z0-9_-]+|(?<=\/)bot[^/\s]+(?=\/)/gi, 'bot***');
};
