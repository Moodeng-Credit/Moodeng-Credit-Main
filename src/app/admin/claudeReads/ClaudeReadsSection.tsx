'use client';

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Link } from 'react-router-dom';

import { BentoState } from '@/app/admin/bento/Bento';
import { judgeClaudeRead, type Judgement, loadClaudeReads } from '@/app/admin/claudeReads/claudeReadsApi';
import {
   betLooks,
   betPill,
   type ClaudeRead,
   decidePath,
   geminiSaid,
   inOrder,
   missedBet,
   type Outcome,
   OUTCOME,
   OUTCOMES,
   papersLine,
   peso,
   type Sign,
   tally,
   teamSaid,
   withBetting
} from '@/app/admin/claudeReads/claudeReadsModel';
import { PageIcon } from '@/app/admin/PageIcon';
import PersonLink, { type PersonLinkTrail } from '@/app/admin/trail/PersonLink';

// All tools → Claude's answers (/admin/claude-reads): what Claude suggested in the batches on George's computer, next to
// what Gemini said about the same papers. A person marks each one right or wrong, and decides on the page that already
// exists for it: nothing here approves, turns down or messages anyone. Never recorded: names, pay and papers.

type View = 'check' | 'all' | 'betting';
const errorWords = (e: unknown) => (e instanceof Error ? e.message : 'That did not work.');
const when = (iso: string) =>
   new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function Said({ who, outcome, none }: { who: string; outcome: Outcome | null; none?: string }) {
   return (
      <span className="flex flex-wrap items-center gap-2">
         <span className="bento-dim">{who}</span>
         {outcome ? (
            <BentoState pill tone={OUTCOME[outcome].tone}>
               {OUTCOME[outcome].word}
            </BentoState>
         ) : (
            <BentoState pill tone="plain">
               {none ?? 'No answer yet'}
            </BentoState>
         )}
      </span>
   );
}

function Signs({ title, tone, signs }: { title: string; tone: 'good' | 'warn'; signs: Sign[] }) {
   if (!signs.length) return null;
   return (
      <div className="min-w-0">
         <BentoState tone={tone}>{title}</BentoState>
         <ul className="mt-1 list-disc space-y-1 pl-5">
            {signs.map((s) => (
               <li className="break-words" key={`${s.sign}${s.proof}`}>
                  {s.sign}
                  <span className="bento-dim block">Proof: {s.proof}</span>
               </li>
            ))}
         </ul>
      </div>
   );
}

/** Right, or wrong and what it should have been. The note goes into the rules of Claude's next batch. */
function Judge({ row, onJudge }: { row: ClaudeRead; onJudge: (j: Judgement) => Promise<void> }) {
   const [wrong, setWrong] = useState(false);
   const [note, setNote] = useState('');
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const save = async (j: Judgement) => {
      setBusy(true);
      setError(null);
      try {
         await onJudge(j);
         setWrong(false);
      } catch (e) {
         setError(errorWords(e));
      }
      setBusy(false);
   };
   return (
      <div className="mt-4">
         {row.judged ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
               <BentoState tone={row.judged === 'right' ? 'good' : 'bad'}>
                  {row.judged === 'right'
                     ? 'Claude was right'
                     : `Claude was wrong. The right answer: ${row.right_outcome ? OUTCOME[row.right_outcome].word : 'not said'}`}
               </BentoState>
               {row.judged_by ? <span className="bento-dim">Marked by {row.judged_by}</span> : null}
               <button className="bento-link" disabled={busy} onClick={() => void save({ judged: null })} type="button">
                  Undo
               </button>
               {row.judged_note ? <p className="w-full break-words">{row.judged_note}</p> : null}
            </div>
         ) : wrong ? (
            <div className="grid gap-3">
               <label className="grid gap-1 font-bold">
                  What did Claude miss? It learns from this.
                  <input
                     className="bento-field font-medium"
                     maxLength={500}
                     onChange={(e) => setNote(e.target.value)}
                     placeholder="The company on the payslip does not exist"
                     value={note}
                  />
               </label>
               <p className="font-bold" id={`right-${row.id}`}>
                  What is the right answer?
               </p>
               <div aria-labelledby={`right-${row.id}`} className="flex flex-wrap gap-2" role="group">
                  {OUTCOMES.filter((o) => o !== row.outcome).map((o) => (
                     <button
                        className="bento-btn"
                        data-kind="ink"
                        disabled={busy}
                        key={o}
                        onClick={() => void save({ judged: 'wrong', rightOutcome: o, note })}
                        type="button"
                     >
                        {OUTCOME[o].word}
                     </button>
                  ))}
                  <button className="bento-link" disabled={busy} onClick={() => setWrong(false)} type="button">
                     Go back
                  </button>
               </div>
            </div>
         ) : (
            <div className="flex flex-wrap items-center gap-2">
               <button className="bento-btn" data-kind="ink" disabled={busy} onClick={() => void save({ judged: 'right' })} type="button">
                  Claude is right
               </button>
               <button className="bento-btn" data-kind="bad" disabled={busy} onClick={() => setWrong(true)} type="button">
                  Claude is wrong
               </button>
            </div>
         )}
         {error ? (
            <p className="mt-2" role="alert">
               <BentoState tone="bad">Not saved. ({error})</BentoState>
            </p>
         ) : null}
      </div>
   );
}

function Person({ row, trail, onJudge }: { row: ClaudeRead; trail: PersonLinkTrail; onJudge: (j: Judgement) => Promise<void> }) {
   const { read } = row;
   const gemini = geminiSaid(row);
   const team = teamSaid(row);
   const papers = read.papers ?? [];
   const bad = papers.filter((p) => p.problem || !p.readable);
   const bets = read.betting?.found ? read.betting : null;
   const missed = missedBet(row);
   const looks = betLooks(read.betting);
   const pill = betPill(read.betting);
   return (
      <li className="bento-box" data-testid="claude-read" data-tone={row.judged ? 'white' : undefined}>
         <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <h2 className="min-w-0 text-xl">
               <PersonLink className="break-words text-inherit no-underline hover:underline" trail={trail} userId={row.user_id}>
                  {row.name}
               </PersonLink>
            </h2>
            <span className="bento-dim">{when(row.batch_at)}</span>
         </div>
         <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
            <Said outcome={row.outcome} who="Claude" />
            <Said outcome={gemini} who="Gemini" />
            {team ? <Said outcome={team} who="Our team" /> : null}
         </div>
         {read.why ? <p className="mt-3 break-words">{read.why}</p> : null}
         <p className="bento-dim mt-1 break-words">
            {[
               read.monthly_income ? `About ${peso(read.monthly_income)} a month` : null,
               papersLine(papers) || 'No papers',
               read.not_opened ? `${read.not_opened} could not be opened` : null,
               read.left_out ? `${read.left_out} older papers not read` : null
            ]
               .filter(Boolean)
               .join(' · ')}
         </p>
         {bets ? (
            <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
               <BentoState tone="bad">
                  Betting: {bets.names.join(', ') || 'name not shown'}
                  {bets.total_out ? `, ${peso(bets.total_out)} paid` : ''}
               </BentoState>
               {pill ? (
                  <BentoState pill tone={pill.tone}>
                     {pill.word}
                  </BentoState>
               ) : (
                  <span className="bento-dim">Agent or gambler: no label yet. Claude writes it from the next batch on.</span>
               )}
            </p>
         ) : null}
         {looks ? (
            <p className="mt-2 break-words" data-testid="claude-bet-looks">
               <b>From the money, this looks like: {looks.looks}.</b> {looks.numbers}. {looks.says}
               {looks.clash ? <b> The money does not fit what they say.</b> : null}
               {looks.why ? <span className="bento-dim"> {looks.why}</span> : null}
            </p>
         ) : null}
         {missed ? (
            <p className="mt-3">
               <BentoState tone="bad">Our app found {peso(missed)} of betting. Claude did not see it. Look at the papers.</BentoState>
            </p>
         ) : null}
         {read.good?.length || read.bad?.length ? (
            <div className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2">
               <Signs signs={read.good ?? []} title="Good" tone="good" />
               <Signs signs={read.bad ?? []} title="Watch out" tone="warn" />
            </div>
         ) : null}
         {read.questions?.length ? (
            <div className="mt-3 min-w-0">
               <b>Claude would ask:</b>
               <ul className="mt-1 list-disc space-y-1 pl-5">
                  {read.questions.map((q) => (
                     <li className="break-words" key={q}>
                        {q}
                     </li>
                  ))}
               </ul>
            </div>
         ) : null}
         {bad.length ? (
            <p className="bento-dim mt-3 break-words">
               <b>About the papers:</b> {[...new Set(bad.map((p) => p.problem ?? 'one could not be read'))].slice(0, 4).join('; ')}
            </p>
         ) : null}
         <Judge onJudge={onJudge} row={row} />
         <Link className="bento-link mt-1" to={decidePath(row)}>
            Open their papers and decide
         </Link>
      </li>
   );
}

function Numbers({ rows }: { rows: ClaudeRead[] }) {
   const t = tally(rows);
   const box = (label: string, right: number, of: number) => (
      <div className="bento-box" data-tone="white">
         <p className="font-bold">{label}</p>
         <p className="bento-num mt-1 text-3xl">{of ? `${right} of ${of}` : 'None yet'}</p>
      </div>
   );
   return (
      <div className="grid gap-2 sm:grid-cols-3">
         {box('Claude was right', t.claudeRight, t.judged)}
         {box('Gemini was right', t.geminiRight, t.geminiJudged)}
         {box('Both said the same', t.same, t.both)}
      </div>
   );
}

type Props = {
   /** For tests and the look check: skip the database. */
   preview?: { rows: ClaudeRead[] };
   /** Shown under the first lines: who reads the papers, and what waits (ReaderStrip). */
   top?: ReactNode;
};

export default function ClaudeReadsSection({ preview, top }: Props) {
   const [rows, setRows] = useState<ClaudeRead[] | null>(preview?.rows ?? null);
   const [error, setError] = useState<string | null>(null);
   const [view, setView] = useState<View>('check');
   const mounted = useRef(true);

   const load = useCallback(async () => {
      try {
         const list = await loadClaudeReads();
         if (!mounted.current) return;
         setRows(list);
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

   const all = useMemo(() => inOrder(rows ?? []), [rows]);
   const open = all.filter((r) => !r.judged);
   const betting = withBetting(all);
   const shown = view === 'check' ? open : view === 'betting' ? betting : all;
   const trail: PersonLinkTrail = { label: 'Claude’s answers', ids: shown.map((r) => r.user_id), path: '/admin/claude-reads' };

   return (
      <section className="bento ph-no-capture" data-clarity-mask="True" data-testid="claude-reads">
         <h1>
            <PageIcon tab="claude-reads" />
            Claude’s answers
         </h1>
         <p className="mt-2 max-w-[62ch]">
            Claude read these papers in the batch George runs, next to Gemini. Say if each answer is right. Nothing here approves, turns
            down or messages anyone.
         </p>
         <Link className="bento-link" to="/admin/claude-rules">
            The rules Claude follows
         </Link>
         {top}
         {error ? (
            <p className="mt-4 flex flex-wrap items-center gap-3" role="alert">
               <BentoState tone="bad">Couldn’t load the answers. ({error})</BentoState>
               <button className="bento-btn" onClick={() => void load()} type="button">
                  Try again
               </button>
            </p>
         ) : null}
         {!rows && !error ? (
            <p aria-busy="true" className="bento-dim mt-4">
               Loading the answers
            </p>
         ) : null}
         {rows ? (
            <>
               <div className="bento-tray mt-5">
                  <Numbers rows={rows} />
               </div>
               <div className="mt-7 flex flex-wrap gap-2">
                  {(
                     [
                        ['check', 'To check', open.length],
                        ['all', 'All, 30 days', all.length],
                        ['betting', 'With betting', betting.length]
                     ] as const
                  ).map(([id, label, n]) => (
                     <button aria-pressed={view === id} className="bento-chip" key={id} onClick={() => setView(id)} type="button">
                        {label} <b>{n}</b>
                     </button>
                  ))}
               </div>
               {shown.length ? (
                  <ul className="mt-4 grid gap-3">
                     {shown.map((row) => (
                        <Person
                           key={row.id}
                           onJudge={async (j) => {
                              if (!preview) await judgeClaudeRead(row.id, j);
                              setRows(
                                 (now) =>
                                    now?.map((r) =>
                                       r.id === row.id
                                          ? {
                                               ...r,
                                               judged: j.judged,
                                               right_outcome: j.judged === 'right' ? r.outcome : (j.rightOutcome ?? null),
                                               judged_note: j.note?.trim() || null,
                                               judged_by: null
                                            }
                                          : r
                                    ) ?? null
                              );
                           }}
                           row={row}
                           trail={trail}
                        />
                     ))}
                  </ul>
               ) : (
                  <p className="mt-4">
                     {all.length && view === 'betting'
                        ? 'Claude found no betting in the last 30 days.'
                        : all.length
                          ? 'All checked. New answers come with the next batch.'
                          : 'No answers yet. In Claude, type /claude-batch to read today’s papers.'}
                  </p>
               )}
            </>
         ) : null}
      </section>
   );
}
