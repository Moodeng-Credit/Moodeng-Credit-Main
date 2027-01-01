// /play/rush: Morning Rush. The street with its thirty levels, a level, the card after it. Its own lazy chunk: the game's
// code and pictures load only here. Everything that is open or earned is the server's answer (rush/api.ts); with the
// switch off, or for someone who may not play, the page goes back to the dashboard like /play does. Turned-down people
// never get this far: goodbyeGate.ts lists the pages that stay open to them, and this is not one.
import { useCallback, useContext, useEffect, useRef, useState } from 'react';

import { QueryClientContext } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { PANDESAL_KEYS } from '@/views/pandesal/apiContext';
import { pdlLang } from '@/views/pandesal/strings';
import { useThings } from '@/views/pandesal/useThings';
import { useReducedMotion, useTansanApi, useTansanCopy } from '@/views/tansan/context';
import { type RushRun, type RushState, useRushApi } from '@/views/tansan/rush/api';
import { type Ended, NewsCard, ResultCard } from '@/views/tansan/rush/Cards';
import Level, { type RushOutcome } from '@/views/tansan/rush/Level';
import { afterFinish, HOW_NEWS, type News, newsMark, newsOf, newsSeen } from '@/views/tansan/rush/model';
import { crowdOf } from '@/views/tansan/rush/poses';
import '@/views/tansan/rush/rush.css';
import { openShop } from '@/views/tansan/rush/scene';
import { Street } from '@/views/tansan/rush/Street';
import { rushT } from '@/views/tansan/rush/strings';
import { SoundButton } from '@/views/tansan/SoundButton';
import '@/views/tansan/tansan.css';

const DASHBOARD = '/dashboard';
type Which = number | 'daily';

export default function RushPage() {
   const api = useRushApi();
   const { event } = useTansanApi();
   const { lang, t: tt } = useTansanCopy();
   const t = rushT(lang);
   const rm = useReducedMotion();
   const navigate = useNavigate();
   const [state, setState] = useState<RushState | null>(null);
   const [broken, setBroken] = useState(false);
   const [collected, setCollected] = useState(0);
   const [came, setCame] = useState<number | null>(null);
   const [news, setNews] = useState<{ which: number; list: News[] } | null>(null);
   // "How to play": the card of before level 1, opened by her
   const [how, setHow] = useState(false);
   // from a tile that said "Today's rush is ready"
   const today = useSearchParams()[0].get('today') === '1';
   const [run, setRun] = useState<RushRun | null>(null);
   const [ended, setEnded] = useState<Ended | null>(null);
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);
   // the gifts of a level are the room's own list (its level is the server's number)
   const { things } = useThings(pdlLang(lang));
   const client = useContext(QueryClientContext);
   const onSpend = (toSpend: number) => setState((old) => (old ? { ...old, toSpend } : old));
   const live = useRef(true);
   useEffect(() => {
      live.current = true;
      return () => {
         live.current = false;
      };
   }, []);

   const load = useCallback(async () => {
      setBroken(false);
      const s = await api.state();
      if (!live.current) return;
      if (!s.ok) {
         if (s.reason === 'error') setBroken(true);
         else navigate(DASHBOARD, { replace: true });
         return;
      }
      setState(s);
      event('rush_open', { level: s.openLevel, count: Object.keys(s.stars).length });
      if (s.owed > 0 && s.leftToday > 0) {
         const c = await api.collect();
         if (!live.current || !c.ok || !c.paid) return;
         setCollected(c.paid);
         setState((old) => (old ? { ...old, owed: c.owed, leftToday: c.leftToday, toSpend: c.toSpend } : old));
         event('rush_collect', { amount: c.paid });
      }
   }, [api, event, navigate]);
   useEffect(() => void load(), [load]);

   // the street is up: the level's pictures come along while they look at it
   const ready = state !== null;
   useEffect(() => {
      if (!ready) return;
      const id = window.setTimeout(() => openShop(rm), 400);
      return () => window.clearTimeout(id);
   }, [ready, rm]);

   const start = async (which: Which) => {
      if (busy) return;
      setBusy(true);
      setError(null);
      const r = await api.start(which);
      if (!live.current) return;
      setBusy(false);
      setNews(null);
      if (r.ok) {
         event('rush_start', { level: r.level.level, ...(r.daily ? { item: 'daily' } : {}) });
         setCollected(0);
         setCame(null);
         setEnded(null);
         setRun(r);
         return;
      }
      if (r.reason === 'off' || r.reason === 'not_now') {
         navigate(DASHBOARD, { replace: true });
         return;
      }
      setRun(null);
      setEnded(null);
      setError(t('failed'));
      // another phone or another tab may have moved things on
      if (r.reason === 'locked') void load();
   };
   const play = (level: number) => {
      if (!state || busy) return;
      const list = newsSeen(level) ? [] : newsOf(state.levels[level - 1], state.levels[level - 2]);
      if (list.length) {
         setRun(null);
         setEnded(null);
         setNews({ which: level, list });
      } else void start(level);
   };

   const finish = async (o: RushOutcome) => {
      if (!run || !state) return;
      const which: Which = run.daily ? 'daily' : run.level.level;
      const base = { level: which, served: o.served, n: run.level.n, crowd: crowdOf(o.fates) };
      setEnded({ ...base, r: 'saving' });
      const r = await api.finish(run.run, o.served, o.missed, o.trace);
      if (!live.current) return;
      if (!r.ok) {
         setEnded({ ...base, r: r.reason === 'error' ? 'lost' : 'refused' });
         return;
      }
      event('rush_finish', {
         level: run.level.level,
         score: o.served,
         count: run.level.n,
         result: r.stars,
         ...(run.daily ? { item: 'daily' } : {})
      });
      setCame(state.openLevel);
      setState(afterFinish(state, which, r));
      const first = typeof which === 'number' && r.stars > 0 && !state.stars[which];
      const gift = first ? things?.find((x) => x.level === which) : undefined;
      setEnded({ ...base, r, gift: gift ? { name: gift.name, art: gift.art } : null });
      if (gift) void client?.invalidateQueries({ queryKey: PANDESAL_KEYS.wardrobe });
   };
   const toStreet = () => {
      setRun(null);
      setEnded(null);
   };

   return (
      <main className={`tsn rush${rm ? ' still' : ''}`} data-i18n-skip="" data-view={run ? 'level' : state ? 'street' : 'loading'}>
         <div className="topbar">
            <Link className="lnk" to="/play" data-act="play">
               {tt('backFi')}
            </Link>
            <SoundButton t={tt} onToggle={(s) => event('sound', { on: s })} />
         </div>
         <div className="cell">
            {state ? (
               run ? null : (
                  <Street
                     state={state}
                     t={t}
                     lang={pdlLang(lang)}
                     rm={rm}
                     busy={busy}
                     collected={collected}
                     came={came}
                     error={error}
                     today={today && came === null}
                     onHow={() => setHow(true)}
                     onPlay={play}
                     onDaily={() => void start('daily')}
                     onSpend={onSpend}
                  />
               )
            ) : broken ? (
               <div className="ph t-street">
                  <div className="body">
                     <p className="line" role="alert">
                        {t('failed')}
                     </p>
                     <div className="ft">
                        <button type="button" className="go gold" data-act="reload" onClick={() => void load()}>
                           {tt('tryAgain')}
                        </button>
                     </div>
                  </div>
               </div>
            ) : (
               <div className="ph t-street loading" aria-busy="true" />
            )}
         </div>
         {run ? (
            <Level
               key={run.run}
               level={run.level}
               seed={run.seed}
               title={run.daily ? t('daily') : t('level', { n: run.level.level })}
               t={t}
               rm={rm}
               onDone={(o) => void finish(o)}
               onLeave={toStreet}
            />
         ) : null}
         {ended && state ? (
            <ResultCard
               e={ended}
               state={state}
               t={t}
               rm={rm}
               busy={busy}
               onNext={() => typeof ended.level === 'number' && play(ended.level + 1)}
               onAgain={() => void start(ended.level)}
               onAll={toStreet}
               onSpend={onSpend}
            />
         ) : null}
         {how ? (
            <NewsCard
               news={HOW_NEWS}
               title={t('name')}
               t={t}
               rm={rm}
               busy={false}
               onGo={() => setHow(false)}
               onClose={() => setHow(false)}
            />
         ) : null}
         {news ? (
            <NewsCard
               rm={rm}
               news={news.list}
               title={t('level', { n: news.which })}
               t={t}
               busy={busy}
               onGo={() => {
                  newsMark(news.which);
                  void start(news.which);
               }}
               onClose={() => setNews(null)}
            />
         ) : null}
      </main>
   );
}
