# Recover USDC a borrower sent on the wrong network

When a borrower says "I paid", but the loan still says Unpaid and their Base wallet shows 0, they often picked the wrong network in their exchange. On GCrypto the usual mistake is plain **USDC**, which is Ethereum, instead of **USDCBASE**. The money did reach their Moodeng address, just on another chain.

## 0. It's automatic now (2026-12-03)

The steps below are the manual fallback. The app does this by itself:

- **Every 15 minutes** (cron `wrong-network-scan`, run by the dispatcher) every Instant Wallet is checked for USDC on Ethereum, Polygon, Arbitrum, Optimism and Avalanche. A find gets a row in `wrong_network_funds`, a team Telegram alert, and (when enabled for them) a Messenger nudge.
- **The borrower taps "Get my money back"** on the dashboard. Their app signs one operation. Our gas wallet `0x6c8A6c910F70a85E244C5727bbb87b2D1ca7dd56` pays the gas, builds their account on that network, and burns the USDC toward Base through Circle CCTP (no fee).
- **About 15–20 minutes later** the same cron mints it on Base. It shows in their Moodeng app and they get a "✅ back" message.

Switch: `telegram_bot_settings.wrong_network_recovery` = `{"mode":"off"|"test"|"on","user_ids":[…],"scan":true}`. In `test`, only listed ids see the card.

**The gas wallet needs native gas on the network the money is on** (ETH on Ethereum, POL on Polygon, …). On Ethereum about $3 covers one recovery. If it's short, the tap fails and the team alert says how much to send. Check balances:

```bash
curl -s -X POST "$SUPABASE_URL/functions/v1/openfort-shield-session" -H "Authorization: Bearer $SUPABASE_SECRET_KEY" \
  -H "X-Admin-Token: $ADMIN_API_TOKEN" -H 'content-type: application/json' -d '{"action":"wrongnet_gas"}'
```

Code: `supabase/functions/_shared/wrongNetwork.ts` (server), `_shared/wrongNetworkOp.ts` (the operation, shared with the app), `src/lib/web3/openfort/wrongNetwork.ts` + `WrongNetworkCard.tsx` (app).

## 1. Find it

Check the borrower's Instant Wallet address (`users.wallet_address`) on the other chains. Use publicnode RPCs: `mainnet.base.org` returns 403 to scripts and 429 when you fetch logs.

```bash
W=<wallet address without 0x>
curl -s https://ethereum-rpc.publicnode.com -H 'content-type: application/json' \
  -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"eth_call\",\"params\":[{\"to\":\"0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48\",\"data\":\"0x70a08231000000000000000000000000$W\"},\"latest\"]}"
```

The result is a hex number in 6-decimal units, so divide by 1,000,000 to get dollars. Polygon USDC is `0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359` on `polygon-bor-rpc.publicnode.com`. Solana can't receive a 0x address, so skip it.

Until the money is recovered, **don't mark the loan paid.** No lender or vault has received anything.

## 2. Why sending ETH alone doesn't work

The Instant Wallet is an **Openfort smart account**. It exists on Base, but on Ethereum it has no code yet: `eth_getCode` returns `0x`. That makes it a "counterfactual" address. Funds can land there, but nothing can move them until the account is created on Ethereum. Only the borrower's own Openfort key (the account `owner()`, held in their app session) can sign the transfer. We can't sign it from outside, and neither can the borrower without our app.

## 3. Recover it (in this order)

1. **Check the address matches on Ethereum.** In the Openfort dashboard, see whether our project can use Ethereum mainnet (chain 1). Then confirm that Openfort gives this player the **same** address on chain 1, for example by creating or reading the player's account for chain 1 through the Openfort API. If the address is different, stop here. The funds can't be reached this way, so ask Openfort support.
2. **Pay the fee.** Either add a gas sponsor policy for chain 1 in Openfort, limited to this one account, or send about **0.0005 ETH** to the borrower's address on Ethereum. The account can pay its own creation and transfer from that ETH.
3. **Have the borrower sign, in the app.** While they are signed in, the app has to:
   - run `openfort.embeddedWallet.configure({ chainId: 1, chainType: EVM, accountType: SMART_ACCOUNT, recoveryParams: { recoveryMethod: AUTOMATIC, encryptionSession } })`. This is the same call as `provisionEmbeddedWallet` in `src/lib/web3/openfort/embeddedWallet.ts`, only with chain 1.
   - check that the returned address equals their saved wallet;
   - send one USDC `transfer(to, amount)` on Ethereum. Ethereum USDC is `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48`. That first transaction also creates the account.

   For `to`, use a team address that accepts USDC on Ethereum (for example an exchange deposit address set to the **Ethereum** network). Don't send it to the vault or a lender wallet, because those live on Base.
4. **Settle the loan.** Once the transfer is confirmed, pay the vault or lender on Base from the team's funds. Then mark the loan settled off-platform in Admin, with a note that links the Ethereum transaction.

You can also skip recovery: the borrower sends the amount again on Base, and you do steps 1–3 later to refund them.

## 4. Prevention (live since 2026-12-02)

- The 3-question quiz is shown before the first repayment to everyone who hasn't passed it and has never repaid, including people who cashed out before the lessons launched. It has no "Skip for now".
- Each education card stays on screen 2.5 s before it counts as read and Next unlocks.
- The first repayment has two games in a row: aim the coin (saved as `pinball`), then the basket.
- For GCrypto, the wrong picks in the games are **Ethereum** (plain USDC) and **Polygon** (USDCPOL). Both accept a 0x address and lose the money.

Code: `src/views/baseLessons/placement.ts`, `BaseLessonSteps.tsx`, `BaseLesson.tsx`, `networks.ts`.
