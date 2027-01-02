import { type CSSProperties, Fragment, useId, useState } from 'react';

import { ChevronDown, TriangleAlert } from 'lucide-react';

import { Peso } from '@/app/admin/bento/Bento';
import type { EvidenceKey } from '@/app/admin/scorecard/evidenceRows';
import { householdMoney as peso } from '@/app/admin/scorecard/householdBudget';
import { type Block, overText, type PayBox, type Person, rangeText, type Slice, slicesOf } from '@/app/admin/scorecard/payBox';
import '@/app/admin/scorecard/payBox.css';
import { LINK_BTN } from '@/app/admin/scorecard/scorecardLook';

// "Where their pay goes": the box itself (payBox.ts works out the blocks and their heights). Every block is a button with its
// name, its amount and one small word for where the number comes from; a tap opens what stands behind it, right under it.

/** Opens the papers of one evidence row, when it has any. */
export type PaperOf = (key: EvidenceKey) => (() => void) | undefined;

const ADULTS = ['ate', 'kuya', 'lola', 'lolo', 'tita'];
/** The same little people as on the borrower's own About you card. */
const pictureOf = (p: Person, i: number, man: boolean) =>
   `/hippos/about-you/people/${p.kind === 'self' ? (man ? 'you-man' : 'you-woman') : p.kind === 'kid' ? `kid${(i % 5) + 1}` : ADULTS[i % 5]}.webp`;

/** Which row's paper a block was read from. */
const paperRow = (b: Block): { row: EvidenceKey; text: string } | null =>
   b.source === 'payslip'
      ? { row: 'payslip', text: 'See the payslip' }
      : b.key === 'bills' || b.key === 'internet'
        ? { row: 'bills', text: 'See the bill' }
        : null;

function People({ people, man }: { people: Person[]; man: boolean }) {
   const nth = { self: 0, adult: 0, kid: 0 };
   return (
      <span className="pb-people">
         {people.map((p) => (
            <span className="pb-person" data-who={p.kind} key={p.key}>
               <img alt="" height={40} loading="lazy" src={pictureOf(p, nth[p.kind]++, man)} />
               <span>
                  {p.who}
                  <b>
                     <Peso>{peso(p.low)}</Peso>
                     <br />
                     <Peso>{`to ${peso(p.high)}`}</Peso>
                  </b>
               </span>
            </span>
         ))}
      </span>
   );
}

function Behind({ b, id, paperOf }: { b: Block; id: string; paperOf?: PaperOf }) {
   const paper = paperRow(b);
   const open = paper ? paperOf?.(paper.row) : undefined;
   return (
      <div className="pb-behind" id={id}>
         {b.lines.length ? (
            <dl>
               {b.lines.map((l, i) => (
                  <div key={`${l.label}-${i}`}>
                     <dt>{l.label}</dt>
                     <dd>
                        <Peso>{l.text}</Peso>
                     </dd>
                  </div>
               ))}
            </dl>
         ) : null}
         {b.notes.map((n) => (
            <p key={n}>
               <Peso>{n}</Peso>
            </p>
         ))}
         {open && paper ? (
            <button className={LINK_BTN} onClick={open} type="button">
               {paper.text}
            </button>
         ) : null}
      </div>
   );
}

const upFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const px = (n: number) => ({ '--h': `${n}px` }) as CSSProperties;

function Left({ box }: { box: PayBox }) {
   const { low, high, before } = box.left;
   return (
      <span className="pb-line" data-testid="pay-box-left">
         <span className="pb-name">{before ? `What is left, before ${before}` : 'What is left'}</span>
         <span className="pb-amount">
            <Peso>{rangeText(low, high)}</Peso>
         </span>
      </span>
   );
}

export function PayBoxView({
   box,
   man = false,
   narrow = false,
   paperOf
}: {
   box: PayBox;
   man?: boolean;
   narrow?: boolean;
   paperOf?: PaperOf;
}) {
   const [open, setOpen] = useState<string | null>(null);
   const id = useId();
   const perRow = narrow ? 3 : 6;
   const { taken, above, below } = slicesOf(box, 40 + Math.ceil(box.people.length / perRow) * 56);
   const over = overText(box.over);
   // Only the high end of a guess runs over: said, and nothing to ask about.
   const maybe = box.over.low === 0;
   const about = box.about ? 'about ' : '';

   const draw = (s: Slice) => {
      const b = s.block;
      if (s.kind === 'left')
         return (
            <div className="pb-slice" data-part="left" key={s.key} style={px(s.px)}>
               <Left box={box} />
            </div>
         );
      if (s.kind === 'band')
         return (
            <div className="pb-band" data-below={s.below || undefined} data-part="range" key={s.key} style={px(s.px)}>
               <span data-half="family">{s.px >= 44 && !s.below ? 'If the family costs more' : null}</span>
               {s.below || box.left.high <= 0 ? null : (
                  <span data-half="left">{s.leftHere ? <Left box={box} /> : s.px >= 44 ? 'Left if it costs less' : null}</span>
               )}
            </div>
         );
      if (!b) return null;
      if (s.kind === 'empty')
         return (
            <div className="pb-slice" data-empty="" data-part={b.key} key={s.key} style={px(s.px)}>
               <span className="pb-line">
                  <span className="pb-name">{b.label}</span>
                  <span className="pb-from">not asked</span>
               </span>
            </div>
         );
      const people = s.people ? <People man={man} people={box.people} /> : null;
      // The rest of a block the edge runs through: its name is above.
      if (!s.first)
         return (
            <div className="pb-slice" data-below={s.below || undefined} data-part={b.key} key={s.key} style={px(s.px)}>
               {people}
            </div>
         );
      const isOpen = open === b.key;
      const panel = `${id}-${b.key}`;
      const said = `${b.key === 'gov' || b.source !== 'payslip' ? '' : about}${rangeText(b.php ?? 0, b.high ?? b.php ?? 0)}`;
      return (
         <Fragment key={s.key}>
            <button
               aria-controls={isOpen ? panel : undefined}
               aria-expanded={isOpen}
               className="pb-slice"
               data-below={s.below || undefined}
               data-part={b.key}
               onClick={() => setOpen(isOpen ? null : b.key)}
               style={px(s.px)}
               type="button"
            >
               <span className="pb-line">
                  <span className="pb-name">
                     {b.label}
                     <ChevronDown aria-hidden="true" data-open={isOpen || undefined} />
                  </span>
                  <span className="pb-from">{b.source}</span>
                  <span className="pb-amount">
                     <Peso>{said}</Peso>
                  </span>
               </span>
               {b.small ? (
                  <span className="pb-small">
                     <Peso>{b.small}</Peso>
                  </span>
               ) : null}
               {b.open?.map((o) => (
                  <span className="pb-open" key={o}>
                     <Peso>{o}</Peso>
                  </span>
               ))}
               {people}
            </button>
            {isOpen ? <Behind b={b} id={panel} paperOf={paperOf} /> : null}
         </Fragment>
      );
   };

   return (
      <section aria-labelledby={`${id}-t`} className="pb" data-narrow={narrow || undefined} data-testid="pay-box">
         <h4 className="ev-title" id={`${id}-t`}>
            Where their pay goes
         </h4>
         {taken.some((s) => s.kind === 'block') ? (
            <p className="pb-line pb-top">
               <span className="pb-name">A month of pay, before anything is taken</span>
               <span className="pb-amount">
                  <Peso>{`${about}${peso(box.topPhp)}`}</Peso>
               </span>
            </p>
         ) : null}
         <div className="pb-box" data-over={over ? '' : undefined}>
            {taken.map(draw)}
            <p className="pb-line pb-lands">
               <span className="pb-name">What lands</span>
               <span className="pb-from">{box.landsSource}</span>
               <span className="pb-amount">
                  <Peso>{`${about}${peso(box.lands)}`}</Peso>
               </span>
               {box.landsFrom ? <span className="pb-small">{upFirst(box.landsFrom)}</span> : null}
               {box.landsSeen ? (
                  <span className="pb-small" data-testid="pay-box-seen">
                     <Peso>{box.landsSeen}</Peso>
                  </span>
               ) : null}
               {box.landsSaid ? (
                  <span className="pb-small pb-stated" data-testid="pay-box-stated">
                     <span>
                        <Peso>{box.landsSaid.text}</Peso>
                     </span>
                     <span className="pb-from">{box.landsSaid.from}</span>
                  </span>
               ) : null}
            </p>
            {above.map(draw)}
         </div>
         {over ? (
            <div className="pb-over" data-maybe={maybe || undefined} data-testid="pay-box-over">
               <p>
                  {maybe ? null : <TriangleAlert aria-hidden="true" strokeWidth={2.6} />}
                  <span>
                     <Peso>{over}</Peso>
                     <small>{maybe ? 'Only if the family costs the most we think it can.' : 'Ask how they cover it.'}</small>
                  </span>
               </p>
               {below.map(draw)}
            </div>
         ) : null}
         {box.nothing.length ? <p className="pb-none">Nothing to pay, they said: {box.nothing.join(', ')}.</p> : null}
      </section>
   );
}
