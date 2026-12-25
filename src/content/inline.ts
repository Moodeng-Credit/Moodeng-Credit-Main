/**
 * The two inline marks article text may use (see src/content/types.ts): `[label](href)` and `**bold**`.
 * Pure functions: the renderer (RichText), the structured data (plain text) and the article test all read text
 * through this one parser, so they always agree on what is a link.
 */

/** `at` is where the node starts in the text it was parsed from: a stable React key among its siblings. */
export type InlineNode =
   | { type: 'text'; at: number; text: string }
   | { type: 'bold'; at: number; children: InlineNode[] }
   | { type: 'link'; at: number; href: string; children: InlineNode[] };

// **bold**  |  [label](href)   The href may hold one level of brackets, as in a Wikipedia address.
const INLINE_MARK = /\*\*(.+?)\*\*|\[([^\]\n]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g;

/** Splits text into plain runs, bold runs and links. Anything that is not a complete mark stays as plain text. */
export function parseInline(text: string): InlineNode[] {
   const nodes: InlineNode[] = [];
   let last = 0;
   for (const match of text.matchAll(INLINE_MARK)) {
      const start = match.index ?? 0;
      if (start > last) nodes.push({ type: 'text', at: last, text: text.slice(last, start) });
      if (match[1] !== undefined) {
         nodes.push({ type: 'bold', at: start, children: parseInline(match[1]) });
      } else {
         nodes.push({ type: 'link', at: start, href: match[3], children: parseInline(match[2]) });
      }
      last = start + match[0].length;
   }
   if (last < text.length) nodes.push({ type: 'text', at: last, text: text.slice(last) });
   return nodes;
}

const nodesText = (nodes: InlineNode[]): string =>
   nodes.map((node) => (node.type === 'text' ? node.text : nodesText(node.children))).join('');

/** The text a reader sees, without the marks: "see [the guide](/learn/x), **today**" -> "see the guide, today". */
export function stripInlineMarks(text: string): string {
   return nodesText(parseInline(text));
}

const nodesLinks = (nodes: InlineNode[]): string[] =>
   nodes.flatMap((node) =>
      node.type === 'text' ? [] : node.type === 'link' ? [node.href, ...nodesLinks(node.children)] : nodesLinks(node.children)
   );

/** Every href linked from a piece of text, in order. */
export function inlineLinks(text: string): string[] {
   return nodesLinks(parseInline(text));
}
