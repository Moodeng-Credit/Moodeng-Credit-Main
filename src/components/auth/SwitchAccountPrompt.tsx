import type { JSX } from 'react';

import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import type { LocaleCode } from '@/i18n/translations';

type SwitchCopy = { title: string; lines: Array<[string, string]>; go: string; cancel: string };

// "Switch account?" in the reader's language. Each line is [before the account name, after it].
const SWITCH_COPY: Record<LocaleCode, SwitchCopy> = {
   en: {
      title: 'Switch account?',
      lines: [['You’re signed in to another account here. Continuing signs you in as ', ' instead.']],
      go: 'Continue',
      cancel: 'Cancel'
   },
   fil: {
      title: 'Lumipat ng account?',
      lines: [['Naka-sign in ka sa ibang account dito. Kapag nagpatuloy ka, masa-sign in ka bilang ', '.']],
      go: 'Magpatuloy',
      cancel: 'Cancel'
   },
   id: {
      title: 'Ganti akun?',
      lines: [['Kamu sedang masuk dengan akun lain. Kalau lanjut, kamu akan keluar dan masuk sebagai ', '.']],
      go: 'Lanjut',
      cancel: 'Batal'
   },
   th: {
      title: 'เปลี่ยนบัญชีไหม?',
      lines: [['ที่นี่คุณเข้าสู่ระบบด้วยบัญชีอื่นอยู่ หากดำเนินการต่อ คุณจะเข้าสู่ระบบด้วยบัญชี ', ' แทน']],
      go: 'ดำเนินการต่อ',
      cancel: 'ยกเลิก'
   },
   vi: {
      title: 'Chuyển tài khoản?',
      lines: [['Bạn đang đăng nhập bằng một tài khoản khác ở đây. Nếu tiếp tục, bạn sẽ chuyển sang tài khoản ', '.']],
      go: 'Tiếp tục',
      cancel: 'Hủy'
   }
};

/** Telegram: English keeps the Indonesian beside it, people arrive there from the Indonesian bot. */
const EN_WITH_INDONESIAN: SwitchCopy = {
   title: 'Ganti akun? · Switch account?',
   lines: [['Kamu sedang masuk dengan akun lain. Lanjut akan keluar dan masuk sebagai ', '.'], ...SWITCH_COPY.en.lines],
   go: 'Lanjut · Continue',
   cancel: 'Batal · Cancel'
};

type SwitchAccountPromptProps = {
   /** The account they would be signed in to: an email, or @name. */
   who: string;
   onContinue: () => void;
   onCancel: () => void;
   withIndonesian?: boolean;
};

/** Shown before this browser moves from the account it is signed in to, to another one. */
export function SwitchAccountPrompt({ who, onContinue, onCancel, withIndonesian = false }: SwitchAccountPromptProps): JSX.Element {
   const locale = useOptionalLocalization()?.locale ?? 'en';
   const own = SWITCH_COPY[locale] ?? SWITCH_COPY.en;
   const copy = withIndonesian && own === SWITCH_COPY.en ? EN_WITH_INDONESIAN : own;
   return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center" data-i18n-skip="">
         <p className="text-lg font-semibold">{copy.title}</p>
         <p className="ph-no-capture text-sm text-gray-600" data-clarity-mask="true">
            {copy.lines.map(([before, after]) => (
               <span className="block" key={before}>
                  {before}
                  {who}
                  {after}
               </span>
            ))}
         </p>
         <div className="flex gap-3">
            <button type="button" className="rounded-xl bg-[#6010D2] px-4 py-2 text-sm font-semibold text-white" onClick={onContinue}>
               {copy.go}
            </button>
            <button type="button" className="rounded-xl border px-4 py-2 text-sm font-semibold" onClick={onCancel}>
               {copy.cancel}
            </button>
         </div>
      </div>
   );
}
