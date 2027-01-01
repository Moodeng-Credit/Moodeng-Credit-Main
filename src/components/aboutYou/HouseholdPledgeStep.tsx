import { useEffect, useRef, useState } from 'react';

import { Check, Loader2 } from 'lucide-react';
import posthog from 'posthog-js';

import PayOnlyInApp from '@/components/PayOnlyInApp';

import { useLocalization } from '@/i18n/LocalizationProvider';
import type { LocaleCode } from '@/i18n/translations';
import { cleanWho, MAX_WHO, parkHouseholdPledge, saveHouseholdPledge } from '@/lib/householdPledge';
import { ConnectHero, PrimaryButton } from '@/views/dashboard/components/connectKit';

const ART = '/hippos/about-you/just-you.webp';

const COPY = {
   en: {
      needed: 'Still needed:',
      title: 'Just you',
      subtitle: 'Two promises.',
      onlyMe: 'This account is only for me. I won’t borrow for someone else (no mule accounts).',
      household: 'If someone I live with — partner, kids, family, friends — wants to apply, they tell Moodeng first.',
      question: 'Anyone you live with already on Moodeng?',
      no: 'No',
      yes: 'Yes',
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
      no: 'Wala',
      yes: 'Meron',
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
      no: 'Tidak',
      yes: 'Ada',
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
      no: 'ไม่มี',
      yes: 'มี',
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
      no: 'Không',
      yes: 'Có',
      who: 'Tên hoặc Facebook của họ',
      agree: 'Tôi đồng ý',
      error: 'Không lưu được. Thử lại.'
   }
} satisfies Record<LocaleCode, Record<string, string>>;

const track = (action: 'shown' | 'answered' | 'save_failed', source: string, extra?: Record<string, unknown>) => {
   try {
      posthog.capture('household_pledge_step', { action, source, ...extra });
   } catch {
      // Analytics must never block the step.
   }
};

const label = 'text-[14px] font-bold text-[#594d65] dark:text-[#d9cfe8]';
const chip = (on: boolean) =>
   `transition active:scale-[0.97] ${
      on
         ? 'border-[#6b55f7] bg-[#f3ecff] shadow-[0_0_0_3px_rgba(107,85,247,0.15)] dark:bg-[#2a1740]'
         : 'border-[#e2dcee] bg-white dark:border-[#3a2d4f] dark:bg-[#1b1526]'
   }`;

function PledgeLine({ children }: { children: string }) {
   return (
      <li className="flex items-start gap-2.5">
         <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-[#6b55f7] text-white">
            <Check className="size-4" strokeWidth={3} />
         </span>
         <span className="text-[15px] font-semibold leading-snug text-[#3b2f4a] dark:text-[#f5f0ff]">{children}</span>
      </li>
   );
}

/**
 * "Just you" — one card after "About you" on sign-up and pre-screening: no mule accounts, anyone they live
 * with tells Moodeng before applying, and whether someone they live with is already on Moodeng (who).
 * Signed out the answer is parked and saved after sign-up; signed in it's saved now — a failed save never
 * blocks them (they can go on).
 */
export default function HouseholdPledgeStep({
   source,
   signedIn,
   onDone
}: {
   source: 'signup' | 'screen';
   signedIn: boolean;
   onDone: () => void;
}) {
   const { locale } = useLocalization();
   const copy = COPY[locale] ?? COPY.en;
   const [declared, setDeclared] = useState<boolean | null>(null);
   const [who, setWho] = useState('');
   const [agreed, setAgreed] = useState(false);
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState('');
   const [failedOnce, setFailedOnce] = useState(false);

   useEffect(() => track('shown', source), [source]);

   const ready = agreed && declared !== null && (!declared || cleanWho(who).length >= 2);

   /** What is still open, in the card's own words, or null. */
   const missing = declared === null ? copy.question : declared && cleanWho(who).length < 2 ? copy.who : agreed ? null : copy.agree;
   const [asked, setAsked] = useState(false);
   const spot = useRef<HTMLDivElement>(null);
   const tickSpot = useRef<HTMLLabelElement>(null);

   const finish = async () => {
      if (busy) return;
      if (!ready || declared === null) {
         // Never a grey button that says nothing: what is missing, and there it is.
         setAsked(true);
         (missing === copy.agree ? tickSpot : spot).current?.scrollIntoView?.({ block: 'center' });
         return;
      }
      const pledge = { declared, who: declared ? cleanWho(who) : '' };
      if (!signedIn) {
         parkHouseholdPledge(pledge);
      } else {
         setBusy(true);
         const ok = await saveHouseholdPledge(pledge);
         setBusy(false);
         // One retry shown; a second failure lets them go on (the card isn't worth losing a borrower).
         if (!ok && !failedOnce) {
            setFailedOnce(true);
            setError(copy.error);
            track('save_failed', source);
            return;
         }
      }
      track('answered', source, { declared });
      onDone();
   };

   return (
      <div className="min-h-screen bg-dv2-page">
         <div className="mx-auto flex max-w-[440px] flex-col gap-4 px-4 pb-16 pt-4">
            <div className="flex items-center justify-center gap-2">
               <img alt="" className="size-7 rounded-full object-contain" src="/moodenglogo.webp" />
               <span className="text-[16px] font-extrabold text-[#3b2f4a] dark:text-[#f5f0ff]">Moodeng Credit</span>
            </div>

            <div className="flex flex-col gap-5 overflow-hidden rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card">
               <ConnectHero image={ART} subtitle={copy.subtitle} title={copy.title} />

               <ul className="flex flex-col gap-3">
                  <PledgeLine>{copy.onlyMe}</PledgeLine>
                  <PledgeLine>{copy.household}</PledgeLine>
               </ul>
               <PayOnlyInApp />

               <div
                  className={`flex flex-col gap-2 ${asked && missing && missing !== copy.agree ? 'rounded-[16px] outline outline-2 outline-offset-4 outline-[#c2410c]' : ''}`}
                  ref={spot}
               >
                  <span className={label}>{copy.question}</span>
                  <div aria-label={copy.question} className="grid grid-cols-2 gap-2" role="radiogroup">
                     {([false, true] as const).map((v) => (
                        <button
                           aria-checked={declared === v}
                           className={`h-12 rounded-[14px] border-2 text-[17px] font-extrabold text-[#3b2f4a] dark:text-[#f5f0ff] ${chip(declared === v)}`}
                           key={String(v)}
                           onClick={() => setDeclared(v)}
                           role="radio"
                           type="button"
                        >
                           {v ? copy.yes : copy.no}
                        </button>
                     ))}
                  </div>
                  {declared ? (
                     <input
                        aria-label={copy.who}
                        autoFocus
                        className="mt-1 w-full rounded-[14px] border-2 border-[#e2dcee] bg-white px-3 py-2.5 text-[16px] font-semibold text-[#3b2f4a] outline-none placeholder:text-[#b3a8c4] focus:border-[#7661f9] dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#f5f0ff]"
                        enterKeyHint="done"
                        maxLength={MAX_WHO}
                        onChange={(event) => setWho(event.target.value)}
                        placeholder={copy.who}
                        value={who}
                     />
                  ) : null}
               </div>

               <label
                  className={`flex cursor-pointer items-center gap-3 rounded-[14px] border-2 px-3 py-3 ${
                     asked && missing === copy.agree ? 'border-[#c2410c]' : 'border-[#e2dcee] dark:border-[#3a2d4f]'
                  }`}
                  ref={tickSpot}
               >
                  <input
                     checked={agreed}
                     className="size-5 shrink-0 accent-[#6b55f7]"
                     onChange={(event) => setAgreed(event.target.checked)}
                     type="checkbox"
                  />
                  <span className="text-[16px] font-bold text-[#3b2f4a] dark:text-[#f5f0ff]">{copy.agree}</span>
               </label>

               {error ? <p className="text-center text-[14px] font-semibold text-[#c2410c]">{error}</p> : null}

               {asked && missing ? (
                  <p
                     className="text-center text-[14px] font-semibold text-[#c2410c] dark:text-[#ffb38a]"
                     data-testid="pledge-missing"
                     role="alert"
                  >
                     <span>{copy.needed}</span> <span>{missing}</span>
                  </p>
               ) : null}
               <PrimaryButton busy={busy} disabled={busy} onClick={() => void finish()}>
                  {busy ? <Loader2 className="mx-auto size-5 animate-spin" /> : copy.agree}
               </PrimaryButton>
            </div>
         </div>
      </div>
   );
}
