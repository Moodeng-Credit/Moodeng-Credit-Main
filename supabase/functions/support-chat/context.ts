// Screen names come from the visitor's browser and go into the AI's instructions and the team post:
// one short line, no quotes.
export const clipContext = (value: unknown): string | undefined =>
   typeof value === 'string'
      ? value
           .replace(/[\u0000-\u001f\u007f"<>`]/g, ' ')
           .trim()
           .slice(0, 80) || undefined
      : undefined;
