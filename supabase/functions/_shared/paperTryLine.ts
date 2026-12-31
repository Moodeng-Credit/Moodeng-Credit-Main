// Claude's line for one try of a made-up paper (paperTry.ts, 2026-12-31). On live the papers from the app are read by Claude's batch, and
// the door asked Gemini, so nobody knew how the real reader reads them. Here the line is a list in memory:
//   {"question_only": true}   every question the flow puts in the line comes back ("ask"), and no AI is asked at all.
//   {"reads": [{hash, answer}]}   the answers, by the hash of the question. The flow takes them where it would take the batch's.
// It answers claudeInstead (claudeLine.ts) as the table claude_line does, so what the flow makes of an answer is the live code:
//   a good answer                        "answered"
//   not one JSON object, empty, too big  "failed", as line.py leaves it after a second try: Gemini is asked, as on live
//   a question with no answer given      "waiting": the paper waits, and the question is in "ask" for the next try. A paper can ask a second
//                                        thing after its first answer (a date, a payslip that does not add up).
// Nothing is saved: no row, no picture.
import { toBase64 } from './base64.ts';
import { type LineFile, type LineQuestion, type LineRow, type LineStore, sha256 } from './claudeLine.ts';

export type GivenRead = { hash: string; answer: unknown };
/** One question as the batch gets it (line.py fetch). `sent` = which of the files of this try the picture is (0 = the first); a page taken out of a scanned PDF is none of them and comes with its `base64`. */
export type AskedQuestion = Pick<LineQuestion, 'hash' | 'feature' | 'system' | 'system_sha' | 'turns'> & {
   files: Array<{ name: string; mime: string; sent: number } | { name: string; mime: string; base64: string }>;
};

/** line.py read_answer: the same three rules. */
const MOST = 900_000;
export const isRead = (answer: unknown): boolean =>
   !!answer &&
   typeof answer === 'object' &&
   !Array.isArray(answer) &&
   Object.keys(answer).length > 0 &&
   JSON.stringify(answer).length <= MOST;

export const MAX_READS = 60;
/** The given reads, or what is wrong with them. Whether an answer is a good one is for the line to say, not for this. Pure. */
export const givenReads = (raw: unknown): GivenRead[] | string => {
   if (!Array.isArray(raw) || !raw.length || raw.length > MAX_READS) return `reads: 1 to ${MAX_READS} of {hash, answer}`;
   const out: GivenRead[] = [];
   for (const [i, r] of (raw as Array<Partial<GivenRead> | null>).entries()) {
      if (!r || typeof r.hash !== 'string' || !/^[0-9a-f]{64}$/.test(r.hash) || !('answer' in r))
         return `reads ${i + 1}: {hash, answer}, with the hash of the question`;
      if (out.some((o) => o.hash === r.hash)) return `reads ${i + 1}: that question has an answer already`;
      out.push({ hash: r.hash, answer: r.answer });
   }
   return out;
};

export type TryLine = {
   store: LineStore;
   /** After the flow: what it asked, and what came of the given reads. */
   result: () => Promise<{ ask: AskedQuestion[]; used: string[]; to_gemini: string[]; not_used: string[] }>;
};

/** `files` = the files of this try, in the order they were sent. `seen` = called whenever the flow uses the line. */
export const tryLine = (
   reads: readonly GivenRead[],
   files: ReadonlyArray<{ bytes: Uint8Array }>,
   seen: () => void = () => undefined
): TryLine => {
   const asked = new Map<string, LineQuestion>();
   const [used, failed] = [new Set<string>(), new Set<string>()];
   const row = (hash: string): LineRow | null => {
      const read = reads.find((r) => r.hash === hash);
      if (!read) return null;
      const good = isRead(read.answer);
      (good ? used : failed).add(hash);
      return good ? { status: 'answered', answer: read.answer } : { status: 'failed', answer: null };
   };
   return {
      store: {
         on: () => Promise.resolve(true),
         find: (hash) => (seen(), Promise.resolve(row(hash))),
         add: (q) => (seen(), void asked.set(q.hash, q), Promise.resolve())
      },
      result: async () => {
         const sent = new Map<string, number>();
         for (const [i, f] of files.entries()) {
            const sha = await sha256(toBase64(f.bytes));
            if (!sent.has(sha)) sent.set(sha, i);
         }
         const file = (f: LineFile) => {
            const i = sent.get(f.sha);
            return i === undefined ? { name: f.name, mime: f.mime, base64: f.data } : { name: f.name, mime: f.mime, sent: i };
         };
         // The pictures of a send are asked at once, so the order they come in says nothing: by the first file in it.
         const first = (q: LineQuestion) => Math.min(...q.files.map((f) => sent.get(f.sha) ?? files.length), files.length);
         const ask = [...asked.values()]
            .sort((a, b) => first(a) - first(b))
            .map((q) => ({
               hash: q.hash,
               feature: q.feature,
               system: q.system,
               system_sha: q.system_sha,
               turns: q.turns,
               files: q.files.map(file)
            }));
         const known = new Set([...used, ...failed]);
         return { ask, used: [...used], to_gemini: [...failed], not_used: reads.map((r) => r.hash).filter((h) => !known.has(h)) };
      }
   };
};
