import { useState } from 'react';

import { Loader2 } from 'lucide-react';
import posthog from 'posthog-js';

import { NO_PLACE, type PayPlace, PayPlacePicker, placeAccount, placeBad, placeReady } from '@/components/aboutYou/PayPlacePicker';

import { type LocaleCode, resolveLocaleCode } from '@/i18n/translations';
import { accountName, changePayAccount, PAY_WHERE, payRouteAsksFrom } from '@/lib/payRoute';

// FIL: NEEDS A NATIVE SPEAKER CHECK.
const COPY = {
   en: { open: (account: string) => `Not ${account}? Change it`, save: 'Save', close: 'Back', error: 'Couldn\u2019t save. Try again.' },
   fil: { open: (account: string) => `Hindi ${account}? Baguhin`, save: 'I-save', close: 'Bumalik', error: 'Hindi na-save. Subukan ulit.' }
};
/** The other languages read COPY.en, translated on the page; the page can't translate a sentence built around a bank's name. */
const OPEN: Partial<Record<LocaleCode, (account: string) => string>> = {
   id: (account) => `Bukan ${account}? Ubah`,
   th: (account) => `ไม่ใช่ ${account} ใช่ไหม? เปลี่ยน`,
   vi: (account) => `Không phải ${account}? Đổi lại`
};

const track = (action: string, extra?: Record<string, unknown>) => {
   try {
      posthog.capture('pay_account_change', { action, ...extra });
   } catch {
      // Analytics must never block the step.
   }
};

/**
 * "Not BPI? Change it": under an ask for the history of the account they named on the "How do you get paid?" card, which
 * shows only once. One small link; opened, the same picker as on the card, without cash (the papers row has its own link
 * for that). Saved, then the server looks in the histories it already holds, so a history they sent before is not asked
 * for again. The team sees both accounts.
 */
export default function PayAccountChange({
   account,
   lang,
   place,
   onChanged,
   onBusy,
   preview = false
}: {
   /** The account we ask for now. */
   account: string;
   lang: 'en' | 'fil';
   place: 'card' | 'loan_papers';
   /** Saved: the new account, and the first day its history must show (null = nothing more to send). */
   onChanged: (account: string, from: string | null) => void | Promise<void>;
   onBusy?: (busy: boolean) => void;
   /** Dev preview: no calls. */
   preview?: boolean;
}) {
   const copy = COPY[lang];
   const reads = lang === 'fil' ? 'fil' : (resolveLocaleCode(document.documentElement.lang) ?? 'en');
   const [open, setOpen] = useState(false);
   const [picked, setPicked] = useState<PayPlace>(NO_PLACE);
   const [tried, setTried] = useState(false);
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState(false);
   // Not cash, and not the wallet they say it is not.
   const options = PAY_WHERE.filter((w) => w !== 'cash' && (w === 'bank' || accountName({ where: w, account: null }) !== account));

   const save = async () => {
      if (busy || !placeReady(picked) || !picked.where) return;
      if (placeBad(picked)) return setTried(true);
      const name = accountName({ where: picked.where, account: placeAccount(picked) });
      if (!name) return;
      setBusy(true);
      onBusy?.(true);
      setFailed(false);
      const ok = preview || (await changePayAccount(picked.where, placeAccount(picked)));
      // Never which bank.
      track(ok ? 'saved' : 'failed', { place, where: picked.where });
      const from = ok && !preview ? await payRouteAsksFrom() : null;
      if (ok) await onChanged(name, from);
      else setFailed(true);
      setBusy(false);
      onBusy?.(false);
      if (!ok) return;
      setOpen(false);
      setPicked(NO_PLACE);
      setTried(false);
   };

   const link = 'self-center text-[14px] font-semibold text-[#7b6b8c] underline underline-offset-2 dark:text-[#b9abcc]';
   if (!open)
      return (
         <button
            className={`ph-no-capture min-h-[44px] ${link}`}
            data-clarity-mask="true"
            data-testid="pay-account-change"
            onClick={() => {
               track('opened', { place });
               setOpen(true);
            }}
            type="button"
         >
            {(OPEN[reads] ?? copy.open)(account)}
         </button>
      );
   return (
      <div className="ph-no-capture flex flex-col gap-3 pt-1" data-clarity-mask="true" data-testid="pay-account-picker">
         <PayPlacePicker
            lang={lang}
            notBank={account}
            onChange={(next) => {
               setPicked(next);
               setTried(false);
            }}
            options={options}
            tried={tried}
            value={picked}
         />
         {failed ? (
            <p className="text-center text-[14px] font-semibold text-[#c2410c]" role="alert">
               {copy.error}
            </p>
         ) : null}
         <button
            className="flex min-h-[48px] items-center justify-center rounded-[14px] bg-[#6b55f7] px-5 text-[16px] font-bold text-white disabled:opacity-40"
            data-testid="pay-account-save"
            disabled={busy || !placeReady(picked)}
            onClick={() => void save()}
            type="button"
         >
            {busy ? <Loader2 aria-hidden="true" className="animate-spin" size={18} /> : copy.save}
         </button>
         <button className={`min-h-[44px] ${link}`} disabled={busy} onClick={() => setOpen(false)} type="button">
            {copy.close}
         </button>
      </div>
   );
}
