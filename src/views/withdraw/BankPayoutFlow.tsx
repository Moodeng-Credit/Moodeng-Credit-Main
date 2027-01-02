import { useCallback, useEffect, useRef, useState } from 'react';

import { Check, Clock, Loader2 } from 'lucide-react';

import { MessengerGlyph, messengerSupportLinkProps } from '@/components/support/MessengerChatButton';

import { isValidEmail } from '@/lib/accountEmail';
import {
   accountNumberProblem,
   afterLook,
   askCashOut,
   type Bank,
   type CashOutBody,
   type CashOutReply,
   cleanAccountNumber,
   correctedAll,
   costOfPrice,
   type DepositInstructions,
   guessAll,
   type IdRefusal,
   largestThatFits,
   type Payout,
   type PayoutOutcome,
   readSavedAccount,
   type SavedAccount,
   writeSavedAccount
} from '@/lib/pesoCashOut';
import { isPlaceholderEmail } from '@/lib/phoneAuth';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { useUsdcRate } from '@/lib/useUsdcRate';
import { GoldButton } from '@/views/indonesia/ui';
import AccountNumberCard from '@/views/withdraw/AccountNumberCard';
import {
   PREVIEW_BANKS,
   PREVIEW_NAME,
   PREVIEW_PHONE,
   previewPrice,
   previewReply,
   previewScene,
   SCENE_NUMBER,
   SCENE_REASON
} from '@/views/withdraw/bankPayoutPreview';
import {
   AccountChip,
   AmountScreen,
   AnotherIdScreen,
   CameBackScreen,
   LooksLikePhoneScreen,
   NotEnoughScreen,
   OnHoldScreen,
   ReadBackScreen,
   StillOnItsWayScreen,
   type Typed,
   TypeScreen,
   WaysScreen
} from '@/views/withdraw/bankPayoutScreens';
import { hintClass, inputClass, linkClass, peso, SETUP_ART } from '@/views/withdraw/bankPayoutStyle';
import { ConnectingCard, ErrorLine, IdCheckNote, Panel, SetupBanner, SetupStepper } from '@/views/withdraw/bankPayoutUi';

// "Straight to your bank": cash out to a Philippine bank account. The person gives their account (read from their own
// bank QR, or typed), checks it, says how many pesos, sees the price, and confirms. Then the app sends that USDC from
// their Moodeng wallet to the payment's own address and Stableyard pays the pesos out. Borrowers never read that name:
// on the screens it is "the bank partner".
// Everything server-side is supabase/functions/stableyard-deposit-address/cashOut.ts; the rules for account numbers,
// amounts and outcomes are supabase/functions/_shared/pesoCashOut.ts; the screens are bankPayoutScreens.tsx.
//
// The order: what became of the last one (still on its way, on hold, came back) → one-time setup (email + ID) → where
// the pesos go → the read-back → how much → the price → on its way.
// An account that already got its pesos skips "where" and the read-back.
//
// Pictures without a server: /withdraw-preview?to=bank&sim=<name> (bankPayoutPreview.ts).

const BASE_USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const QR_UNREADABLE = 'We could not read an account from this QR. Type it instead.';
const NO_PRICE = 'Could not get a price right now. Try again in a minute.';

// "Use my Moodeng ID" (share the Didit check with Stableyard) is off, as it was: the first live share (2026-11-14) got
// stuck on their side. Everyone does Stableyard's own ID check until they fix it.
const OFFER_MOODENG_ID_SHARE = false;
// A shared Moodeng ID check that Stableyard is still copying or reviewing.
const REUSE_PENDING = new Set(['sharing', 'submitting', 'imported']);
// ID states where the person has nothing to do but wait (or is busy on Stableyard's page).
const KYC_WAITING = new Set(['pending', 'in_progress', 'requires_review', 'in_review']);
// While the ID is being checked, look this often, for at most this many times (~10 minutes).
const SETUP_POLL_MS = 6000;
const SETUP_POLL_MAX = 100;
const PAYOUT_POLL_MS = 5000;

/** A page of Stableyard's, in its own tab. In-app browsers that open no tab go there in this one. */
const openPage = (url: string) => {
   const tab = window.open(url, '_blank');
   if (tab) tab.opener = null;
   else window.location.assign(url);
};

type Step =
   | 'loading'
   | 'verify'
   | 'ways'
   | 'tip'
   | 'type'
   | 'phone'
   | 'readback'
   | 'amount'
   /** Stableyard wants a one-time form before it prices the payout. */
   | 'compliance'
   /** The payment exists and Stableyard is still working out the price. */
   | 'pricing'
   | 'quote'
   | 'sending'
   | 'tracking'
   | 'came_back'
   | 'still_open'
   | 'on_hold'
   | 'another_id';

const NOTHING: Typed = { bankCode: '', accountNumber: '', accountName: '' };

export default function BankPayoutFlow({
   isPreview,
   userId,
   spendable,
   send,
   onDone
}: {
   isPreview: boolean;
   /** Whose phone memory this is (readSavedAccount). */
   userId: string;
   spendable: number | null;
   send: (
      toAddress: string,
      amount: string,
      exchange: string,
      onSubmitted?: () => void
   ) => Promise<{ hash: string; confirmed: boolean } | null>;
   onDone: () => void;
}) {
   const ask = useCallback((body: CashOutBody) => (isPreview ? previewReply(body) : askCashOut(body)), [isPreview]);
   const { value: pesosPerUsdc } = useUsdcRate('php');

   const [step, setStep] = useState<Step>('loading');
   const [error, setError] = useState('');
   const [partnerWords, setPartnerWords] = useState<string | null>(null);
   const [busy, setBusy] = useState(false);

   // One-time setup.
   const [setup, setSetup] = useState<CashOutReply | null>(null);
   const [challengeId, setChallengeId] = useState('');
   const [code, setCode] = useState('');
   // Where the code goes: the login email, or blank for Telegram / phone / TikTok sign-ups whose login email is a
   // placeholder nobody can read, so they type a real one.
   const [codeEmail, setCodeEmail] = useState('');
   const [useHostedCheck, setUseHostedCheck] = useState(false);

   // The account.
   const [banks, setBanks] = useState<Bank[]>([]);
   const [typed, setTyped] = useState<Typed>(NOTHING);
   const [fromQr, setFromQr] = useState(false);
   const [proven, setProven] = useState(false);
   /** "It really is my account number", for this very number. */
   const [mobileConfirmed, setMobileConfirmed] = useState(false);

   // The price.
   const [amount, setAmount] = useState('');
   const [paymentId, setPaymentId] = useState('');
   const [deposit, setDeposit] = useState<DepositInstructions | null>(null);
   const [marketRate, setMarketRate] = useState<number | null>(null);
   const [expiresAt, setExpiresAt] = useState<number | null>(null);
   const [now, setNow] = useState(Date.now());
   const [complianceUrl, setComplianceUrl] = useState('');
   const pricingTries = useRef(0);
   /** "All of it": the first price may be corrected once. */
   const wantsAll = useRef(false);

   // The payout being followed, or the last one.
   const [payout, setPayout] = useState<Pick<Payout, 'bank' | 'last4' | 'amount'> | null>(null);
   const [outcome, setOutcome] = useState<PayoutOutcome>('pending');
   const [reason, setReason] = useState<string | null>(null);
   const [sentAt, setSentAt] = useState(0);
   const [clock, setClock] = useState(Date.now());

   // Another ID.
   const [refusal, setRefusal] = useState<IdRefusal>({ reason: 'identity_data_missing' });
   const [idSession, setIdSession] = useState('');

   const bank = banks.find((b) => b.code === typed.bankCode);
   const number = cleanAccountNumber(typed.accountNumber);
   const last4 = number.slice(-4);
   const phones = setup?.ownPhones ?? [];

   const say = (words: string, theirs: string | null | undefined = null) => {
      setError(words);
      setPartnerWords(theirs ?? null);
   };
   const change = (next: Partial<Typed>) => {
      setTyped((was) => ({ ...was, ...next }));
      setProven(false);
      setFromQr(false);
      setMobileConfirmed(false);
      say('');
   };
   const goTo = (next: Step) => {
      say('');
      setStep(next);
   };

   useEffect(() => {
      if (isPreview) return;
      void getSupabaseBrowserClient()
         .auth.getUser()
         .then(({ data }: { data: { user: { email?: string } | null } }) => {
            const login = data.user?.email ?? '';
            if (login && !isPlaceholderEmail(login)) setCodeEmail((current) => current || login);
         });
   }, [isPreview]);

   // ── Opening ──

   /** What the last payout says: keep, prove or forget the account, and show that first. True = this is the screen now. */
   const settle = (saved: SavedAccount, reply: CashOutReply): boolean => {
      const next = afterLook(saved, reply.outcome);
      writeSavedAccount(userId, next.account);
      setOutcome(reply.outcome ?? 'pending');
      setReason(reply.reason ?? null);
      if (next.show === 'worked') return false;
      if (next.show === 'came_back') {
         // The bank stays picked, the number that bounced is gone.
         setTyped({ bankCode: saved.bankCode, accountNumber: '', accountName: saved.accountName });
         setProven(false);
      }
      setStep(next.show);
      return true;
   };

   const loadSetup = async () => {
      say('');
      setStep('loading');
      const res = await ask({ cashOut: 'setup' });
      setSetup(res);
      if (!res.ok) {
         // No account was made, so the email and ID steps can't work yet: the verify step says why, or offers Try again.
         say(res.code === 'no_wallet' || res.code === 'cash_out_off' ? '' : (res.error ?? 'Could not start. Try again.'));
         return setStep('verify');
      }
      if (!res.emailVerified || !res.kycApproved) return setStep('verify');
      const list = await ask({ cashOut: 'bank_list' });
      const all = list.banks ?? [];
      if (!list.ok || !all.length) {
         setSetup({ ok: false });
         say(list.error ?? 'Could not load banks. Try again.');
         return setStep('verify');
      }
      setBanks(all);
      const saved = readSavedAccount(userId);
      if (saved?.proven && all.some((b) => b.code === saved.bankCode)) {
         setTyped({ bankCode: saved.bankCode, accountNumber: saved.accountNumber, accountName: saved.accountName });
         setProven(true);
         // A number that looks like a mobile one was confirmed back then, and the pesos arrived.
         setMobileConfirmed(true);
         return setStep('amount');
      }
      setTyped((was) => ({ ...was, accountName: was.accountName || (res.verifiedName ?? '') }));
      setStep('ways');
   };

   const open = async () => {
      say('');
      setStep('loading');
      const saved = readSavedAccount(userId);
      if (saved) {
         // The server may never have heard that this one was paid (the app closed in that second): say it again.
         if (saved.txHash && !saved.proven) await ask({ cashOut: 'sent', paymentId: saved.paymentId, txHash: saved.txHash });
         const look = await ask({ cashOut: 'get', paymentId: saved.paymentId });
         if (look.ok) {
            setPaymentId(saved.paymentId);
            setPayout({
               bank: look.payout?.bank ?? null,
               last4: look.payout?.last4 ?? saved.accountNumber.slice(-4),
               amount: look.payout?.amount ?? null
            });
            const started = Date.parse(look.payout?.startedAt ?? '');
            setSentAt(Number.isFinite(started) ? started : Date.now());
            if (settle(saved, look)) return;
         } else if (look.code === 'not_yours') {
            writeSavedAccount(userId, null);
         } else if (!saved.proven) {
            // Not known yet whether that one arrived: no form over it.
            setSetup({ ok: false });
            say(look.error ?? 'Could not start. Try again.');
            return setStep('verify');
         }
      }
      await loadSetup();
   };

   useEffect(() => {
      const scene = isPreview ? previewScene() : null;
      if (!scene) {
         void open();
         return;
      }
      // A preview scene: the screen as it is, with nothing asked.
      setBanks(PREVIEW_BANKS);
      setSetup({ ok: true, emailVerified: true, kycApproved: true, ownPhones: [PREVIEW_PHONE], verifiedName: PREVIEW_NAME });
      setTyped({ bankCode: PREVIEW_BANKS[1].code, accountNumber: scene.accountNumber ?? SCENE_NUMBER, accountName: PREVIEW_NAME });
      setFromQr(Boolean(scene.fromQr));
      setProven(Boolean(scene.proven));
      setAmount(scene.amount ?? '');
      setPayout({ bank: PREVIEW_BANKS[1].name, last4: SCENE_NUMBER.slice(-4), amount: Number(scene.amount ?? 1000) });
      setSentAt(Date.now());
      setClock(Date.now());
      setPaymentId('payment_preview');
      if (scene.qrFailed) say(QR_UNREADABLE);
      if (scene.step === 'came_back') {
         setReason(SCENE_REASON);
         setOutcome(scene.refunded ? 'refunded' : 'failed');
      }
      if (scene.arrived) setOutcome('succeeded');
      if (scene.acceptedIds) setRefusal({ reason: 'unsupported_document_type', accepted: scene.acceptedIds });
      if (scene.step === 'quote') showPayment(previewPrice(Number(scene.amount), scene), Number(scene.amount));
      else setStep(scene.step);
      // Once, when the cash-out opens.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);

   // On the ID step, look quietly so the next screen shows by itself once the ID is approved: every few seconds while it is
   // being checked, and whenever the person comes back to this tab. "Check again" stays as a fallback.
   const emailVerified = Boolean(setup?.emailVerified);
   const kycApproved = Boolean(setup?.kycApproved);
   const idWaiting = REUSE_PENDING.has(setup?.reuseImportStatus ?? '') || KYC_WAITING.has(setup?.kycStatus ?? '');
   useEffect(() => {
      if (step !== 'verify' || !emailVerified || kycApproved) return;
      let stopped = false;
      let polls = 0;
      const look = async () => {
         if (stopped) return;
         const res = await ask({ cashOut: 'setup' });
         if (stopped || !res.ok) return;
         if (res.emailVerified && res.kycApproved) return void loadSetup();
         setSetup(res);
      };
      const onBack = () => {
         if (document.visibilityState === 'visible') void look();
      };
      document.addEventListener('visibilitychange', onBack);
      window.addEventListener('focus', onBack);
      const timer = idWaiting
         ? setInterval(() => {
              polls += 1;
              if (polls > SETUP_POLL_MAX) return clearInterval(timer);
              void look();
           }, SETUP_POLL_MS)
         : undefined;
      return () => {
         stopped = true;
         document.removeEventListener('visibilitychange', onBack);
         window.removeEventListener('focus', onBack);
         if (timer) clearInterval(timer);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [step, emailVerified, kycApproved, idWaiting, ask]);

   const runSetup = async (body: CashOutBody) => {
      setBusy(true);
      say('');
      const res = await ask(body);
      setBusy(false);
      if (!res.ok) {
         if (res.code === 'no_wallet') return setSetup({ ok: false, code: 'no_wallet' });
         return say(res.error ?? 'Something went wrong. Try again.', res.reason);
      }
      if (res.challengeId) setChallengeId(res.challengeId);
      if (body.cashOut === 'kyc_start' && res.verificationUrl) openPage(res.verificationUrl);
      if (body.cashOut === 'email_confirm' || body.cashOut === 'kyc_import') void loadSetup();
   };

   // ── The account ──

   /** The next screen for this account: what is wrong with it, or the read-back. The same rules for a QR and for typing. */
   const check = (account: Typed) => {
      const wrong = accountNumberProblem(account.accountNumber, phones);
      if (wrong === 'looks_like_mobile') return setStep('phone');
      setStep(wrong || account.accountName.trim().length < 2 || !account.bankCode ? 'type' : 'readback');
   };

   const readQr = async (payload: string | null) => {
      say('');
      const res = payload ? await ask({ cashOut: 'qr_read', qrPayload: payload }) : null;
      if (!res?.ok || !res.account) return say(res?.code === 'cash_out_off' && res.error ? res.error : QR_UNREADABLE);
      const { bankCode, accountNumber, accountName } = res.account;
      const account = { bankCode, accountNumber, accountName: accountName ?? setup?.verifiedName ?? '' };
      change(account);
      setFromQr(true);
      check(account);
   };

   // ── The price ──

   /** One reply (a new price, or the same payment read again) → the next screen. `pesos` = what was asked for. */
   const showPayment = (res: CashOutReply, pesos: number) => {
      const payment = res.result?.payment;
      const next = res.result?.nextAction;
      const backToAmount = (words: string, theirs?: string | null) => {
         setStep('amount');
         say(words, theirs);
      };
      if (res.code === 'reverify_identity') {
         // Trying again would be refused again: the only way on is another ID.
         setRefusal(res.idRefusal ?? { reason: 'identity_data_missing' });
         setIdSession('');
         return goTo('another_id');
      }
      if (res.code === 'payout_open') {
         setPayout(res.payout ?? null);
         return goTo(res.outcome === 'on_hold' ? 'on_hold' : 'still_open');
      }
      if (res.code === 'looks_like_mobile') return goTo('phone');
      if (res.code === 'own_phone' || res.code === 'card_number' || res.code === 'bad_account') {
         // The server knows a number of theirs that this screen did not.
         setProven(false);
         setStep('type');
         return say(res.error ?? '');
      }
      if (!res.ok || !payment?.id) return backToAmount(res.error ?? NO_PRICE, res.reason);
      setPaymentId(payment.id);
      if (res.outcome === 'expired' || res.outcome === 'failed')
         return backToAmount('That price ran out. Tap Continue for a new one.', res.reason);
      const instructions = next?.depositInstructions;
      if (instructions) {
         if (instructions.chainId !== 8453 || instructions.tokenAddress.toLowerCase() !== BASE_USDC || instructions.decimals !== 6)
            return backToAmount('This payout needs a different coin. Please message us.');
         const corrected = wantsAll.current && spendable != null ? correctedAll(pesos, spendable, Number(instructions.amount)) : null;
         wantsAll.current = false;
         if (corrected !== null) return void getPrice(corrected);
         setDeposit(instructions);
         setMarketRate(res.marketRate ?? null);
         const expiry = next?.expiresAt ?? payment.quoteExpiresAt ?? payment.expiresAt;
         setExpiresAt(expiry ? new Date(expiry).getTime() : null);
         setNow(Date.now());
         return setStep('quote');
      }
      if (next?.type === 'complete_compliance' && next.url) {
         setComplianceUrl(next.url);
         return setStep('compliance');
      }
      // Something of the one-time setup is open again (their email, their ID check): back to that step.
      if (next?.type === 'start_kyc_session' || next?.type === 'verify_account_email') return void loadSetup();
      if (next?.type === 'wait_for_partner_kyc') return backToAmount('Your ID is still being checked. Try again in a few minutes.');
      if (next?.type === 'contact_support') return backToAmount('The bank partner stopped this one. Please message us.');
      pricingTries.current = 0;
      setNow(Date.now());
      setStep('pricing');
   };

   const createPayment = (pesos: number) =>
      ask({
         cashOut: 'bank_create',
         bankCode: typed.bankCode,
         accountNumber: number,
         beneficiaryName: typed.accountName.trim(),
         amount: String(pesos),
         requestKey: crypto.randomUUID(),
         ...(mobileConfirmed ? { mobileConfirmed: true } : {})
      });

   const getPrice = async (pesos: number) => {
      setAmount(String(pesos));
      setBusy(true);
      say('');
      const res = await createPayment(pesos);
      setBusy(false);
      showPayment(res, pesos);
   };

   const all = spendable != null ? guessAll(spendable, pesosPerUsdc) : null;
   const getAll = () => {
      if (all === null) return;
      wantsAll.current = true;
      void getPrice(all);
   };

   // Stableyard never moves a payment on once the form is done (it keeps asking for it), so after the form we start a
   // fresh one; only if that one still asks has the form not landed.
   const afterForm = async () => {
      setBusy(true);
      say('');
      const res = await createPayment(Number(amount));
      setBusy(false);
      if (res.ok && res.result?.nextAction?.type === 'complete_compliance') {
         setComplianceUrl(res.result.nextAction.url ?? complianceUrl);
         return say("The bank partner hasn't received the form yet. Finish it, then try again.");
      }
      showPayment(res, Number(amount));
   };

   // While Stableyard prices the payout, read it again every few seconds (up to ~1 minute).
   useEffect(() => {
      if (step !== 'pricing' || !paymentId) return;
      let stopped = false;
      const t = setTimeout(async () => {
         pricingTries.current += 1;
         const res = await ask({ cashOut: 'get', paymentId });
         if (stopped) return;
         const next = res.result?.nextAction;
         const waiting = !next?.type || ['payment_method', 'none', 'transaction'].includes(next.type);
         if (res.ok && (next?.depositInstructions || res.outcome === 'expired' || !waiting)) return showPayment(res, Number(amount));
         if (pricingTries.current >= 20) {
            setStep('amount');
            return say('The bank partner is taking long to give a price. Try again in a few minutes.');
         }
         setNow(Date.now());
      }, 3000);
      return () => {
         stopped = true;
         clearTimeout(t);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [step, paymentId, now]);

   // The price runs out.
   useEffect(() => {
      if (step !== 'quote') return;
      const t = setInterval(() => setNow(Date.now()), 1000);
      return () => clearInterval(t);
   }, [step]);

   // ── Sending, and following it ──

   const tellSent = async (id: string, txHash: string) => {
      for (let i = 0; i < 4; i += 1) {
         if ((await ask({ cashOut: 'sent', paymentId: id, txHash })).ok) return;
         await new Promise((r) => setTimeout(r, 4000));
      }
   };

   const confirmSend = async () => {
      if (!deposit) return;
      setBusy(true);
      goTo('sending');
      try {
         // The label it is recorded under. The app shows it without the "via …" (src/lib/moneyHistory.ts).
         const sent = await send(deposit.address, deposit.amount, `${bank?.name ?? 'bank'} via Stableyard`);
         if (!sent) return setStep('quote');
         // Not proven: that is for the payout to say, when it arrived.
         writeSavedAccount(userId, {
            bankCode: typed.bankCode,
            accountNumber: number,
            accountName: typed.accountName.trim(),
            paymentId,
            proven: false,
            txHash: sent.hash
         });
         void tellSent(paymentId, sent.hash);
         setPayout({ bank: bank?.name ?? null, last4, amount: Number(amount) });
         setOutcome('pending');
         setReason(null);
         setSentAt(Date.now());
         setClock(Date.now());
         setStep('tracking');
      } catch (err) {
         setStep('quote');
         say((err as Error).message || 'The send did not go through. Nothing left your wallet.');
      } finally {
         setBusy(false);
      }
   };

   useEffect(() => {
      if (step !== 'tracking' || outcome === 'succeeded') return;
      const t = setInterval(() => setClock(Date.now()), 1000);
      return () => clearInterval(t);
   }, [step, outcome]);

   // After the USDC is sent, follow the payout until the pesos arrived, came back, or it is put on hold.
   useEffect(() => {
      if (step !== 'tracking' || !paymentId || outcome === 'succeeded') return;
      // The preview scene "tracking" stays as it is.
      if (isPreview && previewScene()?.step === 'tracking') return;
      let stopped = false;
      const t = setInterval(async () => {
         // The preview answers at once; hold it ~12s so the waiting can be seen.
         if (isPreview && Date.now() - sentAt < 12_000) return;
         const res = await ask({ cashOut: 'get', paymentId });
         if (stopped || !res.ok || !res.outcome || res.outcome === 'pending' || res.outcome === 'expired') return;
         const saved = readSavedAccount(userId);
         // Storage may be blocked: then there is nothing to keep, but the screen still follows.
         settle(saved?.paymentId === paymentId ? saved : { ...typed, accountNumber: number, paymentId, proven: false }, res);
      }, PAYOUT_POLL_MS);
      return () => {
         stopped = true;
         clearInterval(t);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [step, paymentId, outcome, isPreview, sentAt]);

   // ── Another ID ──

   const startId = async () => {
      setBusy(true);
      say('');
      const res = await ask({ cashOut: 'kyc_start' });
      setBusy(false);
      if (!res.ok || !res.verificationUrl) return say(res.error ?? 'Could not open the ID check. Please message us.');
      setIdSession(res.sessionId ?? '');
      openPage(res.verificationUrl);
   };
   const lookAtId = async () => {
      const res = await ask({ cashOut: 'kyc_status' });
      if (!res.ok || !idSession || res.sessionId !== idSession) return;
      if (res.kycStatus === 'approved') {
         setIdSession('');
         goTo('amount');
      } else if (res.kycStatus === 'rejected' || res.kycStatus === 'expired') {
         setIdSession('');
         say('That ID check did not work. Please check your ID again.');
      }
   };

   // ── The screens ──

   if (step === 'loading') return <ConnectingCard />;

   if (step === 'ways') return <WaysScreen problem={error} onQr={readQr} onType={() => goTo('tip')} />;
   if (step === 'tip') return <AccountNumberCard onContinue={() => setStep('type')} />;
   if (step === 'type')
      return (
         <TypeScreen
            banks={banks}
            typed={typed}
            ownPhones={phones}
            problem={error}
            onChange={change}
            onShowWhere={() => setStep('tip')}
            onContinue={() => check(typed)}
         />
      );
   if (step === 'phone')
      return (
         <LooksLikePhoneScreen
            number={number}
            onFix={() => setStep('type')}
            onReally={() => {
               setMobileConfirmed(true);
               setStep(typed.accountName.trim().length < 2 ? 'type' : 'readback');
            }}
         />
      );
   if (step === 'readback')
      return (
         <ReadBackScreen
            bank={bank?.name ?? ''}
            typed={typed}
            fromQr={fromQr}
            onYes={() => goTo('amount')}
            onChange={() => goTo(fromQr ? 'ways' : 'type')}
         />
      );
   if (step === 'amount')
      return (
         <AmountScreen
            bank={bank?.name ?? ''}
            last4={last4}
            proven={proven}
            amount={amount}
            spendable={spendable}
            busy={busy}
            problem={error}
            partnerWords={partnerWords}
            canAll={all !== null}
            onAmount={(next) => {
               setAmount(next);
               say('');
            }}
            onAll={getAll}
            onContinue={() => {
               wantsAll.current = false;
               void getPrice(Number(amount));
            }}
            onOther={() => {
               change({ ...NOTHING, accountName: setup?.verifiedName ?? '' });
               setStep('ways');
            }}
         />
      );
   if (step === 'came_back')
      return (
         <CameBackScreen
            bank={payout?.bank ?? bank?.name ?? 'your bank'}
            last4={payout?.last4 ?? ''}
            refunded={outcome === 'refunded'}
            reason={reason}
            onCheck={() => void loadSetup()}
         />
      );
   if (step === 'still_open') return <StillOnItsWayScreen bank={payout?.bank ?? null} last4={payout?.last4 ?? null} onDone={onDone} />;
   if (step === 'on_hold') return <OnHoldScreen onDone={onDone} />;
   if (step === 'another_id')
      return (
         <AnotherIdScreen
            refusal={refusal}
            checking={Boolean(idSession)}
            busy={busy}
            problem={error}
            onStart={() => void startId()}
            onLook={() => void lookAtId()}
         />
      );

   if (step === 'verify' && setup && !setup.ok) {
      const noWallet = setup.code === 'no_wallet';
      // The switch is off: say so plainly, never the raw error.
      const paused = setup.code === 'cash_out_off';
      return (
         <div className="space-y-[12px]">
            <SetupBanner art="email" line={noWallet ? 'Nothing to cash out yet' : paused ? 'Cash-out is paused' : 'Could not start'} />
            <Panel>
               {noWallet ? (
                  <p className="text-center text-[17px] leading-[24px] text-[var(--ink)]">
                     Cash-out opens once your first loan is in your Moodeng wallet.
                  </p>
               ) : paused ? (
                  <p className="text-center text-[17px] leading-[24px] text-[var(--ink)]">
                     We&apos;re fixing cash-out. Your money is safe in your Moodeng app. Please check back soon.
                  </p>
               ) : (
                  <>
                     {error ? <ErrorLine text={error} /> : null}
                     <GoldButton onClick={() => void open()}>Try again</GoldButton>
                  </>
               )}
            </Panel>
         </div>
      );
   }

   if (step === 'verify') {
      const reviewing =
         REUSE_PENDING.has(setup?.reuseImportStatus ?? '') || setup?.kycStatus === 'requires_review' || setup?.kycStatus === 'in_review';
      const offerReuse = OFFER_MOODENG_ID_SHARE && Boolean(setup?.reuseAvailable && setup?.consentText) && !useHostedCheck && !reviewing;
      const idStep = emailVerified && !kycApproved;
      return (
         <div className="space-y-[12px]">
            <SetupBanner
               art={emailVerified ? 'id' : 'email'}
               line={!emailVerified ? 'Step 1 · Your email' : reviewing ? 'Checking your ID…' : 'Step 2 · Your ID'}
            />
            <Panel>
               <SetupStepper done={emailVerified ? (kycApproved ? 2 : 1) : 0} />
               {error ? <ErrorLine text={error} /> : null}
               {!kycApproved && !reviewing ? <IdCheckNote /> : null}
               {!emailVerified ? (
                  <div className="space-y-[10px]">
                     <input
                        value={codeEmail}
                        onChange={(e) => setCodeEmail(e.target.value.trim())}
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        aria-label="Your email"
                        placeholder="Your email"
                        className={inputClass}
                     />
                     {challengeId ? (
                        <>
                           <input
                              value={code}
                              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                              inputMode="numeric"
                              autoComplete="one-time-code"
                              aria-label="6-digit code"
                              placeholder="6-digit code"
                              className={inputClass}
                           />
                           <GoldButton
                              busy={busy}
                              disabled={code.length !== 6}
                              onClick={() => void runSetup({ cashOut: 'email_confirm', challengeId, code })}
                           >
                              Confirm
                           </GoldButton>
                           <button
                              type="button"
                              className={linkClass}
                              disabled={busy || !isValidEmail(codeEmail) || isPlaceholderEmail(codeEmail)}
                              onClick={() => void runSetup({ cashOut: 'email_start', email: codeEmail })}
                           >
                              Send again
                           </button>
                        </>
                     ) : (
                        <GoldButton
                           busy={busy}
                           disabled={!isValidEmail(codeEmail) || isPlaceholderEmail(codeEmail)}
                           onClick={() => void runSetup({ cashOut: 'email_start', email: codeEmail })}
                        >
                           Send code
                        </GoldButton>
                     )}
                  </div>
               ) : null}
               {idStep && reviewing ? (
                  <p className="flex items-center justify-center gap-[8px] py-[6px] text-[16px] font-semibold text-[var(--text-muted)]">
                     <Loader2 aria-hidden="true" className="size-[18px] animate-spin text-[#6b55f7]" /> <span>A few minutes</span>
                  </p>
               ) : null}
               {idStep && offerReuse ? (
                  <div className="space-y-[8px]">
                     {/* Tapping the button is the consent; the line under it is what's shared (saved with the receipt). */}
                     <GoldButton busy={busy} onClick={() => void runSetup({ cashOut: 'kyc_import', consent: true })}>
                        {busy ? 'Sharing…' : 'Use my Moodeng ID'}
                     </GoldButton>
                     <p className={hintClass}>{setup?.consentText}</p>
                     <button type="button" className={linkClass} disabled={busy} onClick={() => setUseHostedCheck(true)}>
                        New ID check instead
                     </button>
                  </div>
               ) : null}
               {idStep && !offerReuse && !reviewing ? (
                  <div className="space-y-[8px]">
                     <GoldButton
                        busy={busy}
                        onClick={() => (setup?.kycUrl ? openPage(setup.kycUrl) : void runSetup({ cashOut: 'kyc_start' }))}
                     >
                        {setup?.kycStatus && setup.kycStatus !== 'not_started' ? 'Continue ID check' : 'Start ID check'}
                     </GoldButton>
                     <p className={hintClass}>Have your ID ready</p>
                  </div>
               ) : null}
            </Panel>
            {emailVerified ? (
               <button type="button" className={linkClass} disabled={busy} onClick={() => void loadSetup()}>
                  Check again
               </button>
            ) : null}
         </div>
      );
   }

   if (step === 'compliance')
      return (
         <div className="space-y-[12px]">
            <SetupBanner art="form" line="Step 3 · Short form" />
            <Panel>
               <SetupStepper done={2} />
               {error ? <ErrorLine text={error} /> : null}
               <GoldButton onClick={() => openPage(complianceUrl)}>Open form</GoldButton>
               <p className={hintClass}>Works once · finish in one go</p>
            </Panel>
            <button type="button" className={linkClass} disabled={busy} onClick={() => void afterForm()}>
               {busy ? 'Checking…' : 'I finished it, get my price'}
            </button>
         </div>
      );

   if (step === 'pricing')
      return (
         <Panel>
            <div className="flex flex-col items-center gap-[8px] py-[6px]" aria-live="polite">
               <img src={SETUP_ART.id} alt="" aria-hidden="true" className="moo-float h-[104px] w-auto" />
               <p className="flex items-center gap-[8px] text-[17px] font-semibold text-[var(--text-muted)]">
                  <Loader2 aria-hidden="true" className="size-[18px] animate-spin text-[#6b55f7]" /> <span>Getting your price…</span>
               </p>
            </div>
         </Panel>
      );

   const pesos = Number(amount);

   if (step === 'quote' || step === 'sending') {
      const usdc = Number(deposit?.amount ?? 0);
      if (step === 'quote' && spendable != null && usdc > spendable)
         return (
            <NotEnoughScreen
               fits={largestThatFits(pesos, spendable, usdc)}
               spendable={spendable}
               busy={busy}
               onSend={(fits) => void getPrice(fits)}
               onChange={() => setStep('amount')}
            />
         );
      const secondsLeft = expiresAt ? Math.max(0, Math.floor((expiresAt - now) / 1000)) : null;
      const expired = secondsLeft === 0 && step === 'quote';
      const cost = costOfPrice(usdc, pesos, marketRate);
      return (
         <div className="space-y-[12px]" data-screen="price">
            <Panel>
               <div className="flex flex-col items-center pt-[4px] text-center">
                  <p className="text-[17px] text-[var(--text-muted)]">You get</p>
                  <p
                     className="text-[42px] font-black italic leading-[1.15] tracking-[-0.8px] text-[#6b55f7] dark:text-[#a98bff]"
                     data-i18n-skip=""
                  >
                     {peso(pesos)}
                  </p>
                  {/* Whose it is, in so many words: none of it is Moodeng's. */}
                  {cost ? (
                     <p className="mt-[6px] max-w-[34ch] text-balance text-[17px] leading-[24px] text-[var(--ink)]" data-testid="bank-cost">
                        {`Cost: ${peso(cost.pesos)} ($${cost.usd.toFixed(2)}). The bank partner keeps it for changing and sending.`}
                     </p>
                  ) : null}
               </div>
               <dl className="space-y-[12px] border-t border-[var(--divider-2)] pt-[14px] text-[17px] text-[var(--ink)]">
                  <div className="flex items-center justify-between gap-[12px]">
                     <dt className="shrink-0 text-[var(--text-muted)]">To</dt>
                     <dd className="min-w-0">
                        <AccountChip bank={bank?.name ?? ''} last4={last4} />
                     </dd>
                  </div>
                  <div className="flex items-center justify-between gap-[12px]">
                     <dt className="text-[var(--text-muted)]">You send</dt>
                     <dd className="text-[18px] font-bold tabular-nums" data-i18n-skip="">{`${usdc} USDC`}</dd>
                  </div>
               </dl>
               {secondsLeft != null && step === 'quote' ? (
                  <p
                     className={`flex items-center justify-center gap-[6px] text-[16px] ${expired ? 'font-semibold text-[var(--danger-text)]' : 'text-[var(--text-muted)]'}`}
                  >
                     <Clock aria-hidden="true" className="size-[16px]" />
                     <span>
                        {expired
                           ? 'Price expired'
                           : `Price held ${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`}
                     </span>
                  </p>
               ) : null}
               {error ? <ErrorLine text={error} /> : null}
            </Panel>
            {expired ? (
               <GoldButton busy={busy} onClick={() => void getPrice(pesos)}>
                  Get a new price
               </GoldButton>
            ) : (
               // No balance yet = it is being read; the button says so and wakes up by itself.
               <GoldButton busy={busy || spendable == null} onClick={() => void confirmSend()}>
                  {step === 'sending' ? 'Sending…' : spendable == null ? 'Checking your balance…' : 'Confirm'}
               </GoldButton>
            )}
            <button type="button" className={linkClass} disabled={busy} onClick={() => goTo('amount')}>
               Change the amount
            </button>
         </div>
      );
   }

   // tracking. Stableyard only says waiting / processing / succeeded, so there is no real percent to show: Moodeng changes
   // pose on a clock while we wait, the three steps turn green as they finish, and the card turns to the green "sent" one the
   // moment the pesos arrived.
   const FRAMES = ['a', 'b', 'e', 'd'];
   const done = outcome === 'succeeded';
   const waited = Math.max(0, (clock - sentAt) / 1000);
   const pose = waited < 10 ? 0 : waited < 40 ? 1 : waited < 90 ? 2 : 3;
   const slow = !done && waited > 300;
   const steps: { label: string; state: 'done' | 'active' | 'todo' }[] = [
      { label: 'USDC sent', state: 'done' },
      { label: 'Changing to pesos', state: done ? 'done' : 'active' },
      { label: 'In your bank', state: done ? 'done' : 'todo' }
   ];
   const sum = payout?.amount ?? pesos;
   return (
      <div className="space-y-[12px]" data-screen={done ? 'sent' : 'tracking'}>
         <Panel>
            <div className="flex flex-col items-center text-center" aria-live="polite">
               {done ? (
                  <img src="/hippos/sendstory/frame-c.webp" alt="" aria-hidden="true" className="h-[120px] w-auto" />
               ) : (
                  // All poses stacked so they're loaded already; the current one fades in.
                  <div className="relative aspect-square w-[150px]" aria-hidden="true">
                     {FRAMES.map((frame, i) => (
                        <img
                           key={frame}
                           src={`/hippos/sendstory/frame-${frame}.webp`}
                           alt=""
                           className="absolute inset-0 h-full w-full object-contain transition-opacity duration-700 motion-reduce:transition-none"
                           style={{ opacity: i === pose ? 1 : 0 }}
                        />
                     ))}
                  </div>
               )}
               <p
                  className={`mt-[10px] text-[28px] font-black italic leading-[1.15] tracking-[-0.5px] ${
                     done ? 'text-[#2f9e44] dark:text-[#6fdc8c]' : 'text-[#6b55f7] dark:text-[#b3a6ff]'
                  }`}
               >
                  {done ? `${peso(sum)} sent!` : `Sending ${peso(sum)}…`}
               </p>
               {payout?.bank && payout.last4 ? (
                  <div className="mt-[8px] max-w-full">
                     <AccountChip bank={payout.bank} last4={payout.last4} />
                  </div>
               ) : null}
               <p className="mt-[6px] text-[17px] leading-[23px] text-[var(--text-muted)]">
                  {done ? 'Check your bank app.' : slow ? 'Taking a bit longer. It’s still on its way.' : 'Usually a few minutes.'}
               </p>
               <ol className="mt-[14px] w-full space-y-[10px] text-left">
                  {steps.map((st) => (
                     <li key={st.label} className="flex items-center gap-[10px] text-[17px]">
                        <span
                           className={`flex size-[26px] shrink-0 items-center justify-center rounded-full ${
                              st.state === 'done'
                                 ? 'bg-[#2f9e44] text-white'
                                 : st.state === 'active'
                                   ? 'border-2 border-[#6b55f7]'
                                   : 'border-2 border-[var(--border-input)]'
                           }`}
                        >
                           {st.state === 'done' ? (
                              <Check aria-hidden="true" className="size-[15px]" strokeWidth={3.5} />
                           ) : st.state === 'active' ? (
                              <Loader2 aria-hidden="true" className="size-[14px] animate-spin text-[#6b55f7]" />
                           ) : null}
                        </span>
                        <span className={st.state === 'todo' ? 'text-[var(--text-muted)]' : 'font-semibold text-[var(--ink)]'}>
                           {st.label}
                        </span>
                     </li>
                  ))}
               </ol>
            </div>
         </Panel>
         {done ? (
            <GoldButton onClick={onDone}>Done</GoldButton>
         ) : (
            // Not a gold "Done" while it's still sending: that read as "finished".
            <>
               <p className="text-center text-[16px] leading-[22px] text-[var(--text-muted)]">
                  You can close this. We&apos;ll keep sending.
               </p>
               {slow ? (
                  <a {...messengerSupportLinkProps('cashout_slow')} className={`${linkClass} gap-[8px]`}>
                     <span className="size-[22px]">
                        <MessengerGlyph />
                     </span>
                     <span>Taking too long? Message us</span>
                  </a>
               ) : null}
               <button
                  type="button"
                  onClick={onDone}
                  className="min-h-[52px] w-full rounded-[18px] border-2 border-[#e8e4ff] bg-[var(--surface)] text-[17px] font-semibold text-[var(--text-muted)] transition active:scale-[0.99] dark:border-[var(--border-2)]"
               >
                  Close
               </button>
            </>
         )}
      </div>
   );
}
