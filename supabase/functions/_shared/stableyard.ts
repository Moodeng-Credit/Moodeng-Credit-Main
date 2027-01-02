// Stableyard partner API client (server-side only).
//
// Auth is HTTP Basic: username = STABLEYARD_APP_ID, password = STABLEYARD_APP_SECRET, both stored as
// edge-function secrets. Never send these to the browser, logs, or URLs.
//
// Only what the cash-out to a Philippine bank uses (stableyard-deposit-address/cashOut.ts): the person's
// account, their email and ID check, the bank list, reading a bank QR, and one payment to a bank account.
// Docs: https://docs.stableyard.fi, OpenAPI: https://docs.stableyard.fi/openapi.json

const DEFAULT_BASE_URL = 'https://prod-api.stableyard.fi';

export type StableyardResult<T = unknown> =
   | { ok: true; status: number; data: T }
   | { ok: false; status: number; error: string; code?: string; requestId?: string; data?: unknown };

const getAuthHeader = (): string | null => {
   const appId = Deno.env.get('STABLEYARD_APP_ID')?.trim();
   const appSecret = Deno.env.get('STABLEYARD_APP_SECRET')?.trim();
   if (!appId || !appSecret) return null;
   return `Basic ${btoa(`${appId}:${appSecret}`)}`;
};

export const isStableyardConfigured = () => getAuthHeader() !== null;

// `bearer` = a Payment's checkout clientSecret, for the /v2/public/payments/* checkout calls (they take
// that instead of the partner credentials).
type RequestOptions = { body?: unknown; idempotencyKey?: string; query?: Record<string, string | number | undefined>; bearer?: string };

export const stableyardRequest = async <T = unknown>(
   method: 'GET' | 'POST' | 'PUT',
   path: string,
   { body, idempotencyKey, query, bearer }: RequestOptions = {}
): Promise<StableyardResult<T>> => {
   const authorization = bearer ? `Bearer ${bearer}` : getAuthHeader();
   if (!authorization) {
      return { ok: false, status: 500, error: 'STABLEYARD_APP_ID / STABLEYARD_APP_SECRET are not set' };
   }

   const baseUrl = (Deno.env.get('STABLEYARD_API_BASE') ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
   const search = new URLSearchParams();
   for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined && value !== '') search.set(key, String(value));
   }
   const qs = search.toString();
   const url = `${baseUrl}${path}${qs ? `?${qs}` : ''}`;

   let response: Response;
   try {
      response = await fetch(url, {
         method,
         headers: {
            Authorization: authorization,
            Accept: 'application/json',
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey.slice(0, 128) } : {})
         },
         body: body !== undefined ? JSON.stringify(body) : undefined,
         signal: AbortSignal.timeout(15_000)
      });
   } catch (error) {
      return { ok: false, status: 502, error: `Stableyard unreachable: ${(error as Error).message}` };
   }

   const text = await response.text();
   let data: unknown = text;
   try {
      data = text ? JSON.parse(text) : null;
   } catch {
      // Non-JSON body (e.g. a gateway error page) — keep the raw text.
   }

   if (!response.ok) {
      // Stableyard errors look like { error: { code, message, details } }.
      const envelope = data && typeof data === 'object' ? (data as Record<string, unknown>).error : null;
      const code = envelope && typeof envelope === 'object' ? (envelope as { code?: string }).code : undefined;
      // Stableyard support asks for the request ID with any failure report.
      const requestId =
         response.headers.get('x-request-id') ??
         response.headers.get('request-id') ??
         (envelope && typeof envelope === 'object' ? (envelope as { requestId?: string }).requestId : undefined) ??
         undefined;
      const message =
         (envelope && typeof envelope === 'object'
            ? (envelope as { message?: string }).message
            : typeof envelope === 'string'
              ? envelope
              : null) ||
         response.statusText ||
         'Request failed';
      return { ok: false, status: response.status, error: String(message), code, requestId, data };
   }
   return { ok: true, status: response.status, data: data as T };
};

// ---- Response shapes we read (subset of the OpenAPI schemas) ------------------------------------

export type StableyardAccount = { id: string; externalUserId: string; status: string };

type StableyardCheckoutAmount = { amountAtomic?: string; amountDecimal?: string };

export type StableyardCheckoutMethod = {
   id: string;
   providerCode?: string;
   chainId?: number;
   tokenAddress?: string;
   assetSymbol?: string;
   available?: boolean;
};

export type StableyardCheckoutOption = {
   id: string;
   expiresAt?: string | null;
   quoteExpiresAt?: string | null;
   actionExpiresAt?: string | null;
   payerAmount?: StableyardCheckoutAmount | null;
   providerFee?: StableyardCheckoutAmount | null;
   execution?: {
      type?: string;
      address?: string;
      chainId?: number;
      tokenAddress?: string;
      amountAtomic?: string;
      decimals?: number;
      expiresAt?: string | null;
   } | null;
};

export type StableyardKycVerification = {
   id: string;
   accountId: string;
   status: 'not_started' | 'pending' | 'in_progress' | 'approved' | 'rejected' | 'expired' | 'requires_review';
   verificationUrl?: string;
   eligibility: {
      status: 'eligible' | 'expired' | 'revoked' | 'requires_review' | 'not_eligible';
      verifiedAt?: string;
      validUntil?: string;
      revokedAt?: string;
      reasonCode?: string;
   };
   nextAction: { type: string };
};

export type StableyardKycReusePolicy = {
   enabled: boolean;
   version?: number;
   sourceApplicationId?: string;
   receivingApplicationId?: string;
   workflowId?: string;
   trustReview?: boolean;
   approvalExpiresAt?: string;
   maxVerificationAgeDays?: number;
   maxScreeningAgeHours?: number;
   validityDays?: number;
   consentVersion?: string;
};

export type StableyardKycImportResponse = {
   import: { id: string; status: 'submitting' | 'imported' | 'requires_reconciliation' | 'rejected'; nextAction?: { type: string } };
   verification?: StableyardKycVerification;
};

const accountPath = (accountId: string) => `/v2/accounts/${encodeURIComponent(accountId)}`;

export const stableyard = {
   createAccount: (body: Record<string, unknown>, idempotencyKey: string) =>
      stableyardRequest<{ account: StableyardAccount }>('POST', '/v2/accounts', { body, idempotencyKey }),
   getAccountByExternalId: (externalUserId: string) =>
      stableyardRequest<{ account: StableyardAccount } | StableyardAccount>(
         'GET',
         `/v2/accounts/external/${encodeURIComponent(externalUserId)}`
      ),
   linkWallets: (accountId: string, wallets: Array<Record<string, unknown>>) =>
      stableyardRequest('POST', `${accountPath(accountId)}/wallets`, { body: { wallets } }),

   // Account-owner onboarding for fiat rails: verify the UPA email, then KYC.
   getEmailStatus: (accountId: string) => stableyardRequest('GET', `${accountPath(accountId)}/email`),
   // Idempotency-Key is required here. A fresh key per press, so "Send code" again issues a new code
   // instead of replaying an expired challenge.
   startEmailVerification: (accountId: string, email: string) =>
      stableyardRequest('POST', `${accountPath(accountId)}/email/verification-challenges`, {
         body: { email },
         idempotencyKey: `moodeng-email:${accountId}:${crypto.randomUUID()}`
      }),
   confirmEmailVerification: (accountId: string, challengeId: string, code: string) =>
      stableyardRequest('POST', `${accountPath(accountId)}/email/verification-challenges/${encodeURIComponent(challengeId)}/confirm`, {
         body: { code }
      }),
   getKyc: (accountId: string) => stableyardRequest('GET', `${accountPath(accountId)}/kyc`),
   startKycSession: (accountId: string) => stableyardRequest('POST', `${accountPath(accountId)}/kyc/session`),

   // Reusable KYC (docs: /concepts/individual-kyc). Stableyard ops configure the policy per app; until
   // then it answers enabled:false. receivingApplicationId is the Didit app to address share tokens to.
   getKycReusePolicy: () => stableyardRequest<StableyardKycReusePolicy>('GET', '/v2/partners/kyc-reuse-policy'),
   // Import an existing Didit verification. The share token is a credential: body only, never logged.
   // Same Idempotency-Key + same token/consent replays the original; changed input conflicts.
   importKyc: (
      accountId: string,
      body: { shareToken: string; consent: { accepted: true; version: string; reference: string } },
      idempotencyKey: string
   ) => stableyardRequest<StableyardKycImportResponse>('POST', `${accountPath(accountId)}/kyc/imports`, { body, idempotencyKey }),
   getKycImport: (accountId: string, importId: string) =>
      stableyardRequest<StableyardKycImportResponse>('GET', `${accountPath(accountId)}/kyc/imports/${encodeURIComponent(importId)}`),

   getAccountBundle: (accountId: string) =>
      stableyardRequest<{ connectedWallets?: Array<{ id: string; chainId: number; address: string; status: string }> }>(
         'GET',
         accountPath(accountId)
      ),
   getPaymentSource: (accountId: string) => stableyardRequest('GET', `${accountPath(accountId)}/payment-source`),
   setPaymentSource: (accountId: string, connectedWalletId: string) =>
      stableyardRequest('PUT', `${accountPath(accountId)}/payment-source`, {
         body: { type: 'connected_wallet', connectedWalletId, assetSymbol: 'USDC' }
      }),
   // Reads a bank QR: no payment is made and no money moves. A personal QR is never PAID by Stableyard, but it is
   // read, and it carries the right account number. The answer is sensitive: never log or store it.
   decodeQr: (accountId: string, country: string, qrPayload: string) =>
      stableyardRequest('POST', '/v2/payments/decode-qr', { body: { sender: { accountId }, country, qrPayload } }),
   // One-time payout to a bank account (off-ramp): a send Payment with the destination external_bank.
   // Preview rejects external_bank, so the quote comes from this create call.
   createBankPayment: (
      accountId: string,
      payment: { country: string; bankCode: string; accountNumber: string; beneficiaryName: string; amount: string; currency: string },
      idempotencyKey: string
   ) =>
      stableyardRequest('POST', '/v2/payments', {
         body: {
            intent: 'send',
            sender: { accountId },
            destination: {
               type: 'external_bank',
               country: payment.country,
               bankCode: payment.bankCode,
               accountNumber: payment.accountNumber,
               // Required for PH ("beneficiaryName is required for Philippines bank transfers").
               beneficiaryName: payment.beneficiaryName
            },
            amountMode: 'deliver_exact',
            paymentAmount: { amount: payment.amount, assetType: 'fiat', assetCode: payment.currency },
            description: 'Moodeng cash-out'
         },
         idempotencyKey
      }),
   // Regulated capabilities (bank_payout = sending fiat to an external bank). A first PH bank payout
   // stops on a hosted compliance form. Read-only here: it can say why a payout wants another ID.
   listCapabilities: (accountId: string) => stableyardRequest('GET', `${accountPath(accountId)}/capabilities`),
   // Bank codes accepted for an external_bank payout (PH/VN one-time beneficiary). Read-only.
   listBeneficiaryBanks: (country: string) => stableyardRequest('GET', '/v2/payments/external-bank/banks', { query: { country } }),
   getPayment: (paymentId: string) => stableyardRequest('GET', `/v2/payments/${encodeURIComponent(paymentId)}`),
   // Checkout API for a send Payment that must collect its source funds (nextAction "payment_method"):
   // list the funding methods, select one (returns the deposit address + exact amount), then report the
   // payer's transaction. All three authenticate with the Payment's checkout clientSecret, which only
   // the create response carries.
   listCheckoutMethods: (paymentId: string, clientSecret: string) =>
      stableyardRequest<{ paymentMethods?: StableyardCheckoutMethod[] }>(
         'GET',
         `/v2/public/payments/${encodeURIComponent(paymentId)}/payment-methods`,
         { bearer: clientSecret }
      ),
   selectCheckoutMethod: (paymentId: string, clientSecret: string, paymentMethodId: string, idempotencyKey: string) =>
      stableyardRequest<{ option?: StableyardCheckoutOption }>('POST', `/v2/public/payments/${encodeURIComponent(paymentId)}/options`, {
         body: { paymentMethodId },
         idempotencyKey,
         bearer: clientSecret
      }),
   submitCheckoutTransaction: (paymentId: string, clientSecret: string, optionId: string, transactionHash: string) =>
      stableyardRequest('POST', `/v2/public/payments/${encodeURIComponent(paymentId)}/transactions`, {
         body: { optionId, transactionHash },
         bearer: clientSecret
      })
};
