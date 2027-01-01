import { useEffect, useRef, useState } from 'react';

import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';

import { useToast } from '@/components/ToastSystem/hooks/useToast';
import { TOAST_TYPES } from '@/components/ToastSystem/types';

import { useIsBorrower } from '@/hooks/useIsBorrower';

import { type LocaleCode, useLocalization } from '@/i18n';
import { freshFundedLoan } from '@/lib/bottomNavCashOut';
import { copyTextFromTap } from '@/lib/inAppHandoff';
import { useUsdcRate } from '@/lib/useUsdcRate';
import { type LoanToRepay, repaySlot, trackWalletMoneyIn, useLoanToRepay, useRepaySlot } from '@/lib/walletMoneyIn';
import { getBaseWalletLockStatus } from '@/lib/walletProvider';
import type { RootState } from '@/store/store';
import ExportInstantWalletKey from '@/views/account/ExportInstantWalletKey';
import ParcelFilm from '@/views/account/ParcelFilm';
import { useWalletUsdc } from '@/views/account/useWalletUsdc';

// The borrower's "money home" — a GCash/Atome-style balance card, deliberately NOT a
// crypto wallet screen. Big balance up top, one plain action (Cash out — Repay lives on the
// nav bar, not here), and the crypto plumbing (address, export key) tucked under a quiet
// "Wallet details" fold for the rare user who needs it. Non-crypto borrowers should read this
// as "here's my money", not "here's my Ethereum account".
//
// Instant-wallet only: a Base Account borrower manages money in their own wallet app, so we
// don't front a balance card for them. Once the instant wallet is on, this card IS the wallet
// UI and no Base-wallet affordances should appear anywhere.

type WalletCopy = {
   availableBalance: string;
   subtitle: string;
   emptySubtitle: string;
   moneyArrivedTitle: string;
   moneyArrivedBody: string;
   cashOut: string;
   addMoney: string;
   done: string;
   details: string;
   instantWallet: string;
   walletType: string;
   address: string;
   copyAddress: string;
   copied: string;
   copyFailed: string;
   copyManually: string;
   baseOnly: string;
   repay: string;
};

const WALLET_COPY: Record<LocaleCode, WalletCopy> = {
   en: {
      availableBalance: 'Available balance',
      subtitle: 'Money you receive lands here.',
      emptySubtitle: 'When a moo-lender funds you, the money appears here.',
      moneyArrivedTitle: 'Money arrived',
      moneyArrivedBody: 'landed in your wallet',
      cashOut: 'Cash out',
      addMoney: 'Add money',
      done: 'Done',
      details: 'Wallet details',
      instantWallet: 'Instant Wallet',
      walletType: 'Wallet type',
      address: 'Wallet address',
      copyAddress: 'Copy',
      copied: 'Address copied',
      copyFailed: 'Copy failed',
      copyManually: 'Press and hold the address to copy it.',
      baseOnly: 'Base network only',
      repay: 'Repay'
   },
   fil: {
      availableBalance: 'Available na balance',
      subtitle: 'Dito napupunta ang perang natatanggap mo.',
      emptySubtitle: 'Kapag pinondohan ka ng moo-lender, dito lalabas ang pera.',
      moneyArrivedTitle: 'May dumating na pera',
      moneyArrivedBody: 'ay pumasok sa wallet mo',
      cashOut: 'Mag-cash out',
      addMoney: 'Magdagdag ng pera',
      done: 'Tapos na',
      details: 'Mga detalye ng wallet',
      instantWallet: 'Instant Wallet',
      walletType: 'Uri ng wallet',
      address: 'Address ng wallet',
      copyAddress: 'Kopyahin',
      copied: 'Nakopya ang address',
      copyFailed: 'Hindi nakopya',
      copyManually: 'Pindutin nang matagal ang address para kopyahin.',
      baseOnly: 'Base network lang',
      repay: 'Magbayad'
   },
   id: {
      availableBalance: 'Saldo tersedia',
      subtitle: 'Uang yang kamu terima masuk ke sini.',
      emptySubtitle: 'Saat moo-lender mendanaimu, uangnya muncul di sini.',
      moneyArrivedTitle: 'Uang masuk',
      moneyArrivedBody: 'masuk ke dompetmu',
      cashOut: 'Cairkan dana',
      addMoney: 'Tambah dana',
      done: 'Selesai',
      details: 'Detail dompet',
      instantWallet: 'Instant Wallet',
      walletType: 'Jenis dompet',
      address: 'Alamat dompet',
      copyAddress: 'Salin',
      copied: 'Alamat disalin',
      copyFailed: 'Gagal menyalin',
      copyManually: 'Tekan lama alamatnya untuk menyalin.',
      baseOnly: 'Hanya jaringan Base',
      repay: 'Bayar'
   },
   th: {
      availableBalance: 'ยอดคงเหลือที่ใช้ได้',
      subtitle: 'เงินที่คุณได้รับจะเข้ามาที่นี่',
      emptySubtitle: 'เมื่อผู้ให้กู้ปล่อยกู้ให้คุณ เงินจะแสดงที่นี่',
      moneyArrivedTitle: 'เงินเข้าแล้ว',
      moneyArrivedBody: 'เข้ากระเป๋าเงินของคุณ',
      cashOut: 'ถอนเป็นเงินสด',
      addMoney: 'เติมเงิน',
      done: 'เสร็จสิ้น',
      details: 'รายละเอียดกระเป๋าเงิน',
      instantWallet: 'Instant Wallet',
      walletType: 'ประเภทกระเป๋าเงิน',
      address: 'ที่อยู่กระเป๋าเงิน',
      copyAddress: 'คัดลอก',
      copied: 'คัดลอกที่อยู่แล้ว',
      copyFailed: 'คัดลอกไม่สำเร็จ',
      copyManually: 'กดค้างที่ที่อยู่เพื่อคัดลอก',
      baseOnly: 'เครือข่าย Base เท่านั้น',
      repay: 'ชำระคืน'
   },
   vi: {
      availableBalance: 'Số dư khả dụng',
      subtitle: 'Tiền bạn nhận được sẽ vào đây.',
      emptySubtitle: 'Khi người cho vay cấp vốn cho bạn, tiền sẽ hiện ở đây.',
      moneyArrivedTitle: 'Tiền đã đến',
      moneyArrivedBody: 'đã vào ví của bạn',
      cashOut: 'Rút tiền',
      addMoney: 'Nạp tiền',
      done: 'Xong',
      details: 'Chi tiết ví',
      instantWallet: 'Instant Wallet',
      walletType: 'Loại ví',
      address: 'Địa chỉ ví',
      copyAddress: 'Sao chép',
      copied: 'Đã sao chép địa chỉ',
      copyFailed: 'Không sao chép được',
      copyManually: 'Nhấn giữ địa chỉ để sao chép.',
      baseOnly: 'Chỉ mạng Base',
      repay: 'Trả nợ'
   }
};

const shortenAddress = (address: string) => (address.length > 12 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address);

const formatUsd = (value: number) => value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// DEV-only: lets the /account-wallet-preview route render the real card with mock data,
// so the design can be reviewed without a logged-in, wallet-locked borrower. No effect in prod.
type WalletBalanceCardProps = {
   previewAddress?: string;
   previewBalance?: number;
   previewIsInstant?: boolean;
   /** Preview only: pretend the borrower does (true) or doesn't (false) owe on a loan, or that loans aren't read yet. */
   previewOwes?: boolean | 'unknown';
   /** Preview only: the loan was just funded; the parcel opens now (new) or was opened before (seen). */
   previewParcel?: 'new' | 'seen';
   /** Something is open over the card, or may open in a moment: the parcel waits with opening. */
   parcelWaits?: boolean;
   /** The parcel is about to open or is opening (true), or no longer (false). */
   onParcelBusy?: (busy: boolean) => void;
};

export default function WalletBalanceCard({
   previewAddress,
   previewBalance,
   previewIsInstant,
   previewOwes,
   previewParcel,
   parcelWaits = false,
   onParcelBusy
}: WalletBalanceCardProps = {}) {
   const navigate = useNavigate();
   const { locale } = useLocalization();
   const { showToast } = useToast();
   const user = useSelector((state: RootState) => state.auth.user);
   const [showDetails, setShowDetails] = useState(false);
   const [justCopied, setJustCopied] = useState(false);
   // Copy refused by this browser: show the full address as selectable text (and select it) so they can copy it by hand.
   const [copyRefused, setCopyRefused] = useState(false);
   const detailsAddressRef = useRef<HTMLSpanElement | null>(null);
   const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

   const copy = WALLET_COPY[locale];
   const walletLock = getBaseWalletLockStatus(user);
   const address = previewAddress ?? walletLock.address;
   const isInstant = previewAddress ? Boolean(previewIsInstant) : walletLock.isConfirmedOpenfort;
   // Money in while a loan is open pays the loan, so for anyone who owes it goes through /repay (app picker, picture
   // steps, the Base quiz and game). See src/lib/walletMoneyIn.ts. "Add money" shows only when we know they owe (it
   // opens /repay); with no loan there is nothing to add money for. The address copy in Wallet details works only when
   // we know they don't owe; owing or not known yet, that row sends them to /repay instead.
   const liveOwes = useLoanToRepay();
   const isPreview = previewAddress !== undefined;
   const owes: LoanToRepay = isPreview ? (previewOwes === 'unknown' ? 'unknown' : previewOwes ? 'yes' : 'no') : liveOwes;
   // Button row only: while loans are still being read, Repay's place is held so Cash out doesn't move when it arrives.
   const liveSlot = useRepaySlot(owes);
   const slot = isPreview ? repaySlot(owes, { readFailed: false, lastSeen: null }) : liveSlot;

   // GCash-minded borrowers think in pesos — show the ≈₱ equivalent under the USDC number.
   const phpRate = useUsdcRate('php');

   const { balance: liveBalance, isLoading, reader } = useWalletUsdc(isPreview ? null : (address ?? null));
   const balance = isPreview ? (previewBalance ?? 0) : liveBalance;

   // The loan money is here: funded in the last 24 hours (the rule of the "Cash out" tab) and still in the wallet. Never from
   // a balance that went up: money they add to repay is not cheered.
   const isBorrower = useIsBorrower();
   const loans = useSelector((state: RootState) => state.loans?.loans.gloans);
   const liveFreshLoan = isBorrower ? freshFundedLoan(loans || [], user?.id) : null;
   const freshLoanId = isPreview ? (previewParcel ? 'preview' : null) : (liveFreshLoan?.id ?? null);
   const parcelLoanId = !isLoading && balance != null && balance >= 0.01 ? freshLoanId : null;

   // "Money arrived" moment: compare against the last balance this device saw for this
   // address, and celebrate an increase — the GCash "may pera ka na" ping. Stored locally
   // so it fires once per arrival, on whichever screen mounts the card first.
   useEffect(() => {
      if (previewAddress !== undefined || balance == null || !address || !isInstant) return;
      const key = `wallet_last_balance_${address.toLowerCase()}`;
      let last: number | null = null;
      try {
         const raw = localStorage.getItem(key);
         last = raw == null ? null : Number(raw);
      } catch {
         return;
      }
      try {
         localStorage.setItem(key, String(balance));
      } catch {
         /* ignore */
      }
      if (last != null && Number.isFinite(last) && balance > last + 0.009) {
         const delta = balance - last;
         const php = delta * phpRate.value;
         showToast(
            TOAST_TYPES.SUCCESS,
            copy.moneyArrivedTitle,
            `+${formatUsd(delta)} USDC (≈ ₱${php.toLocaleString(undefined, { maximumFractionDigits: 0 })}) ${copy.moneyArrivedBody}`
         );
      }
   }, [balance, address, isInstant, previewAddress, phpRate.value, showToast, copy.moneyArrivedTitle, copy.moneyArrivedBody]);

   // Clear the "Copied ✓" reset timer if the card unmounts before it fires.
   useEffect(
      () => () => {
         if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      },
      []
   );

   // Instant wallet only. No wallet → the Account header's "Set up wallet" button handles it;
   // Base Account borrowers manage money in their own wallet app, so no card for them either.
   if (!address || !isInstant) return null;

   // Some phone browsers refuse navigator.clipboard (George's Android browser, 2026-12-05: "Copy failed" on Add money).
   // copyTextFromTap tries the old copy command first, then the clipboard API, and says whether anything was copied.
   const selectAddressText = (el: HTMLSpanElement | null) => {
      if (!el || typeof window === 'undefined') return;
      const selection = window.getSelection();
      if (!selection) return;
      selection.removeAllRanges();
      const range = document.createRange();
      range.selectNodeContents(el);
      selection.addRange(range);
   };

   const copyAddress = async () => {
      const result = await copyTextFromTap(address);
      trackWalletMoneyIn('wallet_address_copy', { where: 'wallet_details', ok: result.ok, method: result.method });
      if (result.ok) {
         setCopyRefused(false);
         showToast(TOAST_TYPES.SUCCESS, copy.copied, '');
         // Inline confirmation on the button itself, on top of the toast.
         setJustCopied(true);
         if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
         copiedTimerRef.current = setTimeout(() => setJustCopied(false), 1500);
         return;
      }
      setCopyRefused(true);
      showToast(TOAST_TYPES.ERROR, copy.copyFailed, copy.copyManually);
      // Select the full address once it's on screen, so the phone's own Copy menu is one tap away.
      setTimeout(() => selectAddressText(detailsAddressRef.current), 0);
   };

   const subtitle = balance != null && balance > 0 ? copy.subtitle : copy.emptySubtitle;
   // The film's height; it is 160 wide for 216 high. A long number ("150.00"): small, under the number's row.
   const isLongNumber = balance != null && formatUsd(balance).length >= 6;
   const parcelSize = isLongNumber ? '[--parcel:72px]' : '[--parcel:104px] max-[349px]:[--parcel:88px]';
   const besideParcel = 'pr-[calc(var(--parcel)*0.741+8px)]';

   return (
      <div className="flex flex-col">
         {reader}
         {/* Balance hero — reads as "here's your money", GCash/Atome style. */}
         <div className="relative z-10 rounded-[20px] bg-gradient-to-br from-[#7B5FFF] to-[#6010D2] p-5 text-white shadow-[0_14px_40px_rgba(96,16,210,0.28)]"
            onClick={(event) => {
               // A tap on the card itself opens what "Details" opens.
               if (!(event.target as Element).closest('button, a')) setShowDetails(true);
            }}
         >
            <div className="flex items-center justify-between gap-3">
               <p className="text-md-b3 font-medium text-white/80">{copy.availableBalance}</p>
               {/* Wallet details — the crypto plumbing, kept to a quiet pill in the card's corner so
                   it never fronts a non-crypto borrower or adds height under the card. */}
               <button
                  type="button"
                  onClick={() => setShowDetails(true)}
                  aria-haspopup="dialog"
                  className="relative -my-1 rounded-full before:absolute before:-inset-x-2 before:-inset-y-[9px] before:content-[''] bg-white/15 px-3 py-1 text-md-b3 font-semibold text-white/90 transition duration-150 hover:bg-white/25 active:scale-95"
               >
                  {copy.details}
               </button>
            </div>
            <div className={`relative ${parcelLoanId ? parcelSize : ''}`}>
               <div className="mt-1 flex items-baseline gap-1">
                  <span className="text-[40px] font-bold leading-none tracking-[-0.02em]">
                     {balance == null && isLoading ? (
                        // As wide as "15.00": "USDC" beside it does not move when the number comes.
                        <span aria-label="—" className="inline-block h-[28px] w-[96px] animate-pulse rounded-[8px] bg-white/20 motion-reduce:animate-none" role="img" />
                     ) : (
                        formatUsd(balance ?? 0)
                     )}
                  </span>
                  <span className="text-md-b1 font-semibold text-white/80">USDC</span>
               </div>
               {/* The same height before the balance is read, with money and without: the buttons below stay put. */}
               <div className="flow-root min-h-[51px]">
                  {balance != null && balance > 0 ? (
                     <p className={`mt-1 text-md-b2 font-semibold text-white/90 ${parcelLoanId ? besideParcel : ''}`}>
                        ≈ ₱{(balance * phpRate.value).toLocaleString(undefined, { maximumFractionDigits: 0 })}
                     </p>
                  ) : null}
                  {parcelLoanId ? (
                     // Less room beside the film, so the line may break in two. It keeps the height it has without the film (the
                     // hidden copy), and two lines sit around the same middle: nothing under it moves.
                     <div className="relative mt-2 text-md-b3 font-medium text-white/70">
                        <p aria-hidden="true" className="invisible">
                           {subtitle}
                        </p>
                        <p className={`absolute inset-x-0 top-1/2 -translate-y-1/2 leading-[15px] ${besideParcel}`}>{subtitle}</p>
                     </div>
                  ) : (
                     <p className="mt-2 text-md-b3 font-medium text-white/70">{subtitle}</p>
                  )}
               </div>
               {parcelLoanId ? (
                  // Down into the gap above the buttons, so its top stays under the "Details" pill (a long number: under the digits).
                  <span
                     aria-hidden="true"
                     className={`pointer-events-none absolute right-0 ${isLongNumber ? '-bottom-4' : '-bottom-3.5'}`}
                     data-testid="wallet-parcel"
                  >
                     <ParcelFilm
                        key={parcelLoanId}
                        loanId={parcelLoanId}
                        onBusy={onParcelBusy}
                        preview={previewParcel}
                        waits={parcelWaits || showDetails}
                     />
                  </span>
               ) : null}
            </div>

            {/* Money in / money out — the two GCash verbs. Repay only while a loan is open: it opens /repay. Its place
                is held while loans are still being read (Account), so Cash out never shifts under a finger. */}
            <div className={`mt-4 grid gap-3 ${slot === 'none' ? 'grid-cols-1' : 'grid-cols-2'}`}>
               {slot === 'placeholder' ? (
                  <span
                     aria-hidden="true"
                     className="animate-pulse rounded-[14px] border border-white/20 bg-white/10 px-4 py-3 text-md-b1 font-semibold"
                     data-testid="wallet-repay-placeholder"
                  >
                     &nbsp;
                  </span>
               ) : null}
               {slot === 'button' ? (
                  <button
                     type="button"
                     onClick={() => {
                        trackWalletMoneyIn('add_money_tap', { to: '/repay' });
                        navigate('/repay');
                     }}
                     className="rounded-[14px] border border-white/40 bg-white/10 px-4 py-3 text-md-b1 font-semibold text-white transition-all duration-150 hover:bg-white/20 active:scale-[0.98]"
                     data-testid="wallet-add-money"
                  >
                     {/* Shown only while they owe, so it says what it does (owner 2026-12-05: "it should just say Repay"). */}
                     {copy.repay}
                  </button>
               ) : null}
               <button
                  type="button"
                  onClick={() => navigate('/withdraw')}
                  className="rounded-[14px] bg-white px-4 py-3 text-md-b1 font-semibold text-md-primary-1200 transition-all duration-150 hover:brightness-95 active:scale-[0.98]"
               >
                  {copy.cashOut}
               </button>
            </div>
         </div>

         {/* Wallet details sheet. */}
         {showDetails ? (
            <div
               className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center sm:px-5"
               onClick={() => setShowDetails(false)}
            >
               <div
                  role="dialog"
                  aria-modal="true"
                  aria-label={copy.details}
                  className="flex w-full max-w-[440px] flex-col overflow-hidden rounded-t-[24px] bg-white sm:rounded-[24px] dark:bg-[#1a1425]"
                  onClick={(e) => e.stopPropagation()}
               >
                  <div className="flex items-center justify-between border-b border-md-neutral-400 px-md-5 py-md-3">
                     <h2 className="text-md-h5 font-semibold text-md-heading dark:text-white">{copy.details}</h2>
                     <button type="button" onClick={() => setShowDetails(false)} className="text-md-b1 font-semibold text-md-primary-900">
                        {copy.done}
                     </button>
                  </div>
                  <div className="flex flex-col gap-md-3 px-md-5 py-md-4 pb-[calc(env(safe-area-inset-bottom,0px)+20px)]">
                     <div className="flex items-center justify-between gap-3">
                        <span className="text-md-b3 font-medium text-md-neutral-700">{copy.walletType}</span>
                        <span className="text-md-b2 font-semibold text-md-heading">{copy.instantWallet}</span>
                     </div>
                     <div className="flex items-center justify-between gap-3">
                        <span className="flex flex-col items-start gap-1">
                           <span className="text-md-b3 font-medium text-md-neutral-700">{copy.address}</span>
                           <span
                              className="rounded-full bg-[#fff4d6] px-2 py-0.5 text-[12px] font-bold text-[#7a4b00]"
                              data-testid="wallet-base-only"
                           >
                              {copy.baseOnly}
                           </span>
                        </span>
                        {owes === 'no' ? (
                           <button
                              type="button"
                              onClick={() => void copyAddress()}
                              className="flex items-center gap-1.5 text-md-b2 font-semibold text-md-heading"
                              title={justCopied ? copy.copied : copy.copyAddress}
                           >
                              <span className="font-mono">{shortenAddress(address)}</span>
                              <span
                                 className="h-4 w-4 bg-md-primary-1200 dark:bg-md-primary-500"
                                 style={{
                                    WebkitMaskImage: `url('${justCopied ? '/icons/check-fill.svg' : '/icons/copy.svg'}')`,
                                    maskImage: `url('${justCopied ? '/icons/check-fill.svg' : '/icons/copy.svg'}')`,
                                    WebkitMaskRepeat: 'no-repeat',
                                    maskRepeat: 'no-repeat',
                                    WebkitMaskPosition: 'center',
                                    maskPosition: 'center',
                                    WebkitMaskSize: 'contain',
                                    maskSize: 'contain'
                                 }}
                              />
                           </button>
                        ) : (
                           <span className="flex items-center gap-3">
                              <span className="font-mono text-md-b2 font-semibold text-md-heading">{shortenAddress(address)}</span>
                              <button
                                 type="button"
                                 onClick={() => {
                                    trackWalletMoneyIn('wallet_address_to_repay', { where: 'wallet_details', owes });
                                    navigate('/repay');
                                 }}
                                 className="rounded-md-pill bg-md-primary-1200 px-3 py-1.5 text-md-b3 font-semibold text-white"
                                 data-testid="wallet-details-repay"
                              >
                                 {copy.repay}
                              </button>
                           </span>
                        )}
                     </div>
                     {copyRefused && owes === 'no' ? (
                        <span
                           ref={detailsAddressRef}
                           className="block select-all break-all rounded-[10px] bg-md-neutral-200 px-3 py-2 font-mono text-md-b2 font-semibold text-md-heading"
                           data-testid="wallet-address-full"
                        >
                           {address}
                        </span>
                     ) : null}
                     {isInstant ? (
                        <div className="pt-1">
                           <ExportInstantWalletKey />
                        </div>
                     ) : null}
                  </div>
               </div>
            </div>
         ) : null}
      </div>
   );
}
