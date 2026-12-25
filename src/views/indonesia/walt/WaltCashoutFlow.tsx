import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { AlertTriangle, ArrowDown, CheckCircle2, ExternalLink, Loader2, RotateCcw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { openMessengerSupport } from '@/config/contactVerification';
import { EXTERNAL_LINKS } from '@/config/externalLinks';
import { ID_PATHS, WALT_BOT_URL } from '@/lib/idTrack';
import {
   estimateCashout,
   formatRupiah,
   isFinalRelayStatus,
   type RelayTransfer,
   relayWalt,
   RelayWaltError,
   useUsdIdrRate
} from '@/lib/relayWalt';
import { GoldButton, LangToggle, shortAddress, useWaltLang, WaltIcon, type WaltLang } from '@/views/indonesia/walt/waltUi';

// "Kirim ke Walt": cash out from the Moodeng wallet (USDC on Base) to the borrower's Walt address
// (USDC on BNB Chain) through a Relay one-time address. The server picks the recipient from the
// account (users.walt_address) — nothing is pasted here. The send itself is the Withdraw page's
// normal `send()` (face gate, sponsored send, recordWithdrawal), to the quoted deposit address,
// for exactly the quoted amount.

const MIN_USD = 1;
const MAX_USD = 500;
const POLL_MS = 3000;
const SLOW_MS = 3 * 60_000;
const GIVE_UP_MS = 30 * 60_000;
// The server's quote must give back at least this share of what's sent (≈ $0.07 fee on $20 is 0.35%).
const MIN_OUT_RATIO = 0.95;
// The transfer the wallet already approved/broadcast but that has no recorded tx hash yet. Kept
// across reloads so a reload can't drop the person back on the form (a same-amount quote would
// reuse the same deposit address and the money would be sent twice).
const SUBMITTED_KEY = 'moodeng:walt-cashout-submitted';
const readSubmitted = (): string | null => {
   try {
      return window.localStorage.getItem(SUBMITTED_KEY);
   } catch {
      return null;
   }
};
const writeSubmitted = (transferId: string | null) => {
   try {
      if (transferId) window.localStorage.setItem(SUBMITTED_KEY, transferId);
      else window.localStorage.removeItem(SUBMITTED_KEY);
   } catch {
      // storage blocked: the in-memory state still guards this visit
   }
};

const T = {
   toWalt: { id: 'Ke Walt kamu', en: 'To your Walt' },
   change: { id: 'Ganti', en: 'Change' },
   noPaste: {
      id: 'Lewat BNB Smart Chain ke alamat Walt yang tersimpan. Kamu tidak perlu menempel apa pun.',
      en: 'Over BNB Smart Chain to your saved Walt address. Nothing to paste.'
   },
   amount: { id: 'Jumlah', en: 'Amount' },
   all: { id: 'Semua', en: 'All' },
   balance: { id: 'Saldo', en: 'Balance' },
   checking: { id: 'Mengecek saldo…', en: 'Checking balance…' },
   youSend: { id: 'Kamu kirim', en: 'You send' },
   waltGets: { id: 'Masuk ke Walt', en: 'Walt gets' },
   becomesUsdt: { id: 'jadi USDT di Walt', en: 'becomes USDT in Walt' },
   fee: { id: 'Biaya', en: 'Fee' },
   time: { id: 'Waktu', en: 'Time' },
   seconds: { id: 'detik', en: 'seconds' },
   button: { id: 'Kirim ke Walt', en: 'Send to Walt' },
   quoting: { id: 'Menyiapkan…', en: 'Getting ready…' },
   sending: { id: 'Mengirim…', en: 'Sending…' },
   tracking: { id: 'Sedang dikirim ke Walt…', en: 'On its way to Walt…' },
   confirming: { id: 'Sedang dikonfirmasi — jangan kirim lagi', en: 'Confirming — don’t send again' },
   confirmingBody: {
      id: 'Pembayaranmu sudah disetujui. Tunggu di sini, jangan kirim lagi.',
      en: 'Your payment was approved. Wait here and don’t send it again.'
   },
   stuckTitle: { id: 'Belum ada kabar', en: 'No update yet' },
   stuckBody: {
      id: 'Transfer ini belum selesai. Jangan kirim lagi. Cek lagi nanti, atau hubungi kami.',
      en: 'This transfer hasn’t finished yet. Don’t send again. Check again later, or contact us.'
   },
   checkAgain: { id: 'Cek lagi', en: 'Check again' },
   contact: { id: 'Hubungi kami', en: 'Contact us' },
   wrongRecipient: {
      id: 'Alamat Walt tidak cocok. Tidak ada yang dikirim. Muat ulang halaman.',
      en: 'The Walt address didn’t match. Nothing was sent. Reload the page.'
   },
   trackingBody: { id: 'Biasanya beberapa detik.', en: 'Usually a few seconds.' },
   slow: { id: 'Agak lama. Uang kamu aman — kami terus cek.', en: 'Taking a little longer. Your money is safe — we keep checking.' },
   doneTitle: { id: 'Sudah sampai di Walt ✅', en: 'Arrived in Walt ✅' },
   doneBody: { id: 'Jual USDT ke rupiah di P2P.', en: 'Sell USDT for Rupiah on P2P.' },
   openWalt: { id: 'Buka Walt', en: 'Open Walt' },
   finish: { id: 'Selesai', en: 'Done' },
   refundTitle: { id: 'Uang dikembalikan', en: 'Money refunded' },
   refundBody: {
      id: 'Transfernya tidak berhasil. Uangnya kembali ke dompet Moodeng kamu.',
      en: 'The transfer didn’t go through. The money went back to your Moodeng wallet.'
   },
   failTitle: { id: 'Transfer bermasalah', en: 'Transfer problem' },
   failBody: { id: 'Hubungi kami, nanti kami cek. Jangan tutup halaman ini.', en: 'Contact us and we’ll check it. Keep this page.' },
   notSent: { id: 'Belum terkirim. Uang kamu aman — tidak ada yang hilang.', en: 'Not sent. Your money is safe — nothing was lost.' },
   quoteFail: { id: 'Harganya belum bisa kami cek sekarang. Tunggu sebentar, lalu coba lagi.', en: 'Couldn’t get a price right now. Try again in a minute.' },
   priceMoved: { id: 'Harga berubah. Coba lagi.', en: 'The price changed. Try again.' },
   tryAgain: { id: 'Coba lagi', en: 'Try again' },
   noWalt: { id: 'Simpan alamat Walt kamu dulu.', en: 'Save your Walt address first.' },
   addWalt: { id: 'Tambah alamat Walt', en: 'Add Walt address' },
   min: { id: 'Minimal $1', en: 'Minimum $1' },
   max: { id: 'Maksimal $500 sekali kirim', en: 'Up to $500 per send' },
   over: { id: 'Lebih dari saldo kamu', en: 'More than your balance' },
   tooSmall: { id: 'Jumlah itu terlalu kecil untuk dikirim.', en: 'That amount is too small to send.' },
   badAmount: { id: 'Tulis jumlah seperti 10 atau 10.50.', en: 'Enter an amount like 10 or 10.50.' },
   notEnough: { id: 'USDC di dompet Moodeng kamu tidak cukup.', en: 'Not enough USDC in your Moodeng wallet.' },
   noWallet: { id: 'Buat dompet Moodeng kamu dulu.', en: 'Set up your Moodeng wallet first.' },
   paused: { id: 'Transfer ke Walt sedang dijeda untuk sementara.', en: 'Walt transfers are paused for now.' },
   loadFail: { id: 'Tidak bisa memuat. Coba lagi.', en: 'Couldn’t load. Try again.' }
} satisfies Record<string, Record<WaltLang, string>>;

type Phase = 'form' | 'quoting' | 'sending' | 'tracking' | 'stuck' | 'done' | 'refund' | 'failure';

type Props = {
   isPreview: boolean;
   /** Verified on-chain USDC balance (floored to cents), null while loading. */
   spendable: number | null;
   walletAddress: string;
   send: (
      toAddress: string,
      amount: string,
      exchange: string,
      onSubmitted?: () => void
   ) => Promise<{ hash: string; confirmed: boolean } | null>;
   onDone: () => void;
};

const PREVIEW_WALT = '0x9F8e7D6c5B4a39281706F5e4D3c2B1a098765432';

// By the server's code (relay.ts): its own message is English only.
const ERROR_TEXT: Record<string, Record<WaltLang, string>> = {
   no_walt: T.noWalt,
   bad_amount: T.badAmount,
   amount_too_low: T.tooSmall,
   amount_too_high: T.max,
   insufficient: T.notEnough,
   no_wallet: T.noWallet,
   bridge_off: T.paused
};

const errorText = (err: unknown, lang: WaltLang) =>
   ((err instanceof RelayWaltError ? ERROR_TEXT[err.code] : undefined) ?? T.quoteFail)[lang];

export default function WaltCashoutFlow({ isPreview, spendable, walletAddress, send, onDone }: Props) {
   const { lang, toggle } = useWaltLang();
   const navigate = useNavigate();
   const idr = useUsdIdrRate();

   const [walt, setWalt] = useState<string | null>(null);
   const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
   const [amount, setAmount] = useState('');
   const touchedRef = useRef(false);
   const [estimate, setEstimate] = useState<{ amountOut: number; feeUsd: number; seconds: number | null } | null>(null);
   const [estimating, setEstimating] = useState(false);
   const [phase, setPhase] = useState<Phase>('form');
   const [error, setError] = useState<string | null>(null);
   const [transfer, setTransfer] = useState<RelayTransfer | null>(null);
   const [slow, setSlow] = useState(false);
   // True once the wallet approved/broadcast the send (onSubmitted) for the current transfer.
   const submittedRef = useRef(false);
   // Submitted, but no tx hash came back (Base Pay timeout, a throw after approval…).
   const [unconfirmed, setUnconfirmed] = useState(false);

   // Saved Walt address + resume a cash-out that's still on its way.
   const load = useCallback(async () => {
      setLoadState('loading');
      if (isPreview) {
         setWalt(PREVIEW_WALT);
         setLoadState('ready');
         return;
      }
      try {
         const { transfer: last, waltAddress } = await relayWalt.latest('cashout');
         setWalt(waltAddress);
         const submittedId = readSubmitted();
         const submittedNoHash = Boolean(last && submittedId === last.transferId && last.status === 'quoted');
         if (last && isFinalRelayStatus(last.status) && submittedId === last.transferId) writeSubmitted(null);
         if (submittedNoHash && last) {
            // Approved in the wallet but never got its hash recorded: keep following it, no new quote.
            submittedRef.current = true;
            setUnconfirmed(true);
            setTransfer(last);
            setPhase('tracking');
         } else if (
            last &&
            (last.status === 'sent' || last.status === 'pending') &&
            Date.now() - new Date(last.createdAt).getTime() < 2 * 60 * 60_000
         ) {
            setTransfer(last);
            setPhase('tracking');
         }
         setLoadState('ready');
      } catch {
         setLoadState('error');
      }
   }, [isPreview]);
   useEffect(() => {
      void load();
   }, [load]);

   // Default amount = everything they have (capped at $500), until they type.
   useEffect(() => {
      if (touchedRef.current || spendable == null) return;
      setAmount(spendable >= MIN_USD ? String(Math.min(spendable, MAX_USD)) : '');
   }, [spendable]);

   const amtNum = Number(amount);
   const amountError = useMemo(() => {
      if (!amount) return null;
      if (!/^\d+(\.\d{1,2})?$/.test(amount) || !Number.isFinite(amtNum)) return T.badAmount[lang];
      if (amtNum < MIN_USD) return T.min[lang];
      if (amtNum > MAX_USD) return T.max[lang];
      if (spendable != null && amtNum > spendable) return T.over[lang];
      return null;
   }, [amount, amtNum, spendable, lang]);
   const amountOk = Boolean(amount) && !amountError && spendable != null;

   // Live price preview (Relay, nothing stored), debounced.
   useEffect(() => {
      setEstimate(null);
      if (!amountOk || !walt || phase !== 'form') return;
      if (isPreview) {
         setEstimate({ amountOut: Math.round(amtNum * 0.9966 * 100) / 100, feeUsd: 0.07, seconds: 2 });
         return;
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => {
         setEstimating(true);
         void estimateCashout({ amountUsdc: amount, wallet: walletAddress, walt, signal: ctrl.signal })
            .then((e) => {
               if (!ctrl.signal.aborted) setEstimate(e);
            })
            .finally(() => {
               if (!ctrl.signal.aborted) setEstimating(false);
            });
      }, 500);
      return () => {
         ctrl.abort();
         clearTimeout(timer);
         setEstimating(false);
      };
   }, [amount, amountOk, amtNum, walt, walletAddress, isPreview, phase]);

   // Follow the transfer until Relay says it arrived (or refunded / failed).
   useEffect(() => {
      if (phase !== 'tracking' || !transfer) return;
      const started = Date.now();
      let alive = true;
      let polls = 0;
      const tick = async () => {
         polls += 1;
         if (Date.now() - started > SLOW_MS) setSlow(true);
         if (Date.now() - started > GIVE_UP_MS) {
            // Stop polling and say so — the stuck screen offers a manual re-check and support.
            if (alive) setPhase('stuck');
            return;
         }
         try {
            const next = isPreview
               ? { ...transfer, status: polls >= 2 ? ('success' as const) : ('pending' as const) }
               : await relayWalt.status(transfer.transferId);
            if (!alive) return;
            setTransfer(next);
            if (isFinalRelayStatus(next.status)) writeSubmitted(null);
            if (next.status === 'success') setPhase('done');
            else if (next.status === 'refund') setPhase('refund');
            else if (next.status === 'failure' || next.status === 'expired') setPhase('failure');
            if (isFinalRelayStatus(next.status)) return;
         } catch {
            // network hiccup: keep polling
         }
         if (alive) timer = setTimeout(tick, POLL_MS);
      };
      let timer = setTimeout(tick, POLL_MS);
      return () => {
         alive = false;
         clearTimeout(timer);
      };
      // Only restart when a new transfer starts tracking.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [phase, transfer?.transferId, isPreview]);

   const submit = async () => {
      if (!amountOk || phase !== 'form') return;
      setError(null);
      setPhase('quoting');
      let quote: RelayTransfer;
      try {
         quote = isPreview
            ? {
                 transferId: 'preview',
                 direction: 'cashout',
                 status: 'quoted',
                 depositAddress: '0x27434a351f0435e8f3d312af9ddce52a8c1e62c3',
                 recipient: PREVIEW_WALT,
                 amountIn: amount,
                 amountInUnits: '0',
                 amountOut: String(Math.round(amtNum * 0.9966 * 1e6) / 1e6),
                 amountOutMin: null,
                 feeUsd: 0.07,
                 timeEstimate: 2,
                 txHash: null,
                 fillTxHash: null,
                 createdAt: new Date().toISOString()
              }
            : await relayWalt.cashoutQuote(amount);
      } catch (err) {
         setError(errorText(err, lang));
         setPhase('form');
         return;
      }
      // The server picks the recipient from the account; still refuse to send if it isn't the Walt
      // address this screen shows.
      if (!walt || (quote.recipient ?? '').toLowerCase() !== walt.toLowerCase()) {
         setError(T.wrongRecipient[lang]);
         setPhase('form');
         return;
      }
      // Send exactly what was quoted — never a different amount to a strict deposit address.
      if (Number(quote.amountIn) !== amtNum || Number(quote.amountOut ?? 0) < amtNum * MIN_OUT_RATIO) {
         setError(T.priceMoved[lang]);
         setPhase('form');
         return;
      }
      setTransfer(quote);
      setPhase('sending');
      submittedRef.current = false;
      setUnconfirmed(false);
      let sent: { hash: string } | null = null;
      try {
         sent = await send(quote.depositAddress, quote.amountIn, 'Walt', () => {
            submittedRef.current = true;
            if (!isPreview) writeSubmitted(quote.transferId);
         });
      } catch (err) {
         console.error('[walt] send failed', err);
         sent = null;
      }
      if (!sent) {
         if (submittedRef.current) {
            // The wallet already approved it: the money may be on its way. Follow the transfer
            // (status polling works without the hash) and never offer a new quote meanwhile.
            setUnconfirmed(true);
            setSlow(false);
            setPhase('tracking');
            return;
         }
         // Rejected, failed, or handed off to the face check (this screen is gone then).
         setError(T.notSent[lang]);
         setPhase('form');
         return;
      }
      if (!isPreview) writeSubmitted(null);
      if (!isPreview) {
         try {
            setTransfer(await relayWalt.cashoutSent(quote.transferId, sent.hash));
         } catch (err) {
            // Not fatal: Relay still sees the deposit; status polling works without the hash.
            console.warn('[walt] could not record the tx hash', err);
         }
      }
      setSlow(false);
      setPhase('tracking');
   };

   const outAmount = estimate?.amountOut ?? null;
   const rupiah = outAmount != null ? formatRupiah(outAmount, idr) : amountOk ? formatRupiah(amtNum, idr) : null;

   // ── screens ────────────────────────────────────────────────────────────────────────────────
   const header = (
      <div className="mb-[12px] flex justify-end">
         <LangToggle lang={lang} onToggle={toggle} />
      </div>
   );

   if (loadState === 'loading') {
      return (
         <div data-i18n-skip className="flex items-center justify-center py-[48px] text-[var(--text-muted)]">
            <Loader2 className="h-[22px] w-[22px] animate-spin" aria-hidden="true" />
         </div>
      );
   }
   if (loadState === 'error') {
      return (
         <div className="space-y-[12px] py-[24px] text-center" data-i18n-skip>
            {header}
            <p className="text-[14px] text-[var(--text-muted)]">{T.loadFail[lang]}</p>
            <GoldButton onClick={() => void load()}>{T.tryAgain[lang]}</GoldButton>
         </div>
      );
   }
   if (!walt) {
      return (
         <div className="space-y-[14px] py-[16px]" data-i18n-skip>
            {header}
            <div className="flex flex-col items-center gap-[10px] text-center">
               <WaltIcon size={56} />
               <p className="text-[16px] font-semibold text-[var(--ink)]">{T.noWalt[lang]}</p>
            </div>
            <GoldButton onClick={() => navigate(`${ID_PATHS.onboarding}?step=walt`)}>{T.addWalt[lang]}</GoldButton>
         </div>
      );
   }

   if (phase === 'tracking' || phase === 'stuck' || phase === 'done' || phase === 'refund' || phase === 'failure') {
      const sentAmount = transfer?.amountIn ?? amount;
      const got = transfer?.amountOut ? Number(transfer.amountOut) : null;
      return (
         <div className="space-y-[16px] py-[8px]" data-i18n-skip>
            {header}
            <div className="flex flex-col items-center gap-[10px] rounded-[18px] border-2 border-[var(--border-card)] bg-[var(--surface)] px-[18px] py-[24px] text-center">
               {phase === 'tracking' ? (
                  <>
                     <Loader2 className="h-[36px] w-[36px] animate-spin text-[#1e96c8]" aria-hidden="true" />
                     <p className="text-[18px] font-bold text-[var(--ink)]">
                        {unconfirmed ? T.confirming[lang] : T.tracking[lang]}
                     </p>
                     <p className="text-[13px] text-[var(--text-muted)]">
                        {slow ? T.slow[lang] : unconfirmed ? T.confirmingBody[lang] : T.trackingBody[lang]}
                     </p>
                  </>
               ) : phase === 'stuck' ? (
                  <>
                     <AlertTriangle className="h-[36px] w-[36px] text-[#d97706]" aria-hidden="true" />
                     <p className="text-[18px] font-bold text-[var(--ink)]">{T.stuckTitle[lang]}</p>
                     <p className="text-[13px] text-[var(--text-muted)]">{T.stuckBody[lang]}</p>
                  </>
               ) : phase === 'done' ? (
                  <>
                     <CheckCircle2 className="h-[40px] w-[40px] text-[#16a34a]" aria-hidden="true" />
                     <p className="text-[20px] font-bold text-[var(--ink)]">{T.doneTitle[lang]}</p>
                     <p className="text-[14px] text-[var(--text-muted)]">{T.doneBody[lang]}</p>
                  </>
               ) : phase === 'refund' ? (
                  <>
                     <RotateCcw className="h-[36px] w-[36px] text-[#d97706]" aria-hidden="true" />
                     <p className="text-[18px] font-bold text-[var(--ink)]">{T.refundTitle[lang]}</p>
                     <p className="text-[13px] text-[var(--text-muted)]">{T.refundBody[lang]}</p>
                  </>
               ) : (
                  <>
                     <AlertTriangle className="h-[36px] w-[36px] text-[#dc2626]" aria-hidden="true" />
                     <p className="text-[18px] font-bold text-[var(--ink)]">{T.failTitle[lang]}</p>
                     <p className="text-[13px] text-[var(--text-muted)]">{T.failBody[lang]}</p>
                  </>
               )}
               <p className="text-[13px] text-[var(--text-faint)]">
                  ${sentAmount} USDC → {got != null ? `≈ ${got.toFixed(2)} USDC` : '…'} · Walt {shortAddress(walt)}
               </p>
               {got != null && phase !== 'refund' && formatRupiah(got, idr) && (
                  <p className="text-[13px] font-semibold text-[var(--ink)]">{formatRupiah(got, idr)}</p>
               )}
            </div>
            {phase === 'done' ? (
               <>
                  <GoldButton onClick={() => window.open(WALT_BOT_URL, '_blank', 'noopener,noreferrer')}>
                     {T.openWalt[lang]} <ExternalLink className="h-[16px] w-[16px]" aria-hidden="true" />
                  </GoldButton>
                  <button type="button" onClick={onDone} className="w-full py-[8px] text-[14px] font-semibold text-[var(--primary)]">
                     {T.finish[lang]}
                  </button>
               </>
            ) : phase === 'tracking' ? null : phase === 'stuck' ? (
               <>
                  <GoldButton
                     onClick={() => {
                        setSlow(true);
                        setPhase('tracking');
                     }}
                  >
                     {T.checkAgain[lang]}
                  </GoldButton>
                  <button
                     type="button"
                     onClick={() => openMessengerSupport(EXTERNAL_LINKS.support.messenger)}
                     className="w-full py-[8px] text-[14px] font-semibold text-[var(--primary)]"
                  >
                     {T.contact[lang]}
                  </button>
               </>
            ) : (
               <>
                  <GoldButton
                     onClick={() => {
                        setTransfer(null);
                        setError(null);
                        setUnconfirmed(false);
                        submittedRef.current = false;
                        setPhase('form');
                     }}
                  >
                     {T.tryAgain[lang]}
                  </GoldButton>
                  {phase === 'failure' && (
                     <button
                        type="button"
                        onClick={() => openMessengerSupport(EXTERNAL_LINKS.support.messenger)}
                        className="w-full py-[8px] text-[14px] font-semibold text-[var(--primary)]"
                     >
                        {T.contact[lang]}
                     </button>
                  )}
               </>
            )}
         </div>
      );
   }

   const busy = phase === 'quoting' || phase === 'sending';
   return (
      <div className="space-y-[14px] py-[4px]" data-i18n-skip>
         {header}

         {/* Saved Walt address — nothing to paste */}
         <div className="flex items-center gap-[12px] rounded-[18px] border-2 border-[var(--border-card)] bg-[var(--surface)] p-[14px]">
            <WaltIcon />
            <div className="min-w-0 flex-1">
               <p className="text-[12px] text-[var(--text-muted)]">{T.toWalt[lang]}</p>
               <p className="font-mono text-[15px] font-semibold text-[var(--ink)]">{shortAddress(walt)}</p>
            </div>
            <button
               type="button"
               onClick={() => navigate(`${ID_PATHS.onboarding}?step=walt`)}
               className="shrink-0 text-[13px] font-semibold text-[var(--accent,#6c3fe0)] underline-offset-2 hover:underline"
            >
               {T.change[lang]}
            </button>
         </div>
         <p className="px-[2px] text-[12px] leading-[16px] text-[var(--text-muted)]">{T.noPaste[lang]}</p>

         {/* Amount */}
         <div className="rounded-[18px] border-2 border-[var(--border-card)] bg-[var(--surface)] p-[14px]">
            <div className="flex items-center justify-between">
               <label htmlFor="walt-amount" className="text-[13px] font-semibold text-[var(--ink)]">
                  {T.amount[lang]}
               </label>
               <span className="text-[12px] text-[var(--text-muted)]">
                  {spendable == null ? T.checking[lang] : `${T.balance[lang]}: $${spendable}`}
               </span>
            </div>
            <div className="mt-[8px] flex items-center gap-[8px]">
               <span className="text-[28px] font-bold text-[var(--ink)]">$</span>
               <input
                  id="walt-amount"
                  inputMode="decimal"
                  autoComplete="off"
                  value={amount}
                  disabled={busy}
                  onChange={(e) => {
                     touchedRef.current = true;
                     setError(null);
                     setAmount(e.target.value.replace(',', '.').replace(/[^0-9.]/g, ''));
                  }}
                  className="min-w-0 flex-1 bg-transparent text-[28px] font-bold text-[var(--ink)] outline-none"
                  placeholder="0"
               />
               {spendable != null && spendable >= MIN_USD && (
                  <button
                     type="button"
                     disabled={busy}
                     onClick={() => {
                        touchedRef.current = true;
                        setAmount(String(Math.min(spendable, MAX_USD)));
                     }}
                     className="shrink-0 rounded-full bg-[var(--surface-2,#f3effe)] px-[12px] py-[6px] text-[12px] font-bold text-[var(--ink)]"
                  >
                     {T.all[lang]}
                  </button>
               )}
            </div>
            {amountError && <p className="mt-[6px] text-[12px] font-semibold text-[#dc2626]">{amountError}</p>}
         </div>

         {/* Price preview */}
         {amountOk && (
            <div className="space-y-[8px] rounded-[18px] bg-[var(--surface-2,#f3effe)] p-[14px] text-[13px]">
               <div className="flex items-center justify-between">
                  <span className="text-[var(--text-muted)]">{T.youSend[lang]}</span>
                  <span className="font-semibold text-[var(--ink)]">${amount} USDC</span>
               </div>
               <div className="flex justify-center text-[var(--text-faint)]">
                  <ArrowDown className="h-[14px] w-[14px]" aria-hidden="true" />
               </div>
               <div className="flex items-start justify-between gap-[8px]">
                  <span className="text-[var(--text-muted)]">{T.waltGets[lang]}</span>
                  <span className="text-right">
                     <span className="block font-semibold text-[var(--ink)]">
                        {outAmount != null ? `≈ ${outAmount.toFixed(2)} USDC` : estimating ? '…' : '—'}
                     </span>
                     <span className="block text-[11px] text-[var(--text-muted)]">{T.becomesUsdt[lang]}</span>
                     {rupiah && <span className="block text-[12px] font-semibold text-[var(--ink)]">{rupiah}</span>}
                  </span>
               </div>
               {estimate && (
                  <div className="flex items-center justify-between border-t border-[var(--divider,#ede9f8)] pt-[8px] text-[12px] text-[var(--text-muted)]">
                     <span>
                        {T.fee[lang]} ≈ ${estimate.feeUsd.toFixed(2)}
                     </span>
                     <span>
                        {T.time[lang]} ~{Math.max(estimate.seconds ?? 5, 5)} {T.seconds[lang]}
                     </span>
                  </div>
               )}
            </div>
         )}

         {error && (
            <div
               role="alert"
               className="flex gap-[8px] rounded-[14px] border border-[#fcd34d] bg-[#fffbeb] px-[12px] py-[10px] dark:border-[#78350f] dark:bg-[#2a1d05]"
            >
               <AlertTriangle className="mt-[1px] h-[16px] w-[16px] shrink-0 text-[#d97706]" aria-hidden="true" />
               <p className="text-[13px] text-[#78350f] dark:text-[#fcd34d]">{error}</p>
            </div>
         )}

         <GoldButton onClick={() => void submit()} disabled={!amountOk} busy={busy}>
            {phase === 'quoting' ? T.quoting[lang] : phase === 'sending' ? T.sending[lang] : T.button[lang]}
         </GoldButton>
      </div>
   );
}
