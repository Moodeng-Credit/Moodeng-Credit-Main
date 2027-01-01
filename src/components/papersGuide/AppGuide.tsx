import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';

import { ChevronLeft, KeyRound, Upload } from 'lucide-react';

import { type GuideAt, trackGuide } from '@/lib/guideEvents';
import { type GuidePicName, phoneKind } from '@/lib/paperGuides';
import { EARNING_WAYS, PAYSLIP_WAYS } from '@/lib/paperGuides';
import {
   APP_GUIDE_COPY,
   type AppGuideSpec,
   appLogo,
   GUIDE_APPS,
   guidePicture,
   type GuideStep,
   type GuideWay,
   type PickGroup,
   type PickId
} from '@/lib/papersHowTo';
import { keepDates, type PapersLanguage, SAW_APPS } from '@/lib/papersStep';
import { PrimaryButton } from '@/views/dashboard/components/connectKit';

// How to get the right paper, in the row, in place of the fix card (no sheet over the page). At most four steps; the one that
// fixes what was wrong is open. A step that asks for a screenshot in an app we do not know shows which two buttons to press. Which guide, which step, which words: @/lib/papersHowTo. Only the open guide loads pictures.

/** It takes the fix card's place: keep it in view, and let a screen reader start at its name. */
function useTakeOver(name: string): [RefObject<HTMLDivElement | null>, RefObject<HTMLHeadingElement | null>] {
   const card = useRef<HTMLDivElement>(null);
   const title = useRef<HTMLHeadingElement>(null);
   useEffect(() => {
      title.current?.focus({ preventScroll: true });
      card.current?.scrollIntoView?.({ block: 'nearest' });
   }, [name]);
   return [card, title];
}

const link = 'min-h-[44px] shrink-0 text-[14px] font-semibold text-[#6b55f7] underline underline-offset-2 dark:text-[#b4a6ff]';

function Head({
   title,
   titleRef,
   mark,
   back,
   onBack,
   children
}: {
   title: string;
   titleRef: RefObject<HTMLHeadingElement | null>;
   mark?: ReactNode;
   back: string;
   onBack: () => void;
   children?: ReactNode;
}) {
   return (
      <div className="-ml-3 -mt-1 flex items-center gap-1">
         <button
            aria-label={back}
            className="grid size-11 shrink-0 place-items-center rounded-full text-[#6b55f7] dark:text-[#b4a6ff]"
            data-testid="app-guide-back"
            onClick={onBack}
            type="button"
         >
            <ChevronLeft aria-hidden="true" size={22} strokeWidth={2.5} />
         </button>
         {mark}
         <h3
            className="ml-1.5 min-w-0 flex-1 text-balance text-[18px] font-bold leading-[22px] tracking-[-0.01em] text-[#3b2f4a] outline-none dark:text-[#f5f0ff]"
            ref={titleRef}
            tabIndex={-1}
         >
            {title}
         </h3>
         {children}
      </div>
   );
}

const Logo = ({ src }: { src: string }) => (
   <img alt="" className="size-8 shrink-0 rounded-[8px] object-contain" height={32} src={src} width={32} />
);
const Pic = ({ name, size }: { name: GuidePicName; size: 40 | 48 | 84 }) => (
   <img
      alt=""
      className={`shrink-0 select-none object-contain ${size === 84 ? 'size-[84px]' : size === 48 ? 'size-12' : 'size-10'}`}
      data-pic={name}
      decoding="async"
      draggable={false}
      height={size}
      src={guidePicture(name)}
      width={size}
   />
);

/** "15 Dec" and "2–3 months" stay on one line. */
const keep = (text: string): string => keepDates(text).replace(/2–3 /g, '2\u2060–\u20603\u00a0');

/** Each picture once in a card, on the open step first: the same hippo twice says nothing new. */
const ownPicture = (steps: readonly GuideStep[], i: number): boolean => {
   const same = steps.map((s, at) => ({ ...s, at })).filter((s) => s.pic === steps[i].pic);
   return (same.find((s) => s.fix) ?? same[0]).at === i;
};

/** Open, and each step once it has been on the screen: every time a guide opens. */
function useGuideEvents(spec: AppGuideSpec, at: GuideAt): RefObject<HTMLOListElement | null> {
   const list = useRef<HTMLOListElement>(null);
   // The page behind draws again every few seconds while papers are read: what they are looking at has not changed.
   const now = useRef({ spec, at });
   now.current = { spec, at };
   useEffect(() => {
      const { spec: guide, at: where } = now.current;
      const steps = guide.steps.length;
      const fix = guide.steps.findIndex((s) => s.fix);
      trackGuide('paper_guide_open', where, {
         guide: guide.id,
         step: fix < 0 ? null : fix + 1,
         steps,
         ...(guide.way ? { way: guide.way } : {})
      });
      if (!list.current || typeof IntersectionObserver === 'undefined') return undefined;
      const rows = [...list.current.children];
      const seen = new IntersectionObserver(
         (entries) => {
            for (const { target, isIntersecting } of entries) {
               if (!isIntersecting) continue;
               seen.unobserve(target);
               trackGuide('paper_guide_step', where, { guide: guide.id, step: rows.indexOf(target) + 1, steps });
            }
         },
         { threshold: 0.9 }
      );
      for (const row of rows) seen.observe(row);
      return () => seen.disconnect();
   }, [spec.id, spec.way]);
   return list;
}

export default function AppGuide({
   spec,
   at,
   language,
   onBack,
   onButton,
   onChange,
   onWay,
   saved = false
}: {
   spec: AppGuideSpec;
   /** For the events: where this is, and what was wrong. */
   at: GuideAt;
   language: PapersLanguage;
   onBack: () => void;
   /** Synchronous: the phone's file picker only opens from the tap itself. */
   onButton: () => void;
   /** They told us which one this is: another one can be picked. */
   onChange?: () => void;
   /** The PDF or the screenshots: they want the other one. */
   onWay?: (way: GuideWay) => void;
   /** The page keeps what they filled in (the loan form): said where the PDF sends them to the app and their email. */
   saved?: boolean;
}) {
   const copy = APP_GUIDE_COPY[language];
   const [card, title] = useTakeOver(`${spec.id}:${spec.way ?? ''}`);
   const toWay = (way: GuideWay) => {
      trackGuide('paper_guide_way', at, { guide: spec.id, way });
      onWay?.(way);
   };
   const list = useGuideEvents(spec, at);
   const phone = phoneKind(typeof navigator === 'undefined' ? undefined : navigator);
   // We can't tell: Android first, the other one is a tap away.
   const [tapped, setTapped] = useState<'android' | 'iphone' | null>(null);
   const shown = tapped ?? (phone === 'iphone' ? 'iphone' : 'android');
   const other = shown === 'iphone' ? 'android' : 'iphone';
   return (
      <div
         className="flex flex-col gap-2.5"
         data-guide={spec.id}
         data-i18n-skip={language === 'fil' ? true : undefined}
         data-testid="app-guide"
         ref={card}
      >
         <Head
            back={copy.back}
            mark={
               spec.logo ? (
                  <Logo src={spec.logo} />
               ) : spec.steps.some((s) => s.pic === spec.kind) ? null : (
                  <Pic name={spec.kind} size={40} />
               )
            }
            onBack={onBack}
            title={spec.name}
            titleRef={title}
         >
            {onChange ? (
               <button className={link} data-testid="app-guide-change" onClick={onChange} type="button">
                  {copy.change}
               </button>
            ) : null}
         </Head>
         {spec.way === 'pdf' ? (
            <p className="-mt-1 text-[15px] font-semibold leading-[19px] text-[#3b2f4a] dark:text-[#f5f0ff]" data-testid="app-guide-best">
               {spec.oneFile ? copy.best.one : copy.best.two}
            </p>
         ) : spec.other === 'pdf' && onWay ? (
            <button className={`${link} -my-2 self-start text-left`} data-testid="app-guide-way" onClick={() => toWay('pdf')} type="button">
               {copy.way.pdf}
            </button>
         ) : null}
         <ol className="flex flex-col gap-1" ref={list}>
            {spec.steps.map((step, i) => (
               <li
                  aria-current={step.fix ? 'step' : undefined}
                  className={`-mx-2 flex items-center gap-2.5 rounded-[12px] px-2 ${
                     step.fix ? 'bg-[#f3e8ff] py-2 dark:bg-[#2a1f45]' : 'min-h-[48px]'
                  }`}
                  data-testid={step.fix ? 'app-guide-fix' : undefined}
                  key={step.text}
               >
                  {spec.loose ? null : (
                     <span
                        className={`grid size-6 shrink-0 place-items-center rounded-full text-[13px] font-bold leading-none ${
                           step.fix
                              ? 'bg-[#6b55f7] text-white'
                              : 'border-2 border-[#d6cfe0] text-[#594d65] dark:border-[#4a3d60] dark:text-[#d9cfe8]'
                        }`}
                     >
                        {i + 1}
                     </span>
                  )}
                  <span className="min-w-0 flex-1">
                     {step.first ? (
                        <span className="block text-[14px] leading-[18px] text-[#594d65] dark:text-[#d9cfe8]">{keep(step.first)}</span>
                     ) : null}
                     <span
                        className={
                           step.fix
                              ? 'block text-pretty text-[17px] font-bold leading-[21px] text-[#3b2f4a] dark:text-[#f5f0ff]'
                              : 'block text-pretty text-[15px] leading-[19px] text-[#594d65] dark:text-[#d9cfe8]'
                        }
                     >
                        {keep(step.text)}
                     </span>
                     {step.press || step.save ? (
                        <span
                           className="mt-0.5 block text-[15px] leading-[19px] text-[#3b2f4a] dark:text-[#f5f0ff]"
                           data-testid="app-guide-press"
                        >
                           {step.save ? copy.save[shown] : copy.press[shown]}{' '}
                           {phone === 'unknown' ? (
                              <button
                                 className="relative font-semibold text-[#6b55f7] underline underline-offset-2 before:absolute before:-inset-x-3 before:-inset-y-3 before:content-[''] dark:text-[#b4a6ff]"
                                 data-testid="app-guide-phone"
                                 onClick={() => setTapped(other)}
                                 type="button"
                              >
                                 {copy.phone[other]}
                              </button>
                           ) : null}
                        </span>
                     ) : null}
                     {step.lines?.map((line) => (
                        <span className="mt-0.5 block text-[14px] leading-[18px] text-[#594d65] dark:text-[#d9cfe8]" key={line}>
                           {keep(line)}
                        </span>
                     ))}
                     {step.note ? (
                        <span className="mt-0.5 block text-[13px] leading-[17px] text-[#70617f] dark:text-[#b9abcc]">{step.note}</span>
                     ) : null}
                  </span>
                  {step.press ? (
                     <Pic name={`press_${shown}`} size={84} />
                  ) : ownPicture(spec.steps, i) ? (
                     <Pic name={step.pic} size={step.fix ? 84 : 48} />
                  ) : null}
               </li>
            ))}
         </ol>
         {spec.plain ? (
            <p className="text-[14px] leading-[19px] text-[#594d65] dark:text-[#d9cfe8]" data-testid="app-guide-stuck">
               {copy.stuck}
            </p>
         ) : null}
         {saved && spec.way === 'pdf' ? (
            <p className="text-pretty text-[14px] leading-[19px] text-[#594d65] dark:text-[#d9cfe8]" data-testid="app-guide-saved">
               {copy.saved}
            </p>
         ) : null}
         <PrimaryButton
            className="mb-1 flex items-center justify-center gap-2"
            data-testid="app-guide-send"
            onClick={() => {
               trackGuide('paper_guide_send', at, { guide: spec.id, button: spec.button });
               onButton();
            }}
         >
            {spec.button === 'password' ? (
               <KeyRound aria-hidden="true" size={18} strokeWidth={2.5} />
            ) : (
               <Upload aria-hidden="true" size={18} strokeWidth={2.5} />
            )}
            {spec.button === 'password' ? copy.type : copy.now}
         </PrimaryButton>
         {spec.other === 'shots' && onWay ? (
            <button className={`${link} -mt-1 self-center`} data-testid="app-guide-way" onClick={() => toWay('shots')} type="button">
               {copy.way.shots}
            </button>
         ) : null}
      </div>
   );
}

/** "Which app does your money come into?": asked only when the paper did not say it, and once. A tap is the answer. */
export function GuidePick({
   group,
   at,
   language,
   onBack,
   onPick
}: {
   group: PickGroup;
   at: GuideAt;
   language: PapersLanguage;
   onBack: () => void;
   onPick: (id: PickId) => void;
}) {
   const copy = APP_GUIDE_COPY[language];
   const [card, title] = useTakeOver(group);
   const now = useRef(at);
   now.current = at;
   useEffect(() => trackGuide('paper_guide_pick', now.current, { group, pick: null }), [group]);
   const ways = group === 'payslip' ? PAYSLIP_WAYS : EARNING_WAYS;
   const options: Array<{ id: PickId; name: string; logo?: string }> =
      group === 'app'
         ? [...GUIDE_APPS.map((id) => ({ id, name: SAW_APPS[id], logo: appLogo(id) })), { id: 'other' as const, name: copy.otherApp }]
         : ways.map((id) => ({ id, name: copy.ways[id] }));
   return (
      <div className="flex flex-col gap-2.5" data-i18n-skip={language === 'fil' ? true : undefined} data-testid="guide-pick" ref={card}>
         <Head
            back={copy.back}
            mark={group === 'app' ? null : <Pic name={group === 'payslip' ? 'payslip' : 'earnings'} size={48} />}
            onBack={onBack}
            title={copy.ask[group]}
            titleRef={title}
         />
         <div
            // As many beside each other as their names have room for: measured in the text's own size, so big text gets one column.
            className={`mb-1 grid gap-2 text-[15px] ${group === 'app' ? 'grid-cols-[repeat(auto-fill,minmax(8.9em,1fr))]' : 'grid-cols-1'}`}
         >
            {options.map(({ id, name, logo }) => (
               <button
                  className="flex min-h-[48px] min-w-0 items-center gap-2 rounded-[12px] border-2 border-[#d9d0fb] px-2.5 text-left text-[15px] font-semibold leading-[18px] text-[#3b2f4a] active:bg-[#f3e8ff] dark:border-[#4a3d80] dark:text-[#f5f0ff] dark:active:bg-[#2a1f45]"
                  data-testid={`guide-pick-${id}`}
                  key={id}
                  onClick={() => {
                     trackGuide('paper_guide_pick', at, { group, pick: id });
                     onPick(id);
                  }}
                  type="button"
               >
                  {logo ? <Logo src={logo} /> : null}
                  <span className="min-w-0">{name}</span>
               </button>
            ))}
         </div>
      </div>
   );
}
