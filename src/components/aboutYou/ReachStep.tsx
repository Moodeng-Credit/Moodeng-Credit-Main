import { type ReactNode, useEffect, useRef, useState } from 'react';

import { BadgeCheck, CalendarClock, Loader2, MessageCircle, PhoneCall, Reply, X } from 'lucide-react';
import posthog from 'posthog-js';

import { ChoiceChips } from '@/components/aboutYou/moneyParts';

import { useLocalization } from '@/i18n/LocalizationProvider';
import { checkPhPhone, formatPhPhone, phNetwork, SMS_CODE_LENGTH } from '@/lib/phoneAuth';
import {
   confirmReachCode,
   dealLines,
   type ReachAwake,
   reachLang,
   reachLines,
   type ReachPrefer,
   type ReachState,
   reachState,
   saveReach,
   saveReachNumber,
   sendReachCode
} from '@/lib/reach';
import { CONNECT_HIPPOS, ConnectHero, PerkRow, PrimaryButton } from '@/views/dashboard/components/connectKit';

// A few words per screen, one main button. "Our deal" rows live in REACH_DEAL (src/lib/reach.ts).
const COPY = {
   en: {
      title: 'How do we reach you?',
      titleLine: 'Which one do you check most?',
      titleDeal: 'Our deal',
      steps: ['Your number', 'Your line', 'Our deal'],
      confirmed: 'Confirmed',
      mobile: 'Your mobile number',
      mobileHint: 'Philippine numbers only.',
      send: 'Send code',
      code: (n: number) => `Enter the ${n}-digit code`,
      sentTo: (to: string) => `Sent to ${to}`,
      confirm: 'Confirm',
      change: 'Change number',
      noCode: 'Continue without a code',
      next: 'Continue',
      agree: 'I agree',
      awake: 'When are you awake?',
      day: 'Daytime',
      night: 'Night shift',
      lines: { messenger: 'Messenger', whatsapp: 'WhatsApp', call: 'Phone call' },
      smartSaved: 'Saved. We can’t text Smart numbers yet.',
      badNumber: 'Enter a Philippine mobile number, like 0917 123 4567.',
      taken: 'That number is on another account.',
      takenHint: 'Try another number, or continue with this one.',
      sendFailed: 'We couldn’t text a code.',
      wrongCode: 'That code didn’t work. Check the latest text.',
      error: 'Couldn’t save. Try again.',
      // A caller marked their number wrong: the number step only.
      newTitle: 'We couldn’t reach your number',
      newHint: 'Add a new one.',
      newButton: 'Add a new number',
      sameWrong: 'That’s the number we couldn’t reach. Add another one.',
      close: 'Close',
      notNow: 'Not now'
   },
   // FIL: NEEDS A NATIVE SPEAKER CHECK
   fil: {
      title: 'Paano ka namin makakausap?',
      titleLine: 'Alin ang pinakamadalas mong tingnan?',
      titleDeal: 'Ang usapan natin',
      steps: ['Numero mo', 'Linya mo', 'Usapan'],
      confirmed: 'Kumpirmado',
      mobile: 'Mobile number mo',
      mobileHint: 'Philippine numbers lang.',
      send: 'I-send ang code',
      code: (n: number) => `Ilagay ang ${n}-digit code`,
      sentTo: (to: string) => `Na-send sa ${to}`,
      confirm: 'Kumpirmahin',
      change: 'Palitan ang numero',
      noCode: 'Tuloy kahit walang code',
      next: 'Tuloy',
      agree: 'Payag ako',
      awake: 'Kailan ka gising?',
      day: 'Sa araw',
      night: 'Night shift',
      lines: { messenger: 'Messenger', whatsapp: 'WhatsApp', call: 'Tawag sa phone' },
      smartSaved: 'Na-save. Hindi pa namin ma-text ang Smart numbers.',
      badNumber: 'Maglagay ng Philippine mobile number, tulad ng 0917 123 4567.',
      taken: 'Nasa ibang account na ang numerong iyan.',
      takenHint: 'Subukan ang ibang numero, o ituloy ito.',
      sendFailed: 'Hindi namin ma-text ang code.',
      wrongCode: 'Mali ang code. Tingnan ang pinakabagong text.',
      error: 'Hindi na-save. Subukan ulit.',
      newTitle: 'Hindi ka namin ma-contact sa numero mo',
      newHint: 'Maglagay ng bago.',
      newButton: 'Maglagay ng bagong numero',
      // FIL: NEEDS A NATIVE SPEAKER CHECK
      sameWrong: 'Iyan ang numerong hindi namin ma-contact. Maglagay ng iba.',
      close: 'Isara',
      // FIL: NEEDS A NATIVE SPEAKER CHECK
      notNow: 'Mamaya na'
   },
   id: {
      title: 'Bagaimana kami menghubungimu?',
      titleLine: 'Mana yang paling sering kamu cek?',
      titleDeal: 'Kesepakatan kita',
      steps: ['Nomormu', 'Kontakmu', 'Kesepakatan'],
      confirmed: 'Terkonfirmasi',
      mobile: 'Nomor HP kamu',
      mobileHint: 'Hanya nomor Filipina.',
      send: 'Kirim kode',
      code: (n: number) => `Masukkan kode ${n} digit`,
      sentTo: (to: string) => `Dikirim ke ${to}`,
      confirm: 'Konfirmasi',
      change: 'Ganti nomor',
      noCode: 'Lanjut tanpa kode',
      next: 'Lanjut',
      agree: 'Aku setuju',
      awake: 'Kapan kamu aktif?',
      day: 'Siang hari',
      night: 'Shift malam',
      lines: { messenger: 'Messenger', whatsapp: 'WhatsApp', call: 'Telepon' },
      smartSaved: 'Tersimpan. Kami belum bisa SMS ke nomor Smart.',
      badNumber: 'Masukkan nomor HP Filipina, contoh 0917 123 4567.',
      taken: 'Nomor itu sudah dipakai akun lain.',
      takenHint: 'Coba nomor lain, atau lanjut dengan nomor ini.',
      sendFailed: 'Kami tidak bisa mengirim kode.',
      wrongCode: 'Kode salah. Cek SMS terbaru.',
      error: 'Gagal menyimpan. Coba lagi.',
      // NEEDS A NATIVE SPEAKER CHECK
      newTitle: 'Kami tidak bisa menghubungi nomormu',
      newHint: 'Tambahkan nomor baru.',
      newButton: 'Tambah nomor baru',
      // NEEDS A NATIVE SPEAKER CHECK
      sameWrong: 'Itu nomor yang tidak bisa kami hubungi. Tambahkan nomor lain.',
      close: 'Tutup',
      // NEEDS A NATIVE SPEAKER CHECK
      notNow: 'Nanti saja'
   },
   th: {
      title: 'เราติดต่อคุณทางไหนดี?',
      titleLine: 'คุณเช็กช่องทางไหนบ่อยที่สุด?',
      titleDeal: 'ข้อตกลงของเรา',
      steps: ['เบอร์ของคุณ', 'ช่องทาง', 'ข้อตกลง'],
      confirmed: 'ยืนยันแล้ว',
      mobile: 'เบอร์มือถือของคุณ',
      mobileHint: 'เฉพาะเบอร์ฟิลิปปินส์',
      send: 'ส่งรหัส',
      code: (n: number) => `ใส่รหัส ${n} หลัก`,
      sentTo: (to: string) => `ส่งไปที่ ${to}`,
      confirm: 'ยืนยัน',
      change: 'เปลี่ยนเบอร์',
      noCode: 'ไปต่อโดยไม่ใช้รหัส',
      next: 'ต่อไป',
      agree: 'ฉันตกลง',
      awake: 'คุณตื่นช่วงไหน?',
      day: 'กลางวัน',
      night: 'กะกลางคืน',
      lines: { messenger: 'Messenger', whatsapp: 'WhatsApp', call: 'โทรศัพท์' },
      smartSaved: 'บันทึกแล้ว เรายังส่ง SMS ถึงเบอร์ Smart ไม่ได้',
      badNumber: 'ใส่เบอร์มือถือฟิลิปปินส์ เช่น 0917 123 4567',
      taken: 'เบอร์นี้อยู่ในบัญชีอื่นแล้ว',
      takenHint: 'ลองเบอร์อื่น หรือไปต่อด้วยเบอร์นี้',
      sendFailed: 'เราส่งรหัสไม่ได้',
      wrongCode: 'รหัสไม่ถูกต้อง ดูข้อความล่าสุด',
      error: 'บันทึกไม่สำเร็จ ลองอีกครั้ง',
      // NEEDS A NATIVE SPEAKER CHECK
      newTitle: 'เราติดต่อเบอร์ของคุณไม่ได้',
      newHint: 'เพิ่มเบอร์ใหม่',
      newButton: 'เพิ่มเบอร์ใหม่',
      // NEEDS A NATIVE SPEAKER CHECK
      sameWrong: 'นี่คือเบอร์ที่เราติดต่อไม่ได้ เพิ่มเบอร์อื่น',
      close: 'ปิด',
      // NEEDS A NATIVE SPEAKER CHECK
      notNow: 'ไว้ทีหลัง'
   },
   vi: {
      title: 'Chúng tôi liên lạc với bạn thế nào?',
      titleLine: 'Bạn xem kênh nào nhiều nhất?',
      titleDeal: 'Thỏa thuận của chúng ta',
      steps: ['Số của bạn', 'Kênh của bạn', 'Thỏa thuận'],
      confirmed: 'Đã xác nhận',
      mobile: 'Số điện thoại của bạn',
      mobileHint: 'Chỉ nhận số Philippines.',
      send: 'Gửi mã',
      code: (n: number) => `Nhập mã ${n} số`,
      sentTo: (to: string) => `Đã gửi tới ${to}`,
      confirm: 'Xác nhận',
      change: 'Đổi số',
      noCode: 'Tiếp tục không cần mã',
      next: 'Tiếp tục',
      agree: 'Tôi đồng ý',
      awake: 'Bạn thức lúc nào?',
      day: 'Ban ngày',
      night: 'Ca đêm',
      lines: { messenger: 'Messenger', whatsapp: 'WhatsApp', call: 'Gọi điện' },
      smartSaved: 'Đã lưu. Chúng tôi chưa nhắn tin được tới số Smart.',
      badNumber: 'Nhập số điện thoại Philippines, ví dụ 0917 123 4567.',
      taken: 'Số này đã thuộc tài khoản khác.',
      takenHint: 'Thử số khác, hoặc tiếp tục với số này.',
      sendFailed: 'Chúng tôi không gửi được mã.',
      wrongCode: 'Mã không đúng. Xem tin nhắn mới nhất.',
      error: 'Không lưu được. Thử lại.',
      // NEEDS A NATIVE SPEAKER CHECK
      newTitle: 'Chúng tôi không liên lạc được qua số của bạn',
      newHint: 'Thêm số mới.',
      newButton: 'Thêm số mới',
      // NEEDS A NATIVE SPEAKER CHECK
      sameWrong: 'Đó là số chúng tôi không liên lạc được. Thêm số khác.',
      close: 'Đóng',
      // NEEDS A NATIVE SPEAKER CHECK
      notNow: 'Để sau'
   }
};
type Copy = (typeof COPY)['en'];

/** Seconds after a code went out with no answer before "Continue without a code" shows. */
export const NO_CODE_AFTER_S = 60;

const track = (action: string, extra?: Record<string, unknown>) => {
   try {
      posthog.capture('reach_step', { action, ...extra });
   } catch {
      // Analytics must never block the step.
   }
};

/** Should the card show for this signed-in borrower? (switch reach_card, default off; once per person.) null = not known yet. */
export function useReachCard(enabled: boolean): { show: boolean | null; done: () => void } {
   const [show, setShow] = useState<boolean | null>(null);
   useEffect(() => {
      if (!enabled) return;
      let live = true;
      void reachState().then((s) => {
         if (live) setShow(s.show);
      });
      return () => {
         live = false;
      };
   }, [enabled]);
   return { show: enabled ? show : false, done: () => setShow(false) };
}

/**
 * "We couldn't reach your number · Add a new number": one small row where a borrower with an open loan already is (the
 * "Can't pay on time?" card on the dashboard and Repay, and its Call me sheet), for when a caller marked their number
 * wrong. The loan form's card can't reach them: a borrower with nothing left to borrow, or a late loan, never sees that
 * form. The card mounts it only when its own state says number_wrong, so nobody else makes a new call. Shows only while
 * reach_state().number_wrong (switch reach_card on, not Indonesia, their number marked wrong); asks nothing while
 * `enabled` is false. The button opens ReachStep on the number screen only, with an empty field, also for someone who
 * signed up with a phone and never answered the card. The number marked wrong is refused; a different number ends the
 * mark, so the row goes away.
 */
export function NewNumberRow({
   enabled,
   preview,
   className = ''
}: {
   enabled: boolean;
   /** Dev preview: no calls; the row shows (and `open` opens the step). */
   preview?: { open?: boolean };
   className?: string;
}) {
   const { locale } = useLocalization();
   const copy: Copy = COPY[reachLang(locale)];
   const [wrong, setWrong] = useState<boolean>(Boolean(preview));
   const [open, setOpen] = useState(Boolean(preview?.open));
   useEffect(() => {
      if (preview || !enabled) return;
      let live = true;
      void reachState().then((s) => {
         if (live) setWrong(s.numberWrong === true);
      });
      return () => {
         live = false;
      };
   }, [enabled, preview]);
   if (!wrong || (!enabled && !preview)) return null;
   return (
      <>
         <div
            className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[16px] border-2 border-[#ece6f7] bg-white px-4 py-3 dark:border-[#2e2638] dark:bg-[#1a1524] ${className}`}
            data-testid="new-number-row"
         >
            <p className="min-w-[10rem] flex-1 text-[15px] font-extrabold text-[#3b2f4a] dark:text-[#f5f0ff]">{copy.newTitle}</p>
            <PrimaryButton
               className="!min-h-[44px] !w-auto shrink-0 !px-4 !text-[15px]"
               data-testid="new-number-open"
               onClick={() => {
                  track('row_open', { number_only: true });
                  setOpen(true);
               }}
            >
               {copy.newButton}
            </PrimaryButton>
         </div>
         {open ? (
            <ReachStep
               numberOnly
               onClose={() => setOpen(false)}
               onDone={() => {
                  setOpen(false);
                  setWrong(false);
               }}
               preview={preview ? { state: { show: true, messenger: true, whatsapp: false, phone: null, numberWrong: true } } : undefined}
            />
         ) : null}
      </>
   );
}

/** Dev preview: no calls. `open` = start on a screen / state for the screenshots. */
export type ReachPreview = {
   state: ReachState;
   lang?: 'en' | 'fil';
   open?: 'number' | 'code' | 'send_failed' | 'taken' | 'smart' | 'line' | 'deal';
};

/**
 * "How do we reach you?" — three short screens over the loan request form, once per person: the number (with a code
 * when the text arrives; never a trap: any failed send, or 60 s with no code, shows "Continue without a code"); the line
 * they check most and when they are awake; "Our deal" and "I agree". A failed save shows one retry, then lets them go
 * on (the card comes back next time).
 * numberOnly (or reach_state says their number is marked wrong): the number screen only, the field empty, the number
 * marked wrong refused; their line, when they are awake and the deal date are kept (save_reach number_only). Never
 * someone who signed up with a phone: their sign-in phone is not offered as "confirmed" here, and never changed.
 * onClose: opened by them from a row (NewNumberRow), not by the loan form: a close button, nothing saved.
 * onSkip: the loan form's way past a card they cannot finish (never a trap): a plain "Not now" on every screen that
 * needs a working Philippine mobile (the number and the code; not the confirmed-phone, line or deal screens): someone
 * with a foreign SIM, no phone to give, or only the number we couldn't reach. It stays tappable while a send or save
 * is in flight (one that never answers cannot trap them). Nothing is saved by it; the wrong-number mark stays (the
 * team still sees them); the card comes back on the next page load.
 */
export default function ReachStep({
   onDone,
   onClose,
   onSkip,
   preview,
   numberOnly = false
}: {
   onDone: () => void;
   onClose?: () => void;
   onSkip?: () => void;
   preview?: ReachPreview;
   numberOnly?: boolean;
}) {
   const { locale } = useLocalization();
   const lang = reachLang(preview?.lang ?? locale);
   const copy: Copy = COPY[lang];
   const open = preview?.open;
   const [known, setKnown] = useState<ReachState | null>(preview?.state ?? null);
   // The 4th row ("we call you") only while someone makes the calls (reach_state().call_promise).
   const deal = dealLines(lang, known?.callPromise);
   const [step, setStep] = useState(open === 'line' || open === 'smart' ? 1 : open === 'deal' ? 2 : 0);
   const [typed, setTyped] = useState(open && open !== 'number' ? '0917 123 4567' : '');
   /** The number the code went to (+63…); null = still typing it. */
   const [sentTo, setSentTo] = useState<string | null>(open === 'code' ? '+639171234567' : null);
   const [code, setCode] = useState('');
   /** The number we will save, and how. */
   const [phone, setPhone] = useState<{ e164: string; verified: boolean; taken: boolean; smart?: boolean } | null>(
      open === 'line' || open === 'deal'
         ? { e164: '+639171234567', verified: true, taken: false }
         : open === 'smart'
           ? { e164: '+639181234567', verified: false, taken: false, smart: true }
           : null
   );
   const [taken, setTaken] = useState(open === 'taken');
   const [canSkip, setCanSkip] = useState(open === 'send_failed' || open === 'taken');
   const [prefer, setPrefer] = useState<ReachPrefer | null>(open === 'deal' ? 'whatsapp' : null);
   const [awake, setAwake] = useState<ReachAwake | null>(open === 'deal' ? 'night' : null);
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState(open === 'send_failed' ? copy.sendFailed : open === 'taken' ? copy.taken : '');
   /** On the code screen: the code did not work. */
   const [codeError, setCodeError] = useState('');
   const [failedOnce, setFailedOnce] = useState(false);
   /** A number was refused as the one we couldn't reach: they may have no other one. */
   const [refusedWrong, setRefusedWrong] = useState(false);
   const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
   /** "Not now" was tapped: an answer that comes back later does not close the card a second time. */
   const skipped = useRef(false);
   const finish = () => {
      if (!skipped.current) onDone();
   };

   useEffect(() => {
      track('shown');
      if (!preview) void reachState().then(setKnown);
      return () => clearTimeout(timer.current);
      // Once per showing.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);

   /** They sign in with this phone: never changed here (so no code is ever sent while they have one). */
   const signInPhone = known?.phone ?? null;
   /** A number of theirs marked wrong: refused (only a different number ends the mark). */
   const isWrongAgain = (e164: string) => known?.wrongPhones?.includes(e164) === true;
   // A caller marked their number wrong: only a new number, whatever the host asked for.
   const numberMode = numberOnly || known?.numberWrong === true;
   /** The sign-in phone shown as "confirmed" (whole card only): never one marked wrong. */
   const offeredPhone = !numberMode && signInPhone && !isWrongAgain(signInPhone) ? signInPhone : null;
   const lines = reachLines(known ?? { messenger: false, whatsapp: false }, Boolean(phone ?? offeredPhone));
   // One line only: nothing to choose, it is picked.
   const chosen = prefer ?? (lines.length === 1 ? lines[0] : null);

   /** The number is set: on to their line, or (number only) save it and close. */
   const numberChosen = (p: { e164: string; verified: boolean; taken: boolean; smart?: boolean }) => {
      if (!numberMode) return setStep(1);
      void saveNumber(p);
   };
   const saveNumber = async (p: { e164: string; verified: boolean; taken: boolean; smart?: boolean }) => {
      setBusy(true);
      setError('');
      const ok = preview
         ? true
         : await saveReachNumber({ phone: p.e164, phone_verified: p.verified, phone_taken: p.taken, network: p.smart ? 'smart' : null });
      setBusy(false);
      if (!ok) {
         track('save_failed', { number_only: true });
         if (failedOnce) return finish();
         setFailedOnce(true);
         setCanSkip(true);
         return setError(copy.error);
      }
      track('new_number', { verified: p.verified, taken: p.taken, smart: Boolean(p.smart) });
      finish();
   };

   const sendCode = async () => {
      setError('');
      setTaken(false);
      const check = checkPhPhone(typed);
      if (check.kind !== 'ok') return setError(copy.badNumber);
      if (isWrongAgain(check.e164)) {
         setRefusedWrong(true);
         return setError(copy.sameWrong);
      }
      // A new number while they sign in with a phone: no code, because a code would change the phone they sign in
      // with (Supabase phone change). Saved as typed; the team sees "typed only".
      if (signInPhone) {
         // Kept for the save (the whole card goes on to their line: without it the number was lost and saved as null).
         const typedOnly = { e164: check.e164, verified: false, taken: false };
         setPhone(typedOnly);
         return numberChosen(typedOnly);
      }
      // Smart / TNT / Sun: our SMS sender can't reach them, so no code is sent and nothing is wrong. Saved as typed.
      if (phNetwork(check.e164) === 'smart') {
         track('smart_no_code');
         clearTimeout(timer.current);
         const smart = { e164: check.e164, verified: false, taken: false, smart: true };
         setPhone(smart);
         return numberChosen(smart);
      }
      setBusy(true);
      const sent = preview ? ({ ok: true } as const) : await sendReachCode(check.e164);
      setBusy(false);
      setSentTo(check.e164);
      setCodeError('');
      if (!sent.ok) {
         // Never a trap: whatever went wrong, they can go on with the number as typed.
         setCanSkip(true);
         setTaken(sent.taken);
         setError(sent.taken ? copy.taken : copy.sendFailed);
         setSentTo(null);
         track('code_failed', { taken: sent.taken });
         return;
      }
      track('code_sent');
      setCode('');
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCanSkip(true), NO_CODE_AFTER_S * 1000);
   };

   const confirmCode = async () => {
      if (!sentTo || code.length < SMS_CODE_LENGTH || busy) return;
      setCodeError('');
      setBusy(true);
      const ok = preview ? true : await confirmReachCode(sentTo, code);
      setBusy(false);
      if (!ok) {
         track('code_wrong');
         return setCodeError(copy.wrongCode);
      }
      track('code_confirmed');
      clearTimeout(timer.current);
      const confirmed = { e164: sentTo, verified: true, taken: false };
      setPhone(confirmed);
      numberChosen(confirmed);
   };

   const withoutCode = () => {
      const check = checkPhPhone(typed);
      if (check.kind !== 'ok') return setError(copy.badNumber);
      if (isWrongAgain(check.e164)) {
         setRefusedWrong(true);
         return setError(copy.sameWrong);
      }
      track('no_code', { taken });
      clearTimeout(timer.current);
      setError('');
      const typedOnly = { e164: check.e164, verified: false, taken };
      setPhone(typedOnly);
      numberChosen(typedOnly);
   };

   const changeNumber = () => {
      clearTimeout(timer.current);
      setSentTo(null);
      setCode('');
      setError('');
      setCodeError('');
      setTaken(false);
      setCanSkip(false);
   };

   const agree = async () => {
      const saved = phone ?? (offeredPhone ? { e164: offeredPhone, verified: true, taken: false } : null);
      if (!chosen || !awake || busy) return;
      setBusy(true);
      setError('');
      const ok = preview
         ? true
         : await saveReach({
              prefer: chosen,
              awake,
              phone: saved?.e164 ?? null,
              phone_verified: saved?.verified ?? false,
              phone_taken: saved?.taken ?? false,
              network: phone?.smart ? 'smart' : null,
              // What this screen showed: the 4th deal line ("we call you") or not. Stored with the answer.
              call_promise: deal.length === 4
           });
      setBusy(false);
      if (!ok) {
         track('save_failed');
         if (failedOnce) return finish();
         setFailedOnce(true);
         return setError(copy.error);
      }
      // Never the number.
      track('agreed', {
         prefer: chosen,
         awake,
         verified: saved?.verified ?? false,
         taken: saved?.taken ?? false,
         smart: Boolean(phone?.smart)
      });
      finish();
   };

   const shell = (children: ReactNode) => (
      // Never recorded: their phone number (ph-no-capture: PostHog, data-clarity-mask: Clarity).
      <div
         className="ph-no-capture fixed inset-0 z-[1000] overflow-y-auto bg-dv2-page"
         data-clarity-mask="true"
         data-step={step}
         data-testid="reach-step"
      >
         <div className="mx-auto flex max-w-[440px] flex-col gap-4 px-4 pb-16 pt-4">
            {onClose ? (
               <button
                  aria-label={copy.close}
                  className="-mb-2 flex size-11 items-center justify-center self-end rounded-full text-[#7b6b8c] disabled:opacity-40 dark:text-[#b9abcc]"
                  data-testid="reach-close"
                  disabled={busy}
                  onClick={onClose}
                  type="button"
               >
                  <X aria-hidden="true" className="size-6" />
               </button>
            ) : null}
            <div className="flex flex-col gap-5 overflow-hidden rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card">{children}</div>
         </div>
      </div>
   );
   const alert = error ? (
      <div className="text-center" role="alert">
         <p className="text-[14px] font-semibold text-[#c2410c]">{error}</p>
         {taken ? <p className="mt-0.5 text-[13px] font-semibold text-[#7b6b8c] dark:text-[#b9abcc]">{copy.takenHint}</p> : null}
      </div>
   ) : null;
   const link = (text: string, onClick: () => void, testId?: string) => (
      <button
         className="-mt-2 min-h-[44px] text-center text-[14px] font-bold text-[#7b6b8c] disabled:opacity-40 dark:text-[#b9abcc]"
         data-testid={testId}
         disabled={busy}
         onClick={onClick}
         type="button"
      >
         {text}
      </button>
   );
   const spin = <Loader2 aria-hidden="true" className="mx-auto size-5 animate-spin" />;
   const skip = () => {
      track('not_now', { number_only: numberMode, refused_wrong: refusedWrong, busy });
      clearTimeout(timer.current);
      skipped.current = true;
      onSkip?.();
   };
   // Not the purple button: a plain link under it, on the number and code screens only (they need a PH mobile). Never
   // disabled, not even while busy.
   const notNow =
      onSkip && !onClose ? (
         <button
            className="-mt-2 min-h-[44px] text-center text-[14px] font-bold text-[#7b6b8c] dark:text-[#b9abcc]"
            data-testid="reach-not-now"
            onClick={skip}
            type="button"
         >
            {copy.notNow}
         </button>
      ) : null;

   if (step === 2) {
      return shell(
         <>
            <ConnectHero image={CONNECT_HIPPOS.codeCopied} subtitle={`3/3 · ${copy.steps[2]}`} title={copy.titleDeal} />
            <ul className="flex flex-col gap-3" data-testid="reach-deal">
               {[MessageCircle, Reply, CalendarClock, PhoneCall].slice(0, deal.length).map((Icon, i) => (
                  <PerkRow icon={<Icon aria-hidden="true" size={18} />} key={deal[i]}>
                     {deal[i]}
                  </PerkRow>
               ))}
            </ul>
            {alert}
            <PrimaryButton busy={busy} disabled={busy} onClick={() => void agree()}>
               {busy ? spin : copy.agree}
            </PrimaryButton>
         </>
      );
   }

   if (step === 1) {
      return shell(
         <>
            <ConnectHero image={CONNECT_HIPPOS.notifications} subtitle={`2/3 · ${copy.steps[1]}`} title={copy.titleLine} />
            {phone?.smart ? (
               <p className="-mt-1 text-center text-[14px] font-semibold text-[#7b6b8c] dark:text-[#b9abcc]" data-testid="reach-smart">
                  {copy.smartSaved}
               </p>
            ) : null}
            {lines.length > 1 ? (
               <ChoiceChips
                  label={copy.titleLine}
                  onPick={setPrefer}
                  options={lines.map((id) => ({ id, text: copy.lines[id] }))}
                  testId="reach-prefer"
                  value={chosen}
               />
            ) : null}
            <ChoiceChips
               label={copy.awake}
               onPick={setAwake}
               options={[
                  { id: 'day' as const, text: copy.day },
                  { id: 'night' as const, text: copy.night }
               ]}
               testId="reach-awake"
               value={awake}
            />
            <PrimaryButton disabled={!chosen || !awake} onClick={() => setStep(2)}>
               {copy.next}
            </PrimaryButton>
         </>
      );
   }

   const tick = (text: string, value: string, testId: string) => (
      <li
         // Large text: the two words go on two lines, never over each other.
         className="flex min-h-[48px] flex-wrap items-center gap-x-3 rounded-[14px] border-2 border-[#e2dcee] px-4 py-1 dark:border-[#3a2d4f]"
         data-testid={testId}
      >
         <span className="min-w-min flex-1 text-[16px] font-extrabold text-[#3b2f4a] dark:text-[#f5f0ff]">{text}</span>
         <span className="flex items-center gap-1 text-[13px] font-bold text-[#15803d] dark:text-emerald-300">
            <BadgeCheck aria-hidden="true" size={18} />
            {value}
         </span>
      </li>
   );
   const confirmedRows = (
      <ul className="flex flex-col gap-2">
         {known?.messenger ? tick(copy.lines.messenger, copy.confirmed, 'reach-messenger') : null}
         {known?.whatsapp ? tick(copy.lines.whatsapp, copy.confirmed, 'reach-whatsapp') : null}
         {offeredPhone ? tick(formatPhPhone(offeredPhone), copy.confirmed, 'reach-phone') : null}
      </ul>
   );

   return shell(
      <>
         {numberMode ? (
            <ConnectHero image={CONNECT_HIPPOS.hello} subtitle={copy.newHint} title={copy.newTitle} />
         ) : (
            <ConnectHero image={CONNECT_HIPPOS.hello} subtitle={`1/3 · ${copy.steps[0]}`} title={copy.title} />
         )}
         {!numberMode && (known?.messenger || known?.whatsapp || offeredPhone) ? confirmedRows : null}
         {offeredPhone ? (
            <PrimaryButton onClick={() => setStep(1)}>{copy.next}</PrimaryButton>
         ) : sentTo ? (
            <>
               <label className="flex flex-col gap-2">
                  <span className="text-[15px] font-extrabold text-[#3b2f4a] dark:text-[#f5f0ff]">
                     {copy.code(SMS_CODE_LENGTH)}
                     <span className="block text-[12px] font-semibold text-[#8c7fa3]">{copy.sentTo(formatPhPhone(sentTo))}</span>
                  </span>
                  <input
                     autoComplete="one-time-code"
                     className="ph-mask rounded-[14px] border-2 border-[#e2dcee] bg-white px-4 py-2.5 text-center text-[24px] font-extrabold tracking-[0.4em] text-[#3b2f4a] outline-none focus:border-[#7661f9] dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#f5f0ff]"
                     data-ph-mask="true"
                     data-testid="reach-code"
                     inputMode="numeric"
                     onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, SMS_CODE_LENGTH))}
                     value={code}
                  />
               </label>
               {codeError ? (
                  <p className="text-center text-[14px] font-semibold text-[#c2410c]" role="alert">
                     {codeError}
                  </p>
               ) : null}
               <PrimaryButton busy={busy} disabled={code.length < SMS_CODE_LENGTH || busy} onClick={() => void confirmCode()}>
                  {busy ? spin : copy.confirm}
               </PrimaryButton>
               {canSkip ? link(copy.noCode, withoutCode, 'reach-no-code') : link(copy.change, changeNumber)}
               {notNow}
            </>
         ) : (
            <>
               <label className="flex flex-col gap-2">
                  <span className="text-[15px] font-extrabold text-[#3b2f4a] dark:text-[#f5f0ff]">
                     {copy.mobile}
                     <span className="block text-[12px] font-semibold text-[#8c7fa3]">{copy.mobileHint}</span>
                  </span>
                  <span className="flex items-center gap-2 rounded-[14px] border-2 border-[#e2dcee] bg-white px-4 py-2.5 focus-within:border-[#7661f9] dark:border-[#3a2d4f] dark:bg-[#1b1526]">
                     <span className="text-[18px] font-extrabold text-[#a99fb6]">+63</span>
                     <input
                        aria-invalid={Boolean(error) && !taken}
                        autoComplete="tel-national"
                        className="ph-mask w-full min-w-0 bg-transparent text-[20px] font-extrabold text-[#3b2f4a] outline-none placeholder:text-[#c9bef9] dark:text-[#f5f0ff]"
                        data-ph-mask="true"
                        data-testid="reach-phone-input"
                        inputMode="tel"
                        maxLength={20}
                        onChange={(e) => {
                           setTyped(e.target.value);
                           if (!canSkip) setError('');
                        }}
                        placeholder="0917 123 4567"
                        value={typed}
                     />
                  </span>
               </label>
               {alert}
               <PrimaryButton busy={busy} disabled={busy || checkPhPhone(typed).kind !== 'ok'} onClick={() => void sendCode()}>
                  {busy ? spin : signInPhone ? copy.next : copy.send}
               </PrimaryButton>
               {canSkip ? link(copy.noCode, withoutCode, 'reach-no-code') : null}
               {notNow}
            </>
         )}
      </>
   );
}
