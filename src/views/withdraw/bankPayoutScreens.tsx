import { type ChangeEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import { Check, Loader2, Search } from 'lucide-react';

import { messengerSupportLinkProps } from '@/components/support/MessengerChatButton';

import { useLocalization } from '@/i18n';
import {
   type AccountNumberProblem,
   accountNumberProblem,
   type Bank,
   cleanAccountNumber,
   type IdRefusal,
   inFours,
   MAX_PHP,
   MIN_PHP
} from '@/lib/pesoCashOut';
import { GoldButton } from '@/views/indonesia/ui';
import { inputClass, linkClass, peso } from '@/views/withdraw/bankPayoutStyle';
import { BankBadge, ErrorLine, Panel, PartnerWords, Text, Title } from '@/views/withdraw/bankPayoutUi';
import { readQrFromImage } from '@/views/withdraw/qrReader';

// The screens of the cash-out to a bank, one question each, one gold button each. BankPayoutFlow.tsx decides which one
// shows; nothing here asks the server.

// Sentences with a bank's name or a list inside can't be looked up by the page translator, so both languages are here.
const SENTENCES = {
   en: {
      back: (last4: string, bank: string) => `The bank did not accept account ••${last4} at ${bank}. Your USDC is back in your wallet.`,
      coming: (last4: string, bank: string) =>
         `The bank did not accept account ••${last4} at ${bank}. Your USDC is on its way back to your wallet. This can take a day.`,
      otherId: (list: string) => `The ID you used is not accepted for this. Use: ${list}.`
   },
   fil: {
      back: (last4: string, bank: string) =>
         `Hindi tinanggap ng bangko ang account ••${last4} sa ${bank}. Nasa wallet mo na ulit ang USDC mo.`,
      coming: (last4: string, bank: string) =>
         `Hindi tinanggap ng bangko ang account ••${last4} sa ${bank}. Pabalik na sa wallet mo ang USDC mo. Puwedeng umabot ito ng isang araw.`,
      otherId: (list: string) => `Hindi tinatanggap para dito ang ID na ginamit mo. Gamitin ang: ${list}.`
   }
};
const useSentences = () => SENTENCES[useLocalization().locale === 'fil' ? 'fil' : 'en'];

function Screen({ children, name }: { children: ReactNode; name: string }) {
   return (
      <div className="space-y-[12px]" data-screen={name}>
         {children}
      </div>
   );
}

function TextLink({ children, onClick, disabled }: { children: string; onClick: () => void; disabled?: boolean }) {
   return (
      <button type="button" className={linkClass} disabled={disabled} onClick={onClick}>
         {children}
      </button>
   );
}

function MessageUs({ from }: { from: string }) {
   return (
      <a {...messengerSupportLinkProps(from)} className={linkClass}>
         Message us
      </a>
   );
}

/** The bank and the last four digits. */
export function AccountChip({ bank, last4 }: { bank: string; last4: string }) {
   return (
      <span className="flex min-w-0 items-center gap-[10px]">
         <BankBadge name={bank} size={34} />
         <span className="min-w-0 truncate text-[18px] font-bold text-[var(--ink)]" data-i18n-skip="">
            {bank} ••{last4}
         </span>
      </span>
   );
}

// ── Where the pesos go ───────────────────────────────────────────────────────────────────────────────────────────

/** Two ways: their bank's QR (it carries the right number), or typing it. */
export function WaysScreen({
   problem,
   onQr,
   onType
}: {
   problem: string;
   /** The text of the QR, or null when the picture has none. Resolves when the server answered. */
   onQr: (payload: string | null) => Promise<void>;
   onType: () => void;
}) {
   const picker = useRef<HTMLInputElement>(null);
   const [reading, setReading] = useState(false);
   const pick = async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      // The same picture again must count as a new try.
      event.target.value = '';
      if (!file) return;
      setReading(true);
      await onQr(await readQrFromImage(file));
      setReading(false);
   };
   return (
      <Screen name="ways">
         <Panel>
            <div className="flex items-center gap-[14px]">
               <img src="/withdraw/bank-qr-icon.webp" alt="" width={64} height={64} className="size-[64px] shrink-0 rounded-[16px]" />
               <Title>Where should the pesos go?</Title>
            </div>
            {problem ? <ErrorLine text={problem} /> : null}
            <input ref={picker} type="file" accept="image/*" hidden onChange={(e) => void pick(e)} data-testid="bank-qr-file" />
            <GoldButton busy={reading} onClick={() => picker.current?.click()}>
               {reading ? 'Reading your QR…' : 'Use my bank QR'}
            </GoldButton>
            <Text>Open your bank app, save your QR, and pick the picture here. No typing.</Text>
         </Panel>
         <TextLink onClick={onType} disabled={reading}>
            Type my account number
         </TextLink>
      </Screen>
   );
}

// What most borrowers use, listed before they search.
const POPULAR = ['GOTYME BANK', 'BDO', 'BPI', 'MARIBANK', 'UNIONDIGITAL BANK', 'METROBANK', 'LANDBANK /OFBANK', 'SECURITY BANK'];
const plain = (name: string) =>
   name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

/** Every typed word must be in the name; names with a word that starts like that come first. Nothing typed = the popular ones. */
const findBanks = (banks: Bank[], query: string): Bank[] => {
   const words = plain(query).split(' ').filter(Boolean);
   const popular = POPULAR.map((name) => banks.find((b) => b.name === name)).filter((b): b is Bank => Boolean(b));
   if (!words.length) return popular.length ? popular : banks.slice(0, 8);
   const rest = banks.filter((b) => !popular.includes(b)).sort((a, b) => a.name.localeCompare(b.name));
   const hits = [...popular, ...rest].filter((b) => words.every((w) => plain(b.name).includes(w)));
   const starts = (b: Bank) =>
      plain(b.name)
         .split(' ')
         .some((part) => part.startsWith(words[0]));
   return [...hits.filter(starts), ...hits.filter((b) => !starts(b))].slice(0, 6);
};

function BankPicker({ banks, bank, onPick }: { banks: Bank[]; bank: Bank | undefined; onPick: (bank: Bank) => void }) {
   const [open, setOpen] = useState(!bank);
   const [query, setQuery] = useState('');
   const found = useMemo(() => findBanks(banks, query), [banks, query]);
   const pick = (picked: Bank) => {
      onPick(picked);
      setOpen(false);
      setQuery('');
   };
   if (bank && !open)
      return (
         <button type="button" onClick={() => setOpen(true)} className={`${inputClass} flex items-center gap-[10px] text-left`}>
            <BankBadge name={bank.name} />
            <span className="min-w-0 flex-1 truncate font-semibold" data-i18n-skip="">
               {bank.name}
            </span>
            <span className="shrink-0 text-[16px] font-semibold text-[#6b55f7] dark:text-[#b3a6ff]">Change</span>
         </button>
      );
   return (
      <div>
         <div className="relative">
            <Search className="pointer-events-none absolute left-[14px] top-1/2 size-[18px] -translate-y-1/2 text-[var(--text-muted)]" />
            <input
               value={query}
               onChange={(e) => setQuery(e.target.value)}
               onKeyDown={(e) => {
                  // The keyboard's Go picks the first one.
                  if (e.key !== 'Enter' || !query.trim() || !found[0]) return;
                  e.preventDefault();
                  pick(found[0]);
               }}
               enterKeyHint="go"
               aria-label="Search banks"
               placeholder="Search banks"
               className={`${inputClass} pl-[42px]`}
            />
         </div>
         <div className="mt-[6px] divide-y divide-[var(--divider)] overflow-hidden rounded-[12px] border border-[var(--border-card)]">
            {found.map((b) => (
               <button
                  key={b.code}
                  type="button"
                  onClick={() => pick(b)}
                  className="flex min-h-[52px] w-full items-center gap-[10px] px-[12px] py-[8px] text-left hover:bg-[var(--surface-2)]"
               >
                  <BankBadge name={b.name} />
                  <span className="min-w-0 flex-1 truncate text-[17px] text-[var(--ink)]" data-i18n-skip="">
                     {b.name}
                  </span>
                  {b.code === bank?.code ? <Check className="size-[18px] shrink-0 text-[var(--primary)]" /> : null}
               </button>
            ))}
            {!found.length ? (
               <p className="px-[12px] py-[12px] text-[16px] text-[var(--text-muted)]">No match. Try fewer letters.</p>
            ) : null}
         </div>
      </div>
   );
}

const NUMBER_SAYS: Partial<Record<AccountNumberProblem, string>> = {
   own_phone: 'That is your phone number. Type the account number from your bank app.',
   card_number: "That's your card number. Use the account number from your bank app.",
   length: 'Account number is 6–20 digits.',
   not_digits: 'Account number is 6–20 digits.'
};

export type Typed = { bankCode: string; accountNumber: string; accountName: string };

function Field({
   id,
   label,
   hint,
   problem,
   children
}: {
   id: string;
   label: string;
   hint?: string;
   problem?: string;
   children: ReactNode;
}) {
   return (
      <div>
         <label htmlFor={id} className="block text-[17px] font-bold text-[var(--ink)]">
            {label}
         </label>
         <div className="mt-[6px]">{children}</div>
         {problem ? (
            <p id={`${id}-says`} role="alert" className="mt-[6px] text-[16px] font-semibold leading-[22px] text-[var(--danger-text)]">
               {problem}
            </p>
         ) : hint ? (
            <p id={`${id}-says`} className="mt-[6px] text-[15px] leading-[21px] text-[var(--text-muted)]">
               {hint}
            </p>
         ) : null}
      </div>
   );
}

/** Bank, account number, name. Continue always answers: it goes on, or says what is missing. */
export function TypeScreen({
   banks,
   typed,
   ownPhones,
   problem,
   onChange,
   onShowWhere,
   onContinue
}: {
   banks: Bank[];
   typed: Typed;
   ownPhones: string[];
   problem: string;
   onChange: (next: Partial<Typed>) => void;
   onShowWhere: () => void;
   onContinue: () => void;
}) {
   const [tried, setTried] = useState(false);
   const numberBox = useRef<HTMLInputElement>(null);
   const nameBox = useRef<HTMLInputElement>(null);
   const wrong = accountNumberProblem(typed.accountNumber, ownPhones);
   // Their own phone and a card number are said at once; "too short" only after Continue, not while they type.
   const atOnce = wrong === 'own_phone' || wrong === 'card_number';
   const numberSays = wrong && (atOnce || tried) ? NUMBER_SAYS[wrong] : undefined;
   const nameOk = typed.accountName.trim().length >= 2;
   const go = () => {
      setTried(true);
      if (!typed.bankCode) return;
      if (wrong && wrong !== 'looks_like_mobile') return numberBox.current?.focus();
      if (!nameOk) return nameBox.current?.focus();
      onContinue();
   };
   return (
      <Screen name="type">
         <Panel>
            <Title>Where should the pesos go?</Title>
            {problem ? <ErrorLine text={problem} /> : null}
            <div>
               <p className="mb-[6px] text-[17px] font-bold text-[var(--ink)]">Bank</p>
               <BankPicker
                  banks={banks}
                  bank={banks.find((b) => b.code === typed.bankCode)}
                  onPick={(b) => onChange({ bankCode: b.code })}
               />
               {tried && !typed.bankCode ? (
                  <p role="alert" className="mt-[6px] text-[16px] font-semibold text-[var(--danger-text)]">
                     Pick your bank.
                  </p>
               ) : null}
            </div>
            <Field
               id="bank-account-number"
               label="Account number"
               hint="From your bank app. Not your phone number. Not the number on your card."
               problem={numberSays}
            >
               <input
                  ref={numberBox}
                  id="bank-account-number"
                  value={typed.accountNumber}
                  onChange={(e) => onChange({ accountNumber: e.target.value.replace(/[^\d\s+-]/g, '').slice(0, 30) })}
                  inputMode="numeric"
                  autoComplete="off"
                  aria-invalid={Boolean(numberSays)}
                  aria-describedby="bank-account-number-says"
                  className={`${inputClass} text-[20px] font-semibold tabular-nums`}
               />
            </Field>
            {wrong === 'card_number' ? <TextLink onClick={onShowWhere}>Show me where to find it</TextLink> : null}
            <Field
               id="bank-account-name"
               label="Name on the account"
               hint="Exactly as your bank app shows it."
               problem={tried && !nameOk ? 'Type the name on the account.' : undefined}
            >
               <input
                  ref={nameBox}
                  id="bank-account-name"
                  value={typed.accountName}
                  onChange={(e) => onChange({ accountName: e.target.value.slice(0, 100) })}
                  autoComplete="name"
                  aria-invalid={tried ? !nameOk : false}
                  aria-describedby="bank-account-name-says"
                  className={inputClass}
               />
            </Field>
         </Panel>
         <GoldButton onClick={go}>Continue</GoldButton>
      </Screen>
   );
}

export function LooksLikePhoneScreen({ number, onFix, onReally }: { number: string; onFix: () => void; onReally: () => void }) {
   return (
      <Screen name="looks-like-phone">
         <Panel>
            <Title>This looks like a phone number</Title>
            <p className="text-[30px] font-extrabold tabular-nums leading-[1.2] text-[var(--ink)]" data-i18n-skip="">
               {number}
            </p>
            <Text>Banks pay to an account number. Open your bank app and look for Account number.</Text>
         </Panel>
         <GoldButton onClick={onFix}>Let me fix it</GoldButton>
         <TextLink onClick={onReally}>It really is my account number</TextLink>
      </Screen>
   );
}

/** Read it back before any price: the last moment a wrong number costs nothing. */
export function ReadBackScreen({
   bank,
   typed,
   fromQr,
   onYes,
   onChange
}: {
   bank: string;
   typed: Typed;
   fromQr: boolean;
   onYes: () => void;
   onChange: () => void;
}) {
   const number = cleanAccountNumber(typed.accountNumber);
   return (
      <Screen name="read-back">
         <Panel>
            <Title>Is this right?</Title>
            <span className="flex items-center gap-[10px]">
               <BankBadge name={bank} size={34} />
               <span className="min-w-0 text-[19px] font-bold leading-[1.25] text-[var(--ink)]" data-i18n-skip="">
                  {bank}
               </span>
            </span>
            <div>
               {fromQr ? <p className="mb-[2px] text-[16px] font-semibold text-[var(--text-muted)]">Read from your bank QR</p> : null}
               <p
                  className="flex flex-wrap gap-x-[14px] text-[34px] font-extrabold leading-[1.25] tabular-nums text-[var(--ink)]"
                  aria-label={number.split('').join(' ')}
                  data-i18n-skip=""
                  data-testid="read-back-number"
               >
                  {/* Two fours can be the same: the digits up to and with this four are its key. */}
                  {inFours(number)
                     .split(' ')
                     .map((four, i) => (
                        <span key={number.slice(0, (i + 1) * 4)}>{four}</span>
                     ))}
               </p>
               <p className="mt-[6px] break-words text-[19px] font-semibold text-[var(--ink)]" data-i18n-skip="">
                  {typed.accountName.trim()}
               </p>
            </div>
            <Text>Compare it with your bank app, digit by digit. A wrong number sends your money back, and that takes about a day.</Text>
         </Panel>
         <GoldButton onClick={onYes}>Yes, it&apos;s right</GoldButton>
         <TextLink onClick={onChange}>Change it</TextLink>
      </Screen>
   );
}

// ── How much ─────────────────────────────────────────────────────────────────────────────────────────────────────

export function AmountScreen({
   bank,
   last4,
   proven,
   amount,
   spendable,
   busy,
   problem,
   partnerWords,
   canAll,
   onAmount,
   onAll,
   onContinue,
   onOther
}: {
   bank: string;
   last4: string;
   proven: boolean;
   amount: string;
   spendable: number | null;
   busy: boolean;
   problem: string;
   partnerWords: string | null;
   canAll: boolean;
   onAmount: (next: string) => void;
   onAll: () => void;
   onContinue: () => void;
   onOther: () => void;
}) {
   const [tried, setTried] = useState(false);
   const typed = Number(amount);
   const outside = !(typed >= MIN_PHP) || typed > MAX_PHP;
   return (
      <Screen name="amount">
         <Panel>
            <div>
               <AccountChip bank={bank} last4={last4} />
               {proven ? (
                  <p className="mt-[6px] flex items-center gap-[6px] text-[16px] font-semibold text-[var(--green-text)]">
                     <Check aria-hidden="true" className="size-[18px]" strokeWidth={3} />
                     <span>Worked before</span>
                  </p>
               ) : null}
            </div>
            <Field
               id="bank-amount"
               label="How many pesos?"
               hint={`From ${peso(MIN_PHP)} to ${peso(MAX_PHP)}.`}
               problem={tried && outside ? `Type an amount from ${peso(MIN_PHP)} to ${peso(MAX_PHP)}.` : undefined}
            >
               <div className="flex gap-[8px]">
                  <div className="relative min-w-0 flex-1">
                     <span className="absolute left-[14px] top-1/2 -translate-y-1/2 text-[22px] font-bold text-[var(--text-muted)]">₱</span>
                     <input
                        id="bank-amount"
                        value={amount}
                        onChange={(e) => onAmount(e.target.value.replace(/[^\d.]/g, '').replace(/(\.\d{0,2}).*/, '$1'))}
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="0"
                        aria-describedby="bank-amount-says"
                        className={`${inputClass} pl-[36px] text-[22px] font-bold tabular-nums`}
                     />
                  </div>
                  <button
                     type="button"
                     disabled={busy || !canAll}
                     onClick={onAll}
                     className="min-h-[52px] shrink-0 rounded-[10px] border-2 border-[#6b55f7] px-[14px] text-[17px] font-bold text-[#6b55f7] active:scale-[0.98] disabled:opacity-50 dark:text-[#b3a6ff]"
                  >
                     All of it
                  </button>
               </div>
            </Field>
            {spendable != null ? <p className="text-[16px] text-[var(--ink)]">{`You have ${spendable} USDC.`}</p> : null}
            {problem ? <ErrorLine text={problem} /> : null}
            {problem ? <PartnerWords text={partnerWords} /> : null}
         </Panel>
         <GoldButton
            busy={busy}
            onClick={() => {
               setTried(true);
               if (!outside) onContinue();
            }}
         >
            {busy ? 'One moment…' : 'Continue'}
         </GoldButton>
         <TextLink onClick={onOther} disabled={busy}>
            Use another account
         </TextLink>
      </Screen>
   );
}

/** The wallet holds less than this price needs: the most that fits, one tap away. Never a dead Confirm. */
export function NotEnoughScreen({
   fits,
   spendable,
   busy,
   onSend,
   onChange
}: {
   fits: number | null;
   spendable: number;
   busy: boolean;
   onSend: (pesos: number) => void;
   onChange: () => void;
}) {
   if (fits === null)
      return (
         <Screen name="too-small">
            <Panel>
               <Title>That is less than the bank takes</Title>
               <Text>{`You have ${spendable} USDC. The least for one cash-out is ${peso(MIN_PHP)}.`}</Text>
            </Panel>
            <GoldButton onClick={onChange}>Change the amount</GoldButton>
         </Screen>
      );
   return (
      <Screen name="not-enough">
         <Panel>
            <Title>{`You have enough for ${peso(fits)}`}</Title>
         </Panel>
         <GoldButton busy={busy} onClick={() => onSend(fits)}>
            {`Send ${peso(fits)}`}
         </GoldButton>
         <TextLink onClick={onChange} disabled={busy}>
            Change the amount
         </TextLink>
      </Screen>
   );
}

// ── What became of the last one ──────────────────────────────────────────────────────────────────────────────────

export function CameBackScreen({
   bank,
   last4,
   refunded,
   reason,
   onCheck
}: {
   bank: string;
   last4: string;
   refunded: boolean;
   reason: string | null;
   onCheck: () => void;
}) {
   const say = useSentences();
   return (
      <Screen name="came-back">
         <Panel>
            <Title>Your last cash-out came back</Title>
            <p className="text-[17px] leading-[24px] text-[var(--ink)]" data-i18n-skip="">
               {refunded ? say.back(last4, bank) : say.coming(last4, bank)}
            </p>
            <PartnerWords text={reason} />
         </Panel>
         <GoldButton onClick={onCheck}>Check the account number</GoldButton>
         <MessageUs from="cashout_failed" />
      </Screen>
   );
}

export function StillOnItsWayScreen({ bank, last4, onDone }: { bank: string | null; last4: string | null; onDone: () => void }) {
   return (
      <Screen name="still-on-its-way">
         <Panel>
            <Title>One cash-out is still on its way</Title>
            {bank && last4 ? <AccountChip bank={bank} last4={last4} /> : null}
            <Text>Wait until it arrives before you send another.</Text>
         </Panel>
         <GoldButton onClick={onDone}>Done</GoldButton>
      </Screen>
   );
}

/** Stableyard has to step in. No retry here, on purpose: a second payment could be paid twice. */
export function OnHoldScreen({ onDone }: { onDone: () => void }) {
   return (
      <Screen name="on-hold">
         <Panel>
            <Title>We are looking at this one</Title>
            <Text>Your cash-out is on hold. You do not need to do anything. We will message you.</Text>
         </Panel>
         <GoldButton onClick={onDone}>Done</GoldButton>
      </Screen>
   );
}

/** The bank partner does not take their ID. The only way on is a new ID check; trying again would be refused again. */
export function AnotherIdScreen({
   refusal,
   checking,
   busy,
   problem,
   onStart,
   onLook
}: {
   refusal: IdRefusal;
   /** They opened the new check: we look by ourselves whether it is done. */
   checking: boolean;
   busy: boolean;
   problem: string;
   onStart: () => void;
   onLook: () => void;
}) {
   const say = useSentences();
   const look = useRef(onLook);
   useEffect(() => {
      look.current = onLook;
   }, [onLook]);
   useEffect(() => {
      if (!checking) return;
      const back = () => {
         if (document.visibilityState === 'visible') look.current();
      };
      const timer = window.setInterval(back, 8000);
      document.addEventListener('visibilitychange', back);
      return () => {
         window.clearInterval(timer);
         document.removeEventListener('visibilitychange', back);
      };
   }, [checking]);
   return (
      <Screen name="another-id">
         <Panel>
            <Title>The bank partner needs another ID</Title>
            {refusal.reason === 'unsupported_document_type' ? (
               <p className="text-[17px] leading-[24px] text-[var(--ink)]" data-i18n-skip="">
                  {say.otherId(refusal.accepted.join(', '))}
               </p>
            ) : (
               <Text>Something on your ID could not be read. Please check your ID again.</Text>
            )}
            {problem ? <ErrorLine text={problem} /> : null}
            {checking ? (
               <p aria-live="polite" className="flex items-center gap-[10px] text-[16px] font-semibold text-[var(--text-muted)]">
                  <Loader2 aria-hidden="true" className="size-[18px] animate-spin text-[#6b55f7]" />
                  <span>Checking your ID…</span>
               </p>
            ) : null}
         </Panel>
         <GoldButton busy={busy} onClick={onStart}>
            Check my ID again
         </GoldButton>
         {problem ? <MessageUs from="cashout_id" /> : null}
      </Screen>
   );
}
