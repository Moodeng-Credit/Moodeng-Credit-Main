import { useEffect, useRef, useState } from 'react';

import { useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Loader2 } from 'lucide-react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, Navigate, useNavigate } from 'react-router-dom';

import { useToast } from '@/components/ToastSystem/hooks/useToast';
import { TOAST_TYPES } from '@/components/ToastSystem/types';

import { loadFirstQuestions } from '@/hooks/useFirstQuestions';

import { useLocalization } from '@/i18n/LocalizationProvider';
import type { LocaleCode } from '@/i18n/translations';
import { partnerPath, readParkedAffiliateInvite } from '@/lib/affiliateInvite';
import { ID_PATHS } from '@/lib/idTrack';
import { setupPath, WALLET_SETUP_PATH } from '@/lib/setupPath';
import { updateUserRole } from '@/store/slices/authSlice';
import type { AppDispatch, RootState } from '@/store/store';
import type { UserRole } from '@/types/authTypes';
import { useIdTrackStatus } from '@/views/indonesia/idFlow';
import { OnboardingLanguagePicker } from '@/views/onboarding/OnboardingLanguagePicker';

const ROLE_SELECTION_COPY = {
   en: {
      errorTitle: 'Something went wrong',
      errorBody: 'Failed to save your role. Please try again.',
      title: 'How would you like to use Moodeng Credit?',
      subtitle: 'Request short-term loans, repay clearly, and build trust over time.',
      borrowerTitle: 'I want to borrow',
      borrowerBody: 'Request USDC loans and build trust through on-time repayment.',
      lenderTitle: 'I want to lend',
      lenderBody: 'Fund loan requests and earn returns by supporting trusted borrowers.',
      saving: 'One moment…',
      footerLinks: ['Privacy', 'Terms'],
      copyright: '© 2026 Moodeng Credit. All rights reserved.'
   },
   fil: {
      errorTitle: 'May nangyaring mali',
      errorBody: 'Hindi na-save ang role mo. Subukan ulit.',
      title: 'Paano mo gustong gamitin ang Moodeng Credit?',
      subtitle: 'Mag-request ng short-term loan, magbayad nang malinaw, at unti-unting bumuo ng tiwala.',
      borrowerTitle: 'Gusto kong humiram', // FIL: native check
      borrowerBody: 'Mag-request ng USDC loan at bumuo ng tiwala sa pamamagitan ng on-time na pagbabayad.',
      lenderTitle: 'Gusto kong magpahiram', // FIL: native check
      lenderBody: 'Pondohan ang mga loan request at kumita habang sinusuportahan ang mga mapagkakatiwalaang borrower.',
      saving: 'Sandali lang…',
      footerLinks: ['Privacy', 'Terms'],
      copyright: '© 2026 Moodeng Credit. Nakareserba ang lahat ng karapatan.'
   },
   id: {
      errorTitle: 'Terjadi kesalahan',
      errorBody: 'Peran kamu gagal disimpan. Coba lagi.',
      title: 'Bagaimana kamu ingin menggunakan Moodeng Credit?',
      subtitle: 'Ajukan pinjaman jangka pendek, bayar dengan jelas, dan bangun kepercayaan dari waktu ke waktu.',
      borrowerTitle: 'Aku mau meminjam',
      borrowerBody: 'Ajukan pinjaman USDC dan bangun kepercayaan lewat pembayaran tepat waktu.',
      lenderTitle: 'Aku mau meminjamkan',
      lenderBody: 'Danai permintaan pinjaman dan dapatkan imbal hasil sambil mendukung peminjam tepercaya.',
      saving: 'Sebentar…',
      footerLinks: ['Privasi', 'Ketentuan'],
      copyright: '© 2026 Moodeng Credit. Semua hak dilindungi.'
   },
   th: {
      errorTitle: 'มีบางอย่างผิดพลาด',
      errorBody: 'บันทึกบทบาทไม่สำเร็จ โปรดลองอีกครั้ง',
      title: 'คุณต้องการใช้ Moodeng Credit อย่างไร?',
      subtitle: 'ขอเงินกู้ระยะสั้น ชำระคืนอย่างโปร่งใส และสร้างความน่าเชื่อถือไปทีละขั้น',
      borrowerTitle: 'ฉันอยากกู้เงิน',
      borrowerBody: 'ขอเงินกู้ USDC และสร้างความน่าเชื่อถือผ่านการชำระคืนตรงเวลา',
      lenderTitle: 'ฉันอยากให้กู้',
      lenderBody: 'ปล่อยกู้ตามคำขอและรับผลตอบแทนจากการสนับสนุนผู้ยืมที่น่าเชื่อถือ',
      saving: 'รอสักครู่…',
      footerLinks: ['ความเป็นส่วนตัว', 'ข้อกำหนด'],
      copyright: '© 2026 Moodeng Credit. สงวนลิขสิทธิ์'
   },
   vi: {
      errorTitle: 'Có lỗi xảy ra',
      errorBody: 'Không thể lưu vai trò của bạn. Vui lòng thử lại.',
      title: 'Bạn muốn dùng Moodeng Credit như thế nào?',
      subtitle: 'Yêu cầu khoản vay ngắn hạn, trả nợ minh bạch và xây dựng niềm tin theo thời gian.',
      borrowerTitle: 'Tôi muốn vay',
      borrowerBody: 'Yêu cầu khoản vay USDC và xây dựng niềm tin nhờ trả nợ đúng hạn.',
      lenderTitle: 'Tôi muốn cho vay',
      lenderBody: 'Cấp vốn cho các yêu cầu vay và kiếm lợi nhuận bằng cách hỗ trợ những người vay đáng tin cậy.',
      saving: 'Đợi một chút…',
      footerLinks: ['Quyền riêng tư', 'Điều khoản'],
      copyright: '© 2026 Moodeng Credit. Bảo lưu mọi quyền.'
   }
} satisfies Record<
   LocaleCode,
   {
      errorTitle: string;
      errorBody: string;
      title: string;
      subtitle: string;
      borrowerTitle: string;
      borrowerBody: string;
      lenderTitle: string;
      lenderBody: string;
      saving: string;
      footerLinks: string[];
      copyright: string;
   }
>;

const FOOTER_PATHS = ['/privacy', '/terms'];

export default function RoleSelectionPage() {
   const dispatch = useDispatch<AppDispatch>();
   const navigate = useNavigate();
   const queryClient = useQueryClient();
   const user = useSelector((state: RootState) => state.auth.user);
   const { showToast } = useToast();
   const { locale } = useLocalization();
   const copy = ROLE_SELECTION_COPY[locale] ?? ROLE_SELECTION_COPY.en;
   const isAuthChecked = useSelector((state: RootState) => state.auth?.isAuthChecked);
   // The card they tapped. It is saved as soon as we know they are not on the Indonesia track; until then the tap is kept.
   const [tapped, setTapped] = useState<UserRole | null>(null);
   const saving = useRef(false);
   // Indonesia track: always a borrower, so no role picker — straight to their onboarding.
   const idTrack = useIdTrackStatus();
   const hasRole = Boolean(user?.userRole);
   const canSave = isAuthChecked && !idTrack.isLoading && !idTrack.isIndo && !hasRole;

   useEffect(() => {
      if (!tapped || saving.current) return;
      // They turned out to have a role already: their own page, and the tap changes nothing.
      if (hasRole) return setTapped(null);
      if (!canSave) return;
      saving.current = true;
      dispatch(updateUserRole(tapped))
         .unwrap()
         // The card keeps working until we know a borrower's first step: never the wallet page by a guess (setupPath.ts).
         .then(() => {
            if (tapped !== 'borrower') return WALLET_SETUP_PATH;
            // "About you" comes next (src/hooks/useFirstQuestions.ts): looked up meanwhile, so that page does not open on a loading screen.
            if (user?.id) void loadFirstQuestions(queryClient, user.id);
            return setupPath();
         })
         .then((path) => navigate(path, { replace: true }))
         .catch((err) => {
            console.error('[RoleSelection] updateUserRole failed:', err);
            showToast(TOAST_TYPES.ERROR, copy.errorTitle, copy.errorBody);
            saving.current = false;
            setTapped(null);
         });
   }, [tapped, canSave, hasRole, dispatch, navigate, showToast, copy, queryClient, user?.id]);

   // Everyone waited on an empty page for this answer. Only a phone in Indonesian still does; anyone else who turns out to be
   // on that track is sent there when it comes (the line below).
   if (idTrack.isLoading && locale === 'id') return null;
   if (idTrack.isIndo) return <Navigate to={ID_PATHS.onboarding} replace />;

   // Not while their own tap is being saved: that goes to its own next page.
   if (user?.userRole && !tapped) {
      const home = user.userRole === 'lender' ? '/lender/dashboard' : user.userRole === 'affiliate' ? '/affiliate' : '/dashboard';
      return <Navigate to={home} replace />;
   }
   // Signed up from an affiliate /partner link: finish there (no role picker).
   const parkedInvite = readParkedAffiliateInvite();
   if (parkedInvite) return <Navigate to={partnerPath(parkedInvite)} replace />;

   return (
      <div className="min-h-screen bg-white dark:bg-[#100d17] flex flex-col max-w-[440px] mx-auto px-5">
         <div className="flex flex-col flex-1 justify-between py-4">
            <div className="flex flex-col gap-5">
               <div className="flex items-start justify-between gap-3">
                  <img src="/hippos/role-selection.png" alt="" className="h-[136px] w-[155px] min-w-0 object-contain object-left-top" />
                  <OnboardingLanguagePicker />
               </div>

               <div className="flex flex-col gap-1">
                  <h1 className="text-[34px] font-semibold leading-[1.2] tracking-[-0.04em] text-md-heading dark:text-white">
                     {copy.title}
                  </h1>
                  <p className="text-md-b1 text-md-neutral-700 dark:text-md-neutral-500 tracking-[-0.02em]">{copy.subtitle}</p>
               </div>

               <div className="flex flex-col gap-3">
                  <RoleCard
                     body={copy.borrowerBody}
                     busy={tapped === 'borrower'}
                     isMain
                     locked={tapped !== null}
                     onTap={() => setTapped('borrower')}
                     saving={copy.saving}
                     title={copy.borrowerTitle}
                  />
                  <RoleCard
                     body={copy.lenderBody}
                     busy={tapped === 'lender'}
                     locked={tapped !== null}
                     onTap={() => setTapped('lender')}
                     saving={copy.saving}
                     title={copy.lenderTitle}
                  />
               </div>
            </div>

            <div className="flex flex-col gap-4 items-center py-4">
               <div className="w-full border-t border-md-neutral-500 dark:border-white/10" />
               <div className="flex gap-5 text-md-b2 text-md-neutral-1500 dark:text-md-neutral-800 tracking-[-0.02em]">
                  {copy.footerLinks.map((link, i) => (
                     <Link className="flex min-h-[44px] items-center underline underline-offset-4" key={link} to={FOOTER_PATHS[i]}>
                        {link}
                     </Link>
                  ))}
               </div>
               <p className="text-[12px] text-md-neutral-1500 dark:text-md-neutral-800 tracking-[-0.02em] leading-[18px]">
                  {copy.copyright}
               </p>
            </div>
         </div>
      </div>
   );
}

/** One tap: it saves the role and goes on. */
function RoleCard({
   title,
   body,
   saving,
   busy,
   locked,
   isMain = false,
   onTap
}: {
   title: string;
   body: string;
   saving: string;
   busy: boolean;
   locked: boolean;
   isMain?: boolean;
   onTap: () => void;
}) {
   return (
      <button
         aria-busy={busy}
         className={`flex w-full items-center gap-3 rounded-[16px] p-4 text-left transition duration-150 active:scale-[0.985] disabled:cursor-default ${
            isMain
               ? 'bg-md-primary-1200 text-white'
               : 'border border-md-neutral-600 bg-md-neutral-100 text-md-heading dark:border-white/15 dark:bg-white/5 dark:text-white'
         } ${locked && !busy ? 'opacity-50' : ''}`}
         disabled={locked}
         onClick={onTap}
         type="button"
      >
         <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-md-h5 font-semibold tracking-[-0.03em]">{title}</span>
            <span
               aria-live="polite"
               className={`text-[15px] leading-[21px] ${isMain ? 'text-white/90' : 'text-[#45556c] dark:text-[#c8b8e8]'}`}
            >
               {busy ? saving : body}
            </span>
         </span>
         {busy ? (
            <Loader2 aria-hidden="true" className="size-6 shrink-0 animate-spin motion-reduce:animate-none" />
         ) : (
            <ChevronRight aria-hidden="true" className="size-6 shrink-0" />
         )}
      </button>
   );
}
