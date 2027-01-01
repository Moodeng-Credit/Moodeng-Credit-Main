import { useEffect, useRef, useState } from 'react';

import { Loader2 } from 'lucide-react';
import posthog from 'posthog-js';

import { chipClass as chip, CountChips, FAMILY_COPY, labelClass as label } from '@/components/aboutYou/familyParts';
import FamilyStage from '@/components/aboutYou/FamilyStage';
import type { FirstQuestionsPlace } from '@/components/aboutYou/FirstQuestions';

import { useLocalization } from '@/i18n/LocalizationProvider';
import type { LocaleCode } from '@/i18n/translations';
import { type AboutGender, MAX_AGE, MIN_AGE, saveAboutYou } from '@/lib/aboutYou';
import { PrimaryButton } from '@/views/dashboard/components/connectKit';

const ART = {
   female: '/hippos/about-you/people/you-woman-bust.webp',
   male: '/hippos/about-you/people/you-man-bust.webp'
} as const;

const COPY = {
   en: {
      needed: 'Still needed:',
      title: 'About you',
      subtitle: '4 quick taps.',
      female: 'Woman',
      male: 'Man',
      age: 'Your age',
      tooYoung: 'You must be 18 or older.',
      next: 'Continue',
      error: 'Couldn’t save. Try again.'
   },
   fil: {
      needed: 'Kailangan pa:',
      title: 'Tungkol sa’yo',
      subtitle: '4 mabilis na tap.',
      female: 'Babae',
      male: 'Lalaki',
      age: 'Edad mo',
      tooYoung: 'Dapat 18 pataas ka.',
      next: 'Tuloy',
      error: 'Hindi na-save. Subukan ulit.'
   },
   id: {
      needed: 'Masih perlu diisi:',
      title: 'Tentang kamu',
      subtitle: '4 ketukan cepat.',
      female: 'Perempuan',
      male: 'Laki-laki',
      age: 'Umur kamu',
      tooYoung: 'Kamu harus berusia 18 tahun ke atas.',
      next: 'Lanjut',
      error: 'Gagal menyimpan. Coba lagi.'
   },
   th: {
      needed: 'ยังขาด:',
      title: 'เกี่ยวกับคุณ',
      subtitle: 'แตะแค่ 4 ครั้ง',
      female: 'หญิง',
      male: 'ชาย',
      age: 'อายุของคุณ',
      tooYoung: 'ต้องอายุ 18 ปีขึ้นไป',
      next: 'ต่อไป',
      error: 'บันทึกไม่สำเร็จ ลองอีกครั้ง'
   },
   vi: {
      needed: 'Vẫn còn thiếu:',
      title: 'Về bạn',
      subtitle: '4 lần nhấn nhanh.',
      female: 'Nữ',
      male: 'Nam',
      age: 'Tuổi của bạn',
      tooYoung: 'Bạn phải từ 18 tuổi trở lên.',
      next: 'Tiếp tục',
      error: 'Không lưu được. Thử lại.'
   }
} satisfies Record<LocaleCode, Record<string, string>>;

/** Only for someone with kids, in place under that row. NEEDS A NATIVE SPEAKER CHECK for fil / id / th / vi. */
const IN_SCHOOL: Record<LocaleCode, string> = {
   en: 'How many are in school?',
   fil: 'Ilan ang nag-aaral?',
   id: 'Berapa yang masih sekolah?',
   th: 'กำลังเรียนอยู่กี่คน',
   vi: 'Bao nhiêu bé đang đi học?'
};

const track = (action: 'shown' | 'answered' | 'save_failed', where: FirstQuestionsPlace, extra?: Record<string, unknown>) => {
   try {
      // source as it always was. With has_account the counts from before 2027-01-02, when sign-up asked this first, stay apart.
      posthog.capture('about_you_step', { action, source: where === 'screen' ? 'screen' : 'signup', where, has_account: true, ...extra });
   } catch {
      // Analytics must never block the step.
   }
};

/**
 * "About you": Woman / Man (hippo tiles), age (number), kids (0–5+), other people who live on their money (0–5+). Shown once, right after the
 * account (FirstQuestions.tsx). With kids, one more row in place: how many are in school; it may stay empty. A failed save never blocks them (they can go on).
 */
export default function AboutYouStep({ where, onDone }: { where: FirstQuestionsPlace; onDone: () => void }) {
   const { locale } = useLocalization();
   const copy = COPY[locale] ?? COPY.en;
   const family = FAMILY_COPY[locale] ?? FAMILY_COPY.en;
   const [gender, setGender] = useState<AboutGender | null>(null);
   const [ageText, setAgeText] = useState('');
   const [kids, setKids] = useState<number | null>(null);
   const [others, setOthers] = useState<number | null>(null);
   const [inSchool, setInSchool] = useState<number | null>(null);
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState('');
   const [failedOnce, setFailedOnce] = useState(false);

   useEffect(() => track('shown', where), [where]);

   const age = Number(ageText);
   const tooYoung = ageText.length === 2 && age < MIN_AGE;
   const ready = gender !== null && kids !== null && others !== null && age >= MIN_AGE && age <= MAX_AGE;

   const missing =
      gender === null
         ? `${copy.female} / ${copy.male}`
         : !(age >= MIN_AGE && age <= MAX_AGE)
           ? copy.age
           : kids === null
             ? family.kids
             : others === null
               ? family.others
               : null;
   const [asked, setAsked] = useState(false);
   const spots = useRef<Record<string, HTMLElement | null>>({});
   /** The open one gets a line around it, where the tap brought them. */
   const mark = (word: string) => (asked && missing === word ? ' rounded-[16px] outline outline-2 outline-offset-4 outline-[#c2410c]' : '');

   const pickKids = (n: number) => {
      setKids(n);
      // Fewer kids than they said are in school: asked again.
      if (inSchool !== null && inSchool > n) setInSchool(null);
   };

   const finish = async () => {
      if (busy) return;
      if (!ready) {
         // Never a grey button that says nothing: what is missing, and there it is.
         setAsked(true);
         spots.current[gender === null ? 'gender' : missing === copy.age ? 'age' : kids === null ? 'kids' : 'others']?.scrollIntoView?.({
            block: 'center'
         });
         return;
      }
      const answers = { gender, age, kids, others, ...(kids > 0 && inSchool !== null ? { kidsInSchool: inSchool } : {}) };
      setBusy(true);
      const ok = await saveAboutYou(answers);
      setBusy(false);
      // One retry shown; a second failure lets them go on (the card isn't worth losing a borrower).
      if (!ok && !failedOnce) {
         setFailedOnce(true);
         setError(copy.error);
         track('save_failed', where);
         return;
      }
      // That it was answered, never the number.
      track('answered', where, { gender, age, kids, others, ...(kids > 0 ? { school_answered: inSchool !== null } : {}) });
      onDone();
   };

   return (
      <div className="min-h-screen bg-dv2-page">
         <div className="mx-auto flex max-w-[440px] flex-col gap-4 px-4 pb-16 pt-4">
            <div className="flex items-center justify-center gap-2">
               <img alt="" className="size-7 rounded-full object-contain" src="/moodenglogo.webp" />
               <span className="text-[16px] font-extrabold text-[#3b2f4a] dark:text-[#f5f0ff]">Moodeng Credit</span>
            </div>

            <div className="flex flex-col gap-5 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card">
               <div>
                  <h3 className="text-[20px] font-extrabold leading-[24px] tracking-[-0.01em] text-[#3b2f4a] dark:text-[#f5f0ff]">
                     {copy.title}
                  </h3>
                  <p className="mt-1 text-[14px] font-normal leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]">{copy.subtitle}</p>
               </div>
               <FamilyStage gender={gender} kids={kids} others={others} />

               <div
                  className={`grid grid-cols-2 gap-3${mark(`${copy.female} / ${copy.male}`)}`}
                  ref={(el) => {
                     spots.current.gender = el;
                  }}
                  role="radiogroup"
               >
                  {(['female', 'male'] as const).map((g) => (
                     <button
                        aria-checked={gender === g}
                        className={`flex flex-col items-center gap-1 rounded-[18px] border-2 px-2 pb-3 pt-2 ${chip(gender === g)}`}
                        key={g}
                        onClick={() => setGender(g)}
                        role="radio"
                        type="button"
                     >
                        <img alt="" aria-hidden="true" className="size-[84px] object-contain" draggable={false} src={ART[g]} />
                        <span className="text-[17px] font-extrabold text-[#3b2f4a] dark:text-[#f5f0ff]">{copy[g]}</span>
                     </button>
                  ))}
               </div>

               <label
                  className={`flex items-center justify-between gap-3${mark(copy.age)}`}
                  ref={(el) => {
                     spots.current.age = el;
                  }}
               >
                  <span className={label}>{copy.age}</span>
                  <input
                     aria-invalid={tooYoung}
                     className={`w-[96px] rounded-[14px] border-2 bg-white px-3 py-2.5 text-center text-[22px] font-extrabold text-[#3b2f4a] outline-none placeholder:text-[#c9bef9] focus:border-[#7661f9] dark:bg-[#1b1526] dark:text-[#f5f0ff] ${
                        tooYoung ? 'border-[#c2410c]' : 'border-[#e2dcee] dark:border-[#3a2d4f]'
                     }`}
                     enterKeyHint="done"
                     inputMode="numeric"
                     maxLength={2}
                     onChange={(event) => setAgeText(event.target.value.replace(/\D/g, '').slice(0, 2))}
                     pattern="[0-9]*"
                     placeholder="25"
                     value={ageText}
                  />
               </label>
               {tooYoung ? <p className="-mt-3 text-right text-[13px] font-semibold text-[#c2410c]">{copy.tooYoung}</p> : null}

               <div
                  className={mark(family.kids) || undefined}
                  ref={(el) => {
                     spots.current.kids = el;
                  }}
               >
                  <CountChips label={family.kids} onPick={pickKids} testId="about-kids" value={kids} />
               </div>
               {kids ? (
                  <CountChips
                     label={IN_SCHOOL[locale] ?? IN_SCHOOL.en}
                     onPick={setInSchool}
                     testId="about-in-school"
                     upTo={kids}
                     value={inSchool}
                  />
               ) : null}
               <div
                  className={mark(family.others) || undefined}
                  ref={(el) => {
                     spots.current.others = el;
                  }}
               >
                  <CountChips hint={family.othersHint} label={family.others} onPick={setOthers} testId="about-others" value={others} />
               </div>

               {error ? <p className="text-center text-[14px] font-semibold text-[#c2410c]">{error}</p> : null}

               {asked && missing ? (
                  <p
                     className="text-center text-[14px] font-semibold text-[#c2410c] dark:text-[#ffb38a]"
                     data-testid="about-missing"
                     role="alert"
                  >
                     <span>{copy.needed}</span> <span>{missing}</span>
                  </p>
               ) : null}
               <PrimaryButton busy={busy} disabled={busy} onClick={() => void finish()}>
                  {busy ? <Loader2 className="mx-auto size-5 animate-spin" /> : copy.next}
               </PrimaryButton>
            </div>
         </div>
      </div>
   );
}
