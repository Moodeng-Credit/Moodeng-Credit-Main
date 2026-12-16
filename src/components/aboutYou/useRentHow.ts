import { useEffect, useRef, useState } from 'react';

import { isOurFailure, readSendFile, SEND_COPY, SEND_MAX_TRIES, uploadSendFile } from '@/lib/evidence/cardSend';
import { fetchRentHow, RENT_HOW_COPY, RENT_HOW_OFF, type RentHowState, type RentVia, saveRentHow } from '@/lib/rentHow';

type Text = { en: string; fil: string };
/** The optional rent receipt row: what was sent, and what was said about it. */
export type RentPaper = {
   stage: 'ready' | 'sending' | 'reading' | 'done' | 'gone';
   line: Text | null;
   tries: number;
   /** A file was picked on this visit: the row keeps its height from then on, so nothing under it moves by itself. */
   used: boolean;
};
export type RentHowControl = {
   how: RentHowState;
   paper: RentPaper;
   pick: (via: RentVia) => void;
   send: (file: File) => Promise<void>;
   none: () => void;
};

/**
 * The state behind "How do you pay it?" (RentHow.tsx). It belongs to the card, not to the chips, so going Back or
 * switching the chip never asks for the same paper again.
 *
 * The server is asked once, when `ask` first turns true (the card opens), never when an amount is typed. `onScreen` = the spot
 * for the chips is on the screen right now. If the answer comes while it is, the chips stay away this time: they would
 * push the button or box the person is about to tap, and their tap would land on a chip.
 */
export function useRentHow(ask: boolean, onScreen: boolean): RentHowControl {
   const [how, setHow] = useState<RentHowState>(RENT_HOW_OFF);
   const [paper, setPaper] = useState<RentPaper>({ stage: 'ready', line: null, tries: 0, used: false });
   const spot = useRef(onScreen);
   /** The answer that is saved or on its way; null after a save that failed, so the same chip can be tapped again. */
   const kept = useRef<RentVia | null>(null);
   const taps = useRef(0);
   const answered = useRef(false);

   useEffect(() => {
      spot.current = onScreen;
   }, [onScreen]);
   useEffect(() => {
      if (!ask || answered.current) return;
      let live = true;
      void fetchRentHow().then((h) => {
         if (!live) return;
         answered.current = true;
         if (spot.current) return;
         kept.current = h.via;
         setHow(h);
         if (h.paper) setPaper((p) => ({ ...p, stage: 'done' }));
      });
      return () => {
         live = false;
      };
   }, [ask]);

   const pick = (via: RentVia) => {
      if (via === kept.current) return;
      kept.current = via;
      taps.current += 1;
      const mine = taps.current;
      setHow((h) => ({ ...h, via }));
      void saveRentHow(via).then((ok) => {
         if (!ok && mine === taps.current) kept.current = null;
      });
   };

   const send = async (file: File) => {
      setPaper((p) => ({ ...p, stage: 'sending', line: null, used: true }));
      const path = await uploadSendFile('rent', file);
      if (!path) return setPaper((p) => ({ ...p, stage: 'ready', line: RENT_HOW_COPY.failed }));
      // They may have gone on to the next question by now: the file is there, so it is read all the same.
      setPaper((p) => ({ ...p, stage: 'reading' }));
      const reply = await readSendFile('rent', path);
      // Read, or the server has it and our reader broke: either way nothing more is asked of them.
      if (reply.readable || (reply.ok && isOurFailure(reply))) return setPaper((p) => ({ ...p, stage: 'done' }));
      // It never arrived, or took too long: not a try.
      if (isOurFailure(reply)) return setPaper((p) => ({ ...p, stage: 'ready', line: RENT_HOW_COPY.failed }));
      setPaper((p) => {
         // Over the daily limit, or switched off meanwhile: no more tries. It is optional, so nobody is sent away.
         const tries = reply.reason === 'limit' || reply.reason === 'off' ? SEND_MAX_TRIES : p.tries + 1;
         // The last try never asks for one more. A read that broke on our side is not a bad photo.
         const bad = reply.reason === 'unreadable' || reply.reason === 'not_rent' ? SEND_COPY.retry.rent : RENT_HOW_COPY.failed;
         return { ...p, stage: 'ready', tries, line: tries >= SEND_MAX_TRIES ? RENT_HOW_COPY.okay : bad };
      });
   };

   const none = () => setPaper((p) => ({ ...p, stage: 'gone' }));
   return { how, paper, pick, send, none };
}
