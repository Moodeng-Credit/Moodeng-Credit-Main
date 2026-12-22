'use client';

import { type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';

import {
   CircleSlash,
   Eye,
   FileText,
   Hand,
   type LucideIcon,
   MessageCircleQuestion,
   Minus,
   Plus,
   TrendingDown,
   User,
   Waypoints
} from 'lucide-react';

import { errorMessage, FOCUS, LINES, TAP } from '@/app/admin/requestLook';
import { pipelineRow } from '@/app/admin/requestPipeline';
import { loadPapers, loadRules, loadSignup } from '@/app/admin/rulesMap/mapData';
import { type Branch, layoutMap } from '@/app/admin/rulesMap/mapLayout';
import { type Effect, EFFECT, groupsOf, type Rule, ruleOn, rulesOf, say, type Switches } from '@/app/admin/rulesMap/rulesCatalog';
import type { MapPeople } from '@/app/admin/rulesMap/RulesMap';
import { type DeclineRow, type PersonMap, requestMap, signupMap } from '@/app/admin/rulesMap/rulesMatch';
import { BUTTON } from '@/app/admin/user/pageParts';

const LOOK: Record<Effect, { icon: LucideIcon; dot: string; edge: string }> = {
   no: { icon: CircleSlash, dot: 'bg-red-600', edge: 'border-red-800' },
   hold: { icon: Hand, dot: 'bg-amber-700', edge: 'border-amber-800' },
   score: { icon: TrendingDown, dot: 'bg-blue-600', edge: 'border-[#3d1f6e]' },
   ask: { icon: MessageCircleQuestion, dot: 'bg-[#8336f0]', edge: 'border-[#3d1f6e]' },
   note: { icon: Eye, dot: 'bg-[#6f6385]', edge: 'border-[#3d1f6e]' }
};
const EFFECTS = Object.keys(EFFECT) as Effect[];
const TONE = {
   good: { edge: 'border-emerald-700', dot: 'bg-emerald-700' },
   bad: { edge: 'border-red-800', dot: 'bg-red-600' },
   wait: { edge: 'border-amber-800', dot: 'bg-amber-700' }
} as const;

type Box = { id: string; name: string; small?: string; icon: LucideIcon; dot: string; edge: string; faded?: boolean; opens?: boolean };
/** `end`: how it ended, and the boxes that led there. Only for one person. */
type Drawn = { boxes: Map<string, Box>; cards: Map<string, Card>; root: Branch; end?: { id: string; from: string[] } };
type Card = { title: string; tag?: string; rows: Array<{ label?: string; words: string }> };

/** Every rule, by what it is about. */
function allRules(side: 'new' | 'loan', open: ReadonlySet<string>, only: Effect | null, s: Switches | null): Drawn {
   const boxes = new Map<string, Box>();
   const cards = new Map<string, Card>();
   const branches: Branch[] = [];
   let count = 0;
   for (const g of groupsOf(side)) {
      const rules = rulesOf(g.id).filter((r) => !only || r.effect === only);
      if (!rules.length) continue;
      count += rules.length;
      const shown = open.has(g.id) || only !== null;
      boxes.set(g.id, {
         id: g.id,
         name: g.name,
         small: `${rules.length} ${rules.length === 1 ? 'rule' : 'rules'}`,
         icon: Waypoints,
         dot: 'bg-[#8336f0]',
         edge: 'border-[#3d1f6e]',
         opens: !only
      });
      cards.set(g.id, { title: g.name, rows: [{ words: g.about }, { words: rules.map((r) => r.name).join(', ') }] });
      for (const r of shown ? rules : []) {
         boxes.set(r.id, ruleBox(r, r.id, s));
         cards.set(r.id, ruleCard(r, s));
      }
      branches.push({ id: g.id, children: shown ? rules.map((r) => ({ id: r.id })) : [] });
   }
   const name = side === 'new' ? 'New person' : 'Loan request';
   boxes.set('root', {
      id: 'root',
      name,
      small: `${count} rules`,
      icon: side === 'new' ? User : FileText,
      dot: 'bg-[#8336f0]',
      edge: 'border-[#8336f0]'
   });
   cards.set('root', {
      title: name,
      rows: [{ words: 'Tap a group to see its rules, then a rule to see when it goes off and what happens.' }]
   });
   return { boxes, cards, root: { id: 'root', children: branches } };
}
const ruleBox = (r: Rule, id: string, s: Switches | null): Box => {
   const off = ruleOn(r, s) === false;
   return {
      id,
      name: r.name,
      small: off ? 'Off now' : EFFECT[r.effect].name,
      icon: LOOK[r.effect].icon,
      dot: LOOK[r.effect].dot,
      edge: LOOK[r.effect].edge,
      faded: off
   };
};
const ruleCard = (r: Rule, s: Switches | null): Card => ({
   title: r.name,
   tag: ruleOn(r, s) === false ? 'Off now' : EFFECT[r.effect].name,
   rows: [
      { label: 'Goes off when', words: say(r.when, s) },
      { label: 'Then', words: say(r.then, s) }
   ]
});

/** One person: what they sent, the rules it set off, how it ended. */
function onePerson(p: PersonMap, s: Switches | null): Drawn {
   const boxes = new Map<string, Box>();
   const cards = new Map<string, Card>();
   const branches: Branch[] = [];
   const toEnd: string[] = [];
   for (const item of p.sent) {
      const hits = p.hits.filter((h) => h.from === item.id);
      const id = `sent:${item.id}`;
      boxes.set(id, {
         id,
         name: item.name,
         small: hits.length ? `Set off ${hits.length} ${hits.length === 1 ? 'rule' : 'rules'}` : 'No rule went off',
         icon: item.id === 'account' ? User : FileText,
         dot: 'bg-[#8336f0]',
         edge: 'border-[#3d1f6e]'
      });
      cards.set(id, {
         title: item.name,
         rows: item.lines.length
            ? item.lines.map((words) => ({ words }))
            : hits.map((h) => ({ label: h.rule.name, words: h.lines.join('. ') }))
      });
      branches.push({
         id,
         children: hits.map((h) => {
            const hitId = `${id}>${h.rule.id}`;
            const ended = p.outcome.ruleIds.includes(h.rule.id);
            boxes.set(hitId, { ...ruleBox(h.rule, hitId, null), small: ended ? 'This one decided' : EFFECT[h.rule.effect].name });
            const card = ruleCard(h.rule, s);
            cards.set(hitId, {
               ...card,
               tag: EFFECT[h.rule.effect].name,
               rows: [...h.lines.map((words, i) => ({ label: i ? undefined : 'What it found', words })), ...card.rows]
            });
            // With a deciding rule only that one leads to the end; without one every rule that stops something does.
            if (ended || (!p.outcome.ruleIds.length && h.rule.effect !== 'note')) toEnd.push(hitId);
            return { id: hitId };
         })
      });
   }
   boxes.set('root', {
      id: 'root',
      name: p.name,
      small: `Sent ${p.sent.filter((i) => i.id !== 'account').length} things`,
      icon: User,
      dot: 'bg-[#8336f0]',
      edge: 'border-[#8336f0]'
   });
   cards.set('root', {
      title: p.name,
      rows: [{ words: 'What they sent is next to the name, then the rules it set off, then how it ended.' }]
   });
   boxes.set('end', { id: 'end', name: p.outcome.words, small: 'How it ended', icon: Waypoints, ...TONE[p.outcome.tone] });
   cards.set('end', {
      title: p.outcome.words,
      rows: [
         { words: p.outcome.detail },
         ...(p.outcome.by === 'person' && p.hits.length ? [{ words: 'A person had the last word. The rules were what they saw.' }] : []),
         ...(p.outcome.ruleIds.length
            ? [
                 {
                    label: p.outcome.tone === 'wait' ? 'Waits for' : 'Because of',
                    words: [...new Set(p.hits.filter((h) => p.outcome.ruleIds.includes(h.rule.id)).map((h) => h.rule.name))].join(', ')
                 }
              ]
            : [])
      ]
   });
   return { boxes, cards, root: { id: 'root', children: branches }, end: { id: 'end', from: toEnd.length ? toEnd : ['root'] } };
}

export default function RulesMapView(props: MapPeople) {
   const { side, people } = props;
   const [who, setWho] = useState('');
   const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
   const [only, setOnly] = useState<Effect | null>(null);
   const [picked, setPicked] = useState('root');
   const [zoom, setZoom] = useState(1);
   const [live, setLive] = useState<{ switches: Switches; declines: DeclineRow[] } | null>(null);
   const [person, setPerson] = useState<{ id: string; map: PersonMap } | null>(null);
   const [error, setError] = useState<string | null>(null);
   const stage = useRef<HTMLDivElement>(null);
   const [wide, setWide] = useState(0);

   const ids = side === 'loan' ? people.map((p) => p.id).join(',') : '';
   useEffect(() => {
      let gone = false;
      loadRules(ids ? ids.split(',') : [])
         .then((got) => !gone && setLive(got))
         .catch((err) => !gone && setError(`Could not read which rules are on: ${errorMessage(err)}`));
      return () => {
         gone = true;
      };
   }, [ids]);

   useEffect(() => {
      const el = stage.current;
      if (!el || typeof ResizeObserver === 'undefined') return;
      const watch = new ResizeObserver(([entry]) => setWide(entry.contentRect.width));
      watch.observe(el);
      return () => watch.disconnect();
   }, []);

   // One person's marks. `live` first for a request: a request turned down by a rule must not read as "waiting".
   useEffect(() => {
      if (!who || (side === 'loan' && !live && !error)) return;
      let gone = false;
      const read = async (): Promise<PersonMap> => {
         if (props.side === 'new') return signupMap(await loadSignup(who));
         const facts = props.people.find((p) => p.id === who)?.facts;
         if (!facts) throw new Error('They are not in the list any more');
         return requestMap(facts, await loadPapers(who), live?.declines ?? [], pipelineRow(facts, Date.now()).headline);
      };
      read()
         .then((map) => !gone && setPerson({ id: who, map }))
         .catch((err) => !gone && setError(`Could not open this person: ${errorMessage(err)}`));
      return () => {
         gone = true;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- props.people is a new array on every render of the page
   }, [who, side, live]);

   const shown = who && person?.id === who ? person.map : null;
   const switches = live?.switches ?? null;
   const small = wide > 0 && wide < 640;
   const size = small ? { w: 148, h: 56, gapX: 28, gapY: 10 } : { w: 196, h: 52, gapX: 56, gapY: 12 };
   const { boxes, cards, layout } = useMemo(() => {
      const drawn = shown ? onePerson(shown, switches) : allRules(side, open, only, switches);
      const dims = small ? { w: 148, h: 56, gapX: 28, gapY: 10 } : { w: 196, h: 52, gapX: 56, gapY: 12 };
      return {
         ...drawn,
         layout: layoutMap(drawn.root, dims, { bothSides: !shown && wide >= 960, end: drawn.end })
      };
   }, [shown, side, open, only, switches, small, wide]);
   const at = cards.has(picked) ? picked : 'root';
   const card = cards.get(at);
   // The tapped box and everything it comes from and leads to.
   const lit = useMemo(() => {
      if (at === 'root') return null;
      const on = new Set([at]);
      const walk = (id: string, up: boolean) => {
         for (const l of layout.links) {
            const next = up ? (l.to === id ? l.from : null) : l.from === id ? l.to : null;
            if (next && !on.has(next)) {
               on.add(next);
               walk(next, up);
            }
         }
      };
      walk(at, true);
      const before = [...on];
      walk(at, false);
      return new Set([...before, ...on]);
   }, [at, layout]);

   const choose = (id: string) => {
      setWho(id);
      setPicked(id ? 'end' : 'root');
      setError(null);
      stage.current?.scrollTo?.({ left: 0, top: 0 });
   };
   const tap = (box: Box) => {
      setPicked(box.id);
      if (!box.opens) return;
      setOpen((was) => {
         const next = new Set(was);
         if (next.has(box.id)) next.delete(box.id);
         else next.add(box.id);
         return next;
      });
   };

   // Drag the empty ground with a mouse; a finger scrolls by itself.
   const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
   const down = (e: PointerEvent<HTMLDivElement>) => {
      const el = stage.current;
      if (!el || e.pointerType !== 'mouse' || (e.target as HTMLElement).closest('button')) return;
      drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
      el.setPointerCapture(e.pointerId);
   };
   const move = (e: PointerEvent<HTMLDivElement>) => {
      const from = drag.current;
      if (!from || !stage.current) return;
      stage.current.scrollLeft = from.left - (e.clientX - from.x);
      stage.current.scrollTop = from.top - (e.clientY - from.y);
   };
   const PAD = 16;

   return (
      <div className={`border-t ${LINES} p-4`}>
         <div className="flex flex-wrap items-end justify-between gap-3">
            <label className="min-w-0 flex-1 basis-64 text-[13px] text-[#a89bb8]">
               Show
               <select
                  className={`mt-1 block w-full max-w-md rounded-lg border border-[#3d1f6e] bg-[#150c26] px-3 text-[15px] text-white ${TAP} ${FOCUS}`}
                  value={who}
                  onChange={(e) => choose(e.target.value)}
               >
                  <option value="">Every rule</option>
                  {people.map((p) => (
                     <option key={p.id} value={p.id}>
                        {p.name}, {p.note}
                     </option>
                  ))}
               </select>
            </label>
            <div className="flex gap-2">
               <button
                  type="button"
                  aria-label="Smaller"
                  disabled={zoom <= 0.55}
                  onClick={() => setZoom((z) => z - 0.15)}
                  className={`${BUTTON} ${TAP}`}
               >
                  <Minus aria-hidden className="size-4" />
               </button>
               <button
                  type="button"
                  aria-label="Bigger"
                  disabled={zoom >= 1.3}
                  onClick={() => setZoom((z) => z + 0.15)}
                  className={`${BUTTON} ${TAP}`}
               >
                  <Plus aria-hidden className="size-4" />
               </button>
            </div>
         </div>

         {who ? null : (
            <div role="group" aria-label="Only rules that end in" className="mt-3 flex flex-wrap gap-2">
               {EFFECTS.map((e) => {
                  const Icon = LOOK[e].icon;
                  const on = only === e;
                  return (
                     <button
                        key={e}
                        type="button"
                        aria-pressed={on}
                        onClick={() => {
                           setOnly(on ? null : e);
                           setPicked('root');
                        }}
                        className={`inline-flex items-center gap-2 rounded-full border px-3 text-[13px] text-white ${on ? 'border-[#8336f0] bg-[#241044]' : 'border-[#3d1f6e]'} ${TAP} ${FOCUS}`}
                     >
                        <span className={`grid size-5 place-items-center rounded-full text-white ${LOOK[e].dot}`}>
                           <Icon aria-hidden className="size-3" color="#fff" />
                        </span>
                        {EFFECT[e].name}
                     </button>
                  );
               })}
            </div>
         )}
         {error ? (
            <p role="alert" className="mt-3 text-[13px] text-red-300">
               {error}
            </p>
         ) : null}

         <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div
               ref={stage}
               onPointerDown={down}
               onPointerMove={move}
               onPointerUp={() => (drag.current = null)}
               onPointerCancel={() => (drag.current = null)}
               className={`max-h-[70vh] min-h-[320px] cursor-grab overflow-auto rounded-xl border bg-[#150c26] active:cursor-grabbing ${LINES}`}
            >
               {who && !shown ? (
                  <p className="p-4 text-[13px] text-[#a89bb8]">{error ? 'Nothing to draw.' : 'Reading what they sent'}</p>
               ) : (
                  <div style={{ width: (layout.width + PAD * 2) * zoom, height: (layout.height + PAD * 2) * zoom, margin: 'auto' }}>
                     <div
                        className="relative"
                        style={{
                           width: layout.width + PAD * 2,
                           height: layout.height + PAD * 2,
                           transform: `scale(${zoom})`,
                           transformOrigin: '0 0'
                        }}
                     >
                        <svg
                           aria-hidden
                           className="absolute inset-0 text-[#a89bb8]"
                           width={layout.width + PAD * 2}
                           height={layout.height + PAD * 2}
                           fill="none"
                        >
                           {layout.links.map((l) => {
                              const a = layout.spots.get(l.from);
                              const b = layout.spots.get(l.to);
                              if (!a || !b) return null;
                              const x1 = PAD + a.x + (b.side === 1 ? size.w : 0);
                              const x2 = PAD + b.x + (b.side === 1 ? 0 : size.w);
                              const [y1, y2] = [PAD + a.y + size.h / 2, PAD + b.y + size.h / 2];
                              const mid = (x1 + x2) / 2;
                              const on = lit ? lit.has(l.from) && lit.has(l.to) : false;
                              return (
                                 <path
                                    key={`${l.from}|${l.to}`}
                                    d={`M${x1} ${y1}C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`}
                                    stroke={on ? '#8336f0' : 'currentColor'}
                                    strokeOpacity={on ? 1 : lit ? 0.25 : 0.5}
                                    strokeWidth={on ? 2.5 : 1.25}
                                 />
                              );
                           })}
                        </svg>
                        {[...layout.spots].map(([id, spot]) => {
                           const box = boxes.get(id);
                           if (!box) return null;
                           const Icon = box.icon;
                           const dim = (lit && !lit.has(id)) || box.faded;
                           return (
                              <button
                                 key={id}
                                 type="button"
                                 aria-pressed={at === id}
                                 aria-expanded={box.opens ? open.has(id) : undefined}
                                 onClick={() => tap(box)}
                                 style={{ left: PAD + spot.x, top: PAD + spot.y, width: size.w, height: size.h }}
                                 className={`absolute flex items-center gap-2 rounded-xl border px-2 text-left transition-[opacity,left,top] duration-200 motion-reduce:transition-none ${at === id ? 'border-[#8336f0] bg-[#241044]' : `${box.edge} bg-[#1c0a3a] hover:bg-[#241044]`} ${dim ? 'opacity-60' : ''} ${FOCUS}`}
                              >
                                 <span className={`grid size-6 shrink-0 place-items-center rounded-full ${box.dot}`}>
                                    <Icon aria-hidden className="size-3.5" color="#fff" />
                                 </span>
                                 <span className="min-w-0">
                                    <span className="line-clamp-2 text-[12.5px] font-semibold leading-[15px] text-white">{box.name}</span>
                                    {box.small ? (
                                       <span className="block truncate text-[11px] leading-[14px] text-[#a89bb8]">{box.small}</span>
                                    ) : null}
                                 </span>
                              </button>
                           );
                        })}
                     </div>
                  </div>
               )}
            </div>

            {card && !(who && !shown) ? (
               <div aria-live="polite" className={`order-first self-start rounded-xl border bg-[#150c26] p-4 lg:order-none ${LINES}`}>
                  <h3 className="text-[15px] font-semibold text-white">{card.title}</h3>
                  {card.tag ? <p className="mt-0.5 text-[13px] text-[#a89bb8]">{card.tag}</p> : null}
                  <dl className="mt-3 space-y-3 text-[13px]">
                     {card.rows.map((r, i) => (
                        <div key={i}>
                           {r.label ? <dt className="font-semibold text-[#cfc6dd]">{r.label}</dt> : null}
                           <dd className="break-words text-[#cfc6dd]">{r.words}</dd>
                        </div>
                     ))}
                  </dl>
               </div>
            ) : null}
         </div>
         {shown ? (
            <p className="mt-3 text-[13px] text-[#a89bb8]">
               Only rules that left a mark are drawn. A rule that is not here either did not go off or was added after they applied.
            </p>
         ) : null}
      </div>
   );
}
