// Card 1 "Read this once" + the 3-question check (prototype cards mr / mrp / ck). Starts with "Which app do you use?"
// (GCrypto first, nothing preselected) unless the flow already knows the app. Every wrong answer is explained and can
// be retried. The big button is always the next thing to do (Dec 2026: a borrower with a loan due that day read the
// grey "Continue" as "blocked", three times, and never saw that the jeeps are buttons): Next / Start the check while
// reading, none at all on a question (the answers are the buttons), Continue after the check is passed.
// Each card stays on screen PANEL_HOLD_MS before it counts as read and Next unlocks (owner 2026-12-02: a borrower
// flicked past the cards and repaid on Ethereum), so the cards can't be swiped through unread.
// After they type "Base" (owner 2026-12-03): "How will you send it?" — they tap the app they will pay from and see
// where Base is in that app (the same pictures as the cards). Continue unlocks after PANEL_HOLD_MS on that picture.
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { onPageLeft, readyKeepalive } from '@/lib/keepaliveRpc';
import { cardsFor, clearLessonSpot, readLessonSpot, saveLessonSpot } from '@/views/baseLessons/lessonSpot';
import { ASSET, type BaseApp, type Net, shuffle, typedIsBase } from '@/views/baseLessons/networks';
import type { BaseWhere } from '@/views/baseLessons/placement';
import type { BaseRecorder } from '@/views/baseLessons/recorder';
import { buzz, pop } from '@/views/baseLessons/sound';
import { BaseCard, HoldButton, Jeep, netItems, Picker, type PickItem, useBaseCopy, useReducedMotion } from '@/views/baseLessons/ui';

const COINS: Record<string, string> = {
   USDC: 'plain_USDC',
   USDCSOL: 'Solana',
   USDCBASE: 'Base',
   USDCPOL: 'Polygon',
   USDCAVAX: 'Avalanche'
};

type Panel = 'chooser' | 'jeeps' | 'gc' | 'pdaxMany' | 'pdaxWrong';
type HowApp = 'GCrypto' | 'PDAX' | 'Binance' | 'Other';
const HOW_APPS: HowApp[] = ['GCrypto', 'PDAX', 'Binance', 'Other'];

const PANEL_HOLD_MS = 2500;
/** "Base" typed: long enough to see the green line, then the next card. */
const TYPED_OK_MS = 900;
const TYPE_HELP_MS = 6000;
/** For someone whose keyboard does not come up: they still spell it themselves. */
const LETTER_KEYS = ['S', 'O', 'B', 'L', 'E', 'A', 'Y', 'P'];

export default function BaseLesson({
   app: knownApp,
   where,
   rec,
   onDone
}: {
   app: BaseApp | null;
   /** The flow it stands in front of: a reload there carries on from the same card or question (lessonSpot.ts). */
   where?: BaseWhere;
   rec: BaseRecorder;
   onDone: () => void;
}) {
   const c = useBaseCopy();
   const rm = useReducedMotion();
   const [app, setApp] = useState<BaseApp | null>(knownApp);
   // Only the values at mount matter (useState starting points). Only when the flow knows the app: its cards are then the same every time.
   const spot = useMemo(() => (where ? readLessonSpot(where, knownApp, cardsFor(knownApp)) : null), [where, knownApp]);
   const [question, setQuestion] = useState<number | null>(spot?.question ?? null);
   const [view, setView] = useState<'read' | 'quiz' | 'pass' | 'how'>(spot?.question != null ? 'quiz' : 'read');
   // Last step (owner 2026-12-02): after passing the check they TYPE the network they will use. Nothing moves on until
   // it says Base.
   const [typed, setTyped] = useState('');
   const [typedWrong, setTypedWrong] = useState(false);
   const typedOk = typedIsBase(typed);
   // Which app they pay from: already picked in the guide, so its picture shows straight away (2026-12-23; until then they
   // were asked again, and 38 of 42 answered the same app). "Change app" still opens the question.
   const [how, setHow] = useState<HowApp | null>(knownApp);
   const [howHeld, setHowHeld] = useState(false);
   useEffect(() => {
      if (view !== 'how' || !how) return;
      setHowHeld(false);
      const t = setTimeout(() => setHowHeld(true), PANEL_HOLD_MS);
      return () => clearTimeout(t);
   }, [view, how]);
   const toHow = () => {
      if (knownApp) rec.answer(4, `known_${knownApp}`, true);
      setView('how');
      if (typeof window !== 'undefined') window.scrollTo?.({ top: 0 });
   };
   const toHowRef = useRef(toHow);
   toHowRef.current = toHow;
   // "Base" typed: it moves on by itself. The button to press sat under the phone's keyboard.
   const typeBox = useRef<HTMLInputElement>(null);
   useEffect(() => {
      if (view !== 'pass' || !typedOk) return;
      const t = setTimeout(() => {
         typeBox.current?.blur();
         toHowRef.current();
      }, TYPED_OK_MS);
      return () => clearTimeout(t);
   }, [view, typedOk]);
   // Stuck on the box (6 s, a wrong word, or opened it twice and typed nothing): say exactly what to type.
   const [typeHelp, setTypeHelp] = useState(false);
   const boxOpens = useRef(0);
   useEffect(() => {
      if (view !== 'pass') return;
      const t = setTimeout(() => setTypeHelp(true), TYPE_HELP_MS);
      return () => clearTimeout(t);
   }, [view]);
   const pickHow = (a: HowApp) => {
      setHow(a);
      rec.answer(4, a, true);
      if (typeof window !== 'undefined') window.scrollTo?.({ top: 0 });
   };
   const panels: Panel[] = useMemo(
      () => [
         ...(knownApp ? [] : (['chooser'] as Panel[])),
         'jeeps',
         ...(app === 'PDAX' ? (['pdaxMany', 'pdaxWrong'] as Panel[]) : (['gc'] as Panel[]))
      ],
      [knownApp, app]
   );
   const n = panels.length;
   const [cur, setCur] = useState(() => Math.min(spot?.cards ?? 0, n - 1));
   // A card counts as seen only after it has been on screen PANEL_HOLD_MS (the effect below).
   const [seen, setSeen] = useState<Set<number>>(() => new Set(Array.from({ length: spot?.cards ?? 0 }, (_, i) => i)));
   const [held, setHeld] = useState(false);
   const pan = useRef<HTMLDivElement>(null);
   const panelT = useRef({ i: cur, t: Date.now() });
   // Back on a later card: the row of cards has to stand there too.
   useLayoutEffect(() => {
      const el = pan.current;
      if (el && cur > 0) el.scrollLeft = cur * el.clientWidth;
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);
   useEffect(() => {
      if (where && knownApp) saveLessonSpot(where, { app: knownApp, cards: seen.size, question, attempt: rec.memory() ?? undefined });
   }, [where, knownApp, seen, question, rec]);
   // Gone to another app, or away from this page: the team sees where (the lesson itself changes nothing).
   const leaving = useRef(() => {});
   leaving.current = () => {
      if (!rec.leave({ card: seen.size, question: view === 'read' ? null : question })) return;
      if (where && knownApp) saveLessonSpot(where, { app: knownApp, cards: seen.size, question, attempt: rec.memory() ?? undefined });
   };
   useEffect(() => {
      readyKeepalive();
      const stop = onPageLeft(() => leaving.current());
      return () => stop(true);
   }, []);
   const finish = () => {
      if (where) clearLessonSpot(where);
      onDone();
   };

   const leavePanel = (next: number) => {
      const p = panelT.current;
      if (next !== p.i) {
         rec.panel(p.i, Date.now() - p.t);
         panelT.current = { i: next, t: Date.now() };
      }
   };
   const onScroll = () => {
      const el = pan.current;
      if (!el || !el.clientWidth) return;
      const i = Math.round(el.scrollLeft / el.clientWidth);
      if (i !== cur) {
         leavePanel(i);
         setCur(i);
      }
   };
   const go = (i: number) => {
      const el = pan.current;
      if (el) el.scrollTo({ left: i * el.clientWidth, behavior: rm ? 'auto' : 'smooth' });
      // jsdom / no layout: move without scrolling
      if (!el || !el.clientWidth) {
         leavePanel(i);
         setCur(i);
      }
   };
   useEffect(() => {
      if (view !== 'read') return;
      setHeld(false);
      const t = setTimeout(() => {
         setHeld(true);
         // Only the next card in order counts: swiping ahead past an unread card doesn't mark it read.
         setSeen((s) => (s.has(cur) || cur > Math.max(-1, ...s) + 1 ? s : new Set([...s, cur])));
      }, PANEL_HOLD_MS);
      return () => clearTimeout(t);
   }, [cur, view, app]);
   const allSeen = seen.size >= n;
   const canStart = app !== null && cur === n - 1 && allSeen;

   const forward = () => {
      if (!canStart) return go(Math.min(cur + 1, Math.max(-1, ...seen) + 1, n - 1));
      leavePanel(-1);
      rec.checkTry();
      setQuestion((q) => q ?? 0);
      setView('quiz');
   };

   const choose = (a: BaseApp) => {
      setApp(a);
      rec.setApp(a);
      setSeen(new Set([0]));
      setTimeout(() => go(1), 0);
   };

   return (
      <BaseCard
         kick={c.readOnce}
         copy={c}
         className="bl-lesson"
         footer={
            view === 'read' ? (
               <>
                  {app ? (
                     <HoldButton
                        copy={c}
                        held={held}
                        ms={PANEL_HOLD_MS}
                        fill={`card${cur}`}
                        label={canStart ? c.startCheck : c.next}
                        onClick={forward}
                     />
                  ) : null}
                  <p className="bl-hint">{c.readCardsHint}</p>
               </>
            ) : view === 'how' && how ? (
               <HoldButton copy={c} held={howHeld} ms={PANEL_HOLD_MS} fill={how} label={c.continue} onClick={finish} />
            ) : null
         }
      >
         <div className="bl-bd">
            {view === 'read' ? (
               <div className="bl-rv">
                  <div
                     ref={pan}
                     className="bl-pan"
                     tabIndex={0}
                     aria-label={c.swipeToRead}
                     onScroll={onScroll}
                     style={{ overflowX: app ? undefined : 'hidden' }}
                  >
                     {panels.map((p) => (
                        <div className="bl-pn" key={p}>
                           {p === 'chooser' ? (
                              <>
                                 <div className="bl-pic">
                                    <div className="bl-apps">
                                       {(['GCrypto', 'PDAX'] as BaseApp[]).map((a) => (
                                          <button
                                             key={a}
                                             type="button"
                                             className={`bl-opt app ${app === a ? 'on' : ''}`}
                                             onClick={() => choose(a)}
                                          >
                                             <b>{a}</b>
                                             {a === 'GCrypto' ? <small>{c.inGcash}</small> : null}
                                          </button>
                                       ))}
                                    </div>
                                 </div>
                                 <h1 className="bl-t">{c.whichApp}</h1>
                                 <p className="bl-s">{c.tapOne}</p>
                              </>
                           ) : p === 'jeeps' ? (
                              <>
                                 <div className="bl-pic">
                                    <div style={{ width: '100%' }}>
                                       {(['Base', 'Worldchain', 'Polygon'] as Net[]).map((net) => (
                                          <div key={net} className={`bl-rt ${net === 'Base' ? 'ok' : ''}`}>
                                             <Jeep net={net} />
                                             <div className="bl-rd" />
                                             <div className="bl-end">
                                                {net === 'Base' ? (
                                                   <div className="bl-fone">
                                                      <img src={ASSET('app-hello.webp')} alt="" />
                                                   </div>
                                                ) : (
                                                   <div className="bl-x">✕</div>
                                                )}
                                                <span>{net === 'Base' ? c.yourApp : c.lostShort}</span>
                                             </div>
                                          </div>
                                       ))}
                                    </div>
                                 </div>
                                 <h1 className="bl-t">{c.onlyBaseStops}</h1>
                                 <p className="bl-s">{c.usdcIsMoney}</p>
                                 <div className="bl-lost">{c.lost}</div>
                              </>
                           ) : (
                              <AppPicture p={p} />
                           )}
                        </div>
                     ))}
                  </div>
                  <div className="bl-dots">
                     {panels.map((p, i) => (
                        <i key={p} className={i === cur ? 'on' : seen.has(i) ? 'seen' : ''} />
                     ))}
                  </div>
               </div>
            ) : view === 'quiz' && app ? (
               <Quiz
                  app={app}
                  rec={rec}
                  rm={rm}
                  startAt={question ?? 0}
                  onQuestion={setQuestion}
                  onPass={() => {
                     setView('pass');
                     buzz([18, 40, 18]);
                     pop('win');
                  }}
                  onReadAgain={() => {
                     rec.readAgain();
                     // Their own choice, not a reload: the questions start from the first one again, as always.
                     setQuestion(null);
                     setCur(0);
                     setSeen(new Set(panels.map((_, i) => i)));
                     panelT.current = { i: 0, t: Date.now() };
                     setView('read');
                  }}
               />
            ) : view === 'how' ? (
               <HowSend how={how} onPick={pickHow} onChange={() => setHow(null)} />
            ) : (
               <div className="bl-pv type">
                  <div className="bl-got">
                     <img src={ASSET('app-approved.webp')} alt={c.moodengHappy} />
                     <h1 className="bl-t sm">{c.gotIt}</h1>
                  </div>
                  <div className="bl-lost">{c.lost}</div>
                  <label className="bl-type">
                     <span>{c.whichNetworkSend}</span>
                     <input
                        ref={typeBox}
                        type="text"
                        inputMode="text"
                        value={typed}
                        placeholder={c.typeNetworkHere}
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        enterKeyHint="done"
                        aria-invalid={typedWrong}
                        onChange={(e) => {
                           setTyped(e.target.value);
                           setTypedWrong(false);
                        }}
                        onFocus={() => {
                           if (++boxOpens.current > 1 && !typed) setTypeHelp(true);
                           const el = typeBox.current;
                           // after the keyboard is up
                           setTimeout(() => el?.isConnected && el.scrollIntoView?.({ block: 'center' }), 300);
                        }}
                        onBlur={() => {
                           const wrong = typed.trim().length > 0 && !typedIsBase(typed);
                           setTypedWrong(wrong);
                           if (wrong) setTypeHelp(true);
                        }}
                        onKeyDown={(e) => {
                           if (e.key !== 'Enter') return;
                           if (typedIsBase(typed)) toHow();
                           else {
                              setTypedWrong(true);
                              setTypeHelp(true);
                           }
                        }}
                     />
                  </label>
                  <p className={`bl-type-fb ${typedOk ? 'good' : typedWrong ? 'bad' : ''}`} aria-live="polite">
                     {typedOk ? c.yesBaseOnly : typedWrong ? c.typedNotBase : c.typeToFinish}
                  </p>
                  {typeHelp && !typedOk ? (
                     <>
                        <p className="bl-type-fb help">{c.typeHint}</p>
                        <p className="bl-hint">{c.tapLetters}</p>
                        <div className="bl-keys">
                           {[...LETTER_KEYS, '⌫'].map((k) => (
                              <button
                                 key={k}
                                 type="button"
                                 aria-label={k === '⌫' ? c.deleteLetter : k}
                                 onClick={() => {
                                    setTypedWrong(false);
                                    setTyped((t) => (k === '⌫' ? t.slice(0, -1) : t + (t ? k.toLowerCase() : k)));
                                 }}
                              >
                                 {k}
                              </button>
                           ))}
                        </div>
                     </>
                  ) : null}
               </div>
            )}
         </div>
      </BaseCard>
   );
}

/** The "where is Base in this app" picture for one card (also shown again after "How will you send it?"). */
function AppPicture({ p }: { p: Panel }) {
   const c = useBaseCopy();
   if (p === 'gc')
      return (
         <>
            <div className="bl-pic wh col">
               <img className="ex" src={ASSET('gcrypto-send-top.jpg')} alt={c.altGcryptoUsdcBase} />
               <div className="bl-same">
                  <img src={ASSET('gcrypto-usdcbase-name.jpg')} alt={c.altGcryptoUsdcbase} />
                  <div className="bl-x okb st">✓</div>
               </div>
            </div>
            <h1 className="bl-t">{c.gcryptoPick}</h1>
            <p className="bl-s">{c.gcryptoAlsoShown}</p>
         </>
      );
   if (p === 'pdaxMany')
      return (
         <>
            <div className="bl-pic wh two">
               <img className="ex" src={ASSET('pdax-list.jpg')} alt={c.altPdaxList} />
               <div>
                  <div className="bl-zoom ok">
                     <img src={ASSET('pdax-usdcbase-row.jpg')} alt="" />
                  </div>
                  <div className="bl-x okb st">✓</div>
               </div>
            </div>
            <h1 className="bl-t">{c.pdaxMany}</h1>
            <p className="bl-s">{c.pdaxOnlyBase}</p>
         </>
      );
   return (
      <>
         <div className="bl-pic red two">
            <img className="ex" src={ASSET('pdax-worldchain-wrong.jpg')} alt={c.altPdaxWorldchain} />
            <div>
               <div className="bl-zoom no">
                  <img src={ASSET('pdax-worldchain-label.jpg')} alt="" />
               </div>
               <div className="bl-x st">✕</div>
            </div>
         </div>
         <h1 className="bl-t">{c.thisOneWrong}</h1>
         <p className="bl-s">{c.saysWorldchain}</p>
      </>
   );
}

/** "How will you send it?": the app they will pay from, then where Base is in that app. */
function HowSend({ how, onPick, onChange }: { how: HowApp | null; onPick: (a: HowApp) => void; onChange: () => void }) {
   const c = useBaseCopy();
   if (!how)
      return (
         <div className="bl-pv bl-how">
            <h1 className="bl-t">{c.howSend}</h1>
            <p className="bl-s">{c.tapYourApp}</p>
            <div className="bl-opts c2">
               {HOW_APPS.map((a) => (
                  <button key={a} type="button" className="bl-opt app" onClick={() => onPick(a)}>
                     <b>{a === 'Other' ? c.otherApp : a}</b>
                     {a === 'GCrypto' ? <small>{c.inGcash}</small> : null}
                  </button>
               ))}
            </div>
         </div>
      );
   return (
      <div className="bl-pv bl-how" data-how={how}>
         {how === 'GCrypto' ? (
            <AppPicture p="gc" />
         ) : how === 'PDAX' ? (
            <>
               <AppPicture p="pdaxMany" />
               <div className="bl-how-gap" />
               <AppPicture p="pdaxWrong" />
            </>
         ) : (
            <>
               <div className="bl-pic">
                  <div style={{ width: '100%' }}>
                     <div className="bl-rt ok">
                        <Jeep net="Base" />
                        <div className="bl-rd" />
                        <div className="bl-end">
                           <div className="bl-fone">
                              <img src={ASSET('app-hello.webp')} alt="" />
                           </div>
                           <span>{c.yourApp}</span>
                        </div>
                     </div>
                  </div>
               </div>
               <h1 className="bl-t">{how === 'Binance' ? c.binancePick : c.otherPick}</h1>
               <p className="bl-s">{how === 'Binance' ? c.binancePath : c.noBaseStop}</p>
            </>
         )}
         <div className="bl-lost">{c.lost}</div>
         <button type="button" className="bl-again" onClick={onChange}>
            {c.changeApp}
         </button>
      </div>
   );
}

/** The 3-question check. Also used alone (Play list replay). */
export function Quiz({
   app,
   rec,
   rm,
   startAt = 0,
   onQuestion,
   onPass,
   onReadAgain
}: {
   app: BaseApp;
   rec: BaseRecorder;
   rm: boolean;
   /** The question to open on (0-2). */
   startAt?: number;
   onQuestion?: (i: number) => void;
   onPass: () => void;
   onReadAgain?: () => void;
}) {
   const c = useBaseCopy();
   const [i, setI] = useState(startAt);
   const [fb, setFb] = useState<{ t: string; k: '' | 'good' | 'bad' }>({ t: '', k: '' });
   const [q2Done, setQ2Done] = useState(false);
   const pd = app === 'PDAX';
   const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
   useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
   const q3Coins = useMemo(() => ['USDCBASE', 'USDC', ...shuffle(['USDCSOL', 'USDCPOL', 'USDCAVAX']).slice(0, 2)], []);
   const ok = (t: string, q: number, pick: string) => {
      rec.answer(q, pick, true);
      setFb({ t, k: 'good' });
      buzz(20);
      pop();
      timer.current = setTimeout(
         () => {
            setFb({ t: '', k: '' });
            if (i >= 2) onPass();
            else {
               setI(i + 1);
               onQuestion?.(i + 1);
            }
         },
         rm ? 500 : 900
      );
   };
   const bad = (t: string, q: number, pick: string, net: string) => {
      rec.answer(q, pick, false);
      rec.wrong(net, `q${q}`);
      pop('bad');
      setFb({ t, k: 'bad' });
   };

   let head: string;
   let sub: string;
   let body: ReactNode;
   if (i === 0) {
      head = c.tapJeepThatStops;
      sub = c.whichNetwork;
      body = (
         <Picker
            pickKey={`${app}q1`}
            pointAfterWrong
            items={netItems(['Base', 'Worldchain', 'Polygon'])}
            onRight={(it) => ok(c.yesBase, 1, it.id)}
            onWrong={(it) => bad(c.notNetLost(it.id), 1, it.id, it.id)}
         />
      );
   } else if (i === 1) {
      head = c.isThisBase;
      sub = pd ? c.lookNameNextToCoin : c.lookCoinName;
      const items: PickItem[] = [
         { id: 'wrong', ok: pd, node: c.noWrongNetwork },
         { id: 'okuse', ok: !pd, node: c.yesOkToUse }
      ];
      body = (
         <>
            {pd ? (
               <>
                  <div className="bl-shot">
                     <img
                        className="full"
                        src={ASSET(q2Done ? 'pdax-worldchain-wrong.jpg' : 'pdax-worldchain.jpg')}
                        alt={c.altPdaxWorldchain}
                     />
                     <div>
                        <p className="bl-zl">{c.zoomedIn}</p>
                        <div className="bl-zoom">
                           <img src={ASSET('pdax-worldchain-label.jpg')} alt="" />
                        </div>
                        {/* Before they answer: the word to read. After a wrong tap the arrow is at the right answer instead. */}
                        {fb.k ? null : <img className="bl-read" src={ASSET('arrow-up.webp')} alt="" />}
                     </div>
                  </div>
                  <div className="bl-zoom wide">
                     <img src={ASSET('pdax-worldchain-banner.jpg')} alt="" style={{ display: 'block', width: '100%' }} />
                  </div>
               </>
            ) : (
               <div className="bl-shot one">
                  <img className="full" src={ASSET('gcrypto-usdcbase.jpg')} alt={c.altGcryptoUsdcbase} />
               </div>
            )}
            <Picker
               pickKey={`${app}q2`}
               pointAfterWrong
               cols={2}
               items={items}
               onRight={(it) => {
                  if (pd) setQ2Done(true);
                  ok(pd ? c.yesWorldchainNotBase : c.yesUsdcbaseOk, 2, it.id);
               }}
               onWrong={(it) =>
                  bad(pd ? c.lookAgainWorldchain : c.lookAgainUsdcbase, 2, it.id, pd ? 'Worldchain' : 'called_USDCBASE_wrong')
               }
            />
         </>
      );
   } else {
      head = c.whichOnePick;
      sub = c.networkInName(app);
      body = (
         <Picker
            pickKey={`${app}q3`}
            pointAfterWrong
            cols={2}
            cls="coin"
            items={q3Coins.map((coin) => ({
               id: coin,
               ok: coin === 'USDCBASE',
               node: (
                  <>
                     <i>$</i>
                     {coin}
                  </>
               )
            }))}
            onRight={(it) => ok(c.yesUsdcbaseIsBase, 3, it.id)}
            onWrong={(it) => bad(it.id === 'USDC' ? c.notPlainUsdc : c.notCoinIs(it.id, COINS[it.id]), 3, it.id, COINS[it.id])}
         />
      );
   }
   return (
      <div className="bl-qv" data-q={i + 1} data-picked={fb.k || undefined}>
         <div className="bl-stepn">{c.checkNofThree(i + 1)}</div>
         <h1 className="bl-t">{head}</h1>
         <p className="bl-s">{sub}</p>
         <div className="bl-qarea" key={i}>
            {body}
         </div>
         <p className={`bl-fb ${fb.k || 'ask'}`} aria-live="polite">
            {fb.t || c.tapToAnswer}
            {fb.k === 'bad' ? <span className="bl-next">{c.tapTheArrow}</span> : null}
         </p>
         {onReadAgain ? (
            <button type="button" className="bl-again" onClick={onReadAgain}>
               {c.readAgain}
            </button>
         ) : null}
      </div>
   );
}
