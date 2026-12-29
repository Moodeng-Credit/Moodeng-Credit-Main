import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"

import { postLoanFundedToTeam } from '../_shared/teamLoanFeed.ts'
import { alertFundedOverCapWithoutOverride, capBlock, capStatus, overrideCap } from '../_shared/loanCap.ts'
import { fundingLinkLine, loadFundingLinks } from '../_shared/fundingLinks.ts'
import { MFA_REQUIRED, needsAuthenticatorCode } from '../_shared/secondStep.ts'
import { sendTelegramMessage } from '../_shared/telegram.ts'
import { checkNow, markSent, payNow, payoutStatus, recordByTxid, releasePayout } from '../_shared/idManualFunding.ts'
import { createPayoutWallet, payoutWalletStatus } from '../_shared/idPayoutWallet.ts'
import { recordVaultDraw, vaultBridgeStatus, vaultDrawQuote } from '../_shared/idVaultBridge.ts'
import { decodeUsdcTransfers, RPC_URL, rpcCall, transferSpendKey } from '../_shared/usdcTransfer.ts'
import { isOwnFundingRecord } from '../_shared/repaySender.ts'
import { reviewBorrower } from '../_shared/borrowerAiReview.ts'
import { readRisk, runRiskVerdict, sameChecks } from '../_shared/riskVerdict.ts'

// BitRepo originator vault on Base (OriginatorVault). Moodeng's lending wallet draws loans from it straight to
// the borrower; this route checks the draw on-chain before recording it.
const BITREPO_VAULT_ADDRESS = (Deno.env.get('BITREPO_VAULT_ADDRESS') || '0x1a59968e6B5E1c458B2Df429d2c111ed21E01443').toLowerCase()

// The draw tx must have succeeded and moved exactly `amountBase` USDC from the vault to the borrower.
// `spendKey` is that transfer's key in used_payment_hashes (the same one confirm-loan-payment spends).
async function verifyVaultDraw(txHash: string, borrowerWallet: string, amountBase: bigint): Promise<{ spendKey: string } | { problem: string }> {
  if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) return { problem: 'Invalid txHash' }
  const receipt = await rpcCall(RPC_URL, 'eth_getTransactionReceipt', [txHash]).catch(() => null)
  if (!receipt) return { problem: 'Draw transaction not found on Base yet' }
  if (receipt.status !== '0x1') return { problem: 'Draw transaction failed on-chain' }
  const paid = decodeUsdcTransfers(receipt.logs).find(
    (t) => t.from === BITREPO_VAULT_ADDRESS && t.to === borrowerWallet.toLowerCase() && t.value === amountBase,
  )
  if (!paid) return { problem: 'That transaction is not a vault draw of this amount to this borrower' }
  return { spendKey: await transferSpendKey(receipt.transactionHash ?? txHash, paid.position) }
}

// Records a loan funded by a Moodeng admin (direct transfer OR smart-contract /
// LoanManager). SECURITY: this route is the real boundary — it independently verifies
// the caller is an active owner/admin in admin_users before recording anything.
// Frontend hiding of the funding modal is convenience only.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  // The browser asks "may I?" once in 2 hours, not before every call: that question alone took 1 to 6 seconds (2026-12-29).
  'Access-Control-Max-Age': '7200',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    status,
  })

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined

// Keeps the worker alive for work that finishes after the response has gone out.
const runAfterReply = (work: Promise<unknown>) => {
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work)
}

// The team's "Loan funded" post, then the borrower's notification, same as a lender funding it. Each
// is sent once per loan (deduped inside), and neither failing undoes the recorded funding.
// deno-lint-ignore no-explicit-any
const announceFunding = async (supabase: any, loanId: string) => {
  try {
    await postLoanFundedToTeam(supabase, loanId)
  } catch (err) {
    console.error(`admin-fund-loan: team post failed for ${loanId}: ${(err as Error).message}`)
  }
  try {
    const { error } = await supabase.functions.invoke('loan-funded-notification', { body: { loanId } })
    if (error) console.error(`admin-fund-loan: borrower notification failed for ${loanId}: ${error.message}`)
  } catch (err) {
    console.error(`admin-fund-loan: borrower notification failed for ${loanId}: ${(err as Error).message}`)
  }
}

// deno-lint-ignore no-explicit-any
const alertFundedWithLinks = async (supabase: any, loanId: string, borrowerId: string | null | undefined, callerId: string) => {
  try {
    const links = await loadFundingLinks(supabase, borrowerId)
    if (!links?.length || !borrowerId) return
    const [{ data: who }, { data: admin }, { data: chatRow }, { data: loan }] = await Promise.all([
      supabase.from('users').select('username').eq('id', borrowerId).maybeSingle(),
      supabase.from('users').select('username, display_name').eq('id', callerId).maybeSingle(),
      supabase.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle(),
      supabase.from('loans').select('loan_amount').eq('id', loanId).maybeSingle(),
    ])
    const chat = (chatRow as { value?: string } | null)?.value
    if (!chat) return
    const borrower = who?.username ? `@${who.username}` : borrowerId.slice(0, 8)
    const by = admin?.username ? `@${admin.username}` : admin?.display_name || 'an admin'
    const text =
      `🚨 Funded ${borrower} ($${Number(loan?.loan_amount ?? 0)}) by ${by}, although they share details with:\n` +
      links.slice(0, 5).map((l) => `• ${fundingLinkLine(l)}`).join('\n') +
      `\nIf this is a mule or second account, block both now.\nAdmin: https://moodeng.app/admin/user/${borrowerId}`
    await sendTelegramMessage(chat, text, { aboutUserIds: [borrowerId, ...links.slice(0, 3).map((l) => l.user_id)] })
  } catch (err) {
    console.error(`admin-fund-loan: linked alert failed for ${loanId}: ${(err as Error).message}`)
  }
}

// Funded although the last risk check for this loan said 🔴 STOP: one line to the team, with the red checks.
// deno-lint-ignore no-explicit-any
const alertFundedDespiteRisk = async (supabase: any, loanId: string, borrowerId: string | null | undefined) => {
  try {
    if (!borrowerId) return
    const { data: last } = await supabase
      .from('risk_verdicts').select('verdict, checks').eq('loan_id', loanId)
      .order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (last?.verdict !== 'stop') return
    const [{ data: who }, { data: chatRow }] = await Promise.all([
      supabase.from('users').select('username').eq('id', borrowerId).maybeSingle(),
      supabase.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle(),
    ])
    const chat = (chatRow as { value?: string } | null)?.value
    if (!chat) return
    const red = ((last.checks ?? []) as Array<{ title: string; status: string }>).filter((c) => c.status === 'stop').map((c) => `• ${c.title}`)
    const text = `🛡️ Funded ${who?.username ? `@${who.username}` : borrowerId.slice(0, 8)} although the risk check said 🔴 STOP:\n${red.join('\n')}\nAdmin: https://moodeng.app/admin/user/${borrowerId}`
    await sendTelegramMessage(chat, text, { aboutUserIds: [borrowerId] })
  } catch (err) {
    console.error(`admin-fund-loan: risk alert failed for ${loanId}: ${(err as Error).message}`)
  }
}

// The last read saved for this loan (12 hours), when it can be shown again.
// deno-lint-ignore no-explicit-any
const savedVerdict = async (supabase: any, userId: string, loanId: string) => {
  const { data: saved } = await supabase
    .from('risk_verdicts')
    .select('stage, verdict, rule_verdict, checks, ai, created_at')
    .eq('user_id', userId)
    .eq('loan_id', loanId)
    .gt('created_at', new Date(Date.now() - 12 * 3600_000).toISOString())
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (!saved || (saved.ai as { error?: string } | null)?.error) return null
  // History photos read after that check was saved (_shared/statementPhotoRecheck.ts; the marks land up to 3 minutes
  // after photo_check_at): it does not know what they say, so a fresh one is made.
  const { data: later } = await supabase
    .from('borrower_statements')
    .select('id')
    .eq('user_id', userId)
    .gt('photo_check_at', new Date(Date.parse(saved.created_at) - 3 * 60_000).toISOString())
    .limit(1)
  return later?.length ? null : saved
}

// The money of this funding has moved, but it is recorded somewhere else: one post per loan and transaction.
// deno-lint-ignore no-explicit-any
const alertRecordedElsewhere = async (supabase: any, loanId: string, txHash: string, callerId: string, what: string) => {
  try {
    const { error: repeat } = await supabase.from('orphan_payment_alerts').insert({ tx_hash: `admin-fund:${loanId}:${txHash.toLowerCase()}` })
    if (repeat?.code === '23505') return
    const [{ data: loan }, { data: admin }, { data: chatRow }] = await Promise.all([
      supabase.from('loans').select('tracking_id, borrower_user_id').eq('id', loanId).maybeSingle(),
      supabase.from('users').select('username, display_name').eq('id', callerId).maybeSingle(),
      supabase.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle(),
    ])
    const chat = (chatRow as { value?: string } | null)?.value
    if (!chat) return
    const by = admin?.username ? `@${admin.username}` : admin?.display_name || 'an admin'
    const text =
      `🚨 ${loan?.tracking_id ?? loanId}: ${by} funded it, but it was NOT recorded for them. ${what}\n` +
      `Transaction: https://basescan.org/tx/${txHash}\nDon't send money again. Check who is saved as the lender and fix the record.` +
      (loan?.borrower_user_id ? `\nAdmin: https://moodeng.app/admin/user/${loan.borrower_user_id}` : '')
    await sendTelegramMessage(chat, text, loan?.borrower_user_id ? { aboutUserIds: [loan.borrower_user_id] } : undefined)
  } catch (err) {
    console.error(`admin-fund-loan: recorded-elsewhere alert failed for ${loanId}: ${(err as Error).message}`)
  }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    )

    // --- Verify caller is an admin account ---
    const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '').trim()
    if (!token) return json({ error: 'Missing authorization token' }, 401)

    const { data: userData, error: userError } = await supabase.auth.getUser(token)
    const callerId = userData?.user?.id
    if (userError || !callerId) return json({ error: 'Invalid session' }, 401)
    // Same gate as the other admin-* functions (admin_users), not a hard-coded email list. Funding
    // moves money, so owners and admins only, not support.
    const { data: adminRow } = await supabase
      .from('admin_users')
      .select('user_id')
      .eq('user_id', callerId)
      .eq('active', true)
      .in('role', ['owner', 'admin'])
      .maybeSingle()
    if (!adminRow) return json({ error: 'Forbidden: admin account required' }, 403)
    if (needsAuthenticatorCode(token, userData.user?.factors)) return json(MFA_REQUIRED, 403)

    const body = await req.json()

    // Per-borrower cap (_shared/loanCap.ts): the Fund modal asks first, and an over-cap loan needs an
    // override with a written reason before any money moves.
    if (body?.action === 'cap_status' || body?.action === 'cap_override') {
      const loanId = typeof body.loanId === 'string' ? body.loanId : ''
      if (!loanId) return json({ error: 'Missing loanId' }, 400)
      if (body.action === 'cap_status') return json(await capStatus(supabase, loanId))
      const res = await overrideCap(supabase, loanId, callerId, body.reason)
      return json(res, res.ok ? 200 : 400)
    }
    // Final check before funding (_shared/fundingLinks.ts): other accounts on the same WhatsApp / Facebook /
    // phone / wallet / cash-out address / ID. The Fund modal shows them and asks for a tick.
    if (body?.action === 'linked_status') {
      const loanId = typeof body.loanId === 'string' ? body.loanId : ''
      if (!loanId) return json({ error: 'Missing loanId' }, 400)
      const { data: loanRow } = await supabase.from('loans').select('borrower_user_id').eq('id', loanId).maybeSingle()
      const links = await loadFundingLinks(supabase, (loanRow as { borrower_user_id?: string | null } | null)?.borrower_user_id)
      if (links === null) return json({ error: 'Could not check other accounts' }, 500)
      return json({ links })
    }
    // The one risk check (_shared/riskVerdict.ts): the Fund window shows the read saved under the request card
    // (stage pre_fund, last 12 hours) or makes a fresh one ({fresh:true} = "Run the check again"). A 🔴 asks for a tick.
    // {quick:true} = never wait for the AI: our own checks come back at once, marked `pending`, and the window asks once more
    // without it for the AI's words. That second call also saves the read.
    if (body?.action === 'risk_verdict') {
      const loanId = typeof body.loanId === 'string' ? body.loanId : ''
      if (!loanId) return json({ error: 'Missing loanId' }, 400)
      const { data: loanRow } = await supabase.from('loans').select('borrower_user_id').eq('id', loanId).maybeSingle()
      const userId = (loanRow as { borrower_user_id?: string | null } | null)?.borrower_user_id
      if (!userId) return json({ verdict: null })
      try {
        const [saved, read] = await Promise.all([body.fresh ? null : savedVerdict(supabase, userId, loanId), readRisk(supabase, userId)])
        // Our own checks run every time. They say the same: the saved read is shown as it was, so the window does not
        // change between two openings. Something is new: a fresh one is made.
        if (saved && read && sameChecks(read.checks, saved.checks)) return json({ verdict: { ...saved, at: saved.created_at } })
        const v = read && await runRiskVerdict(supabase, userId, {
          stage: body.fresh ? 'manual' : 'pre_fund', loanId, createdBy: callerId, read, quick: body.quick === true && !body.fresh,
        })
        return json({ verdict: v })
      } catch (err) {
        return json({ error: (err as Error).message }, 500)
      }
    }
    // Steps that move money on their own (Indonesia vault draw quote, automatic Walt payout) stop here.
    if (body?.action === 'id_vault_quote' || body?.action === 'walt_payout_auto') {
      const loanId = typeof body.loanId === 'string' ? body.loanId : ''
      if (loanId) {
        const blocked = capBlock(await capStatus(supabase, loanId))
        if (blocked) return json({ error: blocked }, 409)
      }
    }

    // Fund popup "Why this tier" panel → "Ask AI again": a fresh AI read of this borrower
    // (_shared/borrowerAiReview.ts). Advisory only: it saves a read, never a tier or a limit.
    if (body?.action === 'tier_review') {
      const userId = typeof body.userId === 'string' ? body.userId : ''
      if (!/^[0-9a-f-]{36}$/i.test(userId)) return json({ error: 'Missing userId' }, 400)
      const res = await reviewBorrower(supabase, userId, { madeBy: 'admin', createdBy: callerId })
      return json(res, res.ok ? 200 : 502)
    }

    // Indonesia track: Moodeng's Openfort payout wallet on BNB Chain (_shared/idPayoutWallet.ts).
    if (body?.action === 'payout_wallet_status') return json(await payoutWalletStatus(supabase))
    if (body?.action === 'payout_wallet_create') return json(await createPayoutWallet(supabase))

    // Indonesia track: fund from the BitRepo vault on Base, bridged to BNB Chain by LI.FI (_shared/idVaultBridge.ts).
    if (typeof body?.action === 'string' && body.action.startsWith('id_vault_')) {
      const loanId = typeof body.loanId === 'string' ? body.loanId : ''
      if (!loanId) return json({ error: 'Missing loanId' }, 400)
      if (body.action === 'id_vault_quote') return json(await vaultDrawQuote(supabase, loanId))
      if (body.action === 'id_vault_draw') return json(await recordVaultDraw(supabase, loanId, String(body.txHash ?? '').trim(), callerId))
      if (body.action === 'id_vault_status') return json(await vaultBridgeStatus(supabase, loanId))
      return json({ error: 'Unknown action' }, 400)
    }

    // Indonesia track: paid by hand from Binance TH to the borrower's Walt (USDC on BNB Chain), or
    // automatically from the payout wallet (walt_payout_auto). The app confirms it on-chain itself
    // (_shared/idManualFunding.ts).
    if (typeof body?.action === 'string' && body.action.startsWith('walt_payout_')) {
      const loanId = typeof body.loanId === 'string' ? body.loanId : ''
      if (!loanId) return json({ error: 'Missing loanId' }, 400)
      if (body.action === 'walt_payout_auto') return json(await payNow(supabase, loanId, callerId))
      if (body.action === 'walt_payout_status') return json(await payoutStatus(supabase, loanId))
      if (body.action === 'walt_payout_sent') return json(await markSent(supabase, loanId, callerId))
      if (body.action === 'walt_payout_check') return json(await checkNow(supabase, loanId))
      // A stuck / failed automatic payout: BNB Chain is checked first; nothing there → paying by hand opens.
      if (body.action === 'walt_payout_release') return json(await releasePayout(supabase, loanId, callerId))
      if (body.action === 'walt_payout_txid') {
        return json(await recordByTxid(supabase, loanId, String(body.txHash ?? '').trim(), callerId))
      }
      return json({ error: 'Unknown action' }, 400)
    }

    const {
      loanId, // existing loans.id to update (loan request being funded)
      fundingMethod, // 'direct' | 'smart_contract' | 'credit_line' (BitRepo vault draw)
      txHash,
      borrowerWallet,
      principal, // USDC, major units (string|number)
      totalOwed,
      dueDate, // ISO string
      onchainLoanId,
      onchainRequestId,
      listingPrice, // salePrice (defaults to principal on the client)
      listingTxHash, // hash of listLoanNote (distinct from the mint/fund tx in hash[])
      funderWallet, // vault draws: the operator wallet, which borrowers repay and which then pays the vault
    } = body ?? {}

    if (!loanId) return json({ error: 'Missing loanId' }, 400)
    if (fundingMethod !== 'direct' && fundingMethod !== 'smart_contract' && fundingMethod !== 'credit_line') {
      return json({ error: 'Invalid fundingMethod' }, 400)
    }

    // Only an open request can be funded. A retry of the same recording (same tx hash) is a no-op
    // success, so the modal's silent retry after a lost response doesn't report a failure. Only when the saved
    // loan is this admin's own record, though (isOwnFundingRecord).
    const { data: current, error: currentError } = await supabase
      .from('loans')
      .select('loan_status, lender_user_id, funded_at, hash, market, vault_address')
      .eq('id', loanId)
      .maybeSingle()
    if (currentError) return json({ error: 'Failed to load loan', details: currentError.message }, 500)
    if (!current) return json({ error: 'Loan not found' }, 404)
    // Indonesia loans are paid to the borrower's Walt (payout wallet / Binance TH, the walt_payout_*
    // actions above), never funded on Base: that would pay them twice.
    if (current.market === 'ID') {
      return json({ error: 'Indonesia loans are paid to Walt from admin (Pay to Walt card), not funded on Base' }, 409)
    }
    if (current.loan_status !== 'Requested' || current.lender_user_id || current.funded_at) {
      const existingHashes: string[] = Array.isArray(current.hash) ? current.hash : []
      if (txHash && current.loan_status === 'Lent' && existingHashes.some((h) => h?.toLowerCase() === String(txHash).toLowerCase())) {
        if (!isOwnFundingRecord({ fundingMethod, callerId, lenderUserId: current.lender_user_id, vaultAddress: current.vault_address, vault: BITREPO_VAULT_ADDRESS })) {
          runAfterReply(alertRecordedElsewhere(supabase, loanId, String(txHash), callerId, 'The loan is saved under another account, or not as a vault loan.'))
          return json({ error: 'This loan was funded by someone else a moment ago' }, 409)
        }
        // Both follow-ups run once per loan, so this only sends what a cut-off first attempt missed.
        runAfterReply(announceFunding(supabase, loanId))
        return json({ message: 'Loan funding already recorded' }, 200)
      }
      return json({ error: 'This loan is not an open request (already funded or closed)' }, 409)
    }

    const isSmart = fundingMethod === 'smart_contract'
    const isVault = fundingMethod === 'credit_line'
    let drawKey: string | null = null
    if (isVault) {
      if (!txHash || !borrowerWallet || !funderWallet || principal == null) {
        return json({ error: 'A vault draw needs txHash, borrowerWallet, funderWallet and principal' }, 400)
      }
      const amountBase = BigInt(Math.round(Number(principal) * 1e6))
      const draw = await verifyVaultDraw(String(txHash), String(borrowerWallet), amountBase)
      if ('problem' in draw) return json({ error: draw.problem }, 422)
      drawKey = draw.spendKey
      // One draw funds one loan. (A retry for this same loan was already answered above.)
      const { data: drawUsed, error: drawUsedError } = await supabase
        .from('used_payment_hashes')
        .select('loan_id')
        .eq('hash', drawKey)
        .maybeSingle()
      if (drawUsedError) return json({ error: 'Failed to check the draw', details: drawUsedError.message }, 500)
      if (drawUsed && drawUsed.loan_id !== loanId) {
        runAfterReply(alertRecordedElsewhere(supabase, loanId, String(txHash), callerId, 'The draw is already used for another loan.'))
        return json({ error: 'This transaction has already been used to update a loan' }, 409)
      }
    }

    const updates: Record<string, unknown> = {
      funding_method: fundingMethod,
      loan_status: 'Lent',
      funded_at: new Date().toISOString(),
      // An admin funding a request is a deliberate decision; it's no longer on hold.
      on_hold_since: null,
      on_hold_reason: null,
      updated_at: new Date().toISOString(),
    }
    if (borrowerWallet) updates.borrower_wallet = borrowerWallet
    if (principal != null) updates.loan_amount = Number(principal)
    if (totalOwed != null) updates.total_repayment_amount = Number(totalOwed)
    // Stored as midnight UTC on the due day, like every other loan (see src/lib/loanDeadline.ts);
    // the client sends `${date}T23:59:59Z`, which would push the deadline a day late.
    if (dueDate) {
      const day = String(dueDate).slice(0, 10)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return json({ error: 'Invalid dueDate' }, 400)
      updates.due_date = `${day}T00:00:00.000Z`
    }

    if (isSmart) {
      updates.onchain_loan_id = onchainLoanId ? String(onchainLoanId) : null
      updates.onchain_request_id = onchainRequestId ?? null
      // Moodeng (the originator) holds the Loan Note until a lender buys it.
      // Null = Moodeng-held; set to the lender wallet at purchase time.
      updates.loan_note_owner_wallet = null
      // Liquidity Relay: default the listing/sale price to PRINCIPAL (not totalOwed) so the
      // lender refills exactly what Moodeng fronted; their upside is totalOwed - principal.
      updates.listing_price = listingPrice != null ? Number(listingPrice) : Number(principal ?? 0)
      if (listingTxHash) updates.listing_tx_hash = listingTxHash
      updates.is_sellable = true
    } else {
      // Direct/manual funding never produces a sellable Loan Note.
      updates.is_sellable = false
    }
    if (isVault) {
      // The admin who drew is the lender of record, so the borrower's Repay pays their wallet (as with a direct
      // lend) and the BitRepo facility trigger links the loan. Admin → Credit line then pays the vault back.
      updates.lender_user_id = callerId
      updates.lender_wallet = String(funderWallet)
      updates.vault_address = BITREPO_VAULT_ADDRESS
    }

    // Append tx hash to the loan's hash[] array.
    if (txHash) {
      const existingHashes: string[] = Array.isArray(current.hash) ? current.hash : []
      updates.hash = [...existingHashes, txHash]
    }

    // Conditional on the request still being open, so a lender funding it at the same moment can't
    // be overwritten.
    const { data, error } = await supabase
      .from('loans')
      .update(updates)
      .eq('id', loanId)
      .eq('loan_status', 'Requested')
      .is('lender_user_id', null)
      .select()
      .maybeSingle()

    if (error) return json({ error: 'Failed to record funding', details: error.message }, 500)
    if (!data) return json({ error: 'This loan was funded by someone else a moment ago' }, 409)
    if (drawKey) {
      // This draw is this loan's: it can't be recorded for another one. The money has moved and the loan is saved,
      // so a failure here is only logged.
      const { error: spendError } = await supabase.from('used_payment_hashes').insert({ hash: drawKey, loan_id: loanId })
      if (spendError) console.error(`admin-fund-loan: draw key not saved for ${loanId}: ${spendError.message}`)
    }

    // Reply as soon as the loan is saved. The follow-ups took up to 20 seconds, and an admin whose tab
    // dropped the request in that window saw no success message and a request still on the board.
    runAfterReply(announceFunding(supabase, loanId))
    // The money has already moved by now, so a capped loan with no override is recorded, not refused;
    // the team is told so someone adds the reason.
    runAfterReply(
      capStatus(supabase, loanId, principal != null ? Number(principal) : null)
        .then((s) => (capBlock(s) ? alertFundedOverCapWithoutOverride(supabase, loanId, s) : null))
        .catch((err) => console.error(`admin-fund-loan: cap check failed for ${loanId}: ${(err as Error).message}`)),
    )

    // Funded although it shares details with another account: tell the team once, with who funded it.
    runAfterReply(alertFundedWithLinks(supabase, loanId, (data as { borrower_user_id?: string | null }).borrower_user_id, callerId))
    runAfterReply(alertFundedDespiteRisk(supabase, loanId, (data as { borrower_user_id?: string | null }).borrower_user_id))

    return json({ data, message: 'Loan funding recorded' }, 200)
  } catch (error) {
    return json({ error: 'Internal server error', details: (error as Error).message }, 500)
  }
})
