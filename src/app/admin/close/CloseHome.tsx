'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { askAi, checkNow, claudeAllLink, claudeLink, isOld, loadBoard, sendWords, startAi, stopAi } from '@/app/admin/close/closeApi';
import CloseBox from '@/app/admin/close/CloseBox';

import type { AskTurn, CloseBoard } from '../../../../supabase/functions/_shared/closePeople';

// "Who is close to a loan" on Admin → Home, with its data. Shows what the last look found at once; when that one is
// older than 6 hours, a new look runs behind it.

/** The chat on the page answers with our own AI. The button "Open in Claude" is the real Claude. */
const AI_NAME = 'our AI';

export default function CloseHome({ onOpenList }: { onOpenList: () => void }) {
   const [board, setBoard] = useState<CloseBoard | null>(null);
   const [folder, setFolder] = useState<string | null>(null);
   const [failed, setFailed] = useState(false);
   const [checking, setChecking] = useState(false);
   const running = useRef(false);

   const check = useCallback(async () => {
      if (running.current) return;
      running.current = true;
      setChecking(true);
      setFailed(false);
      try {
         setBoard(await checkNow());
      } catch (err) {
         console.error('Who is close: the check failed', err);
         setFailed(true);
      } finally {
         running.current = false;
         setChecking(false);
      }
   }, []);

   useEffect(() => {
      let gone = false;
      loadBoard()
         .then((got) => {
            if (gone) return;
            setFolder(got.folder);
            // A look that ended meanwhile is newer than the saved one.
            setBoard((now) => now ?? got.board);
            if (!got.board || isOld(got.board, Date.now())) void check();
         })
         .catch((err: unknown) => {
            console.error('Who is close: the list did not load', err);
            if (!gone) setFailed(true);
         });
      return () => {
         gone = true;
      };
   }, [check]);

   const textOf = (userId: string) => board?.people.find((p) => p.userId === userId)?.message?.text ?? '';
   return (
      <CloseBox
         aiName={AI_NAME}
         board={board}
         checking={checking}
         failed={failed}
         onAsk={(userId: string, turns: AskTurn[]) => askAi(userId, turns)}
         onCheckNow={() => void check()}
         onOpenList={onOpenList}
         onSendDraft={sendWords}
         onStart={(userId, everyone) => startAi(userId, textOf(userId), everyone)}
         onStop={stopAi}
         allInClaude={folder ? claudeAllLink(folder) : null}
         openInClaude={folder ? (userId) => claudeLink(folder, userId) : undefined}
      />
   );
}
