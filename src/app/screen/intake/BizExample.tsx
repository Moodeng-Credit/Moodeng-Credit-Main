// EVIDENCE business branch (switch evidence_business): the small drawn "Example" on a business photo card — what a good
// one looks like, the thing fully in frame — and one short tip beside it. Drawn in code (inline SVG, thin dark-plum
// lines on soft paper, the intake cards' colours); there is no real photo. Decoration only: never uploaded, never sent,
// never in an AI prompt. The words are in src/lib/intake/bizExamples.ts.
import type { ReactNode } from 'react';

import { boldText } from '@/app/screen/intake/EvidenceBits';
import { bizExampleFor, type ExampleDrawing, EXAMPLE_TAG } from '@/lib/intake/bizExamples';
import type { BizPhoto } from '@/lib/intake/business';
import type { Lang } from '@/lib/intake/cards';

const INK = '#3b2f4a';
const SOFT = '#e9e3fb';
const ACCENT = '#6b55f7';
const line = { fill: 'none', stroke: INK, strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
const thin = { ...line, strokeWidth: 1.2 };

/** Short text lines (a row of writing) from x1 to x2 at y. */
const rows = (x1: number, x2: number, ys: number[], short?: number[]) =>
   ys.map((y, i) => <path d={`M${x1} ${y}H${short?.includes(i) ? x1 + (x2 - x1) * 0.55 : x2}`} key={y} {...thin} />);

/** One drawing per kind of photo (104 × 78), the whole thing inside the picture. */
const DRAWINGS: Record<ExampleDrawing, ReactNode> = {
   // A menu board on a stand: dishes and prices.
   menu: (
      <>
         <rect height={46} rx={3} width={60} x={22} y={10} {...line} fill={SOFT} />
         <path d="M30 18h22" {...line} />
         {[27, 35, 43].map((y) => (
            <g key={y}>
               <path d={`M30 ${y}h20`} {...thin} />
               <path d={`M62 ${y}h12`} {...line} stroke={ACCENT} />
            </g>
         ))}
         <path d="M34 56l-6 14M70 56l6 14" {...line} />
      </>
   ),
   // A two-burner stove with a pot and a pan.
   stove: (
      <>
         <rect height={14} rx={3} width={70} x={17} y={50} {...line} fill={SOFT} />
         <path d="M28 64v6M76 64v6" {...line} />
         <path d="M30 50v-16h22v16" {...line} />
         <path d="M27 34h28M36 30h10" {...line} />
         <path d="M58 46h22M80 46h8" {...line} />
         <path d="M60 46c0-6 18-6 18 0" {...line} />
         <path d="M38 24c0-4 4-4 4-8M46 24c0-4 4-4 4-8" {...thin} stroke={ACCENT} />
      </>
   ),
   // Store shelves, full of goods.
   shelves: (
      <>
         <rect height={60} rx={2} width={72} x={16} y={9} {...line} />
         {[28, 47].map((y) => (
            <path d={`M16 ${y}h72`} key={y} {...line} />
         ))}
         {[28, 47, 69].flatMap((base, r) =>
            [20, 33, 46, 59, 72].map((x, i) => {
               const h = [12, 15, 9, 13, 11][(i + r * 2) % 5];
               return <rect fill={SOFT} height={h} key={`${base}-${x}`} rx={1.5} stroke={INK} strokeWidth={1.2} width={10} x={x} y={base - h} />;
            })
         )}
      </>
   ),
   // A market stall: an awning, a counter, goods on it.
   stall: (
      <>
         <path d="M12 22l8-12h64l8 12z" {...line} fill={SOFT} />
         <path d="M12 22c4 5 9 5 13 0c4 5 9 5 13 0c4 5 9 5 14 0c4 5 9 5 13 0c4 5 9 5 13 0c4 5 9 5 14 0" {...thin} />
         <path d="M20 26v42M84 26v42" {...line} />
         <rect height={16} rx={2} width={76} x={14} y={50} {...line} fill={SOFT} />
         {[26, 40, 54, 68].map((x) => (
            <circle cx={x + 4} cy={44} key={x} r={5} {...thin} />
         ))}
      </>
   ),
   // Stock: stacked boxes.
   boxes: (
      <>
         <rect height={20} rx={1.5} width={28} x={18} y={48} {...line} fill={SOFT} />
         <rect height={20} rx={1.5} width={28} x={48} y={48} {...line} fill={SOFT} />
         <rect height={20} rx={1.5} width={28} x={33} y={26} {...line} fill={SOFT} />
         <rect height={14} rx={1.5} width={14} x={78} y={54} {...line} />
         {[32, 62, 47].map((x, i) => (
            <path d={`M${x} ${i === 2 ? 26 : 48}v6`} key={x} {...thin} />
         ))}
         <path d="M10 68h86" {...thin} />
      </>
   ),
   // A receipt: lines, then a total.
   receipt: (
      <>
         <path d="M36 8h32v58l-4-3-4 3-4-3-4 3-4-3-4 3-4-3-4 3z" {...line} fill="#ffffff" />
         <path d="M43 15h18" {...line} />
         {rows(41, 63, [24, 30, 36, 42], [1, 3])}
         <path d="M41 50h22" {...thin} strokeDasharray="2 2" />
         <path d="M41 56h8M55 56h8" {...line} stroke={ACCENT} />
      </>
   ),
   // A tricycle (motorbike with a sidecar) and its plate.
   tricycle: (
      <>
         <circle cx={24} cy={58} r={9} {...line} />
         <circle cx={60} cy={58} r={9} {...line} />
         <circle cx={86} cy={60} r={7} {...line} />
         <path d="M24 58l12-18h14l10 18M36 40l-4-8h-6" {...line} />
         <path d="M66 30h24v22H66z" {...line} fill={SOFT} />
         <path d="M66 30c4-10 20-10 24 0" {...line} />
         <rect height={7} rx={1} width={16} x={70} y={42} {...thin} fill="#ffffff" />
         <path d="M73 45.5h10" {...thin} stroke={ACCENT} />
      </>
   ),
   // A toolbox, open, tools showing.
   toolbox: (
      <>
         <rect height={26} rx={3} width={68} x={18} y={40} {...line} fill={SOFT} />
         <path d="M40 40v-6h24v6" {...line} />
         <path d="M18 50h68" {...thin} />
         <path d="M30 40l8-24M34 20l8 2" {...line} />
         <path d="M60 40l10-22" {...line} />
         <circle cx={71} cy={16} r={4} {...line} />
         <path d="M48 40v-14" {...line} stroke={ACCENT} />
      </>
   ),
   // A framed permit on the wall: a title, lines, a seal.
   permit: (
      <>
         <rect height={62} rx={2} width={56} x={24} y={8} {...line} />
         <rect height={52} rx={1} width={46} x={29} y={13} {...thin} fill="#ffffff" />
         <path d="M40 21h24" {...line} />
         {rows(35, 69, [29, 35, 41], [2])}
         <circle cx={62} cy={55} r={6} {...thin} fill={SOFT} stroke={ACCENT} />
         <path d="M35 57h14" {...thin} />
      </>
   ),
   // An open notebook, rows of numbers.
   notebook: (
      <>
         <path d="M52 16c-10-5-24-6-36-3v52c12-3 26-2 36 3c10-5 24-6 36-3V13c-12-3-26-2-36 3z" {...line} fill="#ffffff" />
         <path d="M52 16v52" {...thin} />
         {[26, 33, 40, 47, 54].map((y) => (
            <g key={y}>
               <path d={`M22 ${y}h14`} {...thin} />
               <path d={`M40 ${y}h7`} {...thin} stroke={ACCENT} />
               <path d={`M58 ${y}h14`} {...thin} />
               <path d={`M76 ${y}h7`} {...thin} stroke={ACCENT} />
            </g>
         ))}
      </>
   ),
   // A phone screen: a total on top, a list under it.
   phone: (
      <>
         <rect height={66} rx={6} width={36} x={34} y={6} {...line} fill="#ffffff" />
         <rect height={12} rx={2} width={26} x={39} y={14} {...thin} fill={SOFT} />
         <path d="M43 20h12" {...line} stroke={ACCENT} />
         {rows(40, 64, [34, 41, 48, 55], [1, 3])}
         <path d="M48 66h8" {...thin} />
      </>
   ),
   // The whole thing in the frame: corner marks around one simple thing.
   frame: (
      <>
         <path d="M14 22V12h10M80 12h10v10M90 56v10H80M24 66H14V56" {...line} stroke={ACCENT} />
         <rect height={34} rx={3} width={48} x={28} y={22} {...line} fill={SOFT} />
         <path d="M28 46l14-12 10 9 8-6 16 12" {...thin} />
         <circle cx={64} cy={31} r={3} {...thin} />
      </>
   )
};

/** One example drawing, its "Example" tag in the corner. */
export function ExampleDrawingView({ drawing, lang }: { drawing: ExampleDrawing; lang: Lang }) {
   return (
      <div className="relative shrink-0">
         <svg
            aria-hidden
            className="block rounded-[10px]"
            data-drawing={drawing}
            height={78}
            viewBox="0 0 104 78"
            width={104}
            xmlns="http://www.w3.org/2000/svg"
         >
            <rect fill="#fbf8f2" height={78} rx={10} stroke="#e4dccd" width={104} />
            {DRAWINGS[drawing]}
         </svg>
         <span className="absolute left-1 top-1 rounded-full bg-[#6b55f7] px-1.5 py-px text-[10px] font-bold uppercase tracking-[0.04em] text-white">
            {EXAMPLE_TAG[lang]}
         </span>
      </div>
   );
}

/** The example on a business photo card: the drawing on the left, the tip beside it. */
export default function BizExample({ photo, lang }: { photo: BizPhoto; lang: Lang }) {
   const ex = bizExampleFor(photo);
   return (
      <div
         className="flex items-center gap-3 rounded-[16px] bg-[#f4f1fb] p-2.5 dark:bg-[#221a31]"
         data-testid={`business-example-${photo.id}`}
      >
         <ExampleDrawingView drawing={ex.drawing} lang={lang} />
         <p className="text-[15px] leading-snug text-[#3b2f4a] dark:text-[#f5f0ff]">{boldText(ex.tip[lang])}</p>
      </div>
   );
}
