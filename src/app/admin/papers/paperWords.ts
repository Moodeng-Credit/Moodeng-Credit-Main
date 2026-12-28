import type { BentoTone } from '@/app/admin/bento/Bento';

// Small pure helpers for the cards of Income papers and Proof requests.

export type Person = { id: string; username: string | null; display_name: string | null } | null;

/** Their real name where we have it, and the username as a second, quiet line. Pure. */
export function whoOf(person: Person): { name: string; handle: string | null } {
   if (!person) return { name: 'Deleted account', handle: null };
   const real = person.display_name?.trim();
   const handle = person.username ? `@${person.username}` : null;
   return real ? { name: real, handle } : { name: handle ?? 'Unknown', handle: null };
}

export type PaperCheck = { key: string; tone: BentoTone; label: string; notes: string[] };

/** "Readable, Income, 3 more": a few names for the shut fold. A name can be a whole sentence, so its dot goes. Pure. */
export const someNames = (names: readonly string[], show = 2): string => {
   const plain = names.map((name) => name.replace(/\.$/, ''));
   return plain.length > show + 1 ? `${plain.slice(0, show).join(', ')}, ${plain.length - show} more` : plain.join(', ');
};
