// /base-games: the Play list (prototype card pl). The three Base games, replayable for fun, from the Account page.
// Unlocks nothing and never changes lesson progress: every attempt here is recorded with replay = true.
// Only while the base_lessons switch is on for this account (public.my_base_lessons enabled = true). The route
// is reachable by typing the URL, so off (enabled false, Indonesia), an error, a missing RPC or no answer shows
// the same kind of "not open right now" card as the other new routes, and no game can start (switches-off
// review R4, 2026-11-30): nothing playable renders until the switch answer is in.

import './baseLessons.css';

import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { useBaseLessons } from '@/views/baseLessons/api';
import BasketGame from '@/views/baseLessons/BasketGame';
import CoinTossGame from '@/views/baseLessons/CoinTossGame';
import { ASSET } from '@/views/baseLessons/networks';
import PinballGame from '@/views/baseLessons/PinballGame';
import type { BaseLessonsServerState, QueryStatus } from '@/views/baseLessons/placement';
import { useRecorder } from '@/views/baseLessons/recorder';
import type { BaseCopy } from '@/views/baseLessons/strings';
import { BaseCard, useBaseCopy } from '@/views/baseLessons/ui';

type Game = 'pinball' | 'basket' | 'toss';

function Replay({ game, onAgain }: { game: Game; onAgain: () => void }) {
   const c = useBaseCopy();
   const rec = useRecorder({ kind: game, where: 'play', app: null, replay: true, lang: c.lang });
   const again = () => {
      rec.finish();
      onAgain();
   };
   if (game === 'pinball') return <PinballGame app={null} rec={rec} onDone={again} doneLabel={c.playAgain} kick={c.play} />;
   if (game === 'basket') return <BasketGame app={null} rec={rec} onDone={again} doneLabel={c.playAgain} kick={c.play} />;
   return <CoinTossGame app={null} rec={rec} onAgain={again} />;
}

export function PlayList({ onPick, onBack }: { onPick: (g: Game) => void; onBack: () => void }) {
   const c = useBaseCopy();
   const items: { id: Game; img: string; title: string; sub: string }[] = [
      { id: 'pinball', img: 'm-cheer.png', title: c.pinball, sub: c.pinballSub },
      { id: 'basket', img: 'basket.webp', title: c.basket, sub: c.basketSub },
      { id: 'toss', img: 'sprite-coin.webp', title: c.coinToss, sub: c.coinTossSub }
   ];
   return (
      <BaseCard
         kick={c.play}
         copy={c}
         footer={
            <button type="button" className="bl-main" onClick={onBack}>
               {c.back}
            </button>
         }
      >
         <div className="bl-bd">
            <h1 className="bl-t">{c.playTitle}</h1>
            <p className="bl-s">{c.playSub}</p>
            <div className="bl-plist">
               {items.map((it) => (
                  <button key={it.id} type="button" className="bl-pli" data-go={it.id} onClick={() => onPick(it.id)}>
                     <img src={ASSET(it.img)} alt="" />
                     <span>
                        <b>{it.title}</b>
                        <small>{it.sub}</small>
                     </span>
                     <i>▶</i>
                  </button>
               ))}
            </div>
            <div className="bl-lost">{c.lost}</div>
         </div>
      </BaseCard>
   );
}

// Same words as the other new routes' closed card (/money-quiz: src/lib/pace.ts notNow / home).
const CLOSED_COPY = {
   en: { closed: 'This one is not open right now.', home: 'Back to home' },
   fil: { closed: 'Hindi pa ito bukas ngayon.', home: 'Bumalik sa home' }
} as const;

/** The closed card: says so, offers the way home, starts nothing. */
export function BasePlayClosed({ copy }: { copy: BaseCopy }) {
   const t = CLOSED_COPY[copy.lang === 'fil' ? 'fil' : 'en'];
   return (
      <main className="bl bl-page" data-i18n-skip="" data-testid="base-games-closed">
         <div className="bl-ph">
            <div className="bl-bd">
               <p className="bl-s">{t.closed}</p>
            </div>
            <div className="bl-ft">
               <Link to="/dashboard" className="bl-main" style={{ display: 'block', textAlign: 'center', textDecoration: 'none' }}>
                  {t.home}
               </Link>
            </div>
         </div>
      </main>
   );
}

/** Which screen /base-games shows for a my_base_lessons answer. Pure, for tests. */
export const basePlayGate = (status: QueryStatus, state: BaseLessonsServerState | null | undefined): 'loading' | 'closed' | 'open' =>
   status === 'pending' ? 'loading' : status === 'success' && state?.enabled === true ? 'open' : 'closed';

export default function BasePlayPage() {
   const c = useBaseCopy();
   const q = useBaseLessons();
   // Signed out never gets here (ProtectedRoute); a query that cannot run (no Supabase) stays 'pending' with
   // fetchStatus 'idle': read that as closed too, never as open.
   const status: QueryStatus = q.status === 'pending' && q.fetchStatus === 'idle' ? 'error' : q.status;
   const gate = basePlayGate(status, q.data);
   if (gate === 'loading') return <main className="bl bl-page" data-i18n-skip="" aria-busy="true" />;
   if (gate === 'closed') return <BasePlayClosed copy={c} />;
   return <BasePlayOpen />;
}

function BasePlayOpen() {
   const navigate = useNavigate();
   const c = useBaseCopy();
   const [game, setGame] = useState<Game | null>(null);
   const [round, setRound] = useState(0);
   return (
      <main className="bl bl-page" data-i18n-skip="">
         {game ? (
            <>
               <Replay key={`${game}-${round}`} game={game} onAgain={() => setRound((r) => r + 1)} />
               <button type="button" className="bl-skip" onClick={() => setGame(null)}>
                  {c.back}
               </button>
            </>
         ) : (
            <PlayList
               onPick={(g) => {
                  setGame(g);
                  setRound((r) => r + 1);
               }}
               onBack={() => (window.history.length > 1 ? navigate(-1) : navigate('/account'))}
            />
         )}
      </main>
   );
}
