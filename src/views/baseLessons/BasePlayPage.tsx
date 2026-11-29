// /base-games: the Play list (prototype card pl). The three Base games, replayable for fun, from the Account page.
// Unlocks nothing and never changes lesson progress: every attempt here is recorded with replay = true.

import './baseLessons.css';

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import BasketGame from '@/views/baseLessons/BasketGame';
import CoinTossGame from '@/views/baseLessons/CoinTossGame';
import { ASSET } from '@/views/baseLessons/networks';
import PinballGame from '@/views/baseLessons/PinballGame';
import { useRecorder } from '@/views/baseLessons/recorder';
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

export default function BasePlayPage() {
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
