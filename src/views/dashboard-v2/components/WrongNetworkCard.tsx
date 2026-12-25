import { useState } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';

import type { LocaleCode } from '@/i18n';
import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { bringBackWrongNetworkFunds, getWrongNetworkFunds, usdcUnitsText, type WrongNetworkItem } from '@/lib/web3/openfort/wrongNetwork';
import type { DashboardV2Language } from '@/views/dashboard-v2/types';

// "Get my money back" (2026-12-03): USDC they sent on the wrong network (e.g. Ethereum instead of Base) found by
// the 15-minute scan. One gold button signs one operation; we pay the gas and it lands back in their Moodeng app.
// Renders nothing unless the server has a find for them AND wrong_network_recovery is on for them.

const COPY: Record<
   LocaleCode,
   {
      title: (amount: string, chain: string) => string;
      body: string;
      button: string;
      working: string;
      moving: string;
      done: (amount: string) => string;
   }
> = {
   en: {
      title: (amount, chain) => `We found your $${amount} on ${chain}`,
      body: 'It went to the wrong network. Tap once and we bring it back to your Moodeng app. Free.',
      button: 'Get my money back',
      working: 'Sending…',
      moving: 'Bringing it back… about 20 minutes ⏳',
      done: (amount) => `✅ Your $${amount} is back`
   },
   fil: {
      title: (amount, chain) => `Nahanap namin ang $${amount} mo sa ${chain}`,
      body: 'Napunta ito sa maling network. I-tap lang at ibabalik namin sa Moodeng app mo. Libre.',
      button: 'Ibalik ang pera ko',
      working: 'Ipinapadala…',
      moving: 'Ibinabalik na… mga 20 minuto ⏳',
      done: (amount) => `✅ Nakabalik na ang $${amount} mo`
   },
   id: {
      title: (amount, chain) => `Kami menemukan $${amount} milikmu di ${chain}`,
      body: 'Uang ini masuk ke jaringan yang salah. Ketuk sekali dan kami kembalikan ke aplikasi Moodeng kamu. Gratis.',
      button: 'Kembalikan uangku',
      working: 'Mengirim…',
      moving: 'Sedang dikembalikan… sekitar 20 menit ⏳',
      done: (amount) => `✅ $${amount} kamu sudah kembali`
   },
   th: {
      title: (amount, chain) => `เราพบเงิน $${amount} ของคุณบน ${chain}`,
      body: 'เงินถูกส่งไปผิดเครือข่าย แตะครั้งเดียว แล้วเราจะนำกลับมาที่แอป Moodeng ของคุณ ฟรี',
      button: 'เอาเงินของฉันคืน',
      working: 'กำลังส่ง…',
      moving: 'กำลังนำเงินกลับมา… ประมาณ 20 นาที ⏳',
      done: (amount) => `✅ เงิน $${amount} ของคุณกลับมาแล้ว`
   },
   vi: {
      title: (amount, chain) => `Chúng tôi đã tìm thấy $${amount} của bạn trên ${chain}`,
      body: 'Tiền đã vào nhầm mạng. Chỉ cần nhấn một lần, chúng tôi sẽ đưa tiền về ứng dụng Moodeng của bạn. Miễn phí.',
      button: 'Lấy lại tiền của tôi',
      working: 'Đang gửi…',
      moving: 'Đang đưa tiền về… khoảng 20 phút ⏳',
      done: (amount) => `✅ $${amount} của bạn đã về`
   }
};

function Row({ item, language }: { item: WrongNetworkItem; language: DashboardV2Language }) {
   // The app's own language wins (the restricted page passes "en" for everyone); the title has a network name in it, so
   // the page translator can't do it.
   const copy = COPY[useOptionalLocalization()?.locale ?? language] ?? COPY.en;
   const queryClient = useQueryClient();
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const amount = usdcUnitsText(item.amount_units);

   if (item.status === 'done') {
      return <p className="text-[18px] font-black leading-6 text-[#2f6b1f] dark:text-[#b9f3a0]">{copy.done(amount)}</p>;
   }
   const moving = item.status === 'sending' || item.status === 'burned';

   const onTap = async () => {
      setBusy(true);
      setError(null);
      try {
         await bringBackWrongNetworkFunds(item);
      } catch (err) {
         setError(err instanceof Error ? err.message : 'Please try again.');
      } finally {
         setBusy(false);
         await queryClient.invalidateQueries({ queryKey: ['wrong-network-funds'] });
      }
   };

   return (
      <div className="flex flex-col gap-3">
         <p className="text-[18px] font-black leading-6 text-[#6b4a00] dark:text-[#ffe27a]">💸 {copy.title(amount, item.chain_name)}</p>
         {moving ? (
            <p className="text-[15px] font-bold leading-[20px] text-[#6b5a2e] dark:text-[#e8d9a8]">{copy.moving}</p>
         ) : (
            <>
               <p className="text-[15px] leading-[20px] text-[#6b5a2e] dark:text-[#e8d9a8]">{copy.body}</p>
               <button
                  type="button"
                  disabled={busy || !item.quote}
                  onClick={onTap}
                  className="flex h-[42px] w-full items-center justify-center rounded-full bg-[#ffce1b] text-[15px] font-bold text-[#704518] shadow-[0_-2px_1px_rgba(255,255,255,0.3),0_2px_1px_rgba(63,89,79,0.4)] disabled:opacity-60"
               >
                  {busy ? copy.working : copy.button}
               </button>
               {error ? <p className="text-[14px] font-bold leading-[20px] text-[#a1301a] dark:text-[#ffb4a3]">{error}</p> : null}
            </>
         )}
      </div>
   );
}

export default function WrongNetworkCard({ language }: { language: DashboardV2Language }) {
   const { data } = useQuery({
      queryKey: ['wrong-network-funds'],
      queryFn: getWrongNetworkFunds,
      staleTime: 60_000,
      // While it's on its way, check each minute so "back" shows without a reload.
      refetchInterval: (q) => ((q.state.data ?? []).some((i) => i.status === 'sending' || i.status === 'burned') ? 60_000 : false)
   });
   const items = data ?? [];
   if (!items.length) return null;

   return (
      <section
         className="mx-5 flex flex-col gap-4 rounded-[8px] border border-[#f1d58a] bg-[#fff8e1] px-4 py-4 dark:border-[#5a4818] dark:bg-[#2a2210]"
         aria-label="Money on the wrong network"
      >
         {items.map((item) => (
            <Row key={item.id} item={item} language={language} />
         ))}
      </section>
   );
}
