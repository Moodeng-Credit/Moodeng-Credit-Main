// Pre-screening v2 medical question as a little game (George, 2026-11-21): who is sick → tap where on
// the hippo → a few words → "Oh no, we're so sorry to hear that". Friendlier than a blank box, so people
// tell us more honestly. It only builds the same plain-text answer the server already grades
// ("no", or "My mother — chest (heart, lungs) — heart problem since March"), so grading and the
// team card don't change.
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';

import { ArrowUp } from 'lucide-react';

import {
   AREA_PROBLEMS,
   DOCTOR,
   EMPTY_MEDICAL,
   FUTURE,
   FUTURE_AMOUNT,
   MAX_ORGANS,
   type MedicalMissing,
   medicalMissing,
   type MedicalPick,
   medicalReady,
   medicalSummary,
   type MedicalWho,
   MEDICINE,
   ORGAN_SPOTS,
   ORGANS,
   PAYER,
   SINCE
} from '@/lib/medicalPick';

const RELATIONS = ['Mother', 'Father', 'Child', 'Husband / wife', 'Brother / sister', 'Grandparent', 'Other family'];

// Tap spots on /hippos/body/hippo-body.webp, in % of the picture (checked against the image).
const SPOTS: Array<{ id: string; part: string; x: number; y: number }> = [
   { id: 'head', part: 'Head', x: 50, y: 15 },
   { id: 'chest', part: 'Chest (heart, lungs)', x: 50, y: 55 },
   { id: 'tummy', part: 'Tummy', x: 50, y: 77 },
   { id: 'arm_l', part: 'Arms', x: 14, y: 59 },
   { id: 'arm_r', part: 'Arms', x: 86, y: 59 },
   { id: 'leg_l', part: 'Legs', x: 38, y: 91 },
   { id: 'leg_r', part: 'Legs', x: 62, y: 91 }
];
// Things you can't point at on the front of the hippo. "Inside the body" is for sugar, high blood, cancer…
const CHIPS = ['Inside the body', 'Back', 'Skin', 'Feelings / stress'];

const pill = (on: boolean) =>
   `rounded-full border-2 px-3 py-1.5 text-[14px] font-semibold ${
      on
         ? 'border-[#7661f9] bg-[#7661f9] text-white'
         : 'border-[#e2dcee] bg-white text-[#594d65] dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#d9cfe8]'
   }`;

const bigChoice = (on: boolean) =>
   `rounded-[14px] border-2 px-4 py-3 text-left text-[16px] font-semibold ${
      on
         ? 'border-[#7661f9] bg-[#f4f1fb] text-[#3b2f4a] dark:bg-[#2a2140] dark:text-[#f5f0ff]'
         : 'border-[#e2dcee] bg-white text-[#594d65] dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#d9cfe8]'
   }`;

const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';
const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;
const bringUp = (el: HTMLElement | null | undefined) => el?.scrollIntoView?.({ block: 'start', behavior: calm() ? 'auto' : 'smooth' });
/** The tapped spot answers back. `scale` on its own, because the spot is centred with `transform`. */
const pulse = (el: HTMLElement) => {
   if (!calm()) el.animate?.({ scale: ['1', '1.18', '1'] }, { duration: 240, easing: EASE });
};

/** The parts that come up one after the other, from the top down. */
type Block = 'who' | 'where' | 'inside' | 'what' | 'costs' | 'amount' | 'confirm' | 'sorry';

// The words on the page for a body part. "Back" alone reads as the screen's Back button; what we save stays "Back".
const partLabel = (part: string) => (part === 'Back' ? 'The back' : part);

export default function MedicalBodyMap({ value, onChange }: { value: MedicalPick; onChange: (next: MedicalPick) => void }) {
   const did = useRef<'tap' | 'type' | null>(null);
   const answer = (next: MedicalPick, how: 'tap' | 'type' = 'tap') => {
      did.current = how;
      onChange(next);
   };
   // Any change means they have to look at the summary again.
   const set = (patch: Partial<MedicalPick>) => answer({ ...value, confirmed: false, ...patch });
   const organCount = value.parts.filter((p) => ORGANS.includes(p)).length;
   const [inside, setInside] = useState(organCount > 0);
   const [tooMany, setTooMany] = useState(false);
   const togglePart = (part: string, spot?: HTMLElement) => {
      setTooMany(false);
      if (value.parts.includes(part))
         return set({
            parts: value.parts.filter((p) => p !== part),
            conditions: value.conditions.filter((c) => !c.startsWith(`${part}: `))
         });
      if (ORGANS.includes(part) && organCount >= MAX_ORGANS) return setTooMany(true);
      if (spot) pulse(spot);
      set({ parts: [...value.parts, part] });
   };
   const toggleCondition = (c: string) =>
      set({ conditions: value.conditions.includes(c) ? value.conditions.filter((x) => x !== c) : [...value.conditions, c] });
   const whoReady = value.who === 'me' || (value.who === 'family' && !!value.relation);
   const whose = value.who === 'me' ? 'your' : value.relation ? `your ${value.relation.toLowerCase()}'s` : 'their';
   const sorry = medicalReady(value);
   const missing = medicalMissing(value);
   const confirmable = missing === 'confirm';
   const costsComing = value.future === 'once' || value.future === 'monthly';

   const els = useRef<Partial<Record<Block | MedicalMissing, HTMLElement | null>>>({});
   const at = (id: Block | MedicalMissing) => (el: HTMLElement | null) => {
      els.current[id] = el;
   };
   const showing: Block[] = [];
   if (value.who === 'family') showing.push('who');
   if (whoReady) showing.push('where');
   if (whoReady && inside) showing.push('inside');
   if (whoReady && value.parts.length) showing.push('what');
   if (whoReady && value.parts.length && value.since) showing.push('costs');
   if (whoReady && value.parts.length && value.since && costsComing) showing.push('amount');
   if (confirmable) showing.push('confirm');
   if (sorry) showing.push('sorry');

   // An answer brought up a new part, often below the edge of the phone: bring it into view.
   const before = useRef({ showing, confirmed: value.confirmed });
   useLayoutEffect(() => {
      const last = before.current;
      before.current = { showing, confirmed: value.confirmed };
      const how = did.current;
      did.current = null;
      if (!how) return;
      const came = showing.filter((b) => !last.showing.includes(b));
      if (!came.length) return;
      // Not while they type, and not when changing an answer they had already confirmed brings the summary back.
      if (how === 'tap' && !(came[0] === 'confirm' && last.confirmed)) bringUp(els.current[came[0]]);
      if (calm()) return;
      for (const b of came)
         els.current[b]?.animate?.({ opacity: [0, 1], transform: ['translateY(8px)', 'none'] }, { duration: 220, easing: EASE });
   });

   const whatHeading = (part: string) => (
      <>
         <span>{partLabel(part)}</span>: what is it?
      </>
   );
   const amountHeading = value.future === 'monthly' ? 'About how much a month?' : 'About how much?';
   // The same words as the headings on the card, so they are already in every language.
   const headings: Record<MedicalMissing, ReactNode> = {
      who: 'Who is it?',
      where: 'Where is the problem?',
      what: whatHeading(value.parts[0]),
      since: 'Since when?',
      costs: 'Will there be more costs for this?',
      amount: amountHeading,
      payer: 'Who will pay for it?',
      confirm: 'Is that right?'
   };

   return (
      <div className="flex flex-col gap-4">
         <div className="flex flex-col gap-2" role="radiogroup" aria-label="Who is sick?">
            {(
               [
                  ['no', 'No, we’re all okay'],
                  ['me', 'Yes, me'],
                  ['family', 'Yes, someone in my family']
               ] as Array<[MedicalWho, string]>
            ).map(([id, label]) => (
               <button
                  aria-checked={value.who === id}
                  className={bigChoice(value.who === id)}
                  key={id}
                  onClick={() => answer(id === value.who ? value : { ...EMPTY_MEDICAL, who: id })}
                  role="radio"
                  type="button"
               >
                  {label}
               </button>
            ))}
         </div>

         {value.who === 'family' ? (
            <div className="flex scroll-mt-4 flex-col gap-2" ref={at('who')}>
               <p className="text-[15px] font-bold text-[#3b2f4a] dark:text-[#f5f0ff]">Who is it?</p>
               <div className="flex flex-wrap gap-2">
                  {RELATIONS.map((r) => (
                     <button className={pill(value.relation === r)} key={r} onClick={() => set({ relation: r })} type="button">
                        {r}
                     </button>
                  ))}
               </div>
            </div>
         ) : null}

         {whoReady ? (
            <div className="flex scroll-mt-4 flex-col gap-2" ref={at('where')}>
               <p className="text-[15px] font-bold text-[#3b2f4a] dark:text-[#f5f0ff]">
                  Where is the problem? <span className="font-medium text-[#8a7f99]">Tap the hippo</span>
               </p>
               <div className="relative mx-auto w-full max-w-[260px]">
                  <img
                     alt=""
                     className="w-full select-none"
                     draggable={false}
                     height={600}
                     src="/hippos/body/hippo-body.webp"
                     width={450}
                  />
                  {SPOTS.map((s) => {
                     const on = value.parts.includes(s.part);
                     return (
                        <button
                           aria-label={s.part}
                           aria-pressed={on}
                           className={`absolute grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 text-[15px] font-black transition ${
                              on
                                 ? 'border-white bg-[#7661f9] text-white shadow-[0_0_0_6px_rgba(118,97,249,0.25)]'
                                 : 'animate-pulse border-white/90 bg-[#ff8fb1]/55 text-transparent'
                           }`}
                           key={s.id}
                           onClick={(e) => togglePart(s.part, e.currentTarget)}
                           style={{ left: `${s.x}%`, top: `${s.y}%` }}
                           type="button"
                        >
                           ✓
                        </button>
                     );
                  })}
               </div>
               <div className="flex flex-wrap justify-center gap-2">
                  {CHIPS.map((c) =>
                     c === 'Inside the body' ? (
                        <button
                           className={pill(inside)}
                           key={c}
                           onClick={() => {
                              did.current = 'tap';
                              setInside((v) => !v);
                           }}
                           type="button"
                        >
                           Inside the body
                        </button>
                     ) : (
                        <button className={pill(value.parts.includes(c))} key={c} onClick={() => togglePart(c)} type="button">
                           {partLabel(c)}
                        </button>
                     )
                  )}
               </div>
               {inside ? (
                  <div
                     className="flex scroll-mt-1 flex-col gap-2 rounded-[16px] bg-[#f8f5fd] px-2 py-3 dark:bg-[#1f182c]"
                     ref={at('inside')}
                  >
                     <p className="text-center text-[15px] font-bold text-[#3b2f4a] dark:text-[#f5f0ff]">
                        Which part inside? <span className="font-medium text-[#8a7f99]">{`Up to ${MAX_ORGANS}`}</span>
                     </p>
                     <div className="relative mx-auto w-full max-w-[300px]">
                        <img
                           alt=""
                           className="w-full select-none"
                           draggable={false}
                           height={600}
                           src="/hippos/body/hippo-organs.webp"
                           width={450}
                        />
                        {ORGAN_SPOTS.map((s) => {
                           const on = value.parts.includes(s.organ);
                           return (
                              <button
                                 aria-label={s.organ}
                                 aria-pressed={on}
                                 className={`absolute grid size-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 text-[13px] font-black transition ${
                                    on
                                       ? 'border-white bg-[#7661f9] text-white shadow-[0_0_0_5px_rgba(118,97,249,0.3)]'
                                       : 'border-white/90 bg-white/10 text-transparent'
                                 }`}
                                 key={s.id}
                                 onClick={(e) => togglePart(s.organ, e.currentTarget)}
                                 style={{ left: `${s.x}%`, top: `${s.y}%` }}
                                 type="button"
                              >
                                 ✓
                              </button>
                           );
                        })}
                     </div>
                     <div className="flex flex-wrap justify-center gap-2">
                        {ORGANS.map((o) => (
                           <button className={pill(value.parts.includes(o))} key={o} onClick={() => togglePart(o)} type="button">
                              {o}
                           </button>
                        ))}
                     </div>
                     {tooMany ? (
                        <p className="text-center text-[13px] font-semibold text-[#c2410c]">
                           {`Pick up to ${MAX_ORGANS}: the main ones only`}
                        </p>
                     ) : null}
                  </div>
               ) : null}
               {value.parts.length ? (
                  <p className="text-center text-[14px] font-semibold text-[#7661f9] dark:text-[#b3a6ff]">
                     {value.parts.map((part, i) => (
                        <span key={part}>
                           {i ? ' · ' : ''}
                           <span>{partLabel(part)}</span>
                        </span>
                     ))}
                  </p>
               ) : null}
            </div>
         ) : null}

         {whoReady && value.parts.length ? (
            <div className="flex scroll-mt-4 flex-col gap-3" ref={at('what')}>
               {value.parts.map((part) => (
                  <div className="flex flex-col gap-2" key={part}>
                     <p className="text-[15px] font-bold text-[#3b2f4a] dark:text-[#f5f0ff]">
                        {whatHeading(part)} <span className="font-medium text-[#8a7f99]">Tap any</span>
                     </p>
                     <div className="flex flex-wrap gap-2">
                        {(AREA_PROBLEMS[part] ?? []).map((c) => (
                           <button
                              className={pill(value.conditions.includes(`${part}: ${c}`))}
                              key={c}
                              onClick={() => toggleCondition(`${part}: ${c}`)}
                              type="button"
                           >
                              {c}
                           </button>
                        ))}
                     </div>
                  </div>
               ))}
            </div>
         ) : null}

         {whoReady && value.parts.length ? (
            <div className="flex scroll-mt-1 flex-col gap-3 rounded-[16px] bg-[#f8f5fd] px-3 py-3 dark:bg-[#1f182c]" ref={at('since')}>
               {(
                  [
                     ['Since when?', SINCE, value.since, (v: string) => set({ since: v })],
                     [`Seeing a doctor for ${whose === 'your' ? 'it' : 'them'}?`, DOCTOR, value.doctor, (v: string) => set({ doctor: v })],
                     ['Medicine every month?', MEDICINE, value.medicine, (v: string) => set({ medicine: v })]
                  ] as Array<[string, string[], string | null, (v: string) => void]>
               ).map(([label, options, picked, pick]) => (
                  <div className="flex flex-col gap-2" key={label}>
                     <p className="text-[15px] font-bold text-[#3b2f4a] dark:text-[#f5f0ff]">{label}</p>
                     <div className="flex flex-wrap gap-2">
                        {options.map((o) => (
                           <button className={pill(picked === o)} key={o} onClick={() => pick(o)} type="button">
                              {o}
                           </button>
                        ))}
                     </div>
                  </div>
               ))}
            </div>
         ) : null}

         {whoReady && value.parts.length && value.since ? (
            <div
               className="flex scroll-mt-0.5 flex-col gap-3 rounded-[16px] border-2 border-[#7661f9]/40 bg-white px-3 py-3 dark:bg-[#1b1526]"
               ref={at('costs')}
            >
               <div className="flex flex-col gap-2">
                  <p className="text-[16px] font-bold text-[#3b2f4a] dark:text-[#f5f0ff]">Will there be more costs for this?</p>
                  <p className="-mt-1 text-[13px] text-[#8a7f99]">Like hospital, check-ups or medicine still to pay</p>
                  <div className="flex flex-col gap-2">
                     {FUTURE.map(([id, label]) => (
                        <button
                           className={bigChoice(value.future === id)}
                           key={id}
                           onClick={() => set({ future: id, futureAmount: null, payer: null })}
                           type="button"
                        >
                           {label}
                        </button>
                     ))}
                  </div>
               </div>
               {costsComing ? (
                  <>
                     <div className="flex scroll-mt-4 flex-col gap-2" ref={at('amount')}>
                        <p className="text-[15px] font-bold text-[#3b2f4a] dark:text-[#f5f0ff]">{amountHeading}</p>
                        <div className="flex flex-wrap gap-2">
                           {(value.future === 'once' || value.future === 'monthly' ? FUTURE_AMOUNT[value.future] : []).map((a) => (
                              <button
                                 className={pill(value.futureAmount === a)}
                                 key={a}
                                 onClick={() => set({ futureAmount: a })}
                                 type="button"
                              >
                                 {a}
                              </button>
                           ))}
                        </div>
                     </div>
                     <div className="flex scroll-mt-4 flex-col gap-2" ref={at('payer')}>
                        <p className="text-[15px] font-bold text-[#3b2f4a] dark:text-[#f5f0ff]">Who will pay for it?</p>
                        <div className="flex flex-wrap gap-2">
                           {PAYER.map((p) => (
                              <button className={pill(value.payer === p)} key={p} onClick={() => set({ payer: p })} type="button">
                                 {p}
                              </button>
                           ))}
                        </div>
                     </div>
                  </>
               ) : null}
            </div>
         ) : null}

         {whoReady && value.parts.length ? (
            <div className="flex flex-col gap-2">
               <p className="text-[15px] font-bold text-[#3b2f4a] dark:text-[#f5f0ff]">
                  Anything else? <span className="font-medium text-[#8a7f99]">Optional</span>
               </p>
               <textarea
                  aria-label="About the problem"
                  className="min-h-[72px] resize-none rounded-[14px] border-2 border-[#e2dcee] bg-white px-4 py-3 text-[16px] text-[#3b2f4a] outline-none focus:border-[#7661f9] dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#f5f0ff]"
                  maxLength={500}
                  onChange={(e) => answer({ ...value, confirmed: false, detail: e.target.value }, 'type')}
                  placeholder={value.conditions.length ? 'Like what the doctor said' : 'What is it? Like what the doctor said'}
                  value={value.detail}
               />
            </div>
         ) : null}

         {confirmable ? (
            <div
               className="flex scroll-mt-0 flex-col gap-3 rounded-[16px] border-2 border-[#7661f9] bg-[#f4f1fb] px-4 py-4 dark:bg-[#2a2140]"
               ref={at('confirm')}
            >
               <p className="text-[15px] font-bold text-[#3b2f4a] dark:text-[#f5f0ff]">So you’re telling us:</p>
               <p className="text-[16px] leading-[23px] text-[#3b2f4a] dark:text-[#f5f0ff]">
                  {/* Each pick is its own piece of text, so it can be shown in their language. */}
                  {medicalSummary(value)
                     .split(/( · |, (?!lungs\)))/)
                     .map((piece, i) => (
                        // eslint-disable-next-line react/no-array-index-key -- the picks in their fixed order
                        <span key={i}>{partLabel(piece)}</span>
                     ))}
               </p>
               <p className="text-[15px] font-bold text-[#3b2f4a] dark:text-[#f5f0ff]">Is that right?</p>
               <div className="flex gap-2">
                  <button className={pill(false) + ' flex-1'} onClick={() => answer({ ...value, confirmed: true })} type="button">
                     Yes, that’s right
                  </button>
                  <button className={pill(false) + ' flex-1'} onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} type="button">
                     Change it
                  </button>
               </div>
            </div>
         ) : null}

         {sorry ? (
            <div className="flex scroll-mt-1 items-center gap-3 rounded-[14px] bg-[#fdf0f5] px-3 py-3 dark:bg-[#3a1f2c]" ref={at('sorry')}>
               <img alt="" className="size-16 shrink-0 object-contain" src="/hippos/prescreen/medical.webp" />
               <p className="text-[15px] leading-[21px] text-[#5a2a3e] dark:text-[#ffd6e4]">
                  <b>Oh no, we’re so sorry to hear that.</b> Thank you for telling us. Many families go through this. It helps us
                  understand.
               </p>
            </div>
         ) : null}

         {/* Why Next is still grey: the first part without an answer, one tap away. */}
         {(value.who === 'me' || value.who === 'family') && missing ? (
            <button
               className="flex min-h-[44px] items-center justify-center gap-1.5 text-[14px] font-semibold text-[#6b55f7] dark:text-[#b3a6ff]"
               onClick={() => bringUp(els.current[missing])}
               type="button"
            >
               <ArrowUp aria-hidden className="size-4 shrink-0" />
               <span key={missing}>{headings[missing]}</span>
            </button>
         ) : null}
      </div>
   );
}
