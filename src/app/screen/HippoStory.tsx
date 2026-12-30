import { useCallback, useEffect, useMemo, useState } from 'react';

import { stepTimes } from '@/components/waiting/filmTimeline';
import { MoodengFilm } from '@/components/waiting/MoodengFilm';

import { STORIES, type StoryKind } from '@/app/screen/hippoStories';

/** The words of a wait, in step with its film: each line stays as long as the part of the film it belongs to. */
function useStoryLine(kind: StoryKind, running: boolean) {
   const { film, lines } = STORIES[kind];
   const [at, setAt] = useState(0);
   // Goes up each time the film starts again, so the words start again with it.
   const [round, setRound] = useState(0);
   const cues = useMemo(() => stepTimes(film), [film]);
   useEffect(() => {
      if (!running) return undefined;
      setAt(0);
      const timers = lines.slice(1).map(([step], i) => window.setTimeout(() => setAt(i + 1), cues.starts[step]));
      // Motion off, or the film is still on its way: the words go round on their own.
      if (film.loop && lines.length > 1) timers.push(window.setTimeout(() => setRound((n) => n + 1), cues.totalMs));
      return () => timers.forEach((timer) => window.clearTimeout(timer));
   }, [running, lines, cues, film.loop, round]);
   const restart = useCallback(() => setRound((n) => n + 1), []);
   return { line: (lines[at] ?? lines[0])?.[1], restart };
}

/**
 * A little film of Moodeng for a wait, instead of a spinner, with a line that says what is happening. It loops until
 * `done`; only then the happy end plays, with "Looks good".
 */
export default function HippoStory({
   kind,
   done = false,
   caption,
   tone = 'dark'
}: {
   kind: StoryKind;
   done?: boolean;
   /** Replaces the story's own caption (e.g. "Uploading 2 of 3…"). */
   caption?: string;
   /** dark = inside the photo box; light = on a white card. */
   tone?: 'dark' | 'light';
}) {
   const story = STORIES[kind];
   const film = (done && story.doneFilm) || story.film;
   const { line, restart } = useStoryLine(kind, !done && caption === undefined);
   const wide = film.w > film.h;
   return (
      <div className="flex flex-col items-center justify-center gap-2" aria-live="polite">
         {/* The same square for every story (the low strip is as high as it is), her feet on its bottom line. */}
         <div className={`flex w-[min(60vw,200px)] items-end justify-center ${film.w > 2 * film.h ? '' : 'h-[min(60vw,200px)]'}`}>
            <MoodengFilm box={wide ? { width: '100%' } : { height: '100%' }} onCycle={restart} scene={film} />
         </div>
         <span className={`text-center text-[15px] font-bold ${tone === 'dark' ? 'text-white' : 'text-[#594d65] dark:text-[#d9cfe8]'}`}>
            {done ? story.doneLine : (caption ?? line)}
         </span>
      </div>
   );
}
