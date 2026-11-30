// The speaker toggle (prototype .spk). One switch for every game sound in the app (shared with the Base
// lessons): on by default, very quiet.

import { useSyncExternalStore } from 'react';

import { isSoundOn, setSoundOn, subscribeSound } from '@/views/tansan/sound';
import type { TansanT } from '@/views/tansan/strings';

const subscribe = (l: () => void) => {
   const off = subscribeSound(l);
   return () => {
      off();
   };
};

export function SoundButton({ t, onToggle }: { t: TansanT; onToggle?: (on: boolean) => void }) {
   const on = useSyncExternalStore(subscribe, isSoundOn, isSoundOn);
   return (
      <button
         type="button"
         className={`spk${on ? '' : ' off'}`}
         aria-pressed={on}
         aria-label={t(on ? 'soundOn' : 'soundOff')}
         onClick={() => {
            setSoundOn(!on);
            onToggle?.(!on);
         }}
      >
         <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" fill="currentColor" />
            {on ? <path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10" /> : <path d="M16 9.5l5 5M21 9.5l-5 5" />}
         </svg>
      </button>
   );
}
