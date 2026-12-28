import type { TeamNote } from '@/app/admin/teamNotesApi';

// What the team wrote about a late person, cut to one line on Home. The cut must never hide the word that changes what
// we do, so those words are looked for in every line and shown apart, in front of the line. Pure.

export type NoteLine = { key: string; text: string; title: string };

const FLAGS: Array<{ label: string; find: RegExp }> = [
   { label: 'Scammed', find: /\bscam/i },
   { label: 'Promised a day', find: /\bpromis|\bwill pay\b|\bpays?\b[^.]*\b(on|by|before)\b/i },
   { label: 'Deal made', find: /\bagreed\b|\bdeal\b|\bno fee\b|\bdue (date )?moved\b|\bmoved to\b/i },
   { label: 'Read first', find: /\b(do not|don't|dont|never)\b/i }
];

/** The words that must stay in sight, in a fixed order, each once. */
export function noteFlags(lines: readonly { text: string }[]): string[] {
   return FLAGS.filter((flag) => lines.some((line) => flag.find.test(line.text))).map((flag) => flag.label);
}

// What a person typed comes before what the system wrote by itself; their chat answers come last.
const rank = (note: TeamNote) => (note.source === 'person' ? 0 : note.source === 'chat' ? 2 : 1);

/** Every line of every note, a person's own words first. */
export function noteLines(notes: readonly TeamNote[], title: (note: TeamNote) => string): NoteLine[] {
   return [...notes]
      .sort((a, b) => rank(a) - rank(b))
      .flatMap((note) => note.lines.map((line, i) => ({ key: `${note.id}-${i}`, text: line.text, title: title(note) })));
}
