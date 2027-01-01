import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { adminUserUrl, OPEN_IN_ADMIN_TEXT } from '../_shared/adminCards.ts';
import { postDiscord } from '../_shared/discord.ts';
import { computeYearOneIouPointsDelta, getYearOneIouBorrowerBonusPoints, LOAN_FUNDING_POINTS_PER_USDC } from '../_shared/creditAndPoints.ts';
import { feeDiscountSides } from '../_shared/feeDiscountAmount.ts';
import { withFeeDiscount } from '../_shared/feeDiscountRows.ts';
import { handleFeeDiscountAction, isFeeDiscountAction, sendFeeDiscountTopUp } from '../_shared/feeDiscountHandler.ts';
import { DEFAULT_TIMEZONE, loanTimezone, pastDueAt } from '../_shared/loanDeadline.ts';
import { type CreditLevelUp, type RepayGrowth, runRepaymentFollowUps, type SideEffectError } from '../_shared/repaymentFollowUps.ts';
import { sendMoneyNote } from '../_shared/moneyNote.ts';
import { recordRepayPaymentFact } from '../_shared/repayPaymentFacts.ts';
import { fundingIsAboveRequest, isVault, lenderSender, repaySenderIsProven, trustedVault } from '../_shared/repaySender.ts';
import { findVaultRepay, getBlockTimestampMs, PaymentNotConfirmedError, type VerifiedTransfer, verifyPayment } from '../_shared/usdcTransfer.ts';
import { VAULT_OPERATOR } from '../_shared/vaultWatch.ts';

// Server-side proof-of-payment gate for loan funding/repayment.
//
// Previously the client wrote loan_status/repayment_status/repaid_amount/hash directly via
// supabase.from('loans').update(...) after *claiming* to have sent USDC — nothing ever checked
// the chain, so any authenticated user could mark any loan "Lent" or "Paid" for any amount by
// calling the Supabase client directly (no real transfer required). A DB trigger (see migration
// 20260710000000_lock_down_loan_money_columns.sql) now rejects client writes to those columns,
// making this function the only path that can set them — it independently verifies the on-chain
// (or Base Pay bundler) transfer before writing anything, via the service-role key, then runs the
// same points/credit/notification side effects the client thunk used to (updateLoanStatus).
//
// Body: { loanId: string, hash: string, method: 'wallet' | 'base', action: 'fund' | 'repay' }
// Response: { loan: <updated loans row>, sideEffectErrors: [...], creditLevelUp: { fromLimit, toLimit } | null }
//           | { error: string, retry?: bool }

const corsHeaders = {
   'Access-Control-Allow-Origin': '*',
   'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
   'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const jsonResponse = (body: Record<string, unknown>, status = 200) =>
   new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const REQUEST_EXPIRATION_MS = 7 * 24 * 60 * 60 * 1000;

// Where notes about a payment go. The second is the team's busy channel, so a note is still seen when the first one
// is not set up. One that asks a person to do something also goes to the team's Repayments & Ops group on Telegram
// (sendMoneyNote); one about a payment that was recorded, and only wants a look, stays on Discord.
const PAYMENT_NOTE_KEYS = ['DISCORD_REPAY_WEBHOOK_URL', 'DISCORD_KYC_WEBHOOK_URL'];

// --- Repayment browser feed (Discord) --------------------------------------------------------
// Surface which browser a borrower repays from. Base Account (passkey + popup) can't complete
// inside social in-app browsers (Facebook / Instagram / Messenger / …), while the Openfort
// embedded wallet can — so an in-app browser is exactly the case worth flagging. Best-effort:
// the User-Agent comes from the borrower's own confirm-loan-payment request.
const describeBrowser = (ua: string | null): { label: string; isInApp: boolean } => {
   if (!ua) return { label: 'Unknown', isInApp: false };
   // In-app webviews first — these are the ones that break the Base wallet popup/passkey.
   if (/FBAN|FBAV|FB_IAB|FBIOS/i.test(ua)) return { label: 'Facebook in-app browser', isInApp: true };
   if (/Messenger/i.test(ua)) return { label: 'Messenger in-app browser', isInApp: true };
   if (/Instagram/i.test(ua)) return { label: 'Instagram in-app browser', isInApp: true };
   if (/\bLine\//i.test(ua)) return { label: 'LINE in-app browser', isInApp: true };
   if (/musical_ly|BytedanceWebview|TikTok/i.test(ua)) return { label: 'TikTok in-app browser', isInApp: true };
   if (/Twitter/i.test(ua)) return { label: 'Twitter/X in-app browser', isInApp: true };
   // Normal browsers (order matters: Samsung / Edge / Chrome UAs all also contain "Safari").
   if (/SamsungBrowser/i.test(ua)) return { label: 'Samsung Internet', isInApp: false };
   if (/Edg\//i.test(ua)) return { label: 'Edge', isInApp: false };
   if (/OPR\/|Opera/i.test(ua)) return { label: 'Opera', isInApp: false };
   if (/Firefox\//i.test(ua)) return { label: 'Firefox', isInApp: false };
   if (/CriOS|Chrome\//i.test(ua)) return { label: 'Chrome', isInApp: false };
   if (/Safari\//i.test(ua)) return { label: 'Safari', isInApp: false };
   return { label: 'Other', isInApp: false };
};

// deno-lint-ignore no-explicit-any
type Admin = any;

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

// Mirrors the fund-branch side effects that used to run in updateLoanStatus: award IOU points to
// the lender, scaled by the borrower's prior funded-loan count.
const awardFundingPoints = async (admin: Admin, loan: Record<string, unknown>): Promise<SideEffectError[]> => {
   const errors: SideEffectError[] = [];
   const lenderId = loan.lender_user_id as string | null;
   const borrowerId = loan.borrower_user_id as string | null;
   if (!lenderId) return errors;
   if (!borrowerId) {
      errors.push({ type: 'award_points', message: 'Funded loan has no borrower user id; cannot award points.' });
      return errors;
   }

   const { count, error: countError } = await admin
      .from('loans')
      .select('id', { count: 'exact', head: true })
      .eq('borrower_user_id', borrowerId)
      .eq('loan_status', 'Lent')
      .neq('id', loan.id);

   if (countError) {
      errors.push({ type: 'award_points', message: countError.message });
      return errors;
   }

   const priorFundedLoanCount = count ?? 0;
   const pointsDelta = computeYearOneIouPointsDelta(String(loan.loan_amount), priorFundedLoanCount);
   const { error: pointsError } = await admin.rpc('award_points', {
      user_id_input: lenderId,
      source_type_input: 'loan',
      source_id_input: loan.id,
      event_type_input: 'funded',
      delta_input: pointsDelta.toString(),
      metadata_input: {
         loan_id: loan.id,
         loan_amount: String(loan.loan_amount),
         loan_tracking_id: loan.tracking_id,
         loan_funded_at: loan.funded_at,
         reward_year: 1,
         base_points_per_usdc: LOAN_FUNDING_POINTS_PER_USDC,
         borrower_prior_funded_loan_count: priorFundedLoanCount,
         borrower_loan_number: priorFundedLoanCount + 1,
         borrower_bonus_points: getYearOneIouBorrowerBonusPoints(priorFundedLoanCount)
      }
   });
   if (pointsError) errors.push({ type: 'award_points', message: pointsError.message });
   return errors;
};

// True when `wallet` is one the borrower is known to use: their profile wallet, or a wallet one of
// their loans was paid out to. There is no record of past repayment senders to check against.
const isKnownBorrowerWallet = async (admin: Admin, borrowerId: string | null, wallet: string): Promise<boolean> => {
   if (!borrowerId) return false;
   const target = wallet.toLowerCase();
   const [{ data: user }, { data: loans }, { data: usage }, { data: grants }] = await Promise.all([
      admin.from('users').select('wallet_address').eq('id', borrowerId).maybeSingle(),
      admin.from('loans').select('borrower_wallet').eq('borrower_user_id', borrowerId),
      admin.from('wallet_usage_log').select('wallet_address').eq('user_id', borrowerId),
      admin.from('embedded_wallet_grants').select('wallet_address').eq('user_id', borrowerId)
   ]);
   const known = [
      user?.wallet_address,
      ...((loans ?? []) as { borrower_wallet: string | null }[]).map((row) => row.borrower_wallet),
      ...((usage ?? []) as { wallet_address: string | null }[]).map((row) => row.wallet_address),
      ...((grants ?? []) as { wallet_address: string | null }[]).map((row) => row.wallet_address)
   ];
   return known.some((w) => (w ?? '').toLowerCase() === target);
};

/** True when other borrowers' loans also repay to this lender wallet (BitRepo, the team's lender wallets). */
const isSharedLenderWallet = async (admin: Admin, lenderWallet: string, borrowerId: string): Promise<boolean> => {
   const { data } = await admin.from('loans').select('id').ilike('lender_wallet', lenderWallet.toLowerCase()).neq('borrower_user_id', borrowerId).limit(1);
   return (data?.length ?? 0) > 0;
};

/** True when the wallet is on file for a different Moodeng user (their own payment, or a team top-up). */
const walletBelongsToAnotherUser = async (admin: Admin, wallet: string, borrowerId: string): Promise<boolean> => {
   const target = wallet.toLowerCase();
   if (!/^0x[0-9a-f]{40}$/.test(target)) return false;
   const results = await Promise.all([
      admin.from('users').select('id').ilike('wallet_address', target).neq('id', borrowerId).limit(1),
      admin.from('wallet_usage_log').select('user_id').ilike('wallet_address', target).neq('user_id', borrowerId).limit(1),
      admin.from('embedded_wallet_grants').select('user_id').ilike('wallet_address', target).neq('user_id', borrowerId).limit(1)
   ]);
   return results.some((r: { data?: unknown[] | null }) => (r.data?.length ?? 0) > 0);
};

/**
 * Who has funded loans from this wallet before: the caller, other lenders, both or nobody. Only funded loans count
 * (their lender wallet was read from the chain), never a wallet somebody typed in. A failed read counts as nobody,
 * so it never stops a real payment.
 */
const fundingHistory = async (admin: Admin, wallet: string, callerId: string) => {
   const fromWallet = () => admin.from('loans').select('id').not('funded_at', 'is', null).ilike('lender_wallet', wallet.toLowerCase()).limit(1);
   const [own, others] = await Promise.all([fromWallet().eq('lender_user_id', callerId), fromWallet().neq('lender_user_id', callerId)]);
   return { callerFundedFromIt: (own.data?.length ?? 0) > 0, othersFundedFromIt: !own.error && (others.data?.length ?? 0) > 0 };
};

/** True when unpaid loans are repaid into this wallet: USDC arriving there can be somebody's repayment. */
const receivesRepayments = async (admin: Admin, wallet: string): Promise<boolean> => {
   const { data } = await admin
      .from('loans')
      .select('id')
      .eq('loan_status', 'Lent')
      .neq('repayment_status', 'Paid')
      .is('refunded_at', null)
      .ilike('lender_wallet', wallet.toLowerCase())
      .limit(1);
   return (data?.length ?? 0) > 0;
};

/** True the first time this alert is asked for. Only a repeat says no: a failed insert must not hide a payment. */
const isFirstAlert = async (admin: Admin, key: string): Promise<boolean> => {
   const { error } = await admin.from('orphan_payment_alerts').insert({ tx_hash: key });
   return error?.code !== '23505';
};

serve(async (req) => {
   if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
   if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

   let body: { loanId?: string; hash?: string; method?: string; action?: string; onBehalfOf?: string };
   try {
      body = await req.json();
   } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
   }

   // ── fee discount hook 1/2 (spec 6k): its own actions (quote / admin status / send top-up) ──
   if (isFeeDiscountAction(body.action)) return await handleFeeDiscountAction(req, body, jsonResponse);

   const { loanId, hash, method, action } = body;
   if (
      !loanId ||
      !hash ||
      (method !== 'wallet' && method !== 'base') ||
      (action !== 'fund' && action !== 'repay' && action !== 'return-interest')
   ) {
      return jsonResponse({ error: 'Missing or invalid loanId, hash, method, or action' }, 400);
   }
   // One spelling per hash: Base reads a hash in any letter case, so the replay check compares lowercase.
   if (typeof hash !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(hash)) {
      return jsonResponse({ error: 'Invalid transaction hash' }, 400);
   }
   const normalizedHash = hash.toLowerCase();

   const authHeader = req.headers.get('Authorization');
   if (!authHeader) return jsonResponse({ error: 'Missing Authorization header' }, 401);

   const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
   const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
   const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

   // Admin replay: the team finishes a payment the app never got to record (e.g. Base Pay status checks
   // were down) or that was held for them below. Needs X-Admin-Token = ADMIN_API_TOKEN (fail-closed) and
   // onBehalfOf = whose payment it is: the loan's own borrower (`repay`), the lender who paid (`fund`), the
   // loan's own lender (`return-interest`). The payment is still verified on-chain exactly as below, so it
   // can only record money that really arrived.
   const presentedAdminToken = (req.headers.get('X-Admin-Token') ?? '').trim();
   const adminApiToken = (Deno.env.get('ADMIN_API_TOKEN') ?? '').trim();
   let callerId: string;
   if (presentedAdminToken) {
      if (!adminApiToken || presentedAdminToken !== adminApiToken) return jsonResponse({ error: 'unauthorized' }, 401);
      const onBehalfOf = typeof body.onBehalfOf === 'string' ? body.onBehalfOf : '';
      if (!/^[0-9a-f-]{36}$/i.test(onBehalfOf)) {
         return jsonResponse({ error: 'Admin replay needs onBehalfOf (the id of the person who paid)' }, 400);
      }
      const replayAdmin = createClient(supabaseUrl, serviceRoleKey);
      if (action === 'fund') {
         const { data: lender } = await replayAdmin.from('users').select('id').eq('id', onBehalfOf).maybeSingle();
         if (!lender) return jsonResponse({ error: 'onBehalfOf is not a Moodeng account' }, 403);
      } else {
         const { data: replayLoan } = await replayAdmin.from('loans').select('borrower_user_id, lender_user_id').eq('id', loanId).maybeSingle();
         const payer = action === 'repay' ? replayLoan?.borrower_user_id : replayLoan?.lender_user_id;
         if (!payer || payer !== onBehalfOf) {
            return jsonResponse({ error: `onBehalfOf is not this loan's ${action === 'repay' ? 'borrower' : 'lender'}` }, 403);
         }
      }
      callerId = onBehalfOf;
   } else {
      const callerClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
      const { data: userData, error: userError } = await callerClient.auth.getUser();
      if (userError || !userData?.user) {
         return jsonResponse({ error: 'Not authenticated' }, 401);
      }
      callerId = userData.user.id;
   }

   const admin = createClient(supabaseUrl, serviceRoleKey);

   // Every hash may only ever fund/repay ONE loan, ever — otherwise a single real payment could
   // be replayed across many loans to fake-fund/repay all of them.
   const { data: existingHash } = await admin.from('used_payment_hashes').select('hash').eq('hash', normalizedHash).maybeSingle();
   if (existingHash) {
      return jsonResponse({ error: 'This transaction has already been used to update a loan' }, 409);
   }

   const { data: loanRow, error: loanError } = await admin.from('loans').select('*').eq('id', loanId).maybeSingle();
   // The fee discount lives in loan_fee_discounts (team only), merged on under its old names.
   const loan = await withFeeDiscount(admin, loanRow);
   if (loanError) {
      return jsonResponse({ error: 'Failed to load loan' }, 500);
   }
   if (!loan) {
      // The request was deleted (or never existed) but a lender may already have sent the USDC: if the
      // payment verifies, tell the team so it can be refunded. Nothing is recorded.
      if (action === 'fund') {
         try {
            const orphan = await verifyPayment(method, hash);
            const from = (orphan.from ?? '').toLowerCase();
            const to = (orphan.to ?? '').toLowerCase();
            // Only alert for a payment the caller actually sent (from one of their wallets) to a Moodeng
            // user's wallet; anything else is someone replaying an unrelated tx hash.
            const [ownUser, ownUsage, ownGrants, toUsers, toUsage] = await Promise.all([
               admin.from('users').select('wallet_address').eq('id', callerId).maybeSingle(),
               admin.from('wallet_usage_log').select('wallet_address').eq('user_id', callerId),
               admin.from('embedded_wallet_grants').select('wallet_address').eq('user_id', callerId),
               admin.from('users').select('id').ilike('wallet_address', to).limit(1),
               admin.from('wallet_usage_log').select('user_id').ilike('wallet_address', to).limit(1)
            ]);
            const callerWallets = new Set(
               [ownUser.data?.wallet_address, ...(ownUsage.data ?? []).map((r) => r.wallet_address), ...(ownGrants.data ?? []).map((r) => r.wallet_address)]
                  .filter((w): w is string => typeof w === 'string' && w.length > 0)
                  .map((w) => w.toLowerCase())
            );
            const toIsMoodengUser = (toUsers.data?.length ?? 0) > 0 || (toUsage.data?.length ?? 0) > 0;
            if (!/^0x[0-9a-f]{40}$/.test(to) || !callerWallets.has(from) || !toIsMoodengUser) {
               return jsonResponse({ error: 'Loan not found' }, 404);
            }
            // Alert once per tx hash: the primary key rejects repeats.
            const { error: dedupeError } = await admin.from('orphan_payment_alerts').insert({ tx_hash: normalizedHash });
            if (dedupeError) {
               return jsonResponse({ error: 'This request no longer exists. Contact support for a refund.' }, 409);
            }
            await postDiscord(
               {
                  content: `⚠️ Loan ${loanId} no longer exists, but a verified ${(Number(orphan.micros) / 1e6).toFixed(2)} USDC funding payment (${(orphan.txHash ?? hash).toLowerCase()}, from ${orphan.from} to ${orphan.to}, lender user ${callerId}) was sent for it. It was NOT recorded and needs refunding.`
               },
               { prefer: PAYMENT_NOTE_KEYS }
            );
            await sendMoneyNote(admin, {
               kind: 'payment',
               loan: `loan ${String(loanId).slice(0, 8)}`,
               userId: callerId,
               amount: Number(orphan.micros) / 1e6,
               what: 'They funded a request that no longer exists. The money was sent and is NOT recorded.',
               todo: 'Check it on Basescan, then give it back.',
               tx: orphan.txHash ?? hash
            });
            return jsonResponse({ error: 'This request no longer exists. Contact support for a refund.' }, 409);
         } catch (err) {
            if (err instanceof PaymentNotConfirmedError) return jsonResponse({ error: err.message, retry: true }, 202);
         }
      }
      return jsonResponse({ error: 'Loan not found' }, 404);
   }

   let expectedRecipient: string | null;
   let requiredMicros: bigint;
   // The loan can't take this payment any more (funded by someone else, expired, already repaid), but
   // the USDC may already have moved: verify it anyway and tell the team, so it can be refunded.
   let closedReason: string | null = null;
   let stateFloorIso: string | null; // the payment's on-chain block must not predate this loan state

   if (action === 'fund') {
      if (loan.loan_status !== 'Requested' || loan.lender_user_id) {
         closedReason = 'it was already funded';
      } else if (!presentedAdminToken && loan.created_at && new Date(loan.created_at).getTime() + REQUEST_EXPIRATION_MS <= Date.now()) {
         // The team can still record one that was held for them past that day: the borrower has the money.
         closedReason = 'the request had expired';
      }
      if (loan.borrower_user_id === callerId) {
         return jsonResponse({ error: 'You cannot fund your own loan request' }, 403);
      }
      expectedRecipient = loan.borrower_wallet;
      requiredMicros = BigInt(Math.round(Number(loan.loan_amount) * 1e6));
      stateFloorIso = loan.created_at ?? null;
   } else if (action === 'repay') {
      if (loan.borrower_user_id !== callerId) {
         return jsonResponse({ error: 'Only the borrower can repay this loan' }, 403);
      }
      if (loan.loan_status !== 'Lent') {
         return jsonResponse({ error: 'This loan is not awaiting repayment' }, 409);
      }
      expectedRecipient = loan.lender_wallet;
      const remaining = Number(loan.total_repayment_amount) - Number(loan.repaid_amount ?? 0);
      if (loan.repayment_status === 'Paid' || remaining <= 0) {
         closedReason = 'the loan was already fully repaid';
      }
      requiredMicros = 1n; // any positive on-chain transfer counts; the real amount drives repaid_amount below
      stateFloorIso = loan.funded_at ?? loan.created_at ?? null;
   } else {
      // return-interest: the LENDER refunds the interest (total_repayment - principal) to the borrower's
      // wallet. The client used to write interest_returned_at/interest_return_hash with no proof, so a
      // lender could mark it returned without paying. Now it must clear the same on-chain gate.
      if (loan.lender_user_id !== callerId) {
         return jsonResponse({ error: 'Only the lender can return interest on this loan' }, 403);
      }
      if (loan.repayment_status !== 'Paid') {
         return jsonResponse({ error: 'Interest can only be returned after the loan is fully repaid' }, 409);
      }
      if (loan.interest_returned_at) {
         return jsonResponse({ error: 'Interest has already been returned for this loan' }, 409);
      }
      // Fee discount (spec 6k): the reserve paid part of the fee, so only the borrower's own part goes back to them.
      const interest = Number(loan.total_repayment_amount) - Number(loan.loan_amount) - (feeDiscountSides(loan)?.topUp ?? 0);
      if (interest <= 0.005) {
         return jsonResponse({ error: 'This loan has no interest to return' }, 409);
      }
      expectedRecipient = loan.borrower_wallet;
      requiredMicros = BigInt(Math.round(interest * 1e6));
      stateFloorIso = loan.repaid_at ?? loan.funded_at ?? null;
   }

   if (!expectedRecipient) {
      return jsonResponse({ error: 'Loan is missing a destination wallet' }, 409);
   }

   // A vault loan repaid straight into BitRepo's vault (Instant Wallet → vault.repay): the vault's
   // Repaid event for this loan id is the proof, and the vault is the recipient instead of lender_wallet.
   // An RPC failure reading it is "not confirmed yet" (retry), never a rejection of a real payment.
   // Only our real vault's event counts, whatever address the loan row carries (_shared/repaySender.ts).
   const vault = action === 'repay' && method === 'wallet' ? trustedVault(loan.vault_address) : null;
   let viaVault = false;
   let transfer: VerifiedTransfer;
   try {
      const vaultRepay = vault
         ? await findVaultRepay(hash, vault, loan.id, [loan.lender_wallet, VAULT_OPERATOR]).catch(() => {
              throw new PaymentNotConfirmedError();
           })
         : null;
      if (vaultRepay) {
         viaVault = true;
         expectedRecipient = vault as string;
      }
      transfer = vaultRepay ?? (await verifyPayment(method, hash, expectedRecipient));
   } catch (err) {
      if (err instanceof PaymentNotConfirmedError) {
         return jsonResponse({ error: err.message, retry: true }, 202);
      }
      return jsonResponse({ error: err instanceof Error ? err.message : 'Payment verification failed' }, 402);
   }

   if (transfer.to !== expectedRecipient.toLowerCase()) {
      return jsonResponse({ error: 'Payment was not sent to the expected wallet' }, 402);
   }
   if (transfer.micros < requiredMicros) {
      return jsonResponse({ error: 'Payment amount is less than required' }, 402);
   }

   // Freshness: a valid payment must post-date the loan state it confirms. This blocks replaying an
   // OLD, unrelated USDC transfer that merely landed on the (public) recipient wallet — used_payment_hashes
   // stops reusing a hash, but not the first use of a stale transfer. We deliberately do NOT bind the
   // sender to the caller's wallet: lenders/borrowers may pay from any wallet (the product's intentional
   // no-wallet-lock design). Best-effort + fail-open — only reject on a positively-fetched block timestamp
   // that clearly predates the floor, so an RPC hiccup can never false-reject a real payment.
   if (stateFloorIso) {
      const blockTsMs = await getBlockTimestampMs(transfer.blockNumber);
      const floorMs = new Date(stateFloorIso).getTime();
      const GRACE_MS = 10 * 60 * 1000; // clock-skew allowance between chain time and our DB timestamps
      if (blockTsMs !== null && Number.isFinite(floorMs) && blockTsMs < floorMs - GRACE_MS) {
         return jsonResponse({ error: 'This payment predates the loan and cannot be used to confirm it' }, 402);
      }
   }

   const recordHash = (transfer.txHash ?? hash).toLowerCase();
   // Everything this payment spends (see VerifiedTransfer.spendHashes). One of them already spent = this
   // transfer is on a loan already, under this hash or another one that points to it.
   const spendHashes = [...new Set([normalizedHash, ...transfer.spendHashes])];
   const { data: alreadySpent } = await admin.from('used_payment_hashes').select('hash').in('hash', spendHashes).limit(1);
   if (alreadySpent?.length) {
      return jsonResponse({ error: 'This transaction has already been used to update a loan' }, 409);
   }
   // The vault never pays for a person: its draws are recorded by admin-fund-loan, whatever this call says it is.
   // (A repayment into the vault has the borrower's wallet as its sender.) Nothing is spent here.
   if (isVault(transfer.from)) {
      console.warn(`confirm-loan-payment: ${loan.tracking_id} ${action} ${recordHash} refused, sent from the vault`);
      return jsonResponse({ error: 'This transaction has already been used to update a loan' }, 409);
   }
   // A funding (or returned interest) counts for the person who confirms it, so look at whose wallet it left.
   const history = action === 'repay' ? null : await fundingHistory(admin, transfer.from, callerId);
   const sentBy = history && lenderSender({ from: transfer.from, payoutWallet: loan.borrower_wallet, ...history });
   if (sentBy === 'borrower') {
      console.warn(`confirm-loan-payment: ${loan.tracking_id} ${action} ${recordHash} refused, sent from the payout wallet`);
      return jsonResponse({ error: action === 'fund' ? 'You cannot fund your own loan request' : 'Only the lender can return interest on this loan' }, 403);
   }
   const senderIsProven = action !== 'repay' || repaySenderIsProven({ viaVault, from: transfer.from, payoutWallet: loan.borrower_wallet });
   const alreadyListed = ((loan.hash ?? []) as (string | null)[]).some((h) => h?.toLowerCase() === recordHash);
   // The admin replay needs the hash that was sent in; a Base payment's differs from its transaction's.
   const sentInAs = `${method}${normalizedHash === recordHash ? '' : ` ${normalizedHash}`}`;
   const adminLine = loan.borrower_user_id ? `\n${OPEN_IN_ADMIN_TEXT}: <${adminUserUrl(loan.borrower_user_id)}>` : '';
   // Tells the team about a payment this loan can't take, once per loan and payment, and never spends it: it may be
   // somebody else's, or belong to another loan. The app stops retrying on "Contact support for a refund".
   const refuseUnrecorded = async (what: string): Promise<Response> => {
      const refusal = jsonResponse({ error: `This payment couldn't be applied because ${what}. Contact support for a refund.` }, 409);
      if (!(await isFirstAlert(admin, `closed:${loan.id}:${recordHash}`))) return refusal;
      const isTheirs = !alreadyListed && (history ? history.callerFundedFromIt && !history.othersFundedFromIt : senderIsProven);
      const next = isTheirs
         ? 'It needs refunding, unless Basescan shows it was meant for another loan of theirs.'
         : `${alreadyListed ? 'This transaction is on the loan already' : 'The sender is not proven to be the person who sent it in'}. Check on Basescan who paid and whether it belongs to another loan before you do anything.`;
      console.error(`confirm-loan-payment: ${loan.tracking_id} unrecorded payment ${recordHash} from ${transfer.from}: ${what}`);
      await postDiscord(
         {
            content: `⚠️ ${loan.tracking_id}: a verified ${(Number(transfer.micros) / 1e6).toFixed(2)} USDC payment (${recordHash}, from ${transfer.from}) was NOT recorded because ${what}. ${next}\nSent in by: <${adminUserUrl(callerId)}>${adminLine}`
         },
         // Remembered under the loan: edited when the loan is refunded / repaid / deleted.
         { prefer: PAYMENT_NOTE_KEYS, ref: { svc: admin, kind: 'loan', refId: loan.id } }
      );
      await sendMoneyNote(admin, {
         kind: 'payment',
         loan: loan.tracking_id ?? loan.id,
         loanId: loan.id,
         userId: loan.borrower_user_id ?? callerId,
         amount: Number(transfer.micros) / 1e6,
         waits: 'booked',
         spends: spendHashes,
         what: `The money arrived but is NOT recorded: ${what}.`,
         todo: next,
         tx: recordHash
      });
      return refusal;
   };

   // A payment that WAS recorded never gets here: its hashes are spent, which the check above answers.
   if (closedReason) return await refuseUnrecorded(closedReason);

   // Only other lenders have funded from this wallet, or nobody has and the money went to a wallet that loans are
   // repaid into: the team looks before it counts as this person's. Nothing is spent, so whoever really paid can
   // still confirm it, and the team can record it with the admin replay.
   // A funding is the amount of the request. More than that means the request is not the one the money was sent
   // for any more (its amount can be lowered while it is open): the loan must not be saved at the lower amount.
   const aboveRequest = action === 'fund' && fundingIsAboveRequest(transfer.micros, requiredMicros);
   const heldBecause = aboveRequest
      ? `the request asks for ${(Number(requiredMicros) / 1e6).toFixed(2)} USDC now, less than what was sent`
      : sentBy === 'other_lender'
        ? 'another lender funds from that wallet, and the person who sent this in never has'
        : sentBy === 'new' && (await receivesRepayments(admin, expectedRecipient))
          ? 'other loans are repaid into the wallet it went to, so it may be a repayment'
          : null;
   if (heldBecause && !presentedAdminToken) {
      if (await isFirstAlert(admin, `held:${loan.id}:${callerId}:${recordHash}`)) {
         await postDiscord(
            {
               content:
                  `🛑 ${loan.tracking_id}: ${action === 'fund' ? 'funding' : 'returned interest'} HELD, not recorded. ${(Number(transfer.micros) / 1e6).toFixed(2)} USDC (${recordHash}, ${sentInAs}) from ${transfer.from}: ${heldBecause}.\n` +
                  (action === 'fund' ? 'The money IS in the payout wallet, but the request still shows as open: nobody should fund it again. ' : '') +
                  (aboveRequest
                     ? 'Recording it as it is would save the loan at the lower amount: first settle the difference with the borrower and the lender (the extra goes back, or the request is made again for what was sent), then record it (admin replay, onBehalfOf = the lender).'
                     : 'If the person who really paid confirms it in the app, it is recorded by itself. If not, check who paid and record it for them (admin replay, onBehalfOf = the lender).') +
                  `\nSent in by: <${adminUserUrl(callerId)}>${adminLine}`
            },
            { prefer: PAYMENT_NOTE_KEYS, ref: { svc: admin, kind: 'loan', refId: loan.id } }
         );
         await sendMoneyNote(admin, {
            kind: 'payment',
            loan: loan.tracking_id ?? loan.id,
            loanId: loan.id,
            userId: loan.borrower_user_id ?? callerId,
            amount: Number(transfer.micros) / 1e6,
            waits: 'booked',
            spends: spendHashes,
            what: `${action === 'fund' ? 'Funding' : 'Returned interest'} HELD, not recorded: ${heldBecause}.${action === 'fund' ? ' The request still shows as open: nobody should fund it again.' : ''}`,
            todo: aboveRequest
               ? 'Settle the difference with the borrower and the lender first, then record it for the lender.'
               : 'Check who paid. If they confirm it in the app it is recorded by itself, else record it for them.',
            tx: recordHash
         });
      }
      return jsonResponse({ held: true, error: 'Sent. Our team will check it.' }, 409);
   }

   // Claim check (security review 2026-11-16). A repayment counts from ANY sender, and some lender
   // wallets (BitRepo, the team's lender wallets) receive repayments from many borrowers, so a borrower
   // could paste the hash of SOMEONE ELSE's payment to that wallet (or a team top-up) and close their
   // own loan. When the payment isn't proven to be this borrower's (_shared/repaySender.ts: it came from the
   // wallet this loan was paid out to, or the vault's event names this loan) AND (the lender wallet is shared OR
   // the sender is another Moodeng user's wallet), hold it for the team instead of recording it. The other
   // wallets on file (senderIsKnown) don't lift the hold: the borrower types those in. The
   // hash stays unspent, so the real payer can still confirm it, and the team can record it via the
   // admin replay (X-Admin-Token) once they've checked it. Exchange payments to a lender wallet only
   // this borrower uses still record as before.
   const senderIsKnown = action === 'repay' ? await isKnownBorrowerWallet(admin, loan.borrower_user_id, transfer.from) : true;
   // Two more payments wait for the team: one whose transfer isn't tied to the account that made it
   // (transfer.unproven), and a transaction this loan already lists but whose transfer isn't marked spent
   // (alreadyListed: recorded before transfers had their own key).
   const isUnclear = alreadyListed || (transfer.unproven === true && !senderIsProven);
   if (action === 'repay' && !presentedAdminToken && (isUnclear || !senderIsProven)) {
      const [shared, otherUsersWallet] = senderIsProven
         ? [false, false]
         : await Promise.all([isSharedLenderWallet(admin, expectedRecipient, callerId), walletBelongsToAnotherUser(admin, transfer.from, callerId)]);
      if (isUnclear || shared || otherUsersWallet) {
         // One alert per loan and payment, however often it's resubmitted.
         if (await isFirstAlert(admin, `held:${loan.id}:${recordHash}`)) {
            const why = alreadyListed
               ? 'this transaction is already on the loan'
               : isUnclear
                 ? 'the transfer could not be tied to the account that paid'
                 : otherUsersWallet
                   ? "it came from ANOTHER Moodeng user's wallet"
                   : 'it came from a different wallet than the one this loan was paid out to, and several borrowers repay to that lender wallet';
            await postDiscord(
               {
                  content:
                     `🛑 ${loan.tracking_id}: repayment HELD, not recorded. ${(Number(transfer.micros) / 1e6).toFixed(2)} USDC (${recordHash}, ${sentInAs}) from ${transfer.from}: ${why}.\n` +
                     (alreadyListed
                        ? 'It is probably counted already: do NOT record it again unless Basescan shows a second transfer from this borrower in it.'
                        : "Someone may be claiming another person's payment. Check on Basescan that this borrower really sent it; if so, record it (admin replay) or mark the loan settled in Admin.") +
                     adminLine
               },
               { prefer: PAYMENT_NOTE_KEYS, ref: { svc: admin, kind: 'loan', refId: loan.id } }
            );
            await sendMoneyNote(admin, {
               kind: 'payment',
               loan: loan.tracking_id ?? loan.id,
               loanId: loan.id,
               userId: loan.borrower_user_id ?? callerId,
               amount: Number(transfer.micros) / 1e6,
               waits: 'booked',
               spends: spendHashes,
               what: `Repayment HELD, not recorded: ${why}.`,
               todo: alreadyListed
                  ? 'It is probably counted already: do NOT record it again unless Basescan shows a second transfer from them.'
                  : 'Check on Basescan that they really sent it. If so, record it or mark the loan settled in Admin.',
               tx: recordHash
            });
         }
         return jsonResponse(
            {
               held: true,
               error:
                  "We got your payment, don't pay again. It came from a different wallet than the one we sent your loan to, so our team will check it and mark your loan paid, usually within a few hours."
            },
            409
         );
      }
   }

   // Record it in one locked database transaction (public.record_loan_payment): it re-checks the loan
   // is still open for this action, spends this payment's hashes (see VerifiedTransfer.spendHashes)
   // and updates the loan. Two payments at once queue instead of overwriting each other, two lenders
   // can't both fund, and a failed update leaves the hashes unspent so the payment can be retried.
   const { data: recorded, error: recordError } = await admin.rpc('record_loan_payment', {
      p_loan_id: loanId,
      p_action: action,
      p_caller: callerId,
      p_spend_hashes: spendHashes,
      p_record_hash: recordHash,
      p_amount_micros: Number(transfer.micros),
      p_from: transfer.from
   });
   if (recordError) {
      return jsonResponse({ error: recordError.message || 'Failed to update loan' }, 500);
   }
   const recordedError = (recorded as { error?: string } | null)?.error;
   if (recordedError) {
      if (recordedError === 'hash_used') {
         return jsonResponse({ error: 'This transaction has already been used to update a loan' }, 409);
      }
      // The same payment confirmed twice at once: the other call has just recorded it.
      const { data: spentLate } = await admin.from('used_payment_hashes').select('hash').in('hash', spendHashes).limit(1);
      if (spentLate?.length) {
         return jsonResponse({ error: 'This transaction has already been used to update a loan' }, 409);
      }
      const why =
         recordedError === 'not_open'
            ? 'someone else funded it a moment earlier'
            : recordedError === 'not_awaiting_repayment'
              ? 'the loan was already fully repaid'
              : recordedError === 'id_loan_paid_by_moodeng'
                ? 'Indonesia loans are paid to Walt from admin, not funded on Base'
              : `the loan couldn't take it (${recordedError})`;
      return await refuseUnrecorded(why);
   }
   if (action !== 'repay' && transfer.unproven) {
      await postDiscord(
         {
            content: `⚠️ ${loan.tracking_id}: check this payment on Basescan. ${(Number(transfer.micros) / 1e6).toFixed(2)} USDC (${recordHash}, ${action}) from ${transfer.from} was recorded, but the transfer could not be tied to the account that made the payment.${adminLine}`
         },
         { prefer: PAYMENT_NOTE_KEYS, ref: { svc: admin, kind: 'loan', refId: loan.id } }
      );
   }
   // A first funding from a wallet that is on file for somebody else is recorded, but the team should look.
   if (sentBy === 'new' && !presentedAdminToken && (await walletBelongsToAnotherUser(admin, transfer.from, callerId))) {
      await postDiscord(
         {
            content: `⚠️ ${loan.tracking_id}: check who paid. ${(Number(transfer.micros) / 1e6).toFixed(2)} USDC (${recordHash}, ${action}) came from ${transfer.from}, which is on file for another Moodeng account. It was recorded for <${adminUserUrl(callerId)}>.${adminLine}`
         },
         { prefer: PAYMENT_NOTE_KEYS, ref: { svc: admin, kind: 'loan', refId: loan.id } }
      );
   }
   // A repayment from a wallet we don't know for this borrower is still recorded (borrowers often pay
   // from an exchange), but the team should check it really came from them.
   if (!senderIsKnown) {
      await postDiscord(
         {
            content: `⚠️ ${loan.tracking_id}: repayment from unknown sender — check. ${(Number(transfer.micros) / 1e6).toFixed(2)} USDC (${recordHash}) came from ${transfer.from}, which isn't a wallet on file for this borrower. It was recorded.${adminLine}`
         },
         { prefer: PAYMENT_NOTE_KEYS, ref: { svc: admin, kind: 'loan', refId: loan.id } }
      );
   }
   // Paid more than was owed: the loan is closed at its total; the extra goes back to the borrower.
   const overpaidMicros = Number((recorded as { overpaid_micros?: number } | null)?.overpaid_micros ?? 0);
   if (overpaidMicros > 5000) {
      // Only name the sender as the refund address when it's one of the borrower's own wallets: an
      // exchange hot wallet (or someone else's) is not where the borrower's money should go back to.
      const refundTo = senderIsKnown
         ? `the extra needs sending back to ${transfer.from}`
         : `it came from an unknown sender (${transfer.from}), so confirm the borrower's own wallet before refunding the extra`;
      await postDiscord(
         {
            content: `⚠️ ${loan.tracking_id}: the borrower paid ${(overpaidMicros / 1e6).toFixed(2)} USDC more than was left (${recordHash}). The loan is closed; ${refundTo}.`
         },
         { prefer: PAYMENT_NOTE_KEYS }
      );
      await sendMoneyNote(admin, {
         kind: 'payment',
         loan: loan.tracking_id ?? loan.id,
         loanId: loan.id,
         userId: loan.borrower_user_id ?? callerId,
         amount: overpaidMicros / 1e6,
         what: 'They paid this much MORE than was left. The loan is closed.',
         todo: senderIsKnown ? 'Send the extra back to the wallet it came from.' : 'It came from a wallet we do not know: ask them for their own wallet first, then send the extra back.',
         tx: recordHash
      });
   }
   const updatedLoan = await withFeeDiscount(admin, (recorded as { loan?: Record<string, unknown> } | null)?.loan);
   if (!updatedLoan) {
      return jsonResponse({ error: 'Failed to update loan' }, 500);
   }

   // ── fee discount hook 2/2 (spec 6k): the borrower paid total − discount and the database closed the
   // loan in full (trigger aa_fee_discount_on_repayment); now our part goes from the reserve to the lender
   // wallet. Never blocks or fails the borrower's confirmation. Loans without a discount never get here.
   if (action === 'repay' && (updatedLoan.fee_discount_state === 'top_up_pending' || updatedLoan.fee_discount_state === 'absorbed')) {
      const topUp = sendFeeDiscountTopUp(admin, loanId, updatedLoan);
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(topUp);
      else await topUp;
   }

   // --- side effects (points / credit / notifications). These mirror the old client thunk; a
   // failure here does NOT undo the verified payment write — surface it and let the caller/reconciler
   // decide, exactly as before. ---
   const sideEffectErrors: SideEffectError[] = [];
   let creditLevelUp: CreditLevelUp | null = null;
   // +$1 per on-time repayment: what this repayment added (0 allowed) and why not. Sent only while that switch
   // is on (_shared/repayPlusOne.ts).
   let growth: RepayGrowth | null = null;

   if (action === 'fund') {
      if (loan.on_hold_since) {
         console.warn(`confirm-loan-payment: ${loan.tracking_id} was funded while on hold (${loan.on_hold_reason ?? 'unknown'})`);
         await postDiscord(
            { content: `⚠️ ${loan.tracking_id} was funded while on hold (${loan.on_hold_reason === 'no_show' ? 'borrower missed their call' : loan.on_hold_reason ?? 'unknown'}). The payment is recorded; check in with the borrower.` },
            { prefer: PAYMENT_NOTE_KEYS }
         );
      }
      // The app won't fund a request whose due day is over, but the USDC has already reached the
      // borrower by now, so record it and ask the team to extend it rather than strand the payment.
      if (loan.due_date && Date.now() >= pastDueAt(loan.due_date, loanTimezone(loan, DEFAULT_TIMEZONE)).getTime()) {
         console.warn(`confirm-loan-payment: ${loan.tracking_id} was funded after its due day (${loan.due_date})`);
         await postDiscord(
            { content: `⚠️ ${loan.tracking_id} was funded after its due day (${String(loan.due_date).slice(0, 10)}), so it starts overdue. The payment is recorded; extend the due date in admin.` },
            { prefer: PAYMENT_NOTE_KEYS }
         );
         await sendMoneyNote(admin, {
            kind: 'payment',
            loan: loan.tracking_id ?? loan.id,
            loanId: loan.id,
            userId: loan.borrower_user_id ?? callerId,
            amount: Number(transfer.micros) / 1e6,
            waits: 'due',
            what: `Funded after its due day (${String(loan.due_date).slice(0, 10)}), so the loan starts overdue. The payment is recorded.`,
            todo: 'Extend the due date in Admin.',
            tx: recordHash
         });
      }
      sideEffectErrors.push(...(await awardFundingPoints(admin, updatedLoan)));
      const { error: notifyError } = await admin.functions.invoke('loan-funded-notification', { body: { loanId } });
      if (notifyError) sideEffectErrors.push({ type: 'loan_notification', message: notifyError.message });
   } else if (action === 'repay') {
      // Data first (loan_behaviour): how this repayment was sent (method, whose wallet), never the address.
      // Never throws; the payment is already recorded above.
      await recordRepayPaymentFact(admin, {
         loanId,
         userId: loan.borrower_user_id,
         method,
         from: transfer.from,
         senderIsKnown,
         viaVault,
         closedLoan: (updatedLoan as { repayment_status?: string }).repayment_status === 'Paid'
      });
      // Guarded on action, not just status: a return-interest call also leaves the loan 'Paid', and
      // must NOT re-run credit progression / re-fire the repayment notification. Shared with the
      // Indonesia Walt → lender repayments (_shared/idRepayments.ts).
      const followUps = await runRepaymentFollowUps(admin, {
         loanId,
         updatedLoan,
         paidNow: Number(transfer.micros) / 1e6,
         browser: describeBrowser(req.headers.get('user-agent')),
         userAgent: req.headers.get('user-agent')
      });
      sideEffectErrors.push(...followUps.errors);
      creditLevelUp = followUps.creditLevelUp;
      growth = followUps.growth;
   }

   return jsonResponse({ loan: updatedLoan, sideEffectErrors, creditLevelUp, ...(growth ? { growth } : {}) });
});
