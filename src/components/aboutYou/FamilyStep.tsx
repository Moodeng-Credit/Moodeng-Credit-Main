import { useEffect, useState } from 'react';

import { Loader2 } from 'lucide-react';
import posthog from 'posthog-js';

import { CountChips, FAMILY_COPY } from '@/components/aboutYou/familyParts';
import FamilyStage from '@/components/aboutYou/FamilyStage';

import { useLocalization } from '@/i18n/LocalizationProvider';
import type { LocaleCode } from '@/i18n/translations';
import { familyCardState, saveFamily } from '@/lib/aboutYou';
import { PrimaryButton } from '@/views/dashboard/components/connectKit';

// NEEDS A NATIVE SPEAKER CHECK for fil / id / th / vi.
const COPY = {
   en: { title: 'Your family', subtitle: '2 quick taps, then your request.', next: 'Continue', error: 'Couldn’t save. Try again.' },
   fil: {
      title: 'Ang pamilya mo',
      subtitle: '2 mabilis na tap, tapos ang request mo.',
      next: 'Tuloy',
      error: 'Hindi na-save. Subukan ulit.'
   },
   id: { title: 'Keluarga kamu', subtitle: '2 ketukan cepat, lalu permintaanmu.', next: 'Lanjut', error: 'Gagal menyimpan. Coba lagi.' },
   th: { title: 'ครอบครัวของคุณ', subtitle: 'แตะแค่ 2 ครั้ง แล้วไปต่อที่คำขอของคุณ', next: 'ต่อไป', error: 'บันทึกไม่สำเร็จ ลองอีกครั้ง' },
   vi: {
      title: 'Gia đình của bạn',
      subtitle: '2 lần nhấn nhanh, rồi đến yêu cầu của bạn.',
      next: 'Tiếp tục',
      error: 'Không lưu được. Thử lại.'
   }
} satisfies Record<LocaleCode, Record<string, string>>;

const track = (action: 'shown' | 'answered' | 'save_failed', extra?: Record<string, unknown>) => {
   try {
      posthog.capture('family_step', { action, ...extra });
   } catch {
      // Analytics must never block the step.
   }
};

/**
 * Should the family card show for this signed-in borrower? Asked once when the board loads (switch family_card,
 * default off; and only while they have not said who else lives on their money). null = not known yet.
 */
export function useFamilyCard(enabled: boolean): { show: boolean | null; kids: number | null; done: () => void } {
   const [state, setState] = useState<{ show: boolean | null; kids: number | null }>({ show: null, kids: null });
   useEffect(() => {
      if (!enabled) return;
      let live = true;
      void familyCardState().then((s) => {
         if (live) setState(s);
      });
      return () => {
         live = false;
      };
   }, [enabled]);
   return { ...state, show: enabled ? state.show : false, done: () => setState((s) => ({ ...s, show: false })) };
}

/**
 * "Your family" — one card for a borrower who signed up before "About you" asked family size, shown over the
 * loan request form the first time they open it: kids (their earlier answer is already picked) and the other
 * people who live on their money. A failed save shows one retry, then lets them go on; the card comes back next time.
 */
export default function FamilyStep({ kidsBefore, onDone }: { kidsBefore: number | null; onDone: () => void }) {
   const { locale } = useLocalization();
   const copy = COPY[locale] ?? COPY.en;
   const family = FAMILY_COPY[locale] ?? FAMILY_COPY.en;
   const [kids, setKids] = useState<number | null>(kidsBefore == null ? null : Math.min(kidsBefore, 5));
   const [others, setOthers] = useState<number | null>(null);
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState('');
   const [failedOnce, setFailedOnce] = useState(false);

   useEffect(() => track('shown'), []);

   const ready = kids !== null && others !== null;

   const finish = async () => {
      if (!ready || busy) return;
      setBusy(true);
      const ok = await saveFamily({ kids, others });
      setBusy(false);
      if (!ok && !failedOnce) {
         setFailedOnce(true);
         setError(copy.error);
         track('save_failed');
         return;
      }
      if (ok) track('answered', { kids, others });
      onDone();
   };

   return (
      <div className="fixed inset-0 z-[1000] overflow-y-auto bg-dv2-page" data-testid="family-step">
         <div className="mx-auto flex max-w-[440px] flex-col gap-4 px-4 pb-16 pt-4">
            {/* No overflow-hidden here: the family band must stay in view while the card scrolls. */}
            <div className="flex flex-col gap-5 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card">
               <div>
                  <h3 className="text-[20px] font-extrabold leading-[24px] tracking-[-0.01em] text-[#3b2f4a] dark:text-[#f5f0ff]">
                     {copy.title}
                  </h3>
                  <p className="mt-1 text-[14px] font-normal leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]">{copy.subtitle}</p>
               </div>
               {/* This card does not know Woman or Man, so the soft shape stands in for "you". */}
               <FamilyStage gender={null} kids={kids} others={others} />
               <CountChips label={family.kids} onPick={setKids} testId="family-kids" value={kids} />
               <CountChips hint={family.othersHint} label={family.others} onPick={setOthers} testId="family-others" value={others} />
               {error ? <p className="text-center text-[14px] font-semibold text-[#c2410c]">{error}</p> : null}
               <PrimaryButton busy={busy} disabled={!ready || busy} onClick={() => void finish()}>
                  {busy ? <Loader2 className="mx-auto size-5 animate-spin" /> : copy.next}
               </PrimaryButton>
            </div>
         </div>
      </div>
   );
}
