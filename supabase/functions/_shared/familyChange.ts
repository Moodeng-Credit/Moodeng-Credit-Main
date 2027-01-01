// Who lives on their money: sign-up's "About you" answer next to what they made of it in the interview, in one plain line for the team. Both are in the
// same units (kids, other people they support) since 2027-01-02. A line to read, never a red mark. The website and the team card use this same file. Pure.

export type FamilySize = { kids: number | null; others: number | null };
/** One row of public.family_changes: what it was, and what they changed it to. */
export type FamilyChange = { kids_was: number | null; others_was: number | null; kids: number; others: number; at?: string };

const many = (n: number) => (n >= 5 ? '5+' : String(n));
/** "2 kids, 1 other", "nobody"; a part they were never asked is left out when the other one says something. Pure. */
export const familyWords = ({ kids, others }: FamilySize): string => {
   const parts = [kids ? `${many(kids)} kid${kids === 1 ? '' : 's'}` : null, others ? `${many(others)} other${others === 1 ? '' : 's'}` : null];
   const said = parts.filter(Boolean).join(', ');
   if (said) return said;
   return kids == null || others == null ? (kids === 0 ? 'no kids' : 'nobody else') : 'nobody';
};

const count = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const rows = (v: unknown): FamilyChange[] =>
   (Array.isArray(v) ? v : []).flatMap((r) => {
      const o = r && typeof r === 'object' ? (r as Record<string, unknown>) : {};
      const kids = count(o.kids);
      const others = count(o.others);
      return kids == null || others == null ? [] : [{ kids_was: count(o.kids_was), others_was: count(o.others_was), kids, others }];
   });

/** "Sign-up: 2 kids, 1 other. Interview: nobody." Oldest row first. Null = never changed, or changed back. Pure. */
export const familyChangeLine = (changes: unknown): string | null => {
   const all = rows(changes);
   const first = all[0];
   const last = all[all.length - 1];
   if (!first || (first.kids_was === last.kids && first.others_was === last.others)) return null;
   return `Sign-up: ${familyWords({ kids: first.kids_was, others: first.others_was })}. Interview: ${familyWords(last)}.`;
};

export type FamilyBand = 'me' | 'few' | 'many';
/** Kids and others as the interview's own fact: nobody, 1 or 2, 3 or more. Null = one of the two was never answered. Pure. */
export const familyBand = (f: FamilySize | null | undefined): FamilyBand | null => {
   if (f?.kids == null || f.others == null) return null;
   const n = f.kids + f.others;
   return n <= 0 ? 'me' : n <= 2 ? 'few' : 'many';
};
const BAND_WORDS: Record<FamilyBand, string> = { me: 'nobody', few: '1 or 2 people', many: '3 or more people' };

/**
 * The same for the team card, which also knows the interview's own answer: on Messenger, or said in a video, it is still one of three answers and not
 * two numbers. When it does not fit what they said before, both are in the line. Pure.
 */
export const familyCardLine = (said: FamilySize | null, changes: unknown, interview: unknown): string | null => {
   const changed = familyChangeLine(changes);
   if (changed) return changed;
   const band = familyBand(said);
   const now = interview === 'me' || interview === 'few' || interview === 'many' ? interview : null;
   return said && band && now && band !== now ? `Sign-up: ${familyWords(said)}. Interview: ${BAND_WORDS[now]}.` : null;
};
