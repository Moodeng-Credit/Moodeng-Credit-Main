'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { BentoState } from '@/app/admin/bento/Bento';
import { type ClaudeLine, loadClaudeLine, type PaperReader, setPaperReader } from '@/app/admin/claudeReads/claudeReadsApi';
import PersonLink, { type PersonLinkTrail } from '@/app/admin/trail/PersonLink';

// On top of Claude's answers: who reads the papers people send (George 2026-12-28: Claude in batches on his computer,
// 2027-01-01: the Claude API as the first backup, Gemini as the second), and which papers wait for the next batch. The switch changes telegram_bot_settings.paper_reader
// and nothing else: what happens with a read paper is decided by the same rules either way.

/** The batch's hours on George's computer, in Philippine time. */
export const BATCH_HOURS = 'every 2 hours, 7:00 to 23:00';
const READER: Record<PaperReader, { chip: string; words: string; ask: string }> = {
   claude: {
      chip: 'Claude, in batches',
      words: `Claude reads every new paper in the next batch on George’s computer (${BATCH_HOURS} Philippine time). Until then the paper says “Waits for Claude” on Income papers and on the person’s page, and there is nothing to do. If no batch reads it for about 2 and a half hours, the Claude API reads it, paid from George’s API credits. Gemini reads it only when the API can’t. Gemini still does the videos and the chat.`,
      ask: 'Switch to Claude? New papers will wait for the next batch.'
   },
   gemini: {
      chip: 'Gemini, at once',
      words: 'Gemini reads every paper within minutes. Claude’s batch has nothing to read.',
      ask: 'Switch to Gemini? It reads at once, and Google bills us for it. Papers that wait for Claude go to Gemini too.'
   }
};
const when = (iso: string) =>
   new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Manila', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const errorWords = (e: unknown) => (e instanceof Error ? e.message : 'That did not work.');

/** What waits, in one sentence. Pure. */
export const waitingWords = (line: Pick<ClaudeLine, 'papers_waiting' | 'questions_waiting'>): string => {
   const papers = line.papers_waiting.length;
   const looks = line.questions_waiting;
   if (!papers) return looks ? `No paper waits. ${looks} second look${looks === 1 ? ' waits' : 's wait'}.` : 'Nothing waits for Claude.';
   return `${papers} paper${papers === 1 ? ' waits' : 's wait'} for the next batch.`;
};

/** Who answered in the last day, in one sentence. Pure. */
export const lastDayWords = (
   line: Pick<ClaudeLine, 'answered_last_day' | 'answered_by_api_last_day' | 'given_to_gemini_last_day'>
): string => {
   const api = line.answered_by_api_last_day ?? 0;
   const gemini = line.given_to_gemini_last_day;
   if (!line.answered_last_day && !gemini) return '';
   const parts = [`${line.answered_last_day} answered by Claude${api ? ` (${api} by the API because no batch came in time)` : ''}`];
   if (gemini) parts.push(`${gemini} given to Gemini because Claude could not read them`);
   return ` In the last day: ${parts.join(', ')}.`;
};

type Props = {
   /** For tests and the look check: skip the database. */
   preview?: ClaudeLine;
};

export default function ReaderStrip({ preview }: Props) {
   const [line, setLine] = useState<ClaudeLine | null>(preview ?? null);
   const [error, setError] = useState<string | null>(null);
   const [asking, setAsking] = useState<PaperReader | null>(null);
   const [busy, setBusy] = useState(false);
   const mounted = useRef(true);

   const load = useCallback(async () => {
      try {
         const next = await loadClaudeLine();
         if (!mounted.current) return;
         setLine(next);
         setError(null);
      } catch (e) {
         if (mounted.current) setError(errorWords(e));
      }
   }, []);
   useEffect(() => {
      mounted.current = true;
      if (!preview) void load();
      return () => {
         mounted.current = false;
      };
   }, [load, preview]);

   const change = async (reader: PaperReader) => {
      setBusy(true);
      try {
         await setPaperReader(reader);
         await load();
         if (mounted.current) setAsking(null);
      } catch (e) {
         if (mounted.current) setError(errorWords(e));
      } finally {
         if (mounted.current) setBusy(false);
      }
   };

   if (error && !line)
      return (
         <p className="mt-4 flex flex-wrap items-center gap-3" role="alert">
            <BentoState tone="bad">Couldn’t load who reads the papers. ({error})</BentoState>
            <button className="bento-btn" onClick={() => void load()} type="button">
               Try again
            </button>
         </p>
      );
   if (!line) return null;

   const trail: PersonLinkTrail = {
      label: 'Claude’s answers',
      ids: line.papers_waiting.map((p) => p.user_id),
      path: '/admin/claude-reads'
   };
   return (
      <div className="bento-tray mt-5" data-testid="paper-reader">
         <h2 className="text-xl">Who reads the papers</h2>
         <div className="mt-3 flex flex-wrap gap-2">
            {(['claude', 'gemini'] as const).map((id) => (
               <button
                  aria-pressed={line.reader === id}
                  className="bento-chip"
                  disabled={busy}
                  key={id}
                  onClick={() => setAsking(line.reader === id ? null : id)}
                  type="button"
               >
                  {READER[id].chip}
               </button>
            ))}
         </div>
         {asking ? (
            <p className="mt-3 flex flex-wrap items-center gap-3">
               <span className="max-w-[62ch]">{READER[asking].ask}</span>
               <button className="bento-btn" disabled={busy} onClick={() => void change(asking)} type="button">
                  {busy ? 'Switching' : 'Yes, switch'}
               </button>
               <button className="bento-btn" disabled={busy} onClick={() => setAsking(null)} type="button">
                  No
               </button>
            </p>
         ) : null}
         <p className="mt-3 max-w-[62ch]">{READER[line.reader].words}</p>
         {error ? (
            <p className="mt-2" role="alert">
               <BentoState tone="bad">That did not work. ({error})</BentoState>
            </p>
         ) : null}
         <p className="mt-3">
            <b>{waitingWords(line)}</b>
            {line.oldest_waiting ? ` The oldest waits since ${when(line.oldest_waiting)}.` : ''}
         </p>
         {line.papers_waiting.length ? (
            <ul className="mt-2 grid gap-1">
               {line.papers_waiting.map((p) => (
                  <li className="min-w-0 break-words" key={p.id}>
                     <PersonLink className="text-inherit" trail={trail} userId={p.user_id}>
                        {p.name}
                     </PersonLink>
                     <span className="bento-dim">, sent {when(p.sent_at)}</span>
                  </li>
               ))}
            </ul>
         ) : null}
         <p className="bento-dim mt-3">
            {line.last_answer_at ? `Claude’s last answers came ${when(line.last_answer_at)}.` : 'Claude has not answered a paper yet.'}
            {lastDayWords(line)}
         </p>
      </div>
   );
}
