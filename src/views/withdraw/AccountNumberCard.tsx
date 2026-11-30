import { ArrowRight, Check, X } from 'lucide-react';

// Shown before the bank form on a cash-out. People type the long number printed on their bank CARD
// where the ACCOUNT number belongs, and the payout bounces (a ₱1,588 MariBank cash-out on 2026-11-30).
// The form also blocks card numbers (src/lib/cardNumber.ts); this card stops the mistake before it.

const primaryClass =
   'w-full rounded-[36px] px-[20px] py-[15px] flex items-center justify-center gap-[8px] text-[16px] font-semibold text-white bg-[linear-gradient(85deg,#9584ff_0%,#6b55f7_98%)] shadow-[0_6px_16px_rgba(107,85,247,0.3)] active:scale-[0.98] transition-all';
const linkClass = 'w-full text-center text-[15px] font-semibold text-[#4492f1] py-[8px] hover:underline';

/** A bank card, long number struck through. */
function CardPicture() {
   return (
      <svg viewBox="0 0 132 88" className="w-full h-auto" aria-hidden="true">
         <rect x="6" y="10" width="120" height="72" rx="10" fill="#cfc8e6" />
         <rect x="6" y="24" width="120" height="12" fill="#b3aad2" />
         <rect x="16" y="44" width="20" height="14" rx="3" fill="#efe9c9" />
         <text x="66" y="72" fontSize="8" fontWeight="700" fill="#6f6590" textAnchor="middle" fontFamily="ui-monospace, Menlo, monospace">
            4567 •••• •••• 8901
         </text>
         <line x1="14" y1="69.5" x2="118" y2="69.5" stroke="#8a7fb0" strokeWidth="2" strokeLinecap="round" />
      </svg>
   );
}

/** A phone showing the bank app, account number highlighted. */
function AppPicture() {
   return (
      <svg viewBox="0 0 132 88" className="w-full h-auto" aria-hidden="true">
         <rect x="34" y="2" width="64" height="84" rx="10" fill="#3b2f4a" />
         <rect x="38" y="8" width="56" height="72" rx="6" fill="#ffffff" />
         <rect x="44" y="15" width="26" height="5" rx="2.5" fill="#d9d2ee" />
         <rect x="44" y="25" width="44" height="8" rx="3" fill="#ece8f7" />
         <text x="66" y="46" fontSize="5.2" fontWeight="600" textAnchor="middle" fill="#6f6080" fontFamily="system-ui, sans-serif">
            Account number
         </text>
         <rect x="42" y="50" width="48" height="15" rx="5" fill="#f1ecff" stroke="#6b55f7" strokeWidth="1.6" />
         <text x="66" y="60" fontSize="6.2" fontWeight="700" fill="#3b2f4a" textAnchor="middle" fontFamily="ui-monospace, Menlo, monospace">
            1234 5678 90
         </text>
         <rect x="44" y="70" width="30" height="4" rx="2" fill="#ece8f7" />
      </svg>
   );
}

function Tile({ good, label, children }: { good: boolean; label: string; children: React.ReactNode }) {
   return (
      <div
         className={`relative rounded-[14px] border-2 p-[10px] pt-[14px] ${
            good ? 'border-[#6b55f7] bg-[var(--surface-2)]' : 'border-[var(--border-card)] bg-[var(--surface)] opacity-80'
         }`}
      >
         <span
            className={`absolute -top-[11px] left-1/2 -translate-x-1/2 flex h-[22px] w-[22px] items-center justify-center rounded-full text-white ${
               good ? 'bg-[#22a06b]' : 'bg-[#8a7fb0]'
            }`}
         >
            {good ? <Check className="w-[14px] h-[14px]" strokeWidth={3.5} /> : <X className="w-[14px] h-[14px]" strokeWidth={3.5} />}
         </span>
         {children}
         <p
            className={`mt-[6px] text-center text-[13px] font-semibold leading-tight ${good ? 'text-[var(--ink)]' : 'text-[var(--text-muted)]'}`}
         >
            {label}
         </p>
      </div>
   );
}

export default function AccountNumberCard({ onContinue, onUseQr }: { onContinue: () => void; onUseQr?: () => void }) {
   return (
      <div className="space-y-[12px]" data-testid="account-number-card">
         <div className="rounded-[8px] border-2 border-[#e8e4ff] bg-[var(--surface)] p-[16px]">
            <h2 className="text-[20px] font-bold leading-tight text-[var(--ink)]">Use your account number</h2>
            <p className="mt-[4px] text-[15px] text-[var(--text-muted)]">Not the long number on your card.</p>
            <div className="mt-[20px] grid grid-cols-2 gap-[10px]">
               <Tile good={false} label="Card number">
                  <CardPicture />
               </Tile>
               <Tile good label="Account number">
                  <AppPicture />
               </Tile>
            </div>
            <p className="mt-[14px] text-[14px] text-[var(--ink)]">
               Open your bank app. Look for <span className="font-semibold">Account number</span>.
            </p>
         </div>
         <button type="button" className={primaryClass} onClick={onContinue}>
            I have my account number <ArrowRight className="w-4 h-4" />
         </button>
         {onUseQr ? (
            <button type="button" className={linkClass} onClick={onUseQr}>
               Upload my bank QR instead
            </button>
         ) : null}
      </div>
   );
}
