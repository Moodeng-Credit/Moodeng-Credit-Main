// Text with tappable names and bold headings for the team's Telegram posts. Telegram takes the plain text plus a list of
// "entities" (what is bold, what is a link, from where to where), so a name with a * or a _ in it can never break a post.
// Offsets and lengths are UTF-16 code units, the same as a JavaScript string's .length (an emoji is often 2). Pure.

/** The same shape as TelegramEntity in telegram.ts; kept here so this file imports nothing. */
export type TelegramEntity = { type: 'bold' | 'italic' | 'text_link'; offset: number; length: number; url?: string };
export type RichPart = string | { text: string; url: string } | { text: string; bold: true };
export type RichText = { text: string; entities: TelegramEntity[] };

/** Joins the parts. A link without words or without an address is plain text. */
export const richText = (parts: readonly RichPart[]): RichText => {
   let text = '';
   const entities: TelegramEntity[] = [];
   for (const part of parts) {
      if (typeof part === 'string') {
         text += part;
         continue;
      }
      const words = part.text ?? '';
      const at = { offset: text.length, length: words.length };
      text += words;
      if (!words.trim()) continue;
      if ('bold' in part) entities.push({ type: 'bold', ...at });
      else if (part.url) entities.push({ type: 'text_link', ...at, url: part.url });
   }
   return { text, entities };
};

/** At most `max` characters, "…" included: cut at the end of a line, and nothing is bold or a link past the cut. */
export const cutRich = (rich: RichText, max: number): RichText => {
   if (rich.text.length <= max) return rich;
   const room = Math.max(0, max - 2);
   // The line end may sit exactly at the limit: then the whole line fits.
   const line = rich.text.lastIndexOf('\n', room);
   let end = line > 0 ? line : room;
   // One line longer than the limit: never through the middle of an emoji.
   if (line <= 0 && /[\uD800-\uDBFF]/.test(rich.text.charAt(end - 1))) end -= 1;
   const entities = rich.entities
      .filter((e) => e.offset < end)
      .map((e) => (e.offset + e.length > end ? { ...e, length: end - e.offset } : e));
   return { text: `${rich.text.slice(0, end)}${line > 0 ? '\n' : ''}…`, entities };
};
