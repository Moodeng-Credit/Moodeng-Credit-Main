// The cards v2 wheel face (design cards3 B1/B2): one slice per value the screen was given, in order, from the
// top going clockwise; slice i is centred at i × (360 / n) degrees. The values are only ever what the server /
// display helpers provide (tierWheelSlices, or the first spin ladder's own list): nothing is invented here.

export type WheelValue = number | 'again';

const INK = '#3b2a66';
const CREAM = ['#fff7df', '#ffe7a6'];
const MID = ['#d8ccff', '#cfe8ff'];
const AGAIN = '#bfecd3';
const TOP = '#ff7f4c';
/** A winning slice while the amounts are hidden (raise_amount_hidden). Reads the same at any turn of the wheel. */
export const WIN_MARK = '★';

const pol = (r: number, deg: number): [string, string] => {
   const a = ((deg - 90) * Math.PI) / 180;
   return [(r * Math.cos(a)).toFixed(2), (r * Math.sin(a)).toFixed(2)];
};

/** Amounts hidden: every winning slice looks alike (cream, soft, cream…), so no colour says which one is bigger. */
const evenFills = (values: readonly WheelValue[]) => {
   const soft = [...CREAM, ...MID];
   let next = 0;
   return values.map((value) =>
      value === 'again' ? { fill: AGAIN, ink: '#1d6b47', top: false } : { fill: soft[next++ % soft.length], ink: INK, top: false }
   );
};

/** Colour by rank among the numbers on this wheel: the biggest is coral, the smallest cream, the rest soft. */
const fillsFor = (values: readonly WheelValue[]) => {
   const numbers = [...new Set(values.filter((value): value is number => value !== 'again'))].sort((a, b) => a - b);
   const max = numbers[numbers.length - 1];
   const min = numbers[0];
   let cream = 0;
   let mid = 0;
   return values.map((value) => {
      if (value === 'again') return { fill: AGAIN, ink: '#1d6b47', top: false };
      if (numbers.length > 1 && value === max) return { fill: TOP, ink: '#fff', top: true };
      if (value === min) return { fill: CREAM[cream++ % 2], ink: INK, top: false };
      return { fill: MID[mid++ % 2], ink: INK, top: false };
   });
};

export default function SpinWheelSvg({
   values,
   againWord,
   relabel,
   dim = false,
   blank = false,
   hideAmounts = false,
   landed = null
}: {
   values: readonly WheelValue[];
   againWord: string;
   /** A slice that shows another amount (pickLandingSlices relabel: +$1 just under their top). */
   relabel?: { index: number; value: number } | null;
   dim?: boolean;
   /** No words on the slices (the resting wheel: no amounts are promised while it waits). */
   blank?: boolean;
   /** raise_amount_hidden: a star on the winning slices, no dollars, until the wheel has landed. */
   hideAmounts?: boolean;
   /** The slice it stopped on (null = still turning): its amount shows. */
   landed?: number | null;
}) {
   const n = Math.max(values.length, 1);
   const u = 360 / n;
   const fills = hideAmounts ? evenFills(values) : fillsFor(values);
   const narrow = u < 59;
   return (
      <svg
         viewBox="-104 -104 208 208"
         aria-hidden="true"
         data-slices={values.length}
         style={dim ? { filter: 'saturate(.35) brightness(.8)' } : undefined}
      >
         <circle r={102} fill={INK} />
         {values.map((raw, index) => {
            const value = relabel && relabel.index === index ? relabel.value : raw;
            const a0 = index * u - u / 2;
            const a1 = index * u + u / 2;
            const p0 = pol(92, a0);
            const p1 = pol(92, a1);
            const { fill, ink, top } = fills[index];
            const label = value === 'again' ? againWord : hideAmounts && landed !== index ? WIN_MARK : `+$${value}`;
            return (
               <g key={index} data-slice={index} data-value={String(value)}>
                  <path
                     d={`M0 0L${p0[0]} ${p0[1]}A92 92 0 ${u > 180 ? 1 : 0} 1 ${p1[0]} ${p1[1]}Z`}
                     fill={fill}
                     stroke={INK}
                     strokeWidth={2.2}
                     strokeLinejoin="round"
                  />
                  {blank ? null : (
                     <g transform={`rotate(${(index * u).toFixed(2)})`}>
                        {narrow ? (
                           <text
                              transform="translate(0,-56) rotate(-90)"
                              textAnchor="middle"
                              dominantBaseline="central"
                              fontSize={value === 'again' ? 17 : top ? 27 : 25}
                              fill={ink}
                           >
                              {label}
                           </text>
                        ) : (
                           <text y={-52} textAnchor="middle" fontSize={value === 'again' ? 20 : top ? 34 : 31} fill={ink}>
                              {label}
                           </text>
                        )}
                     </g>
                  )}
               </g>
            );
         })}
         {Array.from({ length: n * 2 }, (_, index) => {
            const p = pol(97, (index * u) / 2);
            return <circle key={index} cx={p[0]} cy={p[1]} r={2.6} fill={index % 2 ? '#ffe7a6' : '#fff'} />;
         })}
      </svg>
   );
}
