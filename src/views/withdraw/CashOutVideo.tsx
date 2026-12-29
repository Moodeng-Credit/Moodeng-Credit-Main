import { useRef, useState } from 'react';

import posthog from 'posthog-js';

import { useLocalization } from '@/i18n';
import { readStep, writeStep } from '@/lib/stepMemory';

import { sceneAt, sceneStart, VIDEO_SCENES, type VideoApp, type VideoLang } from '@/views/withdraw/cashOutVideos';

const LANG_KEY = 'moodeng-video-lang';
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;
// Never translated: each language is written in its own name.
const LANGS: { code: VideoLang; label: string }[] = [
   { code: 'fil', label: 'Tagalog' },
   { code: 'en', label: 'English' }
];

/** Our own spoken cash-out video, in Tagalog or English. The words are part of the picture, so each
 *  language is its own file (public/cashout-videos/). */
export default function CashOutVideo({ app, fromCashOut = false, title }: { app: VideoApp; fromCashOut?: boolean; title: string }) {
   const { locale } = useLocalization();
   const [lang, setLang] = useState<VideoLang>(() => {
      const saved = readStep<VideoLang>(LANG_KEY, YEAR_MS);
      return saved === 'fil' || saved === 'en' ? saved : locale === 'fil' ? 'fil' : 'en';
   });
   const video = useRef<HTMLVideoElement>(null);
   const next = useRef({ scene: fromCashOut ? VIDEO_SCENES[app].cashOutScene : 0, play: false });

   const track = (action: string, language = lang) => {
      if (import.meta.env.PROD) posthog.capture('cash_out_video', { app, action, language, from_cash_out: fromCashOut });
   };

   const choose = (code: VideoLang) => {
      if (code === lang) return;
      const el = video.current;
      // Not loaded yet: the place we were about to jump to still holds.
      if (el && el.readyState > 0) next.current = { scene: sceneAt(app, lang, el.currentTime), play: !el.paused && !el.ended };
      setLang(code);
      writeStep(LANG_KEY, code);
      track('language', code);
   };

   const onLoaded = () => {
      const el = video.current;
      if (!el) return;
      const { scene, play } = next.current;
      if (scene > 0) el.currentTime = sceneStart(app, lang, scene);
      if (play) void el.play().catch(() => undefined);
   };

   return (
      <div className="flex flex-col gap-3">
         <div className="flex gap-1 rounded-[14px] bg-[#fff1c2] p-1" data-i18n-skip="">
            {LANGS.map(({ code, label }) => (
               <button
                  key={code}
                  type="button"
                  lang={code}
                  aria-pressed={lang === code}
                  onClick={() => choose(code)}
                  className={`h-11 flex-1 rounded-[11px] text-[16px] font-extrabold ${lang === code ? 'bg-[#ffd75a] text-[#4a2a00]' : 'text-[#6b4a00]'}`}
               >
                  {label}
               </button>
            ))}
         </div>
         <video
            key={lang}
            ref={video}
            src={`/cashout-videos/${app}-${lang}.mp4`}
            poster={`/cashout-videos/${app}-${lang}.jpg`}
            controls
            playsInline
            preload="metadata"
            aria-label={title}
            onLoadedMetadata={onLoaded}
            onPlay={() => track('play')}
            onEnded={() => track('end')}
            className="mx-auto aspect-[9/16] h-[min(calc(100dvh-270px),640px)] max-w-full rounded-[16px] bg-[#fff1c2]"
         />
      </div>
   );
}
