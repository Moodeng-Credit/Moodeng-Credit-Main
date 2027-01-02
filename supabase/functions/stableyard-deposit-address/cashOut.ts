// Cash out to a Philippine bank account, through Stableyard: the `cashOut` actions of stableyard-deposit-address.
//
// The borrower gives their bank account (read from their own bank QR, or typed), gets a peso price, and the app sends
// that USDC from their Moodeng wallet to the one-time address of the payment. Stableyard then pays the pesos to the
// bank. Nothing is ever paid to a QR: it is only read. Money moves only when the person confirms in the app.
//
// It was here before (until 2026-12-11) under { qr } and { onboarding }. Those two keep their "paused" answer in
// index.ts, so an old app on somebody's phone can not start the old flow; the app of today asks with { cashOut }.
//
// POST { cashOut: 'status' }                        → is it open for this person, and does paying out work right now
// POST { cashOut: 'setup' }                         → their Stableyard account, and how far their email + ID check are
// POST { cashOut: 'email_start', email? }           → send the code · { cashOut: 'email_confirm', challengeId, code }
// POST { cashOut: 'kyc_start' }                     → a link to Stableyard's own ID check
// POST { cashOut: 'kyc_status' }                    → how the newest ID check stands
// POST { cashOut: 'kyc_import', consent: true }     → copy their Moodeng ID check instead (off in the app)
// POST { cashOut: 'bank_list' }                     → the banks, e-wallets left out
// POST { cashOut: 'qr_read', qrPayload }            → the account a bank QR names
// POST { cashOut: 'bank_create', bankCode, accountNumber, beneficiaryName, amount, requestKey, mobileConfirmed? }
//                                                   → a price, and where to send the USDC
// POST { cashOut: 'sent', paymentId, txHash }       → the USDC left their wallet
// POST { cashOut: 'get', paymentId }                → what became of it, and why
// POST { cashOutTick: 'payouts' } + X-Admin-Token   → the 5-minute job: the team's alerts (_shared/payoutWatch.ts)
//
// ONE switch: telegram_bot_settings.peso_cashout = 'on' (everyone in the Philippines) or 'off' (nobody; no row = off).
// Admins may open it while it is off, to test. 'get' and 'sent' always answer: money that is moving is never cut off.
//
// Account numbers, names and QR contents are never logged and never stored here: only the bank and the last 4 digits.
import { bankOfPayout, notePayout, openPayout, paymentIn, payoutRow, type QuoteRow, watchPayouts } from '../_shared/payoutWatch.ts';
import {
   accountFromQr,
   accountNumberProblem,
   asksForAnotherId,
   type Bank,
   banksIn,
   cleanAccountNumber,
   cleanReason,
   failureReason,
   type IdRefusal,
   idRefusalFrom,
   MAX_PHP,
   MIN_PHP,
   payoutOutcome
} from '../_shared/pesoCashOut.ts';
import { isPlaceholderEmail } from '../_shared/placeholderEmail.ts';
import { type Factor, needsAuthenticatorCode } from '../_shared/secondStep.ts';
import { isStableyardConfigured, stableyard, type StableyardAccount } from '../_shared/stableyard.ts';
import { importKycToStableyard, KYC_CONSENT_TEXT, reuseStatus } from '../_shared/stableyardKycReuse.ts';

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;
type Json = (body: Record<string, unknown>, status?: number) => Response;
type CashOutUser = { id: string; email?: string | null; phone?: string | null; factors?: Factor[] | null };

const BASE_CHAIN_ID = 8453;
const COUNTRY = 'PH';
const CURRENCY = 'PHP';

const EVM_ADDRESS = /^0x[a-fA-F0-9]{40}$/;
const BASE_USDC_ADDRESS = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';

// "1827428" (USDC, 6 decimals) → "1.827428"
const usdcFromAtomic = (atomic: string): string => {
   const padded = atomic.padStart(7, '0');
   const fraction = padded.slice(-6).replace(/0+$/, '');
   return fraction ? `${padded.slice(0, -6)}.${fraction}` : padded.slice(0, -6);
};

type CheckoutDeposit = {
   data: Record<string, unknown>;
   optionId: string | null;
   clientSecret: string | null;
   /** Stableyard's fee / rate fields from the payment and the chosen option (saved on the quote). */
   pricing?: Record<string, unknown> | null;
   problem?: { code: string; detail: string; status?: number; requestId?: string | null };
};

// Since 2026-11-13 Stableyard prices a payout but can answer nextAction "payment_method" with no deposit
// address. Their flow (Raj, Stableyard): with the create response's checkout.clientSecret, list the
// payment methods, select Base USDC ("routing", 8453), and the returned option carries the Base deposit
// address and the exact amount (routing fee included). We do that here and hand the app the same
// nextAction.depositInstructions shape a bank payout gives, so the app needs no second path.
// Only the wallet linked as the account's payment source may fund it; that is the Moodeng wallet.
// The clientSecret is kept server-side (stableyard_qr_quotes) and never returned to the browser.
// Every fee / rate / spread / amount field in Stableyard's reply, by path (e.g. "option.providerFee"), so a
// quote can be split into their fee and their exchange rate later. Secrets and addresses are skipped.
const PRICING_KEY = /fee|rate|spread|amount|price/i;
const SKIP_KEY = /secret|address|token|signature|calldata|data$/i;
const pickPricing = (value: unknown, path = '', out: Record<string, unknown> = {}, depth = 0): Record<string, unknown> => {
   if (!value || typeof value !== 'object' || depth > 4) return out;
   for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (SKIP_KEY.test(key)) continue;
      const at = path ? `${path}.${key}` : key;
      if (PRICING_KEY.test(key) && (child === null || typeof child !== 'object' || /fee/i.test(key))) out[at] = child;
      else if (child && typeof child === 'object' && !Array.isArray(child)) pickPricing(child, at, out, depth + 1);
   }
   return out;
};

const withBaseDeposit = async (raw: unknown): Promise<CheckoutDeposit> => {
   const source = (raw && typeof raw === 'object' ? raw : {}) as {
      payment?: { id?: string; status?: string };
      nextAction?: { type?: string; expiresAt?: string | null } | null;
      checkout?: { clientSecret?: string } | null;
   };
   const clientSecret = typeof source.checkout?.clientSecret === 'string' ? source.checkout.clientSecret : null;
   const data: Record<string, unknown> = { ...(source as Record<string, unknown>) };
   if (source.checkout) data.checkout = { ...source.checkout, clientSecret: undefined };
   const paymentId = source.payment?.id ?? '';
   // The create response usually has no nextAction yet (a re-read then says "payment_method"), so go by
   // the payment's state: waiting for a payment method, and no other step asked of us.
   const nextType = source.nextAction?.type;
   const needsMethod = source.payment?.status === 'requires_payment_method' && (!nextType || nextType === 'payment_method');
   if (!needsMethod) return { data, optionId: null, clientSecret };

   const stop = (code: string, detail: string, status?: number, requestId?: string | null): CheckoutDeposit => ({
      data,
      optionId: null,
      clientSecret,
      problem: { code, detail, status, requestId: requestId ?? null }
   });
   // No secret = nothing we can select: leave the reply as it is and let the app re-read the payment.
   if (!clientSecret || !paymentId) {
      console.warn('[cashOut] payment needs a method but create gave no clientSecret', paymentId);
      return { data, optionId: null, clientSecret };
   }

   // The methods can lag the create call by a moment; give them two more tries.
   let methods = await stableyard.listCheckoutMethods(paymentId, clientSecret);
   for (let attempt = 0; attempt < 2 && (!methods.ok || !(methods.data?.paymentMethods ?? []).length); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      methods = await stableyard.listCheckoutMethods(paymentId, clientSecret);
   }
   if (!methods.ok) return stop(methods.code ?? 'payment_methods_failed', methods.error, methods.status, methods.requestId);
   const offered = methods.data?.paymentMethods ?? [];
   const onBase = offered.filter(
      (m) => m.chainId === BASE_CHAIN_ID && String(m.tokenAddress ?? '').toLowerCase() === BASE_USDC_ADDRESS && m.available !== false
   );
   const method = onBase.find((m) => m.providerCode === 'routing') ?? onBase[0];
   if (!method) {
      const seen = offered.map((m) => `${m.id}:${m.chainId}:${m.available}`).join(', ');
      return stop('base_usdc_not_offered', `no Base USDC method (offered: ${seen || 'none'})`);
   }

   // A routing option is quoted live and can take several seconds: Stableyard answers "request_in_progress"
   // meanwhile, and the same call (same Idempotency-Key) returns the option once it is ready.
   const select = () => stableyard.selectCheckoutMethod(paymentId, clientSecret, method.id, `moodeng-opt:${paymentId}`);
   let selected = await select();
   for (let attempt = 0; attempt < 8 && !selected.ok && selected.code === 'request_in_progress'; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      selected = await select();
   }
   if (!selected.ok) return stop(selected.code ?? 'select_method_failed', selected.error, selected.status, selected.requestId);
   const option = selected.data?.option;
   const execution = option?.execution;
   const atomic = String(option?.payerAmount?.amountAtomic ?? execution?.amountAtomic ?? '');
   if (
      !option?.id ||
      execution?.type !== 'deposit_address' ||
      !EVM_ADDRESS.test(String(execution.address ?? '')) ||
      execution.chainId !== BASE_CHAIN_ID ||
      String(execution.tokenAddress ?? '').toLowerCase() !== BASE_USDC_ADDRESS ||
      !/^[1-9][0-9]*$/.test(atomic)
   ) {
      return stop('unexpected_option', `option ${option?.id ?? '?'} is not a Base USDC deposit address`);
   }
   if (execution.amountAtomic && execution.amountAtomic !== atomic) {
      console.warn('[cashOut] option amounts differ', paymentId, execution.amountAtomic, atomic);
   }

   data.nextAction = {
      id: paymentId,
      type: 'transaction',
      expiresAt:
         option.expiresAt ?? execution.expiresAt ?? option.actionExpiresAt ?? option.quoteExpiresAt ?? source.nextAction?.expiresAt ?? null,
      depositInstructions: {
         address: execution.address,
         chainId: BASE_CHAIN_ID,
         tokenAddress: execution.tokenAddress,
         assetCode: 'USDC',
         decimals: 6,
         amount: usdcFromAtomic(atomic),
         amountAtomic: atomic
      }
   };
   data.checkoutOption = { id: option.id, methodId: method.id, providerFee: option.providerFee ?? null };
   const pricing = { ...pickPricing(source.payment, 'payment'), ...pickPricing(option, 'option') };
   return { data, optionId: option.id, clientSecret, pricing: Object.keys(pricing).length ? pricing : null };
};

const accountFrom = (data: unknown): StableyardAccount | null => {
   if (!data || typeof data !== 'object') return null;
   const record = data as { account?: StableyardAccount; id?: string };
   if (record.account?.id) return record.account;
   return record.id ? (record as StableyardAccount) : null;
};

/** Find or create the user's Stableyard account, and make sure it settles to `wallet`. */
const ensureAccount = async (admin: SupabaseClient, userId: string, wallet: string) => {
   const { data: existing } = await admin
      .from('stableyard_accounts')
      .select('account_id, settlement_wallet')
      .eq('user_id', userId)
      .maybeSingle();
   const settlementWallet = { address: wallet, chainId: BASE_CHAIN_ID, label: 'Moodeng wallet', isPreferredSettlement: true };

   if (existing?.account_id) {
      if ((existing.settlement_wallet ?? '').toLowerCase() !== wallet.toLowerCase()) {
         const linked = await stableyard.linkWallets(existing.account_id, [settlementWallet]);
         if (!linked.ok) return { ok: false as const, status: 502, error: 'Could not start cash-out right now. Try again in a minute.' };
         await admin
            .from('stableyard_accounts')
            .update({ settlement_wallet: wallet, settlement_chain_id: BASE_CHAIN_ID, updated_at: new Date().toISOString() })
            .eq('user_id', userId);
      }
      return { ok: true as const, accountId: existing.account_id as string };
   }

   let account: StableyardAccount | null = null;
   const created = await stableyard.createAccount(
      { externalUserId: userId, subjectType: 'individual', wallets: [settlementWallet], metadata: { source: 'moodeng' } },
      `moodeng-account:${userId}`
   );
   if (created.ok) {
      account = accountFrom(created.data);
   } else if (created.status === 409 && created.code !== 'idempotency_conflict') {
      // account_already_exists (e.g. a previous attempt created it but our insert failed): adopt it.
      const found = await stableyard.getAccountByExternalId(userId);
      account = found.ok ? accountFrom(found.data) : null;
      if (account) {
         const linked = await stableyard.linkWallets(account.id, [settlementWallet]);
         if (!linked.ok) return { ok: false as const, status: 502, error: 'Could not start cash-out right now. Try again in a minute.' };
      }
   }
   if (!account) {
      console.error(
         '[cashOut] create account failed',
         created.ok ? 'no account in body' : `${created.status} ${created.code ?? ''} ${created.error}`
      );
      return { ok: false as const, status: 502, error: 'Could not start cash-out right now. Try again in a minute.' };
   }

   const { error } = await admin.from('stableyard_accounts').upsert(
      {
         user_id: userId,
         account_id: account.id,
         settlement_wallet: wallet,
         settlement_chain_id: BASE_CHAIN_ID,
         updated_at: new Date().toISOString()
      },
      { onConflict: 'user_id' }
   );
   if (error) console.error('[cashOut] store account failed', error.message);
   return { ok: true as const, accountId: account.id };
};

// Stableyard's email / KYC / payment-source bodies aren't documented to us, so read them loosely:
// the first value under any of `keys`, at any depth.
const findValue = (data: unknown, keys: string[], depth = 0): unknown => {
   if (!data || typeof data !== 'object' || depth > 4) return undefined;
   for (const key of keys) {
      const value = (data as Record<string, unknown>)[key];
      if (value !== undefined && value !== null && typeof value !== 'object') return value;
   }
   for (const value of Object.values(data as Record<string, unknown>)) {
      const found = findValue(value, keys, depth + 1);
      if (found !== undefined) return found;
   }
   return undefined;
};
const DONE_STATUSES = new Set(['verified', 'approved', 'completed', 'complete', 'passed', 'active']);
const isDone = (data: unknown) => {
   const verified = findValue(data, ['verified', 'isVerified', 'emailVerified']);
   if (verified === true) return true;
   if (findValue(data, ['verifiedAt'])) return true;
   return DONE_STATUSES.has(String(findValue(data, ['status']) ?? '').toLowerCase());
};

/** Mid-market fiat per USD (open.er-api.com, free, daily). Null if it can't be read in 4s. */
const marketRate = async (currency: string): Promise<{ rate: number; at: string } | null> => {
   try {
      const res = await fetch('https://open.er-api.com/v6/latest/USD', { signal: AbortSignal.timeout(4000) });
      const data = (await res.json()) as { rates?: Record<string, number>; time_last_update_unix?: number };
      const rate = Number(data.rates?.[currency]);
      if (!res.ok || !Number.isFinite(rate) || rate <= 0) return null;
      return { rate, at: new Date((data.time_last_update_unix ?? 0) * 1000).toISOString() };
   } catch {
      return null;
   }
};

// ── Who may use it ───────────────────────────────────────────────────────────────────────────────────────────────

const ACTIONS = new Set([
   'status',
   'setup',
   'email_start',
   'email_confirm',
   'kyc_start',
   'kyc_status',
   'kyc_import',
   'bank_list',
   'qr_read',
   'bank_create',
   'sent',
   'get'
]);
/** Money that is already on its way is followed whatever the switch says. */
const ALWAYS = new Set(['sent', 'get']);

export const isCashOutAction = (value: unknown): value is string => typeof value === 'string' && ACTIONS.has(value);
export const isCashOutTick = (value: unknown): boolean => value === 'payouts';

/** The one switch, read from its setting. No row, or anything but "on" = off. */
export const pesoCashOutOn = async (admin: SupabaseClient): Promise<boolean> => {
   const { data } = await admin.from('telegram_bot_settings').select('value').eq('key', 'peso_cashout').maybeSingle();
   return (
      String(data?.value ?? '')
         .replace(/["\s]/g, '')
         .toLowerCase() === 'on'
   );
};

/** On = everyone but the Indonesia track (it pays Philippine banks). Off = only an admin, to test. */
export const mayCashOut = async (admin: SupabaseClient, user: CashOutUser, token: string): Promise<boolean> => {
   if (await pesoCashOutOn(admin)) {
      const { data } = await admin.from('users').select('market').eq('id', user.id).maybeSingle();
      if (data && data.market !== 'ID') return true;
   }
   const { data: staff } = await admin
      .from('admin_users')
      .select('user_id')
      .eq('user_id', user.id)
      .eq('active', true)
      .in('role', ['owner', 'admin'])
      .maybeSingle();
   return Boolean(staff) && !needsAuthenticatorCode(token, user.factors);
};

// ── What we already know about them ──────────────────────────────────────────────────────────────────────────────

/** Every phone number they gave us. An account number that is one of these is a mistake, always. */
const ownPhones = async (admin: SupabaseClient, user: CashOutUser): Promise<string[]> => {
   const { data } = await admin.from('users').select('whatsapp_number, viber_number, reach').eq('id', user.id).maybeSingle();
   const all = [user.phone, data?.whatsapp_number, data?.viber_number, data?.reach?.phone];
   return [...new Set(all.map((phone) => String(phone ?? '').replace(/\D/g, '')).filter((digits) => digits.length >= 7))];
};

/** Their name as their approved ID says it, to fill in "Name on the account". */
const verifiedName = async (admin: SupabaseClient, userId: string): Promise<string | null> => {
   const { data } = await admin
      .from('kyc_identities')
      .select('full_name, first_name, last_name')
      .eq('user_id', userId)
      .ilike('session_status', 'approved')
      .order('session_created_at', { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();
   const name = String(data?.full_name ?? '').trim() || [data?.first_name, data?.last_name].filter(Boolean).join(' ');
   return name.replace(/\s+/g, ' ').trim().slice(0, 100) || null;
};

// Stableyard's bank list fails whenever their payout provider is down, so it also answers "does paying out work right
// now": no list, no cash-out on the screen. Kept a minute per instance.
let bankCache: { at: number; banks: Bank[] } | null = null;
const loadBanks = async (): Promise<Bank[]> => {
   if (bankCache && Date.now() - bankCache.at < 60_000) return bankCache.banks;
   const result = await stableyard.listBeneficiaryBanks(COUNTRY);
   const banks = result.ok ? banksIn(result.data) : [];
   if (!banks.length) console.warn('[cashOut] no bank list', result.ok ? 'empty' : `${result.status} ${result.code ?? ''}`);
   bankCache = { at: Date.now(), banks };
   return banks;
};
/** Tests only. */
export const forgetBanks = () => {
   bankCache = null;
};

// ── The answers ──────────────────────────────────────────────────────────────────────────────────────────────────

const NO_PRICE = 'Could not get a price right now. Try again in a minute.';
const NOT_TAKEN = 'The bank partner did not take this. Check the account number and the name.';
const QR_UNREADABLE = 'We could not read an account from this QR. Type it instead.';

type Failed = { status: number; error: string; code?: string; requestId?: string; data?: unknown };

/** A payout as the app shows it: never an account number, only the bank and the last four. */
const payoutView = (row: QuoteRow | null) => {
   const place = bankOfPayout(row?.merchant_name ?? null);
   return row
      ? {
           paymentId: row.payment_id,
           amount: Number(row.fiat_amount) || null,
           bank: place?.bank ?? null,
           last4: place?.last4 ?? null,
           startedAt: row.created_at,
           sent: Boolean(row.sent_tx_hash)
        }
      : null;
};

/** Another ID: why, from this answer, or else from what their readiness answer says. */
const idRefusal = async (accountId: string, answer: unknown): Promise<IdRefusal> => {
   const here = idRefusalFrom(answer);
   if (here.reason === 'unsupported_document_type') return here;
   const readiness = await stableyard.listCapabilities(accountId);
   return idRefusalFrom(answer, readiness.ok ? readiness.data : null);
};

export const handleCashOut = async (
   admin: SupabaseClient,
   user: CashOutUser,
   token: string,
   body: Record<string, unknown>,
   json: Json
): Promise<Response> => {
   const action = String(body.cashOut);
   const userId = user.id;
   try {
      const allowed = ALWAYS.has(action) || (await mayCashOut(admin, user, token));
      if (action === 'status')
         return json({ ok: true, step: 'status', enabled: allowed && isStableyardConfigured() && (await loadBanks()).length > 0 });
      if (!allowed) return json({ ok: false, code: 'cash_out_off', error: 'Cash-out is paused right now.' }, 403);
      if (!isStableyardConfigured()) return json({ ok: false, code: 'cash_out_off', error: 'Cash-out is paused right now.' }, 503);
      return await act(admin, user, userId, action, body, json);
   } catch (err) {
      console.error('[cashOut]', action, err instanceof Error ? err.message : err);
      return json({ ok: false, code: 'error', error: 'Cash-out did not answer. Try again in a minute.' }, 500);
   }
};

const act = async (
   admin: SupabaseClient,
   user: CashOutUser,
   userId: string,
   action: string,
   body: Record<string, unknown>,
   json: Json
): Promise<Response> => {
   const { data: saved } = await admin
      .from('stableyard_accounts')
      .select('account_id, settlement_wallet')
      .eq('user_id', userId)
      .maybeSingle();
   let accountId = saved?.account_id as string | undefined;
   let wallet = String(saved?.settlement_wallet ?? '');

   // The account is made when they open the cash-out; if that call was lost, the email step makes it.
   if (action === 'setup' || (!accountId && action === 'email_start')) {
      const { data: profile } = await admin.from('users').select('wallet_address, wallet_chain_id').eq('id', userId).maybeSingle();
      wallet = String(profile?.wallet_address ?? '').trim();
      if (!EVM_ADDRESS.test(wallet) || (profile?.wallet_chain_id && Number(profile.wallet_chain_id) !== BASE_CHAIN_ID))
         return json({ ok: false, code: 'no_wallet', error: 'Cash-out opens once your first loan is in your Moodeng wallet.' }, 409);
      const account = await ensureAccount(admin, userId, wallet);
      if (!account.ok) return json({ ok: false, error: account.error }, account.status);
      accountId = account.accountId;
   }
   if (!accountId)
      return json({ ok: false, code: 'no_account', error: 'Cash-out isn’t set up yet. Close this and tap Cash out again.' }, 409);
   const account = accountId;

   /** Their refusal. `words` = what we say; their own words go under it as `reason`, never as the whole message. */
   const fail = (result: Failed, words: string) => {
      console.warn('[cashOut]', action, result.status, result.code ?? '', result.requestId ?? '');
      return json(
         {
            ok: false,
            error: words,
            reason: result.status >= 400 && result.status < 500 ? cleanReason(result.error) : null,
            code: result.code ?? null,
            stableyardStatus: result.status,
            requestId: result.requestId ?? null
         },
         502
      );
   };

   if (action === 'setup') {
      const useWallet = async () => {
         const bundle = await stableyard.getAccountBundle(account);
         if (!bundle.ok) return false;
         const linked = (bundle.data.connectedWallets ?? []).find(
            (w) => w.chainId === BASE_CHAIN_ID && w.address.toLowerCase() === wallet.toLowerCase() && w.status !== 'disabled'
         );
         return linked ? (await stableyard.setPaymentSource(account, linked.id)).ok : false;
      };
      const [email, kyc, source, phones, name] = await Promise.all([
         stableyard.getEmailStatus(account),
         stableyard.getKyc(account),
         stableyard.getPaymentSource(account),
         ownPhones(admin, user),
         verifiedName(admin, userId)
      ]);
      const sourceReady = (source.ok && String(findValue(source.data, ['type']) ?? '') === 'connected_wallet') || (await useWallet());
      const kycStatus = kyc.ok ? String(findValue(kyc.data, ['status']) ?? 'not_started') : 'unknown';
      // A bank payout needs eligibility `eligible` (an import can be `approved` before its review clears). Older answers
      // without eligibility fall back to the status.
      const eligibility = kyc.ok
         ? String((kyc.data as { current?: { eligibility?: { status?: string } } })?.current?.eligibility?.status ?? '')
         : '';
      const kycApproved = kyc.ok && (eligibility ? eligibility === 'eligible' : DONE_STATUSES.has(kycStatus.toLowerCase()));
      const reuse = kycApproved ? null : await reuseStatus(admin, userId, account).catch(() => null);
      return json({
         ok: true,
         step: 'setup',
         emailVerified: email.ok && isDone(email.data),
         kycStatus,
         kycApproved,
         reuseAvailable: Boolean(reuse?.available),
         reuseImportStatus: reuse?.lastImport?.status ?? null,
         consentText: reuse?.available ? KYC_CONSENT_TEXT : null,
         kycUrl: kyc.ok ? (findValue(kyc.data, ['verificationUrl']) ?? null) : null,
         sourceReady,
         // Their own, so the app can stop the mistake while they type. The server checks it again.
         ownPhones: phones,
         verifiedName: name
      });
   }

   if (action === 'email_start') {
      // Telegram / LINE / phone / TikTok / guest sign-ups only have a made-up login email that can't receive the code, so
      // the person may type a real one; it's checked by the code they get.
      const typed = String(body.email ?? '')
         .trim()
         .toLowerCase();
      const login = String(user.email ?? '').trim();
      const unusable = (e: string) => !e || isPlaceholderEmail(e);
      if (typed && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typed) || typed.length > 254 || unusable(typed)))
         return json({ ok: false, code: 'bad_email', error: 'Check the email address.' }, 400);
      const target = typed || (unusable(login) ? '' : login);
      if (!target) return json({ ok: false, code: 'email_needed', error: 'Type an email you can open to get the code.' }, 409);
      const result = await stableyard.startEmailVerification(account, target);
      if (!result.ok) return fail(result, 'Could not send the code. Try again in a minute.');
      return json({
         ok: true,
         step: 'email_start',
         challengeId: (result.data as { challenge?: { id?: string } } | null)?.challenge?.id ?? null
      });
   }
   if (action === 'email_confirm') {
      const challengeId = String(body.challengeId ?? '').trim();
      const code = String(body.code ?? '').trim();
      if (!/^account_email_[A-Za-z0-9_-]+$/.test(challengeId)) return json({ ok: false, error: 'Send the code first.' }, 400);
      if (!/^\d{6}$/.test(code)) return json({ ok: false, error: 'The code is 6 digits.' }, 400);
      const result = await stableyard.confirmEmailVerification(account, challengeId, code);
      return result.ok ? json({ ok: true, step: 'email_confirm' }) : fail(result, 'That code did not work. Check it, or send a new one.');
   }
   if (action === 'kyc_start') {
      const result = await stableyard.startKycSession(account);
      if (!result.ok) return fail(result, 'Could not open the ID check. Please message us.');
      const session = result.data as { id?: string; verificationUrl?: string } | null;
      if (!session?.verificationUrl)
         return json({ ok: false, code: 'no_link', error: 'Could not open the ID check. Please message us.' }, 409);
      return json({ ok: true, step: 'kyc_start', sessionId: session.id ?? null, verificationUrl: session.verificationUrl });
   }
   if (action === 'kyc_status') {
      const result = await stableyard.getKyc(account);
      if (!result.ok) return fail(result, 'Cash-out did not answer. Try again in a minute.');
      const current = (result.data as { current?: { id?: string; status?: string } } | null)?.current;
      return json({ ok: true, step: 'kyc_status', sessionId: current?.id ?? null, kycStatus: current?.status ?? 'not_started' });
   }
   if (action === 'kyc_import') {
      if (body.consent !== true) return json({ ok: false, code: 'consent_needed', error: 'Tap Share my ID to agree.' }, 400);
      const email = await stableyard.getEmailStatus(account);
      if (!email.ok || !isDone(email.data)) return json({ ok: false, code: 'email_needed', error: 'Confirm your email first.' }, 409);
      const outcome = await importKycToStableyard(admin, userId, account);
      if (!outcome.ok) return json({ ok: false, code: outcome.code, error: outcome.error }, outcome.status);
      return json({ ok: true, step: 'kyc_import', importStatus: outcome.import.status });
   }

   if (action === 'bank_list') {
      const banks = await loadBanks();
      if (!banks.length) return json({ ok: false, code: 'no_banks', error: 'Could not load banks. Try again.' }, 502);
      return json({ ok: true, step: 'bank_list', banks });
   }

   if (action === 'qr_read') {
      const unreadable = () => json({ ok: false, code: 'qr_unreadable', error: QR_UNREADABLE }, 422);
      const qrPayload = String(body.qrPayload ?? '').trim();
      if (!qrPayload || qrPayload.length > 4096) return unreadable();
      const [read, banks] = await Promise.all([stableyard.decodeQr(account, COUNTRY, qrPayload), loadBanks()]);
      if (!read.ok) {
         // 400 = they do not take this QR, 502 / 503 = their reader is down. The person types it either way.
         console.warn('[cashOut] qr not read', read.status, read.code ?? '', read.requestId ?? '');
         return unreadable();
      }
      const found = accountFromQr(read.data, banks);
      return found ? json({ ok: true, step: 'qr_read', account: found }) : unreadable();
   }

   if (action === 'sent') {
      const paymentId = String(body.paymentId ?? '').trim();
      const txHash = String(body.txHash ?? '').trim();
      if (!/^payment_[A-Za-z0-9_-]+$/.test(paymentId) || !/^0x[0-9a-fA-F]{64}$/.test(txHash))
         return json({ ok: false, error: 'Invalid payment ID or transaction.' }, 400);
      const { data: rows, error } = await admin
         .from('stableyard_qr_quotes')
         .update({ sent_tx_hash: txHash })
         .eq('user_id', userId)
         .eq('payment_id', paymentId)
         .select('option_id, checkout_secret');
      if (error) throw new Error(`sent: ${error.message}`);
      const row = (rows ?? [])[0] as { option_id?: string | null; checkout_secret?: string | null } | undefined;
      if (!row) return json({ ok: false, code: 'not_yours', error: 'Not your payment.' }, 404);
      // A payment funded through a checkout option (withBaseDeposit) is only matched once we report the payer's
      // transaction. Safe to repeat: the same hash again changes nothing.
      let submitted: boolean | null = null;
      if (row.option_id && row.checkout_secret) {
         submitted = false;
         for (let attempt = 0; attempt < 3 && !submitted; attempt += 1) {
            if (attempt) await new Promise((resolve) => setTimeout(resolve, 2000));
            const report = await stableyard.submitCheckoutTransaction(paymentId, row.checkout_secret, row.option_id, txHash);
            submitted = report.ok;
            if (!report.ok) console.error('[cashOut] submit transaction failed', paymentId, report.status, report.code, report.requestId);
         }
      }
      return json({ ok: submitted !== false, step: 'sent', submitted });
   }

   if (action === 'get') {
      const paymentId = String(body.paymentId ?? '').trim();
      if (!/^payment_[A-Za-z0-9_-]+$/.test(paymentId)) return json({ ok: false, error: 'Invalid payment ID.' }, 400);
      // Only ever their own payments.
      const row = await payoutRow(admin, userId, paymentId);
      if (!row) return json({ ok: false, code: 'not_yours', error: 'Not your payment.' }, 404);
      const result = await stableyard.getPayment(paymentId);
      if (!result.ok) return fail(result, 'Cash-out did not answer. Try again in a minute.');
      const payment = paymentIn(result.data);
      // A payout that failed, came back or is on hold: the team knows now (once), not at the next sweep.
      if (payment) await notePayout(admin, row, payment);
      return json({
         ok: true,
         step: 'get',
         outcome: row.payout_state === 'refunded' ? 'refunded' : payoutOutcome(payment),
         reason: failureReason(payment) ?? row.payout_reason ?? null,
         payout: payoutView(row),
         marketRate: Number(row.market_rate) || null,
         ...(asksForAnotherId(result.data) ? { code: 'reverify_identity', idRefusal: await idRefusal(account, result.data) } : {}),
         result: result.data as Record<string, unknown>
      });
   }

   // ── bank_create ──
   const accountNumber = cleanAccountNumber(String(body.accountNumber ?? ''));
   const beneficiaryName = String(body.beneficiaryName ?? '')
      .replace(/\s+/g, ' ')
      .trim();
   const amount = String(body.amount ?? '').trim();
   const requestKey = String(body.requestKey ?? '').trim();
   const no = (code: string, error: string) => json({ ok: false, code, error }, 400);

   const problem = accountNumberProblem(accountNumber, await ownPhones(admin, user));
   if (problem === 'not_digits' || problem === 'length') return no('bad_account', 'Account number is 6–20 digits.');
   if (problem === 'card_number') return no('card_number', "That's a card number. Use the account number from your bank app.");
   if (problem === 'own_phone') return no('own_phone', 'That is your phone number. Type the account number from your bank app.');
   // Only their own "It really is my account number" lets one through.
   if (problem === 'looks_like_mobile' && body.mobileConfirmed !== true) return no('looks_like_mobile', 'This looks like a phone number');
   if (beneficiaryName.length < 2 || beneficiaryName.length > 100) return no('bad_name', 'Enter the name on the account.');
   if (!/^(0|[1-9][0-9]*)(\.[0-9]{1,2})?$/.test(amount)) return no('bad_amount', 'Enter an amount like 100 or 100.50.');
   if (Number(amount) < MIN_PHP) return no('amount_too_low', `The minimum is ₱${MIN_PHP}.`);
   if (Number(amount) > MAX_PHP) return no('amount_too_high', `The maximum is ₱${MAX_PHP.toLocaleString('en-US')}.`);
   if (!/^[A-Za-z0-9-]{8,64}$/.test(requestKey)) return no('bad_request', 'Missing request key.');
   // The bank by its code, from their own list: an e-wallet is not in it, whatever the app says it is called.
   const banks = await loadBanks();
   if (!banks.length) return json({ ok: false, code: 'no_banks', error: NO_PRICE }, 502);
   const bank = banks.find((b) => b.code === String(body.bankCode ?? '').trim());
   if (!bank) return no('bad_bank', 'Pick a bank.');

   // One at a time: the one before has to be over first.
   const open = await openPayout(admin, userId);
   if (open)
      return json(
         {
            ok: false,
            code: 'payout_open',
            error: 'One cash-out is still on its way',
            outcome: open.outcome,
            payout: payoutView(open.row)
         },
         409
      );

   const result = await stableyard.createBankPayment(
      account,
      { country: COUNTRY, bankCode: bank.code, accountNumber, beneficiaryName, amount, currency: CURRENCY },
      `moodeng-bank:${account}:${requestKey}`
   );
   const answer = result.data;
   if (asksForAnotherId(answer))
      return json(
         { ok: false, code: 'reverify_identity', error: 'The bank partner needs another ID', idRefusal: await idRefusal(account, answer) },
         409
      );
   if (!result.ok) return fail(result, [400, 404, 409, 422].includes(result.status) ? NOT_TAKEN : NO_PRICE);
   const resolved = await withBaseDeposit(answer);
   if (resolved.problem) {
      console.warn(
         '[cashOut] no Base deposit',
         resolved.problem.code,
         resolved.problem.status,
         resolved.problem.requestId,
         resolved.problem.detail
      );
      return json({ ok: false, code: resolved.problem.code, error: NO_PRICE }, 502);
   }

   const data = resolved.data as { payment?: { id?: string }; nextAction?: { depositInstructions?: { amount?: string } } | null };
   const usdc = Number(data.nextAction?.depositInstructions?.amount);
   const market = await marketRate(CURRENCY);
   // This row is what "one at a time", the tracking and the alerts hang on: no row, no price.
   const { error: logError } = await admin.from('stableyard_qr_quotes').insert({
      user_id: userId,
      payment_id: data.payment?.id ?? null,
      country: COUNTRY,
      fiat_currency: CURRENCY,
      fiat_amount: Number(amount),
      usdc_amount: Number.isFinite(usdc) ? usdc : null,
      market_rate: market?.rate ?? null,
      market_rate_at: market?.at ?? null,
      merchant_name: `Bank payout: ${bank.name.slice(0, 80)} ••${accountNumber.slice(-4)}`,
      option_id: resolved.optionId,
      checkout_secret: resolved.optionId ? resolved.clientSecret : null,
      pricing: resolved.pricing ?? pickPricing(data.payment, 'payment')
   });
   if (logError) {
      console.error('[cashOut] quote not saved', logError.message);
      return json({ ok: false, code: 'not_saved', error: NO_PRICE }, 500);
   }
   // marketRate = pesos per dollar today: the app shows with it what this price costs.
   return json({ ok: true, step: 'bank_create', marketRate: market?.rate ?? null, result: resolved.data });
};

/**
 * The 5-minute job (pg_cron → private.peso_cashout_watch): reads open payouts and posts the team's alerts. It moves no
 * money. Closed to everybody without the team's server token.
 */
export const handleCashOutTick = async (admin: SupabaseClient, presented: string, json: Json): Promise<Response> => {
   const expected = (Deno.env.get('ADMIN_API_TOKEN') ?? '').trim();
   if (!expected || presented.trim() !== expected) return json({ error: 'unauthorized' }, 401);
   if (!isStableyardConfigured()) return json({ ok: false, error: 'not configured' }, 503);
   const done = await watchPayouts(admin);
   return json(done, done.ok ? 200 : 500);
};
