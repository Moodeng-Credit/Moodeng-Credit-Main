import { useEffect, useRef, useState } from 'react';

import { useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { erc20Abi } from 'viem';
import { useReadContract } from 'wagmi';

import { useToast } from '@/components/ToastSystem/hooks/useToast';
import { TOAST_TYPES } from '@/components/ToastSystem/types';

import { ALLOWED_CHAIN_ID, BASE_USDC_ADDRESS } from '@/config/wagmiConfig';
import { type LocaleCode, useLocalization } from '@/i18n';
import { copyTextFromTap } from '@/lib/inAppHandoff';
import { useUsdcRate } from '@/lib/useUsdcRate';
import { getBaseWalletLockStatus } from '@/lib/walletProvider';
import type { RootState } from '@/store/store';
import ExportInstantWalletKey from '@/views/account/ExportInstantWalletKey';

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
   addMoneyStep1: string;
   addMoneyStep2: string;
   addMoneyStep3: string;
   addMoneySafety: string;
   done: string;
   details: string;
   instantWallet: string;
   walletType: string;
   address: string;
   copyAddress: string;
   copied: string;
   copyFailed: string;
   copyManually: string;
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
      addMoneyStep1: 'Buy USDC in GCash (GCrypto), Coins.ph (temporarily paused), or the exchange you use.',
      addMoneyStep2: 'Send it to your wallet address below — choose the Base network.',
      addMoneyStep3: 'It shows up in your balance in about a minute.',
      addMoneySafety: 'Only you can move this money.',
      done: 'Done',
      details: 'Wallet details',
      instantWallet: 'Instant Wallet',
      walletType: 'Wallet type',
      address: 'Wallet address',
      copyAddress: 'Copy',
      copied: 'Address copied',
      copyFailed: 'Copy failed',
      copyManually: 'Press and hold the address to copy it.'
   },
   fil: {
      availableBalance: 'Available na balance',
      subtitle: 'Dito napupunta ang perang natatanggap mo.',
      emptySubtitle: 'Kapag pinondohan ka ng moo-lender, dito lalabas ang pera.',
      moneyArrivedTitle: 'May dumating na pera',
      moneyArrivedBody: 'ay pumasok sa wallet mo',
      cashOut: 'Mag-cash out',
      addMoney: 'Magdagdag ng pera',
      addMoneyStep1: 'Bumili ng USDC sa GCash (GCrypto), Coins.ph (pansamantalang naka-pause), o exchange na gamit mo.',
      addMoneyStep2: 'Ipadala ito sa wallet address mo sa ibaba — piliin ang Base network.',
      addMoneyStep3: 'Lalabas ito sa balance mo sa loob ng mga isang minuto.',
      addMoneySafety: 'Ikaw lang ang makakagalaw ng perang ito.',
      done: 'Tapos na',
      details: 'Mga detalye ng wallet',
      instantWallet: 'Instant Wallet',
      walletType: 'Uri ng wallet',
      address: 'Address ng wallet',
      copyAddress: 'Kopyahin',
      copied: 'Nakopya ang address',
      copyFailed: 'Hindi nakopya',
      copyManually: 'Pindutin nang matagal ang address para kopyahin.'
   },
   id: {
      availableBalance: 'Saldo tersedia',
      subtitle: 'Uang yang kamu terima masuk ke sini.',
      emptySubtitle: 'Saat pemberi pinjaman mendanaimu, uangnya muncul di sini.',
      moneyArrivedTitle: 'Uang masuk',
      moneyArrivedBody: 'masuk ke dompetmu',
      cashOut: 'Cairkan dana',
      addMoney: 'Tambah dana',
      addMoneyStep1: 'Beli USDC di exchange atau aplikasi yang mendukung USDC di jaringan Base.',
      addMoneyStep2: 'Kirim ke alamat dompetmu di bawah — pilih jaringan Base.',
      addMoneyStep3: 'Saldo muncul dalam waktu sekitar satu menit.',
      addMoneySafety: 'Hanya kamu yang bisa memindahkan uang ini.',
      done: 'Selesai',
      details: 'Detail dompet',
      instantWallet: 'Instant Wallet',
      walletType: 'Jenis dompet',
      address: 'Alamat dompet',
      copyAddress: 'Salin',
      copied: 'Alamat disalin',
      copyFailed: 'Gagal menyalin',
      copyManually: 'Tekan lama alamatnya untuk menyalin.'
   },
   th: {
      availableBalance: 'ยอดคงเหลือที่ใช้ได้',
      subtitle: 'เงินที่คุณได้รับจะเข้ามาที่นี่',
      emptySubtitle: 'เมื่อผู้ให้กู้ปล่อยกู้ให้คุณ เงินจะแสดงที่นี่',
      moneyArrivedTitle: 'เงินเข้าแล้ว',
      moneyArrivedBody: 'เข้ากระเป๋าเงินของคุณ',
      cashOut: 'ถอนเป็นเงินสด',
      addMoney: 'เติมเงิน',
      addMoneyStep1: 'ซื้อ USDC จากแพลตฟอร์มแลกเปลี่ยนคริปโตหรือแอปที่คุณใช้ โดยตรวจสอบก่อนว่ารองรับ USDC บนเครือข่าย Base',
      addMoneyStep2: 'ส่งมาที่ที่อยู่กระเป๋าเงินของคุณด้านล่าง — เลือกเครือข่าย Base',
      addMoneyStep3: 'ยอดเงินจะแสดงภายในประมาณหนึ่งนาที',
      addMoneySafety: 'มีเพียงคุณเท่านั้นที่โอนหรือถอนเงินนี้ได้',
      done: 'เสร็จสิ้น',
      details: 'รายละเอียดกระเป๋าเงิน',
      instantWallet: 'Instant Wallet',
      walletType: 'ประเภทกระเป๋าเงิน',
      address: 'ที่อยู่กระเป๋าเงิน',
      copyAddress: 'คัดลอก',
      copied: 'คัดลอกที่อยู่แล้ว',
      copyFailed: 'คัดลอกไม่สำเร็จ',
      copyManually: 'กดค้างที่ที่อยู่เพื่อคัดลอก'
   },
   vi: {
      availableBalance: 'Số dư khả dụng',
      subtitle: 'Tiền bạn nhận được sẽ vào đây.',
      emptySubtitle: 'Khi người cho vay cấp vốn cho bạn, tiền sẽ hiện ở đây.',
      moneyArrivedTitle: 'Tiền đã đến',
      moneyArrivedBody: 'đã vào ví của bạn',
      cashOut: 'Rút ra tiền mặt',
      addMoney: 'Nạp tiền',
      addMoneyStep1: 'Mua USDC trên một sàn giao dịch hoặc ứng dụng hỗ trợ USDC trên mạng Base.',
      addMoneyStep2: 'Gửi đến địa chỉ ví của bạn bên dưới — chọn mạng Base.',
      addMoneyStep3: 'Tiền sẽ hiện trong số dư của bạn sau khoảng một phút.',
      addMoneySafety: 'Chỉ bạn mới có thể chuyển số tiền này.',
      done: 'Xong',
      details: 'Chi tiết ví',
      instantWallet: 'Instant Wallet',
      walletType: 'Loại ví',
      address: 'Địa chỉ ví',
      copyAddress: 'Sao chép',
      copied: 'Đã sao chép địa chỉ',
      copyFailed: 'Sao chép thất bại',
      copyManually: 'Nhấn giữ địa chỉ để sao chép.'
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
};

export default function WalletBalanceCard({ previewAddress, previewBalance, previewIsInstant }: WalletBalanceCardProps = {}) {
   const navigate = useNavigate();
   const { locale } = useLocalization();
   const { showToast } = useToast();
   const user = useSelector((state: RootState) => state.auth.user);
   const [showDetails, setShowDetails] = useState(false);
   const [showAddMoney, setShowAddMoney] = useState(false);
   const [justCopied, setJustCopied] = useState(false);
   // Copy refused by this browser: show the full address as selectable text (and select it) so they can copy it by hand.
   const [copyRefused, setCopyRefused] = useState(false);
   const addMoneyAddressRef = useRef<HTMLSpanElement | null>(null);
   const detailsAddressRef = useRef<HTMLSpanElement | null>(null);
   const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

   const copy = WALLET_COPY[locale];
   const walletLock = getBaseWalletLockStatus(user);
   const address = previewAddress ?? walletLock.address;
   const isInstant = previewAddress ? Boolean(previewIsInstant) : walletLock.isConfirmedOpenfort;

   // GCash-minded borrowers think in pesos — show the ≈₱ equivalent under the USDC number.
   const phpRate = useUsdcRate('php');

   const { data: usdcBalanceRaw, isLoading } = useReadContract({
      abi: erc20Abi,
      address: BASE_USDC_ADDRESS,
      functionName: 'balanceOf',
      args: address ? [address as `0x${string}`] : undefined,
      chainId: ALLOWED_CHAIN_ID,
      query: { enabled: Boolean(address) && previewAddress === undefined, refetchInterval: 30000 }
   });

   const balance =
      previewAddress !== undefined ? (previewBalance ?? 0) : typeof usdcBalanceRaw === 'bigint' ? Number(usdcBalanceRaw) / 1e6 : null;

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

   const copyAddress = async (where: 'addMoney' | 'details') => {
      const result = await copyTextFromTap(address);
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
      setTimeout(() => selectAddressText(where === 'addMoney' ? addMoneyAddressRef.current : detailsAddressRef.current), 0);
   };

   return (
      <div className="flex flex-col">
         {/* Balance hero — reads as "here's your money", GCash/Atome style. */}
         <div className="relative z-10 rounded-[20px] bg-gradient-to-br from-[#7B5FFF] to-[#6010D2] p-5 text-white shadow-[0_14px_40px_rgba(96,16,210,0.28)]">
            <div className="flex items-center justify-between gap-3">
               <p className="text-md-b3 font-medium text-white/80">{copy.availableBalance}</p>
               {/* Wallet details — the crypto plumbing, kept to a quiet pill in the card's corner so
                   it never fronts a non-crypto borrower or adds height under the card. */}
               <button
                  type="button"
                  onClick={() => setShowDetails(true)}
                  aria-haspopup="dialog"
                  className="-my-1 rounded-full bg-white/15 px-3 py-1 text-md-b3 font-semibold text-white/90 transition duration-150 hover:bg-white/25 active:scale-95"
               >
                  {copy.details}
               </button>
            </div>
            <div className="mt-1 flex items-baseline gap-1">
               <span className="text-[40px] font-bold leading-none tracking-[-0.02em]">
                  {balance == null ? (isLoading ? '—' : '0.00') : formatUsd(balance)}
               </span>
               <span className="text-md-b1 font-semibold text-white/80">USDC</span>
            </div>
            {balance != null && balance > 0 ? (
               <p className="mt-1 text-md-b2 font-semibold text-white/90">
                  ≈ ₱{(balance * phpRate.value).toLocaleString(undefined, { maximumFractionDigits: 0 })}
               </p>
            ) : null}
            <p className="mt-2 text-md-b3 font-medium text-white/70">
               {balance != null && balance > 0 ? copy.subtitle : copy.emptySubtitle}
            </p>

            {/* Money in / money out — the two GCash verbs. Repay lives on the nav bar. */}
            <div className="mt-4 grid grid-cols-2 gap-3">
               <button
                  type="button"
                  onClick={() => setShowAddMoney(true)}
                  className="rounded-[14px] border border-white/40 bg-white/10 px-4 py-3 text-md-b1 font-semibold text-white transition-all duration-150 hover:bg-white/20 active:scale-[0.98]"
               >
                  {copy.addMoney}
               </button>
               <button
                  type="button"
                  onClick={() => navigate('/withdraw')}
                  className="rounded-[14px] bg-white px-4 py-3 text-md-b1 font-semibold text-md-primary-1200 transition-all duration-150 hover:brightness-95 active:scale-[0.98]"
               >
                  {copy.cashOut}
               </button>
            </div>
         </div>

         {/* Wallet details sheet — same bottom-sheet pattern as Add money. */}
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
                        <span className="text-md-b3 font-medium text-md-neutral-700">{copy.address}</span>
                        <button
                           type="button"
                           onClick={() => void copyAddress('details')}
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
                     </div>
                     {copyRefused ? (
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

         {/* Add money — the cash-in path. Same copy-address pattern the repay top-up helper
             uses, framed in plain money words. One quiet reassurance line, not a paragraph. */}
         {showAddMoney ? (
            <div
               className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center sm:px-5"
               onClick={() => setShowAddMoney(false)}
            >
               <div
                  className="flex w-full max-w-[440px] flex-col overflow-hidden rounded-t-[24px] bg-white sm:rounded-[24px] dark:bg-[#1a1425]"
                  onClick={(e) => e.stopPropagation()}
               >
                  <div className="flex items-center justify-between border-b border-md-neutral-400 px-md-5 py-md-3">
                     <h2 className="text-md-h5 font-semibold text-md-heading dark:text-white">{copy.addMoney}</h2>
                     <button type="button" onClick={() => setShowAddMoney(false)} className="text-md-b1 font-semibold text-md-primary-900">
                        {copy.done}
                     </button>
                  </div>
                  <div className="flex flex-col gap-md-3 px-md-5 py-md-4 pb-[calc(env(safe-area-inset-bottom,0px)+20px)]">
                     <ol className="flex flex-col gap-md-2">
                        {[copy.addMoneyStep1, copy.addMoneyStep2, copy.addMoneyStep3].map((text, i) => (
                           <li key={text} className="flex items-start gap-3">
                              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#f3effe] text-md-b3 font-bold text-[#6c3fe0]">
                                 {i + 1}
                              </span>
                              <span className="text-md-b2 font-medium leading-6 text-md-neutral-1200">{text}</span>
                           </li>
                        ))}
                     </ol>
                     {/* Not one big button: the address must stay selectable by hand when the browser refuses Copy. */}
                     <div className="flex items-center justify-between gap-3 rounded-[14px] border border-md-neutral-400 bg-md-neutral-200 px-md-4 py-md-3 text-left">
                        <span className="min-w-0 flex-1">
                           <span className="block text-md-b3 font-medium text-md-neutral-700">{copy.address}</span>
                           <span
                              ref={addMoneyAddressRef}
                              className="block select-all break-all font-mono text-md-b2 font-semibold text-md-heading"
                              data-testid="add-money-address"
                           >
                              {address}
                           </span>
                        </span>
                        <button
                           type="button"
                           onClick={() => void copyAddress('addMoney')}
                           className="shrink-0 rounded-md-pill bg-md-primary-1200 px-3 py-1.5 text-md-b3 font-semibold text-white"
                           data-testid="add-money-copy"
                        >
                           {justCopied ? '✓' : copy.copyAddress}
                        </button>
                     </div>
                     {copyRefused ? (
                        <p className="-mt-1 text-center text-md-b3 font-medium text-md-neutral-700">{copy.copyManually}</p>
                     ) : null}
                     <p className="text-center text-md-b3 font-medium text-md-neutral-700">🔒 {copy.addMoneySafety}</p>
                  </div>
               </div>
            </div>
         ) : null}
      </div>
   );
}
