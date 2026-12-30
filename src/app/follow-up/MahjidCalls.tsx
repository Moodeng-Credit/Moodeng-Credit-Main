import { useState } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Phone } from 'lucide-react';

import { AnswerTiles, Clay } from '@/app/follow-up/parts';
import { manilaDay, prettyPhone, shortDay, usd } from '@/lib/followUpBoard';
import {
   fetchMahjidList,
   groupMahjid,
   MAHJID_RESULTS,
   MAHJID_SAMPLE,
   type MahjidAnswer,
   mahjidProgress,
   type MahjidResult,
   mahjidResultLine,
   type MahjidRow,
   mahjidSpeech,
   saveMahjidCall,
   type SpeechLanguage,
   withAnswer
} from '@/lib/mahjidCalls';

/*
 * The Mahjid call list on /follow-up: everyone who joined with his code, those with a loan first. Each card has the call
 * button, what to say to that person, and four taps for what happened. The page around it (Shell) keeps names and numbers
 * out of session replays.
 */

const PURPLE = 'bg-[#613def] text-white dark:bg-[#6f4df5]';
const CARD = 'rounded-[20px] bg-dv2-card shadow-[var(--dv2-shadow)]';
const MUTED = 'text-[#7b6b8c] dark:text-[#a99cba]';
const WARN = 'text-[#c2410c] dark:text-[#fb923c]';
const TEXT = 'text-[#271d40] dark:text-[#efe8fa]';
const FIELD =
   'mt-1 block min-h-[44px] w-full rounded-[12px] border border-[#d9d0ff] bg-white px-3 text-[16px] text-[#2f2540] dark:border-[#4a3f5a] dark:bg-[#1c1727] dark:text-[#e6def2]';
const QUIET_BUTTON =
   'fu-press inline-flex min-h-[48px] flex-1 items-center justify-center rounded-full bg-[#ece4ff] px-4 text-[16px] font-bold text-[#5126cb] dark:bg-[#33295a] dark:text-[#cbbcff]';

const ANSWER_ICON: Record<MahjidResult, string> = {
   paid_outside: 'pay',
   not_paid: 'tick',
   no_answer: 'phone-clock',
   wrong_number: 'no'
};
const ANSWERS = MAHJID_RESULTS.map((r) => ({ ...r, icon: ANSWER_ICON[r.value] }));

/** Rows shown at once in a long group; the rest behind "Show more". */
const PAGE = 20;

function Speech({ row, language }: { row: MahjidRow; language: SpeechLanguage }) {
   const speech = mahjidSpeech(row, language);
   return (
      <div className="fu-in mt-3 rounded-[14px] bg-[#f6f3ff] p-3 dark:bg-[#241e33]" data-testid="mahjid-speech">
         <p className={clsx('text-[14px] font-bold', TEXT)}>What to say</p>
         <ol className={clsx('mt-1.5 flex list-decimal select-text flex-col gap-1.5 pl-5 text-[15px] leading-[21px]', TEXT)}>
            {speech.lines.map((l) => (
               <li key={l} className="break-words">
                  {l}
               </li>
            ))}
         </ol>
         <p className={clsx('mt-2.5 text-[14px] font-bold', TEXT)}>If they paid someone, ask</p>
         <p className={clsx('mt-1 select-text text-[15px] leading-[21px]', TEXT)}>{speech.if_yes}</p>
         <p className={clsx('mt-2 text-[14px] leading-[18px]', WARN)}>
            Do not promise the money comes back, or that their loan is paid. The team decides.
         </p>
      </div>
   );
}

function Answer({ onSave, onClose }: { onSave: (a: MahjidAnswer) => Promise<void>; onClose: () => void }) {
   const [result, setResult] = useState<MahjidResult | null>(null);
   const [amount, setAmount] = useState('');
   const [paidOn, setPaidOn] = useState('');
   const [note, setNote] = useState('');
   const [saving, setSaving] = useState(false);
   const [error, setError] = useState<string | null>(null);

   const save = async () => {
      if (saving) return;
      if (!result) {
         setError('Tap what happened first');
         return;
      }
      const php = amount.trim() ? Number(amount.replace(/[,₱\s]/g, '')) : null;
      if (result === 'paid_outside' && php !== null && !(php > 0 && php <= 1_000_000)) {
         setError('Type the amount in pesos, numbers only');
         return;
      }
      setSaving(true);
      setError(null);
      try {
         await onSave({ result, amount_php: php, paid_on: paidOn || null, note: note.trim() || null });
      } catch {
         setError('Not saved. Check your internet, then tap Save again.');
         setSaving(false);
      }
   };

   return (
      <div className="fu-in mt-3 rounded-[14px] bg-[#f6f3ff] p-3 dark:bg-[#241e33]">
         <p className={clsx('fu-title text-[20px] leading-6', TEXT)}>What happened?</p>
         <AnswerTiles
            options={ANSWERS}
            value={result}
            onPick={(r) => {
               setResult(r);
               setError(null);
            }}
         />
         {result === 'paid_outside' ? (
            <div className="mt-3 grid grid-cols-2 gap-2">
               <label className={clsx('block text-[14px]', MUTED)}>
                  How much (₱)
                  <input type="text" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={FIELD} />
               </label>
               <label className={clsx('block min-w-0 text-[14px]', MUTED)}>
                  What day
                  <input type="date" value={paidOn} max={manilaDay()} onChange={(e) => setPaidOn(e.target.value)} className={FIELD} />
               </label>
            </div>
         ) : null}
         {result ? (
            <label className={clsx('mt-3 block text-[14px]', MUTED)}>
               {result === 'paid_outside' ? 'Who did they pay, and how?' : 'Note (optional)'}
               <textarea value={note} maxLength={500} rows={2} onChange={(e) => setNote(e.target.value)} className={clsx(FIELD, 'py-2')} />
            </label>
         ) : null}
         {error ? (
            <p role="alert" className={clsx('mt-2 text-[14px]', WARN)}>
               {error}
            </p>
         ) : null}
         <div className="mt-3 flex gap-2">
            <button
               type="button"
               onClick={() => void save()}
               disabled={saving}
               className={clsx('fu-press min-h-[48px] flex-1 rounded-full px-4 text-[16px] font-bold disabled:opacity-60', PURPLE)}
            >
               {saving ? 'Saving…' : 'Save'}
            </button>
            <button type="button" onClick={onClose} disabled={saving} className={QUIET_BUTTON}>
               Close
            </button>
         </div>
      </div>
   );
}

function Card({
   row,
   open,
   justSaved,
   language,
   onOpen,
   onClose,
   onSave
}: {
   row: MahjidRow;
   open: boolean;
   justSaved: boolean;
   language: SpeechLanguage;
   onOpen: () => void;
   onClose: () => void;
   onSave: (a: MahjidAnswer) => Promise<void>;
}) {
   const line = mahjidResultLine(row);
   const contacted = row.result === 'contacted';
   const tel = row.phone && row.result !== 'wrong_number' && !contacted ? `tel:+${row.phone}` : null;
   return (
      <li
         className={clsx(
            CARD,
            'px-4 py-3.5',
            justSaved && 'fu-just',
            (row.result === 'not_paid' || contacted) && 'bg-[#eefaf2] dark:bg-[#16281f]'
         )}
         data-testid="mahjid-row"
      >
         <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
               <p className={clsx('fu-title break-words text-[18px] leading-[22px]', TEXT)}>{row.full_name || row.first_name}</p>
               {row.facebook_name && row.facebook_name !== row.full_name ? (
                  <p className={clsx('break-words text-[14px] leading-[18px]', MUTED)}>Facebook: {row.facebook_name}</p>
               ) : null}
               {tel && row.phone ? (
                  <p className={clsx('text-[14px] tabular-nums leading-[18px]', MUTED)}>{prettyPhone(row.phone)}</p>
               ) : null}
            </div>
            {row.owed !== null ? (
               <div className="shrink-0 text-right">
                  <p className={clsx('fu-title text-[18px] leading-[22px] tabular-nums', TEXT)}>{usd(row.owed)}</p>
                  {row.due_on ? (
                     <p className={clsx('text-[14px] font-semibold leading-[18px]', row.days_late > 0 ? WARN : MUTED)}>
                        {row.days_late > 0
                           ? `${row.days_late} ${row.days_late === 1 ? 'day' : 'days'} late`
                           : `Due ${shortDay(row.due_on)}`}
                     </p>
                  ) : null}
               </div>
            ) : (
               <p className={clsx('shrink-0 text-[14px] leading-5', MUTED)}>No loan now</p>
            )}
         </div>
         {row.team_note ? (
            <p className="mt-2 break-words rounded-[10px] bg-amber-50 px-3 py-2 text-[14px] leading-[18px] text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
               <span className="font-semibold">Team note:</span> {row.team_note}
            </p>
         ) : null}
         {line ? (
            <p
               className={clsx('mt-2 text-[14px] font-semibold leading-5', row.result === 'paid_outside' ? WARN : MUTED)}
               data-testid="mahjid-result"
            >
               {line}
            </p>
         ) : null}
         {row.note ? <p className={clsx('mt-1 whitespace-pre-wrap break-words text-[14px] leading-5', TEXT)}>{row.note}</p> : null}
         {contacted ? null : (
            <div className="mt-3 flex gap-2">
               {tel ? (
                  <a
                     href={tel}
                     onClick={onOpen}
                     className={clsx(
                        'fu-press inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full px-4 text-[16px] font-bold',
                        PURPLE
                     )}
                  >
                     <Phone className="fu-shake h-5 w-5 shrink-0" aria-hidden />
                     Call
                  </a>
               ) : row.facebook_url ? (
                  <a href={row.facebook_url} target="_blank" rel="noopener noreferrer" onClick={onOpen} className={QUIET_BUTTON}>
                     Facebook
                  </a>
               ) : null}
               {open ? null : (
                  <button type="button" onClick={onOpen} className={QUIET_BUTTON}>
                     {row.result ? 'Change' : 'What to say'}
                  </button>
               )}
            </div>
         )}
         {open && !contacted ? (
            <>
               <Speech row={row} language={language} />
               <Answer onSave={onSave} onClose={onClose} />
            </>
         ) : null}
      </li>
   );
}

export default function MahjidCalls({
   sample = false,
   userId,
   onSaved
}: {
   sample?: boolean;
   userId?: string;
   /** An answer was saved: the page shows its little film. */
   onSaved?: (result: MahjidResult, line: string) => void;
}) {
   const [local, setLocal] = useState(MAHJID_SAMPLE);
   const [openKey, setOpenKey] = useState<string | null>(null);
   const [justSaved, setJustSaved] = useState<string | null>(null);
   const [language, setLanguage] = useState<SpeechLanguage>('taglish');
   const [search, setSearch] = useState('');
   const [shown, setShown] = useState<Record<string, number>>({});
   const queryClient = useQueryClient();
   const queryKey = ['follow-up-mahjid', userId ?? 'none'];
   const query = useQuery({
      queryKey,
      queryFn: fetchMahjidList,
      enabled: !sample,
      staleTime: 30_000,
      // Back from the phone app with a card open: keep the card where it is.
      refetchOnWindowFocus: !openKey
   });
   const rows = sample ? local : query.data;

   if (!rows) {
      return query.error ? (
         <div className="mt-6 rounded-[14px] bg-dv2-card p-5 text-center">
            <p className={clsx('text-[17px] font-semibold', TEXT)}>Could not load the list</p>
            <button
               type="button"
               onClick={() => void query.refetch()}
               className="mt-4 min-h-[44px] rounded-full bg-[#613def] px-5 text-[15px] font-semibold text-white"
            >
               Try again
            </button>
         </div>
      ) : (
         <div className="mt-6 h-[160px] animate-pulse rounded-[14px] bg-[#ece9f1] dark:bg-dv2-card" aria-busy="true" aria-label="Loading" />
      );
   }

   const save = async (row: MahjidRow, a: MahjidAnswer) => {
      const put = (list: MahjidRow[]) => list.map((r) => (r.key === row.key ? withAnswer(r, a) : r));
      if (sample) setLocal(put);
      else {
         await saveMahjidCall(row.key, a);
         queryClient.setQueryData<MahjidRow[]>(queryKey, (list) => (list ? put(list) : list));
         void queryClient.invalidateQueries({ queryKey });
         // The same call shows on her normal lists.
         void queryClient.invalidateQueries({ queryKey: ['follow-up-board'] });
      }
      setOpenKey(null);
      setJustSaved(row.key);
      onSaved?.(a.result, MAHJID_RESULTS.find((r) => r.value === a.result)?.label ?? 'Saved');
   };

   const q = search.trim().toLowerCase();
   const digits = q.replace(/\D/g, '').replace(/^0/, '');
   const match = (r: MahjidRow) =>
      [r.full_name, r.first_name, r.username, r.facebook_name].some((n) => n?.toLowerCase().includes(q)) ||
      (digits.length >= 4 && !!r.phone?.includes(digits));
   const g = groupMahjid(q.length >= 2 ? rows.filter(match) : rows);
   const groups: { id: string; title: string; hint?: string; rows: MahjidRow[] }[] = [
      { id: 'owes', title: 'Call first: they have a loan', rows: g.owes },
      { id: 'others', title: 'Then call: no loan now', rows: g.others },
      { id: 'tomorrow', title: 'No answer today', hint: 'Call them again tomorrow.', rows: g.tomorrow },
      { id: 'no_phone', title: 'No number that works', hint: 'Write to them on Facebook.', rows: g.no_phone },
      { id: 'paid', title: 'Paid someone', hint: 'The team looks at these.', rows: g.paid },
      { id: 'done', title: 'Paid nobody', rows: g.done },
      { id: 'contacted', title: 'Already contacted', hint: 'Do not call them about this.', rows: g.contacted }
   ];
   const some = groups.some((x) => x.rows.length);

   return (
      <div data-testid="mahjid-calls">
         <p className={clsx('mt-4 px-1 text-[14px] font-semibold tabular-nums', MUTED)} data-testid="mahjid-progress">
            {mahjidProgress(rows)}
         </p>
         <div className="mt-3 flex gap-2" role="group" aria-label="Language of the speech">
            {(['taglish', 'english'] as const).map((l) => (
               <button
                  key={l}
                  type="button"
                  aria-pressed={language === l}
                  onClick={() => setLanguage(l)}
                  className={clsx(
                     'fu-press min-h-[44px] flex-1 rounded-full px-4 text-[15px] font-bold transition-colors',
                     language === l ? PURPLE : 'bg-dv2-card text-[#4b3a78] dark:text-[#d9cfe6]'
                  )}
               >
                  {l === 'taglish' ? 'Taglish' : 'English'}
               </button>
            ))}
         </div>
         <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find a name or number"
            aria-label="Find a name or number"
            autoComplete="off"
            className="mt-3 block min-h-[46px] w-full rounded-full border border-[#d9d0ff] bg-white px-5 text-[16px] text-[#2f2540] placeholder:text-[#8b7fa0] focus:border-[#6b55f7] focus:outline-none dark:border-[#4a3f5a] dark:bg-[#1c1727] dark:text-[#e6def2]"
         />
         {groups.map((x) => {
            const limit = shown[x.id] ?? PAGE;
            return x.rows.length ? (
               <section key={x.id} className="mt-6" data-testid={`mahjid-${x.id}`}>
                  <h2 className={clsx('fu-title text-[21px] leading-6', TEXT)}>
                     {x.title} ({x.rows.length})
                  </h2>
                  {x.hint ? <p className={clsx('mt-1 text-[14px] leading-[18px]', MUTED)}>{x.hint}</p> : null}
                  <ul className="mt-3 flex flex-col gap-3">
                     {x.rows.slice(0, limit).map((r) => (
                        <Card
                           key={r.key}
                           row={r}
                           open={openKey === r.key}
                           justSaved={justSaved === r.key}
                           language={language}
                           onOpen={() => setOpenKey(r.key)}
                           onClose={() => setOpenKey(null)}
                           onSave={(a) => save(r, a)}
                        />
                     ))}
                  </ul>
                  {x.rows.length > limit ? (
                     <button
                        type="button"
                        onClick={() => setShown((s) => ({ ...s, [x.id]: limit + PAGE }))}
                        className="mt-2 inline-flex min-h-[44px] items-center px-1 text-[14px] font-semibold text-[#6b55f7] underline underline-offset-2 dark:text-[#b3a6ff]"
                     >
                        Show {Math.min(PAGE, x.rows.length - limit)} more
                     </button>
                  ) : null}
               </section>
            ) : null;
         })}
         {some ? null : (
            <div className={clsx(CARD, 'mt-6 flex flex-col items-center p-6 text-center')}>
               <Clay name="look" size={56} />
               <p className={clsx('mt-3 text-[16px] font-semibold leading-5', TEXT)}>Nobody on this list with that name or number</p>
            </div>
         )}
      </div>
   );
}
