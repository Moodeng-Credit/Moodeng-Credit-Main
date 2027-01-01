// Why a paper is marked, in words a person can check (George, 2026-12-22: "too many red flags... it needs evidence").
// Red only when there is something to point at: a stamp inside the file, the same file on another account, a date that
// cannot be. A sum that is off is amber: often it is our own reading of a photo. Team only, display only. Pure.

export type Worry = {
   code: string;
   level: 'red' | 'check';
   title: string;
   /** What was found, as the check saved it. */
   fact: string;
   /** An AI stamp: the photos that carry it, to open and read again. */
   stamped?: Array<{ path: string; name: string }>;
   /** What they answered when the app asked whether they edited the photo. */
   said?: string | null;
};
export type WorryDoc = {
   flags?: unknown;
   files?: unknown;
   questions?: unknown;
   answers?: unknown;
   decision?: string | null;
   decision_reason?: string | null;
};

type Json = Record<string, unknown>;
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.filter((x): x is Json => Boolean(x) && typeof x === 'object') : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

export const AI_TITLE = 'The photo file says AI made it';
/** The stamp without an AI maker's name: photo enhancers like Remini leave it too, so it is never red (George, 2026-12-22). */
export const STAMP_TITLE = 'AI changed this photo, maybe an enhancer app';
const AI = new Set(['ai_label', 'ai_generator']);
/** The tool a saved check names: "x.png carries a OpenAI / ChatGPT tag" (incomeDocs.ts). null = none named. Pure. */
function aiTool(detail: unknown): string | null {
   const tool = /carries an? (\S.*?) tag\b/.exec(String(detail ?? ''))?.[1] ?? null;
   return tool === 'OpenAI / ChatGPT' ? 'ChatGPT' : tool;
}
/** Red when the check itself was sure (severity red); else amber. */
const HARD: Record<string, string> = {
   same_file_other_account: 'Another account sent the same file',
   same_rows_other_account: 'Another account has the same transactions',
   same_id_other_account: 'Another account has the same ID number on a paper',
   gcash_ref_repeated: 'A GCash reference number repeats',
   made_up_paper: 'A name, a date or an address on it can’t be real',
   payslip_sent_before_period_end: 'Sent before the pay period ended',
   gambling: 'Gambling in the history'
};
const MISREAD = 'Our reader can misread a photo, so look at the paper first.';
/** Never red, whatever the check said. */
const SOFT: Record<string, { title: string; note?: string }> = {
   balance_math: { title: 'The balance does not add up', note: MISREAD },
   running_balance: { title: 'The balance does not add up', note: MISREAD },
   gcash_list_gaps: { title: 'GCash’s list leaves movements out', note: 'GCash does this itself: not a sign of a change.' },
   backup_reader_only: { title: 'Nobody looked for changed numbers' },
   payslip_math: { title: 'The payslip sum does not add up', note: MISREAD },
   name_mismatch: { title: 'Another name is on it' },
   name_mismatch_after_id: { title: 'Another name is on it' },
   ai_image_size: { title: 'The photo has an unusual size', note: 'A weak sign: some cameras use this size too.' },
   edited_image: { title: 'The photo was saved by an editing app' },
   made_in_editor: { title: 'The PDF was made in an editing app' },
   edited_after_creation: { title: 'The PDF was changed after it was made' },
   repayment_vs_income: { title: 'The loan is big next to the money coming in' }
};

const sentence = (s: string) => (/[.!?…]$/.test(s) ? s : `${s}.`);
/** Their answer to "Did you edit or enhance this photo", or null when it was not asked or not answered. */
function editAnswer(doc: WorryDoc): string | null {
   const q = list(doc.questions).find((x) => /edit or enhance/i.test(`${x.en ?? ''} ${x.team ?? ''}`));
   return q ? str(list(doc.answers).find((a) => a.id === q.id)?.a) : null;
}

/** What is wrong with one paper, red first. A paper the team approved has nothing open. Pure. */
export function paperWorries(doc: WorryDoc): Worry[] {
   if (doc.decision === 'approved') return [];
   const flags = list(doc.flags).filter((f) => f.severity === 'red' || f.severity === 'orange');
   const out: Worry[] = [];
   const ai = flags.filter((f) => AI.has(String(f.code)));
   if (ai.length) {
      const stamped = list(doc.files).flatMap((f) => {
         const name = str(f.name);
         const path = str(f.path);
         return name && path && ai.some((x) => String(x.detail ?? '').startsWith(`${name} `)) ? [{ path, name }] : [];
      });
      const maker = ai.some((f) => f.code === 'ai_generator');
      const tools = [...new Set(ai.flatMap((f) => (f.code === 'ai_generator' ? (aiTool(f.detail) ?? []) : [])))].join(' and ');
      out.push({
         code: 'ai_label',
         level: maker ? 'red' : 'check',
         title: tools ? `Made with ${tools}, the photo file says` : maker ? AI_TITLE : STAMP_TITLE,
         fact: `${stamped.length > 1 ? `${stamped.length} photos carry` : 'The photo carries'} a stamp that AI tools save inside the file. It is not a guess from how it looks.${tools ? ` It names ${tools}.` : ' It does not name the tool.'}${maker ? '' : ' Photo enhancers like Remini leave the same stamp.'}`,
         stamped,
         said: editAnswer(doc)
      });
   }
   const seen = new Map<string, Worry>();
   for (const f of flags) {
      const code = String(f.code);
      const soft = SOFT[code];
      const title = HARD[code] ?? soft?.title;
      const detail = str(f.detail);
      if (AI.has(code) || (!title && f.severity !== 'red')) continue;
      const known = title ?? 'Our check marked it';
      const old = seen.get(known);
      const fact = detail ? sentence(detail.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '')) : 'No reason was saved.';
      if (old) {
         if (!old.fact.includes(fact)) old.fact = `${fact} ${old.fact}`;
         continue;
      }
      seen.set(known, {
         code,
         level: HARD[code] && f.severity === 'red' && detail ? 'red' : 'check',
         title: known,
         fact: soft?.note ? `${fact} ${soft.note}` : fact
      });
   }
   out.push(...seen.values());
   if (doc.decision === 'declined')
      out.unshift({
         code: 'declined',
         level: 'red',
         title: 'The team turned it down',
         fact: str(doc.decision_reason) ?? 'No reason was written.'
      });
   return out.sort((a, b) => Number(b.level === 'red') - Number(a.level === 'red'));
}

/** The same worry on two papers is said once. Pure. */
export function allWorries(docs: ReadonlyArray<WorryDoc>): Worry[] {
   const by = new Map<string, Worry>();
   for (const w of docs.flatMap(paperWorries)) {
      const key = `${w.title}|${w.stamped ? '' : w.fact}`;
      const old = by.get(key);
      if (!old) by.set(key, { ...w });
      else if (w.stamped) by.set(key, { ...old, stamped: [...(old.stamped ?? []), ...w.stamped], said: old.said ?? w.said });
   }
   return [...by.values()].sort((a, b) => Number(b.level === 'red') - Number(a.level === 'red'));
}
