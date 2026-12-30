import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { type LinkAnswer, linkAnswers } from '@/app/admin/askPapers';
import { type RequestDocuments, requestDocuments } from '@/app/admin/documentChecks';
import type { RowPaper } from '@/app/admin/requestPipeline';
import type { EvidenceLoad } from '@/app/admin/user/evidenceApi';
import { type FilesLoad, loadFiles, photoLinks, saveLabelCheck } from '@/app/admin/user/files/filesApi';
import { filesTheySent, type FilesView, shownLabel } from '@/app/admin/user/files/filesModel';
import type { Mark } from '@/app/admin/user/files/FilesSection';

/** Links to the pictures last 10 minutes and can be up to 5 old when we get them (filesApi.ts photoLinks); a request can stay
 *  open for longer. */
const LINK_MS = 4 * 60_000;

/** The files and link answers of one opened request, read once: the documents and "Ask for what's missing" share them.
 *  `on` false = nothing is read yet. `evidenceLoad` = the evidence read the page already started. */
export function useRequestFiles(userId: string, papers: RowPaper[], on = true, evidenceLoad?: Promise<EvidenceLoad>) {
   const [load, setLoad] = useState<FilesLoad | null>(null);
   const [failed, setFailed] = useState(false);
   const [turn, setTurn] = useState(0);
   const [urls, setUrls] = useState<Record<string, string>>({});
   const linkedAt = useRef(0);
   const readTurn = useRef(0);
   const evidence = useRef(evidenceLoad);
   evidence.current = evidenceLoad;
   const [open, setOpen] = useState<{ key: string; file: number; page?: number; here?: boolean } | null>(null);

   useEffect(() => {
      let live = true;
      setLoad(null);
      setFailed(false);
      if (!on) return undefined;
      // "Try again" reads again; the first look takes what another part of the page has just read.
      const fresh = readTurn.current !== turn;
      readTurn.current = turn;
      loadFiles(userId, evidence.current, { fresh }).then(
         (l) => live && setLoad(l),
         () => live && setFailed(true)
      );
      return () => {
         live = false;
      };
   }, [userId, turn, on]);

   const view = useMemo<FilesView | null>(() => (load ? filesTheySent(load.input) : null), [load]);
   const docs = useMemo<RequestDocuments>(() => requestDocuments(papers, view?.items ?? []), [papers, view]);
   const answers = useMemo<LinkAnswer[]>(() => linkAnswers(load?.input.proofs ?? []), [load]);
   const paths = view?.items.flatMap((i) => i.files.map((f) => f.path)).join('\n');
   const link = useCallback(async () => {
      if (!view) return;
      linkedAt.current = Date.now();
      setUrls(await photoLinks(view.items.flatMap((i) => i.files)).catch(() => ({})));
      // Links follow the files, not the marks made on them.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [paths]);
   useEffect(() => void link(), [link]);

   /** Before papers are shown again: links about to run out are dropped, so what is drawn waits for the new ones. */
   const renewLinks = () => {
      if (!view || Date.now() - linkedAt.current <= LINK_MS) return;
      setUrls({});
      void link();
   };
   const onOpen = (key: string, file: number, page?: number, here?: boolean) => {
      if (Date.now() - linkedAt.current > LINK_MS) void link();
      setOpen({ key, file, page, here });
   };
   const onMark: Mark = async (item, verdict, correct) => {
      const labels = await saveLabelCheck(userId, { path: item.key, shown: shownLabel(item), verdict, correct });
      setLoad((cur) => (cur ? { ...cur, input: { ...cur.input, checks: labels.checks, sentFor: labels.sentFor } } : cur));
   };
   return {
      userId,
      items: view?.items ?? [],
      docs,
      answers,
      urls,
      /** Read through (some places may still have failed: `notLoaded`). */
      ready: Boolean(load),
      failed,
      notLoaded: load?.failed ?? [],
      again: () => setTurn((t) => t + 1),
      open,
      setOpen,
      onOpen,
      renewLinks,
      onMark
   };
}
export type RequestFiles = ReturnType<typeof useRequestFiles>;
