import { useState } from 'react';

import { CountChips, FAMILY_COPY, FAMILY_TOLD, familyLocale } from '@/components/aboutYou/familyParts';
import type { FamilyAnswers } from '@/lib/aboutYou';
import { changeFamily } from '@/lib/earlierAnswers';
import { GhostButton, PrimaryButton } from '@/views/dashboard/components/connectKit';

import type { FamilySize } from '../../../../supabase/functions/_shared/familyChange';

/**
 * "Who do you support?" in the income questions. Asked once, at sign-up ("About you"): what she said there is on the card, in her own numbers, and one
 * tap says it is still right. "Change it", or never answered: the same two rows as there. The new numbers go to her account first, then the card goes on.
 */
export default function FamilyPick({
   lang,
   before,
   onDone
}: {
   lang: 'en' | 'fil';
   /** undefined = still being looked up. */
   before: FamilySize | null | undefined;
   onDone: (f: FamilyAnswers) => void;
}) {
   const locale = familyLocale(lang);
   const copy = FAMILY_COPY[locale];
   const say = FAMILY_TOLD[locale];
   const known = before?.kids != null && before.others != null ? { kids: before.kids, others: before.others } : null;
   const [changing, setChanging] = useState(false);
   const [picked, setPicked] = useState<Partial<FamilyAnswers>>({});
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const [failed, setFailed] = useState(false);
   const kids = picked.kids ?? (before?.kids == null ? null : before.kids);
   const others = picked.others ?? (before?.others == null ? null : before.others);

   // A moment at most (earlierAnswers.ts): never empty rows that turn into her answer under her finger.
   if (before === undefined) return <div aria-busy="true" className="min-h-[160px]" />;

   const save = async () => {
      if (busy) return;
      if (kids === null || others === null) return setError(say.missing);
      const now = { kids, others };
      if (known && known.kids === kids && known.others === others) return onDone(now);
      setBusy(true);
      setError(null);
      const ok = await changeFamily(now);
      setBusy(false);
      // Said once; the second time she goes on, as on "Your family".
      if (!ok && !failed) {
         setFailed(true);
         return setError(say.error);
      }
      onDone(now);
   };

   if (known && !changing)
      return (
         <div className="flex flex-col gap-5" data-testid="family-told">
            <p className="text-balance text-[20px] font-semibold leading-[26px] tracking-[-0.01em] text-[#3b2f4a] dark:text-[#f5f0ff]">
               {say.told(known.kids, known.others)}
            </p>
            <div className="flex flex-col gap-2">
               <PrimaryButton onClick={() => onDone(known)}>{say.right}</PrimaryButton>
               <GhostButton onClick={() => setChanging(true)}>{say.change}</GhostButton>
            </div>
         </div>
      );
   return (
      <div className="flex flex-col gap-5">
         <CountChips label={copy.kids} onPick={(n) => (setError(null), setPicked((p) => ({ ...p, kids: n })))} testId="family-kids" value={kids === null ? null : Math.min(kids, 5)} />
         <CountChips
            hint={copy.othersHint}
            label={copy.others}
            onPick={(n) => (setError(null), setPicked((p) => ({ ...p, others: n })))}
            testId="family-others"
            value={others === null ? null : Math.min(others, 5)}
         />
         {error ? (
            <p className="text-[14px] font-semibold text-[#594d65] dark:text-[#d9cfe8]" role="alert">
               {error}
            </p>
         ) : null}
         <PrimaryButton busy={busy} disabled={busy} onClick={() => void save()}>
            {say.next}
         </PrimaryButton>
      </div>
   );
}
