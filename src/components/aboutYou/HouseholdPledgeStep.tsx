import { useEffect, useRef, useState } from 'react';

import { Check, Loader2 } from 'lucide-react';
import posthog from 'posthog-js';

import type { FirstQuestionsPlace } from '@/components/aboutYou/FirstQuestions';
import PayOnlyInApp from '@/components/PayOnlyInApp';

import { useLocalization } from '@/i18n/LocalizationProvider';
import type { LocaleCode } from '@/i18n/translations';
import { cleanWho, MAX_WHO, saveHouseholdPledge } from '@/lib/householdPledge';
import { GhostButton, PrimaryButton } from '@/views/dashboard/components/connectKit';

const ART = '/hippos/about-you/own-door.webp';

const COPY = {
   en: {
      needed: 'Still needed:',
      title: 'Just you',
      subtitle: 'Two promises.',
      onlyMe: 'This account is only for me. I won’t borrow for someone else (no mule accounts).',
      household: 'If someone I live with — partner, kids, family, friends — wants to apply, they tell Moodeng first.',
      question: 'Anyone you live with already on Moodeng?',
      no: 'No, only me. I agree',
      yes: 'Yes, someone is',
      who: 'Their name or Facebook',
      agree: 'I agree',
      error: 'Couldn’t save. Try again.'
   },
   fil: {
      needed: 'Kailangan pa:',
      title: 'Ikaw lang',
      subtitle: 'Dalawang pangako.',
      onlyMe: 'Akin lang ang account na ito. Hindi ako uutang para sa iba (bawal ang mule account).',
      household: 'Kung may kasama ako sa bahay — asawa, anak, pamilya, kaibigan — na gustong mag-apply, sasabihan muna nila ang Moodeng.',
      question: 'May kasama ka sa bahay na nasa Moodeng na?',
      no: 'Wala, ako lang. Sang-ayon ako', // FIL: native check
      yes: 'Meron, may kasama ako', // FIL: native check
      who: 'Pangalan o Facebook nila',
      agree: 'Sang-ayon ako',
      error: 'Hindi na-save. Subukan ulit.'
   },
   id: {
      needed: 'Masih perlu diisi:',
      title: 'Hanya kamu',
      subtitle: 'Dua janji.',
      onlyMe: 'Akun ini hanya untukku. Aku tidak akan meminjam untuk orang lain (bukan akun joki).',
      household: 'Jika orang serumah — pasangan, anak, keluarga, teman — mau daftar, mereka bilang ke Moodeng dulu.',
      question: 'Ada orang serumah yang sudah di Moodeng?',
      no: 'Tidak, hanya aku. Aku setuju',
      yes: 'Ya, ada',
      who: 'Nama atau Facebook mereka',
      agree: 'Aku setuju',
      error: 'Gagal menyimpan. Coba lagi.'
   },
   th: {
      needed: 'ยังขาด:',
      title: 'คุณคนเดียว',
      subtitle: 'สัญญาสองข้อ',
      onlyMe: 'บัญชีนี้เป็นของฉันคนเดียว ฉันจะไม่กู้แทนคนอื่น (ไม่ใช่บัญชีม้า)',
      household: 'ถ้าคนที่อยู่บ้านเดียวกัน — แฟน ลูก ครอบครัว เพื่อน — อยากสมัคร เขาจะบอก Moodeng ก่อน',
      question: 'มีคนที่อยู่บ้านเดียวกันใช้ Moodeng อยู่แล้วไหม?',
      no: 'ไม่มี มีแค่ฉัน ฉันยอมรับ',
      yes: 'มี มีคนใช้อยู่',
      who: 'ชื่อหรือ Facebook ของเขา',
      agree: 'ฉันยอมรับ',
      error: 'บันทึกไม่สำเร็จ ลองอีกครั้ง'
   },
   vi: {
      needed: 'Vẫn còn thiếu:',
      title: 'Chỉ mình bạn',
      subtitle: 'Hai lời hứa.',
      onlyMe: 'Tài khoản này chỉ của tôi. Tôi sẽ không vay hộ người khác (không tài khoản mượn danh).',
      household: 'Nếu người sống cùng tôi — vợ/chồng, con, gia đình, bạn bè — muốn đăng ký, họ báo Moodeng trước.',
      question: 'Có ai sống cùng bạn đang dùng Moodeng không?',
      no: 'Không, chỉ mình tôi. Tôi đồng ý',
      yes: 'Có, có người dùng',
      who: 'Tên hoặc Facebook của họ',
      agree: 'Tôi đồng ý',
      error: 'Không lưu được. Thử lại.'
   }
} satisfies Record<LocaleCode, Record<string, string>>;

const track = (action: 'shown' | 'answered' | 'save_failed', where: FirstQuestionsPlace, extra?: Record<string, unknown>) => {
   try {
      // source as it always was. With has_account the counts from before 2027-01-02, when sign-up asked this first, stay apart.
      posthog.capture('household_pledge_step', {
         action,
         source: where === 'screen' ? 'screen' : 'signup',
         where,
         has_account: true,
         ...extra
      });
   } catch {
      // Analytics must never block the step.
   }
};

const INK = 'text-[#3b2f4a] dark:text-[#f5f0ff]';
/** Two short sentences on a button: broken evenly when they don't fit on one line. */
const ANSWER =
   'text-balance py-2.5 leading-[22px] focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-[6px] focus-visible:outline-[#6b55f7]';

/** One of the two things they agree to: whole, in view, with a drawn tick. Not a box they filled in. */
function PledgeLine({ children }: { children: string }) {
   return (
      <li className="flex items-start gap-3">
         <Check aria-hidden="true" className="mt-px size-5 shrink-0 text-[#6b55f7] dark:text-[#b4a6ff]" strokeWidth={3.25} />
         <span className={`min-w-0 text-pretty text-[15px] font-semibold leading-[21px] ${INK}`}>{children}</span>
      </li>
   );
}

/**
 * "Just you": one card after "About you": no mule accounts, anyone they live with tells Moodeng before applying, and whether someone they live
 * with is already on Moodeng (who). The answer is the agreement (2027-01-01): "No, only me. I agree" is one tap; "Yes" asks who and has its own
 * "I agree". Saved the same as when there was a tick and a button: the answer, who, and the moment. A failed save never blocks them (they can go on).
 */
export default function HouseholdPledgeStep({ where, onDone }: { where: FirstQuestionsPlace; onDone: () => void }) {
   const { locale } = useLocalization();
   const copy = COPY[locale] ?? COPY.en;
   const [someone, setSomeone] = useState(false);
   const [who, setWho] = useState('');
   /** The answer that is being saved. */
   const [saving, setSaving] = useState<'no' | 'yes' | null>(null);
   const [error, setError] = useState('');
   const [failedOnce, setFailedOnce] = useState(false);
   /** "I agree" was tapped without a name. */
   const [asked, setAsked] = useState(false);
   const box = useRef<HTMLInputElement>(null);

   useEffect(() => track('shown', where), [where]);

   const missing = asked && cleanWho(who).length < 2;

   const agree = async (declared: boolean) => {
      if (saving) return;
      if (declared && cleanWho(who).length < 2) {
         // Never a grey button that says nothing: what is missing, and there it is.
         setAsked(true);
         box.current?.focus();
         return;
      }
      setSaving(declared ? 'yes' : 'no');
      setError('');
      const ok = await saveHouseholdPledge({ declared, who: declared ? cleanWho(who) : '' });
      setSaving(null);
      // One retry shown; a second failure lets them go on (the card isn't worth losing a borrower).
      if (!ok && !failedOnce) {
         setFailedOnce(true);
         setError(copy.error);
         track('save_failed', where);
         return;
      }
      track('answered', where, { declared });
      onDone();
   };

   const onlyMe = saving === 'no' ? <Loader2 className="mx-auto size-5 animate-spin" /> : copy.no;
   const problem = error ? (
      <p className="text-pretty text-[15px] font-semibold text-[#b3261e] dark:text-[#ff9d92]" role="alert">
         {error}
      </p>
   ) : null;

   return (
      <div className="min-h-screen bg-dv2-page">
         <div className="mx-auto flex max-w-[440px] flex-col gap-3 px-4 pb-10 pt-3">
            <div className="flex items-center justify-center gap-2">
               <img alt="" className="size-6 rounded-full object-contain" src="/moodenglogo.webp" />
               <span className={`text-[15px] font-extrabold ${INK}`}>Moodeng Credit</span>
            </div>

            <section className="flex flex-col overflow-hidden rounded-[20px] bg-white pb-3 pt-4 dark:bg-dv2-card">
               <div className="flex flex-col items-center px-5 text-center">
                  <img
                     alt=""
                     aria-hidden="true"
                     className="h-[124px] w-auto [@media(max-height:700px)]:h-[92px] select-none object-contain"
                     decoding="async"
                     draggable={false}
                     src={ART}
                  />
                  <h1 className={`mt-2 text-balance text-[24px] font-extrabold leading-[28px] tracking-[-0.01em] ${INK}`}>{copy.title}</h1>
                  <p className="mt-0.5 text-[15px] leading-[20px] text-[#594d65] dark:text-[#d9cfe8]">{copy.subtitle}</p>
               </div>
               <ul className="mt-3 flex flex-col gap-2.5 px-5">
                  <PledgeLine>{copy.onlyMe}</PledgeLine>
                  <PledgeLine>{copy.household}</PledgeLine>
               </ul>
               <PayOnlyInApp band className="mt-3 px-5 py-2" />

               <form
                  className="flex flex-col px-5 pt-3"
                  noValidate
                  onSubmit={(event) => {
                     event.preventDefault();
                     if (someone) void agree(true);
                  }}
               >
                  <p className={`text-balance text-[17px] font-bold leading-[22px] ${INK}`} id="pledge-question">
                     {copy.question}
                  </p>
                  {someone ? (
                     <>
                        <input
                           aria-describedby={missing ? 'pledge-missing' : undefined}
                           aria-invalid={missing}
                           aria-label={copy.who}
                           autoFocus
                           className={`mt-3 min-h-[52px] w-full rounded-[14px] border-2 bg-white px-3.5 text-[17px] font-semibold outline-none placeholder:font-medium placeholder:text-[#7b6e8b] dark:bg-[#1b1526] dark:placeholder:text-[#9a8dad] ${INK} ${
                              missing
                                 ? 'border-[#c0392b] dark:border-[#ff9d92]'
                                 : 'border-[#d9cfe6] focus:border-[#6b55f7] dark:border-[#3a2d4f]'
                           }`}
                           data-testid="pledge-who"
                           enterKeyHint="done"
                           maxLength={MAX_WHO}
                           onChange={(event) => setWho(event.target.value)}
                           placeholder={copy.who}
                           readOnly={saving !== null}
                           ref={box}
                           value={who}
                        />
                        {missing ? (
                           <p
                              className="mt-2 text-pretty text-[15px] font-semibold text-[#b3261e] dark:text-[#ff9d92]"
                              data-testid="pledge-missing"
                              id="pledge-missing"
                              role="alert"
                           >
                              <span>{copy.needed}</span> <span>{copy.who}</span>
                           </p>
                        ) : null}
                        <div className="mt-3 flex flex-col gap-2">
                           {problem}
                           <PrimaryButton
                              busy={saving === 'yes'}
                              className={ANSWER}
                              data-testid="pledge-agree"
                              disabled={saving !== null}
                              type="submit"
                           >
                              {saving === 'yes' ? <Loader2 className="mx-auto size-5 animate-spin" /> : copy.agree}
                           </PrimaryButton>
                           <GhostButton
                              className={ANSWER}
                              data-testid="pledge-no"
                              disabled={saving !== null}
                              onClick={() => void agree(false)}
                           >
                              {onlyMe}
                           </GhostButton>
                        </div>
                     </>
                  ) : (
                     <div aria-labelledby="pledge-question" className="mt-2.5 flex flex-col gap-2" role="group">
                        {problem}
                        <PrimaryButton
                           busy={saving === 'no'}
                           className={ANSWER}
                           data-testid="pledge-no"
                           disabled={saving !== null}
                           onClick={() => void agree(false)}
                        >
                           {onlyMe}
                        </PrimaryButton>
                        <GhostButton
                           className={ANSWER}
                           data-testid="pledge-yes"
                           disabled={saving !== null}
                           onClick={() => setSomeone(true)}
                        >
                           {copy.yes}
                        </GhostButton>
                     </div>
                  )}
               </form>
            </section>
         </div>
      </div>
   );
}
