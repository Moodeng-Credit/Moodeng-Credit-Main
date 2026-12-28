'use client';

import { MessageCircleQuestion, Paperclip, PenLine } from 'lucide-react';

import { type AdminProofRequest, proofFileUrl } from '@/app/admin/adminSupabase';
import { BentoState } from '@/app/admin/bento/Bento';
import { PaperShots } from '@/app/admin/papers/PaperBits';
import type { PaperState } from '@/app/admin/proof/linkMarks';
import { usePictureLinks } from '@/app/admin/usePictureLinks';

import { listOf, paymentWords, PAYOUTS_ITEM } from '../../../../supabase/functions/_shared/agentProof';

// What we asked for on a proof link, with what came back for each. A paper with something missing, a problem, or files
// nobody read stands in its own box with large pictures; the rest are short rows in one quiet box.

const KIND = { question: MessageCircleQuestion, promise: PenLine, proof: Paperclip } as const;
const BOX = { bad: 'blush', warn: 'butter', plain: 'white', good: 'white' } as const;
type Item = AdminProofRequest['items'][number];

const openFile = async (path: string) => {
   try {
      window.open(await proofFileUrl(path), '_blank', 'noopener');
   } catch {
      // Link failed; nothing to open.
   }
};

function ItemBody({
   item,
   r,
   state,
   urls,
   small,
   inSheet
}: {
   item: Item;
   r: AdminProofRequest;
   state: PaperState | undefined;
   urls: Record<string, string>;
   small: boolean;
   inSheet?: boolean;
}) {
   const a = r.answers?.[item.id] ?? {};
   const files = r.files.filter((f) => f.item === item.id);
   const Icon = KIND[item.kind as keyof typeof KIND] ?? Paperclip;
   const said =
      item.kind === 'promise' ? (
         <p className="papers-item-said">
            {a.text ?? 'Not signed yet. They promise they don’t gamble, and sign with their full name. Only they can do this.'}
         </p>
      ) : item.kind === 'question' ? (
         a.text ? (
            <p className="papers-item-said">“{a.text}”</p>
         ) : (
            <p className="papers-item-none">No answer yet</p>
         )
      ) : a.missing ? (
         <BentoState tone="warn">Can’t send it: “{a.text}”</BentoState>
      ) : files.length ? (
         a.text ? (
            <p className="papers-item-said">“{a.text}”</p>
         ) : null
      ) : (
         <p className="papers-item-none">
            {inSheet ? 'Nothing on the link yet: photos they sent on Messenger show under Proof of income' : 'Nothing yet'}
         </p>
      );
   const shots =
      item.kind === 'proof' && !a.missing && files.length ? (
         <PaperShots files={files} onOpen={(path) => void openFile(path)} small={small} urls={urls} />
      ) : null;
   const words = (
      <div className="grid min-w-0 gap-1.5">
         <p className="papers-item-name">
            <Icon aria-hidden strokeWidth={2.4} />
            <span className="min-w-0">
               {r.items.indexOf(item) + 1}. {item.label}
            </span>
         </p>
         {state ? (
            <div className="papers-item-state" data-testid="paper-state">
               <BentoState pill tone={state.tone}>
                  {state.words}
               </BentoState>
               {state.why ? <span>{state.why}</span> : null}
            </div>
         ) : null}
         {listOf(item).length ? (
            <ul className="text-[15px]">
               {listOf(item).map((p, n) => (
                  <li key={`${n}-${p.day}-${p.at}`}>{paymentWords(p, item.id === PAYOUTS_ITEM ? 'back' : 'paid')}</li>
               ))}
            </ul>
         ) : null}
         {said}
      </div>
   );
   return small ? (
      <li className="papers-item-row">
         {words}
         {shots}
      </li>
   ) : (
      <li className="bento-box papers-item" data-tone={BOX[state?.tone ?? 'plain']}>
         {words}
         {shots}
      </li>
   );
}

export default function ProofItems({
   r,
   states,
   inSheet
}: {
   r: AdminProofRequest;
   /** By item id, from proof/linkMarks.ts. */
   states: ReadonlyMap<string, PaperState>;
   inSheet?: boolean;
}) {
   const urls = usePictureLinks(
      'proof-requests',
      r.files.filter((f) => !/hei[cf]/.test(f.mime ?? '')),
      proofFileUrl
   );
   const hasFiles = (item: Item) => r.files.some((f) => f.item === item.id);
   // Large when a person has to look at it: something missing, a problem, or files with a state that nobody read.
   const large = (item: Item) => {
      const tone = states.get(item.id)?.tone;
      return tone === 'bad' || tone === 'warn' || (tone === 'plain' && hasFiles(item));
   };
   const rank = (item: Item) => ({ bad: 0, warn: 1, plain: 2, good: 3 })[states.get(item.id)?.tone ?? 'plain'];
   const big = r.items.filter(large).sort((x, y) => rank(x) - rank(y));
   const rows = r.items.filter((item) => !large(item));
   return (
      <ol className="papers-items">
         {big.map((item) => (
            <ItemBody inSheet={inSheet} item={item} key={item.id} r={r} small={false} state={states.get(item.id)} urls={urls} />
         ))}
         {rows.length ? (
            <li className="bento-box papers-item-rows" data-tone="white">
               <ol>
                  {rows.map((item) => (
                     <ItemBody inSheet={inSheet} item={item} key={item.id} r={r} small state={states.get(item.id)} urls={urls} />
                  ))}
               </ol>
            </li>
         ) : null}
      </ol>
   );
}
