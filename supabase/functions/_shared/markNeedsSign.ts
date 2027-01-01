// A "problem" on a bill or a GScore needs a sign a person can check (George, 2026-12-22: "it needs evidence"; the made-up test bills of 2026-12-31).
//
// The link reader called a plain electric bill "fabricated" because of its plain fonts and missing layout details. Bills of small cooperatives
// look like that. So its reason must name one of the signs below; "plain", "generic", "no logo", "looks made up" alone is a line for the
// team, and the paper is "ok". Decided by the words of the reason only: what our own code finds (an AI stamp, a test name) comes after this
// and keeps its mark.
// ONLY the bill, the electric bill and the GScore. A payslip, a history or another paper about their income keeps its "problem" whatever the
// words are, and a person looks: whether those follow is for the owner to say.
// Pure, no imports.

const PAPERS: ReadonlySet<string> = new Set(['papers_bill', 'papers_electric', 'papers_gscore']);

const SIGNS: readonly RegExp[] = [
   // numbers that do not fit
   /\b(?:add(?:s|ed|ing)? up|do(?:es)?n['’]t add|sums?|math|arithmetic|comput(?:es?|ed|ation)|subtotals?|reconcil\w*|running balance)\b/i,
   /\b(?:totals?|amounts?|balances?|numbers?|figures?|net pay|gross|deductions?)\b[^.;]{0,60}\b(?:wrong|differ\w*|inconsistent|(?:mis|don['’]t |doesn['’]t |not )match\w*|contradict\w*|impossible|repeat\w*|does not (?:follow|fit)|do not (?:follow|fit))/i,
   // a day that can't be, or two that do not fit
   /\b(?:dates?|days?|period|year|due)\b[^.;]{0,60}\b(?:not exist|doesn['’]t exist|impossible|invalid|future|not (?:yet )?come|wrong|inconsistent|differ\w*|mismatch\w*|before|after|contradict\w*|(?:don['’]t|doesn['’]t|not) match)/i,
   /\b(?:impossible|invalid|future|non-?existent|wrong|inconsistent|mismatch\w*) (?:dates?|days?|period|year)\b/i,
   // something on the paper was changed, and it says what or where
   /\b(?:edit\w*|alter\w*|tamper\w*|past\w+|overwrit\w*|overla\w*|retyped?|typed over|erased?|covered|white box|photoshop\w*|misalign\w*|blurr?\w*|different (?:font|size|colou?r)s?|mismatch\w* fonts?|fonts? (?:mismatch\w*|differ\w*|change\w*))\b[^.;]{0,60}\b(?:digits?|numbers?|amounts?|totals?|balances?|dates?|names?|rows?|lines?|columns?|fields?|figures?|account|reference|net pay)\b/i,
   /\b(?:digits?|numbers?|amounts?|totals?|balances?|dates?|names?|rows?|lines?|figures?|account|reference|net pay)\b[^.;]{0,60}\b(?:edit\w*|alter\w*|tamper\w*|pasted|overwritten|overlaid|retyped|typed over|erased|misalign\w*|(?:in|with|has|have|uses?) (?:a |an )?(?:different|other|another|mismatch\w*) (?:font|size|colou?r)s?)/i,
   // it says so itself, or a tool's name is on it
   /\b(?:sample|specimen|mock-?up|template (?:text|words?)|placeholder|lorem|dummy|not valid|void|watermark\w*|chat ?gpt|open ?ai|gemini|midjourney|canva|photoshop\w*|made (?:with|by) (?:an? )?AI|AI[- ](?:label|stamp|mark|tag|generated (?:label|stamp|mark|tag|text)))\b/i,
   // words printed wrong, as a picture maker does
   /\b(?:misspel\w*|garbled|gibberish|nonsense|spelling)\b/i,
   // another person's
   /\b(?:another|different|other|wrong|someone else['’]?s?|somebody else['’]?s?)\b[^.;]{0,30}\b(?:persons?|names?|holder|employer|company|account)\b|\b(?:names?|holder)\b[^.;]{0,50}\b(?:differ\w*|mismatch\w*|(?:don['’]t|doesn['’]t|not) match|is not|isn['’]t)|\bbelongs? to\b|\b(?:in|has|with|shows?|says?|under) the names?\b|\b(?:not|isn['’]t) (?:theirs|hers|his|the borrower)/i,
   // against what they told us, or the same paper twice
   /\bcontradict\w*|\b(?:they|she|he|borrower|applicant) (?:told|said|stated|wrote)\b|\bstated\b|\b(?:same|duplicate) (?:reference|transaction|account|bill|invoice|receipt) (?:number|no)\b/i,
   // a photo of a screen, a picture of another paper
   /\b(?:screenshot|photo|picture)s? of (?:an? |the |another )?(?:screenshot|screen|photo|picture)\b/i,
   // betting has its own rules: never taken off here
   /gambl|casino|\bbet(?:s|ting)?\b/i
];
/** "No sign that digits were edited", "no sample mark": says that a sign is NOT there. */
const NOT_THERE = /\b(?:no|without|lacks?|lacking|missing|absence of)\b(?: (?:any|clear|visible|obvious|official|authentic))?[^.;,]*/gi;

/** Does this reason name something a person can check on the paper? Pure. */
export const namesASign = (why: string | null | undefined): boolean => {
   const said = (why ?? '').replace(NOT_THERE, ' ');
   return SIGNS.some((r) => r.test(said));
};

type Mark = { item: string; mark: string; why?: string };
type Read = {
   lines: string[];
   worry: 'none' | 'some' | 'serious';
   marks?: Mark[];
   why?: string[];
   reasons?: string[];
   checks?: Array<{ tone: string; text: string }>;
};
/** Words of a line that say the paper is not real. */
const ACCUSES =
   /\bfabricat\w*|\bfake|\bmade[- ]up\b|\bedit\w*|\btamper\w*|\balter(?:ed|ation)|\bforged?\b|\bnot (?:authentic|genuine|real)\b|\bsuspicious/i;

/**
 * The read with every "problem" that names no sign turned "ok", and one note for the team for each. The reason "edited" goes with it, and
 * "serious" becomes "some", unless another mark, reason or line still carries them. Only the papers in PAPERS. Lines never
 * change. Pure.
 */
export const marksNeedASign = <R extends Read>(read: R, items: ReadonlyArray<{ id: string; kind: string; label: string }>): R => {
   const paper = (id: string) => items.find((it) => it.id === id && it.kind !== 'question' && PAPERS.has(it.id));
   const bare = (read.marks ?? []).filter((m) => m.mark === 'problem' && paper(m.item) && !namesASign(m.why));
   if (!bare.length) return read;
   const marks = (read.marks ?? []).map((m) => (bare.includes(m) ? { item: m.item, mark: 'ok' } : m));
   const notes = bare.map((m) => ({
      tone: 'note',
      text: `The AI thinks “${paper(m.item)?.label ?? m.item}” looks made up, but names nothing you can check${m.why ? ` (“${m.why.slice(0, 140)}”)` : ''}. Not counted against them: many real bills are plain.`
   }));
   const carried = marks.some((m) => m.mark === 'problem') || read.lines.some((l) => ACCUSES.test(l) && namesASign(l));
   const left = (list: string[] | undefined) => (carried || !list ? list : list.filter((w) => w !== 'edited'));
   const [why, reasons] = [left(read.why), left(read.reasons)];
   const others = [...(why ?? []), ...(reasons ?? [])].some((w) => w === 'gambling' || w === 'other_name' || w === 'numbers');
   return {
      ...read,
      marks,
      checks: [...(read.checks ?? []), ...notes],
      ...(why ? { why } : {}),
      ...(reasons ? { reasons } : {}),
      ...(read.worry === 'serious' && !carried && !others ? { worry: 'some' as const } : {})
   };
};
