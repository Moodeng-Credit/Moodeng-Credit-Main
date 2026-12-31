'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Check, ChevronDown, Eye, FileText, FileVideo, ImageOff, TriangleAlert, Undo2, X } from 'lucide-react';

import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';
import type { EvidenceLoad } from '@/app/admin/user/evidenceApi';
import { useFileChecks } from '@/app/admin/user/files/FileCheckLines';
import { type FileToLook, toLookAt } from '@/app/admin/user/files/fileChecksModel';
import { FileDetails } from '@/app/admin/user/files/FileDetails';
import { type FilesLoad, loadFiles, photoLinks, saveLabelCheck } from '@/app/admin/user/files/filesApi';
import {
   filesTheySent,
   LABEL_CHOICES,
   type LabelCheck,
   labelName,
   type SentFile,
   type SentItem,
   shownLabel
} from '@/app/admin/user/files/filesModel';
import FileViewer from '@/app/admin/user/files/FileViewer';
import { bkkDateTime } from '@/app/admin/user/userDossierModel';

// "Files they sent": one list of everything, by what it is. Each entry shows its label, what they sent it as and what
// read it, and asks the team if the label is right. Opening a picture shows it large next to its label, with the next
// one a key press away. A mark is a note for the team: it changes no score, limit or decision. See filesModel.ts.
// A file with something to look at in its three lines (fileChecksModel.ts) says so in the list, before anyone opens it.

const QUIET =
   'inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-[#3d1f6e] px-2.5 text-[13px] font-semibold text-white hover:bg-[#241044] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#6b55f7] disabled:opacity-60';
const LINK =
   'inline-flex items-center gap-1 rounded text-[13px] font-semibold text-[#c9a7ff] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#6b55f7]';

/** One file as a small picture, or an icon with its type when the browser cannot show it. */
export function Tile({ file, url, className }: { file: SentFile; url: string | undefined; className: string }) {
   const [broken, setBroken] = useState(false);
   const box = `${className} rounded-lg border border-[#2a1453]`;
   if (file.kind === 'photo' && url && !broken)
      return (
         <img alt="" className={`${box} bg-[#241044] object-cover object-top`} loading="lazy" onError={() => setBroken(true)} src={url} />
      );
   const Icon = file.kind === 'video' ? FileVideo : file.kind === 'photo' || file.kind === 'heic' ? ImageOff : FileText;
   const word = { pdf: 'PDF', heic: 'HEIC', video: 'Video', file: 'File', photo: broken ? 'Gone' : 'Photo' }[file.kind];
   return (
      <span className={`${box} flex flex-col items-center justify-center gap-1 bg-[#241044] text-xs font-semibold text-[#a89bb8]`}>
         <Icon aria-hidden="true" className="size-5" />
         {word}
      </span>
   );
}

export type Mark = (item: SentItem, verdict: 'right' | 'wrong' | null, correct?: string) => Promise<void>;

/** "Is this label right?" and the answer, once someone gave it. */
export function LabelAsk({ item, onMark }: { item: SentItem; onMark: Mark }) {
   const [picking, setPicking] = useState(false);
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState(false);
   const save = async (verdict: 'right' | 'wrong' | null, correct?: string) => {
      setBusy(true);
      setFailed(false);
      try {
         await onMark(item, verdict, correct);
         setPicking(false);
      } catch {
         setFailed(true);
      } finally {
         setBusy(false);
      }
   };
   if (item.mark)
      return (
         <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]" data-testid="label-marked">
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
               <Check aria-hidden="true" className="size-4" />
               {item.mark.verdict === 'right' ? 'Label is right' : 'Label corrected'}
            </span>
            <span className="text-[#a89bb8]">
               {item.mark.by ?? 'Team'}, {bkkDateTime(item.mark.at)}
            </span>
            <button className={LINK} disabled={busy} onClick={() => void save(null)} type="button">
               <Undo2 aria-hidden="true" className="size-3.5" /> Undo
            </button>
         </div>
      );
   return (
      <div className="space-y-1.5" data-testid="label-ask">
         {picking ? (
            <div className="flex flex-wrap items-center gap-2">
               <label className="flex items-center gap-2 text-[13px] font-semibold text-white">
                  It is
                  <select
                     autoFocus
                     className="min-h-8 rounded-lg border border-[#3d1f6e] bg-[#14062b] px-2 text-[13px] font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#6b55f7]"
                     defaultValue=""
                     disabled={busy}
                     onChange={(e) => e.target.value && void save('wrong', e.target.value)}
                  >
                     <option disabled value="">
                        Choose…
                     </option>
                     {LABEL_CHOICES.filter((k) => k !== item.label).map((k) => (
                        <option key={k} value={k}>
                           {labelName(k)}
                        </option>
                     ))}
                  </select>
               </label>
               <button className={LINK} onClick={() => setPicking(false)} type="button">
                  Cancel
               </button>
            </div>
         ) : (
            <div aria-label={`Is the label “${item.name}” right?`} className="flex flex-wrap gap-2" role="group">
               {item.label ? (
                  <button className={QUIET} disabled={busy} onClick={() => void save('right')} type="button">
                     <Check aria-hidden="true" className="size-4 text-emerald-300" /> Label is right
                  </button>
               ) : null}
               <button className={QUIET} disabled={busy} onClick={() => setPicking(true)} type="button">
                  {item.label ? (
                     <>
                        <X aria-hidden="true" className="size-4 text-red-300" /> Wrong label
                     </>
                  ) : (
                     'Say what it is'
                  )}
               </button>
            </div>
         )}
         {failed ? (
            <p className="text-[13px] font-semibold text-red-300" role="alert">
               That did not save. Try again.
            </p>
         ) : null}
      </div>
   );
}

/** Label, where it came from and why it needs a look: the same words in the list and beside the big picture. */
export function LabelLines({ item }: { item: SentItem }) {
   return (
      <>
         {item.was ? <p className="text-[13px] text-[#a89bb8]">The AI called it {item.was}</p> : null}
         {item.facts.map((f) => (
            <p className="text-[13px] leading-snug text-white" key={f}>
               {f}
            </p>
         ))}
         <p className="text-[13px] leading-snug text-[#a89bb8]">
            {item.sentAs ? `Sent as ${lower(labelName(item.sentAs))}` : 'Sent'} · {item.place} · {bkkDateTime(item.at)} · {item.how}
         </p>
         {item.again.length ? (
            <p className="text-[13px] text-[#a89bb8]">Same file sent again {item.again.map((a) => bkkDateTime(a)).join(', ')}</p>
         ) : null}
         {item.whyText ? (
            <p
               className={`flex items-start gap-1.5 text-[13px] font-semibold leading-snug ${item.why === 'differs' ? 'text-amber-300' : 'text-[#cfc6dd]'}`}
            >
               {item.why === 'differs' ? <TriangleAlert aria-hidden="true" className="mt-px size-4 shrink-0" /> : null}
               {item.whyText}
            </p>
         ) : null}
      </>
   );
}
const lower = (s: string) => (/^(GCash|GScore|SSS|ID)/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));

const alertLine = (bad: boolean) =>
   `flex items-start gap-1.5 text-[13px] font-semibold leading-snug ${bad ? 'text-red-300' : 'text-amber-300'}`;
const AlertIcon = ({ bad }: { bad: boolean }) => {
   const Icon = bad ? X : Eye;
   return <Icon aria-hidden="true" className="mt-px size-4 shrink-0" />;
};
const MOST_LINES = 3;
/** What to look at in the files of one row, a "can't be real" first, so it is never among the ones left out. */
function LookLines({ look }: { look: readonly FileToLook[] }) {
   const all = look.flatMap(({ file, page, lines }) => lines.map((line) => ({ line, page, key: `${file.path} ${line.kind}` })));
   const lines = [...all.filter((l) => l.line.state === 'bad'), ...all.filter((l) => l.line.state !== 'bad')];
   return (
      <>
         {lines.slice(0, MOST_LINES).map(({ line, page, key }) => (
            <p className={alertLine(line.state === 'bad')} key={key}>
               <AlertIcon bad={line.state === 'bad'} />
               <span className="min-w-0">
                  {page ? `Page ${page}: ` : ''}
                  {line.says}
                  {line.why ? <span className="font-normal">. {line.why}</span> : null}
               </span>
            </p>
         ))}
         {lines.length > MOST_LINES ? (
            <p className="text-[13px] text-[#a89bb8]">and {lines.length - MOST_LINES} more: open the file</p>
         ) : null}
      </>
   );
}

const NO_LOOK: readonly FileToLook[] = [];
function Entry({
   item,
   look,
   urls,
   narrow,
   onOpen,
   onMark,
   load,
   userId,
   onChanged
}: {
   item: SentItem;
   look: readonly FileToLook[];
   urls: Record<string, string>;
   narrow: boolean;
   onOpen: (item: SentItem, file: number) => void;
   onMark: Mark;
   load: FilesLoad;
   userId: string;
   onChanged?: () => void;
}) {
   const [more, setMore] = useState(false);
   const shown = item.files.slice(0, narrow ? 1 : 2);
   const extra = item.files.length - shown.length;
   const doc = item.docId ? load.input.docs.find((d) => d.id === item.docId) : undefined;
   return (
      <li
         className="border-t border-[#2a1453] py-4"
         data-label={item.label ?? 'none'}
         data-look={look.length ? 'true' : ''}
         data-testid="sent-file"
         data-why={item.why ?? ''}
      >
         <div className="flex items-start gap-4">
            <div className={`flex shrink-0 gap-2 ${narrow ? '' : 'sm:w-[9.5rem]'}`}>
               {shown.map((f, i) => (
                  <button
                     aria-label={`Open ${item.name}${item.files.length > 1 ? `, page ${i + 1} of ${item.files.length}` : ''}`}
                     className={`relative rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6b55f7] ${i > 0 ? 'hidden sm:block' : ''}`}
                     key={f.path}
                     onClick={() => onOpen(item, i)}
                     type="button"
                  >
                     <Tile className="block h-24 w-[4.5rem]" file={f} url={urls[f.path]} />
                     {i === shown.length - 1 && extra > 0 ? (
                        <span className="absolute bottom-1 right-1 rounded bg-black px-1.5 py-0.5 text-xs font-bold text-white">
                           +{extra}
                        </span>
                     ) : null}
                  </button>
               ))}
            </div>
            <div className={`min-w-0 flex-1 space-y-2 ${narrow ? '' : 'lg:flex lg:gap-6 lg:space-y-0'}`}>
               <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-[15px] font-bold leading-snug text-white">
                     {item.name}
                     {item.files.length > 1 ? <span className="font-normal text-[#a89bb8]">, {item.files.length} files</span> : null}
                  </p>
                  <LabelLines item={item} />
                  <LookLines look={look} />
                  {doc ? (
                     <button aria-expanded={more} className={LINK} onClick={() => setMore((v) => !v)} type="button">
                        {more ? 'Hide what the AI said' : 'What the AI said'}
                        <ChevronDown
                           aria-hidden="true"
                           className={`size-3.5 transition-transform motion-reduce:transition-none ${more ? 'rotate-180' : ''}`}
                        />
                     </button>
                  ) : null}
               </div>
               <div className={narrow ? '' : 'shrink-0 lg:w-60'}>
                  <LabelAsk item={item} onMark={onMark} />
               </div>
            </div>
         </div>
         {more && doc ? (
            <div className={narrow ? 'mt-3' : 'mt-3 sm:ml-[10.5rem]'}>
               <FileDetails doc={doc} input={load.input} onChanged={onChanged} userId={userId} />
            </div>
         ) : null}
      </li>
   );
}

export default function FilesSection({
   userId,
   evidenceLoad,
   narrow = false,
   onChanged,
   reloadKey,
   onLook
}: {
   userId: string;
   /** The page's own evidence read, when it already started one. */
   evidenceLoad?: Promise<EvidenceLoad>;
   /** The call page's side column. */
   narrow?: boolean;
   /** A paper was approved or declined here. */
   onChanged?: () => void;
   /** Read again when this changes. */
   reloadKey?: unknown;
   /** How many rows have something to look at; 0 until the checks are loaded. */
   onLook?: (count: number) => void;
}) {
   const [load, setLoad] = useState<FilesLoad | null>(null);
   const [urls, setUrls] = useState<Record<string, string>>({});
   const [only, setOnly] = useState<'all' | 'check' | 'look'>('all');
   // The marks the list is laid out by: those from when it was loaded or last filtered, so a row stays put once marked.
   const [placedBy, setPlacedBy] = useState<LabelCheck[]>([]);
   const [open, setOpen] = useState<{ key: string; file: number } | null>(null);

   /** What the list was last read for: a changed reloadKey means a paper came or went, so it is read again for real. */
   const readFor = useRef({ userId, reloadKey });
   useEffect(() => {
      let live = true;
      const fresh = readFor.current.userId === userId && readFor.current.reloadKey !== reloadKey;
      readFor.current = { userId, reloadKey };
      void loadFiles(userId, evidenceLoad, { fresh }).then((l) => {
         if (!live) return;
         setLoad(l);
         setPlacedBy(l.input.checks);
      });
      return () => {
         live = false;
      };
   }, [userId, evidenceLoad, reloadKey]);

   const view = useMemo(() => (load ? filesTheySent(load.input) : null), [load]);
   const placed = useMemo(() => (load ? filesTheySent({ ...load.input, checks: placedBy }) : null), [load, placedBy]);
   const paths = view?.items.flatMap((i) => i.files.map((f) => f.path)).join('\n');
   useEffect(() => {
      if (!view) return;
      let live = true;
      void photoLinks(view.items.flatMap((i) => i.files))
         .then((u) => live && setUrls(u))
         .catch(() => undefined);
      return () => {
         live = false;
      };
      // Links follow the files, not the marks made on them.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [paths]);

   const checks = useFileChecks(view ? view.items.flatMap((i) => i.files) : []);
   const found = checks.of instanceof Map ? checks.of : null;
   /** The rows with something to look at, by their key. */
   const looks = useMemo(() => {
      const rows = new Map<string, FileToLook[]>();
      if (found)
         for (const i of view?.items ?? []) {
            const look = toLookAt(i.files, found);
            if (look.length) rows.set(i.key, look);
         }
      return rows;
   }, [view, found]);
   const toLook = looks.size;
   /** The header counts files, as the line above it does; the filter counts rows, as its other two do. */
   const filesToLook = [...looks.values()].reduce((n, files) => n + files.length, 0);
   useEffect(() => onLook?.(toLook), [onLook, toLook]);

   const onMark: Mark = useCallback(
      async (item, verdict, correct) => {
         const labels = await saveLabelCheck(userId, { path: item.key, shown: shownLabel(item), verdict, correct });
         setLoad((cur) => (cur ? { ...cur, input: { ...cur.input, checks: labels.checks, sentFor: labels.sentFor } } : cur));
      },
      [userId]
   );

   if (!load || !view || !placed)
      return (
         <section aria-busy="true" aria-label="Files they sent">
            <h2 className="text-lg font-bold text-white">
               <BentoIcon inline name="folder" size={26} />
               Files they sent
            </h2>
            <ul className="mt-3">
               {[0, 1, 2].map((i) => (
                  <li className="flex gap-4 border-t border-[#2a1453] py-4" key={i}>
                     <span className="h-24 w-[4.5rem] animate-pulse rounded-lg bg-[#241044] motion-reduce:animate-none" />
                     <span className="mt-1 h-4 w-48 animate-pulse rounded bg-[#241044] motion-reduce:animate-none" />
                  </li>
               ))}
            </ul>
         </section>
      );

   const now = new Map(view.items.map((i) => [i.key, i]));
   const anyBad = [...looks.values()].flat().some((f) => f.lines.some((l) => l.state === 'bad'));
   // While the checks are read again there is no "To look at": the whole list shows.
   const filter = only === 'look' && !found ? 'all' : only;
   const keeps = (i: SentItem) => filter === 'all' || (filter === 'check' ? i.why !== null : looks.has(i.key));
   const show = (id: typeof only) => {
      setOnly(id);
      setPlacedBy(load.input.checks);
   };
   const groups = placed.groups
      .map((g) => ({ ...g, items: g.items.filter(keeps).map((i) => now.get(i.key) ?? i) }))
      .filter((g) => g.items.length);
   // The viewer walks the list as it is drawn.
   const order = groups.flatMap((g) => g.items);
   return (
      <section aria-labelledby="files-title" className="ph-no-capture" data-clarity-mask="true" data-testid="files-section">
         <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
               <h2 className="text-lg font-bold text-white" id="files-title">
                  <BentoIcon inline name="folder" size={26} />
                  Files they sent
               </h2>
               <p className="text-[13px] text-[#a89bb8]">
                  {view.files
                     ? `${view.files} file${view.files === 1 ? '' : 's'}. ${view.toCheck ? `${view.toCheck} label${view.toCheck === 1 ? '' : 's'} to check` : 'Every label is checked or agrees with how it was sent'}.`
                     : load.failed.length
                       ? 'Nothing to show.'
                       : 'Nothing sent yet. Papers, photos and chat pictures show here when they come in.'}
               </p>
               {toLook ? (
                  <p className={`mt-1 ${alertLine(anyBad)}`} role="status">
                     <AlertIcon bad={anyBad} />
                     <span>
                        {filesToLook} file{filesToLook === 1 ? '' : 's'} to look at closely:{' '}
                        <button className={LINK} onClick={() => show('look')} type="button">
                           Show
                        </button>
                     </span>
                  </p>
               ) : null}
               {checks.of === 'failed' ? (
                  <p className="mt-1 text-[13px] text-[#a89bb8]" role="status">
                     The three checks could not be loaded.{' '}
                     <button className={LINK} onClick={checks.again} type="button">
                        Try again
                     </button>
                  </p>
               ) : null}
            </div>
            {view.files ? (
               <div aria-label="Show" className="flex rounded-lg border border-[#3d1f6e] p-0.5" role="group">
                  {(
                     [
                        ['all', `All ${view.items.length}`],
                        ['check', `To check ${view.toCheck}`],
                        ...(found ? [['look', `To look at ${toLook}`] as const] : [])
                     ] as const
                  ).map(([id, text]) => (
                     <button
                        aria-pressed={filter === id}
                        className={`min-h-8 rounded-md px-3 text-[13px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#6b55f7] ${filter === id ? 'bg-[#34234f] text-white' : 'text-[#a89bb8] hover:text-white'}`}
                        key={id}
                        onClick={() => show(id)}
                        type="button"
                     >
                        {text}
                     </button>
                  ))}
               </div>
            ) : null}
         </div>
         {load.failed.length ? (
            <p className="mt-2 text-[13px] font-semibold text-red-300" role="alert">
               Could not load: {load.failed.join(', ')}. This list may be missing some. Reload the page to try again.
            </p>
         ) : null}
         {filter !== 'all' && !order.length ? (
            <p className="mt-4 text-sm text-[#a89bb8]">{filter === 'check' ? 'No labels left to check.' : 'No files to look at.'}</p>
         ) : null}
         {groups.map((g) => (
            <div className="mt-5" key={g.group}>
               <h3 className="pb-2 text-sm font-bold text-white">
                  {g.name} <span className="font-normal text-[#a89bb8]">{g.items.length}</span>
               </h3>
               <ul>
                  {g.items.map((item) => (
                     <Entry
                        item={item}
                        key={item.key}
                        load={load}
                        look={looks.get(item.key) ?? NO_LOOK}
                        narrow={narrow}
                        onChanged={onChanged}
                        onMark={onMark}
                        onOpen={(i, file) => setOpen({ key: i.key, file })}
                        urls={urls}
                        userId={userId}
                     />
                  ))}
               </ul>
            </div>
         ))}
         {view.same || view.removed ? (
            <p className="mt-3 border-t border-[#2a1453] pt-3 text-[13px] text-[#a89bb8]">
               {[
                  view.same ? `${view.same} Messenger picture${view.same === 1 ? ' is' : 's are'} the same file as a paper above` : null,
                  view.removed ? `${view.removed} old sign-up file${view.removed === 1 ? ' was' : 's were'} deleted` : null
               ]
                  .filter(Boolean)
                  .join('. ')}
               .
            </p>
         ) : null}
         {open ? (
            <FileViewer
               items={view.items}
               onClose={() => setOpen(null)}
               onMark={onMark}
               open={open}
               order={order.map((i) => i.key)}
               setOpen={setOpen}
               urls={urls}
               userId={userId}
            />
         ) : null}
      </section>
   );
}
