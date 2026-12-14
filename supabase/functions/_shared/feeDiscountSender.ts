// Fee discount top-up: sends the discount from the owner's reserve wallet to the loan's lender wallet
// with USDC transferFrom, signed by the server's own small wallet (the gas wallet), which the owner
// approved as spender. See migration 20261130090000_fee_discount.sql.
//
// THE RULE: once an attempt has a transaction hash, that loan never gets a second transfer on a guess.
//
//   1. fee_discount_claim_top_up() (SQL, one transaction under a lock) re-checks the top-up is owed, the max per
//      top-up, the daily cap, the allowance and balance read on-chain a moment before, and that the lender wallet
//      is still the one the borrower's side was settled against. It creates the loan's ONE live attempt row; a
//      unique index refuses a second live attempt whatever this code does.
//   2. The server wallet's turn is taken first (shared with the gas drips: one nonce authority). Inside the turn
//      the transaction is signed locally and its hash + nonce + raw bytes are SAVED before it is broadcast. Saving
//      also spends the hash in used_payment_hashes. If the save fails, nothing is broadcast.
//   3. A broadcast is ONE request (no transport retries). Whatever it answers, nothing is re-signed here.
//   4. An attempt with a hash ends in exactly one of three ways:
//        confirmed  its receipt shows the USDC moved reserve → lender wallet;
//        reverted   its receipt shows it was mined and failed;
//        dead       the server wallet's nonce was used by a DIFFERENT, mined transaction. ONLY the admin's
//                   "Send top-up" may say this.
//      "reverted" and "dead" both open the door to a second transfer, so BOTH need all of this first (the
//      database checks it again): at least 10 minutes and 20 blocks since signing; two looks at Base, 30 seconds
//      apart, that both find no transfer reserve → lender wallet of that amount since the claim that is not on
//      file for ANOTHER loan. This loan's own hashes never "explain" a transfer: if one shows up, it landed.
//      Until one of those is true the SAME raw transaction is re-broadcast (same hash) while its nonce is free,
//      and otherwise it waits. If it cannot be decided it becomes "needs a person" (hash + note in the admin
//      panel); the owner closes it with "Mark resolved by hand".
//   5. An attempt with NO hash was never broadcast (rule 2). Only the admin action touches it, after 15 minutes,
//      and looks on Base first: a matching unexplained transfer → recorded as sent; none → dead (compare-and-set,
//      so a save that slipped in meanwhile wins) → a new attempt; look failed → nothing is sent.
//   6. The automatic paths ('auto' right after the repayment, 'retry' from the hourly job) never declare
//      anything dead. 'auto' never touches an existing attempt; 'retry' only reads receipts and re-broadcasts
//      the same transaction.
//
// The borrower's loan is already Paid in the database before any of this runs, and stays Paid whatever
// happens here: a failed top-up is our problem (state top_up_pending), never theirs.
//
// Pure: the chain and the database come in as `deps`, so the deno tests drive it with fakes.

export type Attempt = {
   id: string;
   attempt_no: number;
   tx_hash: string | null;
   nonce: number | null;
   raw_tx: string | null;
   outcome: 'prepared' | 'broadcast' | 'confirmed' | 'reverted' | 'dead';
   amount: number | string;
   from_wallet: string;
   to_wallet: string;
   created_at: string;
   signed_at?: string | null;
   signed_block?: number | string | null;
};

export type TopUpState = {
   state: string;
   amount: number | string | null;
   destination: string | null;
   /** The reserve wallet configured right now (the wallet the top-up is pulled from). */
   reserve_wallet: string | null;
   tx_hash: string | null;
   tracking_id: string | null;
   vault: boolean;
   borrower_user_id: string | null;
   needs_person?: boolean;
   attempt: Attempt | null;
};

export type Claim = {
   attempt_id: string;
   attempt_no: number;
   from: string;
   to: string;
   amount_micros: number | string;
   vault: boolean;
   tracking_id: string | null;
};

export type ClaimResult = { claim?: Claim; error?: string; alert?: boolean; absorbed?: boolean; amount?: number; destination?: string };

export type TransferArgs = { from: string; to: string; amount: bigint };

/** What must be shown before a loan whose attempt has a tx hash may get a second transfer. */
export type DeadProof = {
   /** dead: the DIFFERENT, mined transaction that used the attempt's nonce. */
   nonce_used_by?: string;
   /** reverted: the attempt's own receipt shows it was mined and failed. */
   receipt_reverted?: boolean;
   blocks_since_signed: number;
   scan1_at: string;
   scan2_at: string;
   scan1_unexplained: number;
   scan2_unexplained: number;
};

export interface TopUpStore {
   state(loanId: string): Promise<TopUpState | null>;
   claim(loanId: string, allowance: bigint, balance: bigint, spender: string): Promise<ClaimResult>;
   /** False (or a throw) = the hash is NOT on file: do not broadcast. */
   saveSigned(attemptId: string, hash: string, nonce: number, raw: string, block: number | null): Promise<boolean>;
   /**
    * Compare-and-set: `seen` is the attempt as the caller read it. Returns an error name instead of acting when the
    * attempt has moved ('moved'), is settled, or (dead with a hash) the proof is not accepted ('proof_required').
    */
   result(
      attemptId: string,
      outcome: 'confirmed' | 'reverted' | 'dead',
      seen: { outcome: 'prepared' | 'broadcast'; txHash: string | null },
      detail?: string,
      proof?: DeadProof
   ): Promise<{ ok: true } | { error: string }>;
   /** True once per loan: you are the one to tell the team. */
   markAlerted(loanId: string, error: string): Promise<boolean>;
   /** Is this transfer on file as ANOTHER loan's top-up? (Never true for this loan's own attempts.) */
   explained(hash: string, loanId: string): Promise<boolean>;
   /** Flags the loan "needs a person". True the first time. */
   needsPerson(loanId: string, note: string): Promise<boolean>;
}

export interface TopUpChain {
   /** The server wallet that signs (must be the approved spender). */
   spender(): Promise<string>;
   allowance(owner: string, spender: string): Promise<bigint>;
   balance(owner: string): Promise<bigint>;
   /** Throws when transferFrom(from, to, amount) would fail right now. Sends nothing. */
   preflight(args: TransferArgs): Promise<void>;
   /** The server wallet's turn (shared with the gas drips). null = someone else has it; send nothing. */
   takeTurn(): Promise<(() => Promise<void>) | null>;
   /** Signs transferFrom(from, to, amount) with the wallet's next nonce. Sends nothing. block = latest block now. */
   sign(args: TransferArgs): Promise<{ hash: string; raw: string; nonce: number; block: number | null }>;
   /** ONE request to the node, never retried by the transport. */
   broadcast(raw: string): Promise<void>;
   /** null = not mined (yet). 'success' only when the receipt shows USDC moved from → to for the amount. */
   receipt(hash: string, expect: TransferArgs): Promise<'success' | 'reverted' | null>;
   /** Transactions the server wallet has had confirmed (its next nonce at the latest block). */
   confirmedNonce(): Promise<number>;
   blockNumber(): Promise<number>;
   /** The hash of a DIFFERENT, mined transaction of the server wallet that used this nonce; null = not known. */
   nonceConsumer(nonce: number, exceptHash: string): Promise<string | null>;
   /** Hashes of USDC transfers from → to of exactly this amount since the given time. Throws if it can't look. */
   findTransfers(args: TransferArgs, sinceIso: string): Promise<string[]>;
}

export interface TopUpAlerts {
   /** The top-up could not be sent / confirmed, or needs a person. Called at most once per loan per reason kind. */
   pending(info: {
      loanId: string;
      trackingId: string | null;
      amount: number;
      destination: string | null;
      why: string;
      borrowerUserId: string | null;
      txHash?: string | null;
   }): Promise<void>;
   /** Sent. vault = the lender wallet is our lending wallet for a BitRepo vault loan: someone must press "Pay vault". */
   sent(info: {
      loanId: string;
      trackingId: string | null;
      amount: number;
      destination: string;
      txHash: string;
      vault: boolean;
      allowanceLeft: bigint | null;
      borrowerUserId: string | null;
   }): Promise<void>;
}

export type TopUpDeps = {
   store: TopUpStore;
   chain: TopUpChain;
   alerts: TopUpAlerts;
   wait?: (ms: number) => Promise<void>;
   now?: () => number;
   /** How many times to look for the receipt after broadcasting, and how long between looks. */
   receiptPolls?: number;
   receiptPollMs?: number;
};

export type TopUpMode = 'auto' | 'retry' | 'admin';

export type TopUpResult = {
   status: 'none' | 'sent' | 'absorbed' | 'released' | 'pending' | 'in_flight' | 'needs_check' | 'needs_person';
   error?: string;
   txHash?: string;
};

// A claim this young may still be mid-send in another invocation.
export const HASHLESS_MIN_AGE_MS = 15 * 60_000; // the database refuses earlier ('too_soon', fee_discount_attempt_result)
// An attempt with a hash is never called dead sooner than this after it was signed (the database checks too).
export const DEAD_MIN_AGE_MS = 10 * 60_000;
export const DEAD_MIN_BLOCKS = 20;
export const SCAN_GAP_MS = 31_000;

const micros = (amount: number | string | null | undefined) => BigInt(Math.round(Number(amount ?? 0) * 1_000_000));
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
// The node says this exact transaction is already in its pool or mined: the broadcast did its job.
const alreadyKnown = (text: string) => /already known|already imported|known transaction|already exists/i.test(text);
const nonceUsed = (text: string) => /nonce too low|nonce has already been used|invalid nonce/i.test(text);

const pollReceipt = async (deps: TopUpDeps, hash: string, expect: TransferArgs): Promise<'success' | 'reverted' | null> => {
   const polls = deps.receiptPolls ?? 8;
   const wait = deps.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
   for (let i = 0; i < polls; i += 1) {
      try {
         const got = await deps.chain.receipt(hash, expect);
         if (got) return got;
      } catch {
         // an RPC hiccup is "not known yet"
      }
      if (i < polls - 1) await wait(deps.receiptPollMs ?? 2000);
   }
   return null;
};

/**
 * Send (or finish) the top-up for one loan.
 *   'auto'  — right after the borrower's repayment was recorded. Starts the first attempt; never touches an
 *             attempt that already exists.
 *   'retry' — the hourly job. Starts an attempt when none is open; for an open one it only reads the receipt
 *             and re-broadcasts the same transaction. Never declares anything dead.
 *   'admin' — the admin's "Send top-up": may also prove an attempt dead (see the rules above).
 * Never throws.
 */
export const sendTopUp = async (deps: TopUpDeps, loanId: string, mode: TopUpMode): Promise<TopUpResult> => {
   const now = deps.now ?? (() => Date.now());
   const wait = deps.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
   let tracking: string | null = null;
   let amountUsd = 0;
   let destination: string | null = null;
   let borrowerUserId: string | null = null;

   const tell = async (why: string, txHash?: string | null) => {
      try {
         await deps.alerts.pending({ loanId, trackingId: tracking, amount: amountUsd, destination, why, borrowerUserId, txHash });
      } catch (err) {
         console.error('[feeDiscount] pending alert failed', message(err));
      }
   };
   const alertPending = async (why: string, viaClaim = false, claimSaysAlert = false) => {
      try {
         const first = viaClaim ? claimSaysAlert : await deps.store.markAlerted(loanId, why);
         if (first) await tell(why);
      } catch (err) {
         console.error('[feeDiscount] pending alert failed', message(err));
      }
   };
   // Stop: a person decides. The loan is flagged in the database; nothing more is sent for it.
   const person = async (note: string, txHash?: string | null): Promise<TopUpResult> => {
      try {
         if (await deps.store.needsPerson(loanId, note)) await tell(`needs a person: ${note}`, txHash);
      } catch (err) {
         console.error('[feeDiscount] needs-person flag failed', message(err));
      }
      return { status: 'needs_person', error: note, txHash: txHash ?? undefined };
   };

   const confirmed = async (
      attempt: { id: string; outcome: 'prepared' | 'broadcast' },
      hash: string,
      vault: boolean,
      expect: TransferArgs,
      spender: string | null
   ): Promise<TopUpResult> => {
      const done = await deps.store.result(attempt.id, 'confirmed', { outcome: 'broadcast', txHash: hash });
      if ('error' in done) return { status: 'in_flight', error: done.error, txHash: hash };
      let allowanceLeft: bigint | null = null;
      try {
         if (spender) allowanceLeft = await deps.chain.allowance(expect.from, spender);
      } catch {
         // only for the low-allowance line
      }
      try {
         await deps.alerts.sent({
            loanId,
            trackingId: tracking,
            amount: amountUsd,
            destination: expect.to,
            txHash: hash,
            vault,
            allowanceLeft,
            borrowerUserId
         });
      } catch (err) {
         console.error('[feeDiscount] sent alert failed', message(err));
      }
      return { status: 'sent', txHash: hash };
   };

   try {
      const st = await deps.store.state(loanId);
      if (!st) return { status: 'none' };
      tracking = st.tracking_id;
      amountUsd = Number(st.amount ?? 0);
      destination = st.destination;
      borrowerUserId = st.borrower_user_id;
      if (st.state === 'sent') return { status: 'sent', txHash: st.tx_hash ?? undefined };
      if (st.state === 'absorbed') return { status: 'absorbed' };
      if (st.state === 'released') return { status: 'released' };
      if (st.state !== 'top_up_pending' && st.state !== 'claimed') return { status: 'none' };
      if (st.needs_person && mode !== 'admin') return { status: 'needs_person', txHash: st.attempt?.tx_hash ?? undefined };

      // ── an attempt already exists ─────────────────────────────────────────────────────────────────
      const live = st.attempt;
      if (live) {
         if (mode === 'auto') return { status: 'in_flight' };
         const expect: TransferArgs = { from: live.from_wallet, to: live.to_wallet, amount: micros(live.amount) };
         if (live.outcome === 'confirmed') return { status: 'sent', txHash: live.tx_hash ?? undefined };

         if (live.tx_hash) {
            const hash = live.tx_hash;
            const seen = { outcome: 'broadcast' as const, txHash: hash };
            let got: 'success' | 'reverted' | null;
            let nonceNow: number;
            try {
               // Nonce first, receipt second: a receipt that shows up in between is still seen.
               nonceNow = await deps.chain.confirmedNonce();
               got = await deps.chain.receipt(hash, expect);
            } catch (err) {
               return { status: 'in_flight', error: `rpc: ${message(err)}`, txHash: hash };
            }
            if (got === 'success') return await confirmed({ id: live.id, outcome: 'broadcast' }, hash, st.vault, expect, null);

            if (got === null) {
               if (live.nonce === null || live.nonce < 0) {
                  return await person('a transfer was recorded for this top-up but its receipt cannot be read', hash);
               }
               if (nonceNow <= live.nonce) {
                  // Its nonce is still free: push the SAME signed transaction again (same hash, never a second transfer).
                  if (live.raw_tx) {
                     try {
                        await deps.chain.broadcast(live.raw_tx);
                     } catch {
                        // "already known", a used nonce, a timeout: the receipt below is what counts
                     }
                  }
                  const later = await pollReceipt(deps, hash, expect);
                  if (later === 'success') return await confirmed({ id: live.id, outcome: 'broadcast' }, hash, st.vault, expect, null);
                  if (later === null) return { status: 'in_flight', txHash: hash };
                  got = later; // mined and failed: gated below like every other reason for a second transfer
               }
            }

            // From here a SECOND transfer is on the table, for one of two reasons:
            //   - the receipt shows a revert (got === 'reverted'), or
            //   - the nonce is used and there is no receipt (it may be dead, or a lagging node hides it).
            // Either way all of this must hold first, and the database checks it again.
            let consumer: string | null = null;
            let blockNow: number;
            try {
               if (got === null) {
                  // "Dead" is the admin action's call alone; the automatic paths never make it.
                  if (mode !== 'admin') return { status: 'in_flight', txHash: hash };
                  consumer = await deps.chain.nonceConsumer(live.nonce as number, hash);
                  if (!consumer || consumer.toLowerCase() === hash.toLowerCase()) {
                     return await person(
                        `nonce ${live.nonce} is used but not by another known transaction, and ${hash} shows no receipt: it may have landed`,
                        hash
                     );
                  }
               }
               blockNow = await deps.chain.blockNumber();
            } catch (err) {
               return { status: 'needs_check', txHash: hash, error: `Couldn't read Base (${message(err)}). Nothing was sent. Try again.` };
            }
            const signedAt = live.signed_at ? new Date(live.signed_at).getTime() : Number.NaN;
            const signedBlock = live.signed_block === null || live.signed_block === undefined ? Number.NaN : Number(live.signed_block);
            const blocks = blockNow - signedBlock;
            if (!Number.isFinite(signedAt) || !Number.isFinite(blocks)) {
               return await person('the attempt has no signing time or block on file', hash);
            }
            if (now() - signedAt < DEAD_MIN_AGE_MS || blocks < DEAD_MIN_BLOCKS) {
               return {
                  status: 'in_flight',
                  txHash: hash,
                  error:
                     got === 'reverted'
                        ? 'reverted_waiting'
                        : 'Too early to tell: wait until 10 minutes after it was signed, then press again.'
               };
            }
            // Two looks at Base, 30 seconds apart. Our own hash in the list = it landed.
            const look = async (): Promise<{ at: string; ours: boolean; unexplained: string[] }> => {
               const at = new Date(now()).toISOString();
               const found = (await deps.chain.findTransfers(expect, live.created_at)).map((h) => h.toLowerCase());
               const unexplained: string[] = [];
               for (const h of found) {
                  if (h === hash.toLowerCase()) continue;
                  if (!(await deps.store.explained(h, loanId))) unexplained.push(h);
               }
               return { at, ours: found.includes(hash.toLowerCase()), unexplained };
            };
            const stray = (h: string) =>
               `a transfer of this amount from the reserve to this lender wallet is on Base (${h}) and is not on file for another loan`;
            let first: Awaited<ReturnType<typeof look>>;
            let second: Awaited<ReturnType<typeof look>>;
            try {
               first = await look();
               if (first.ours) return await confirmed({ id: live.id, outcome: 'broadcast' }, hash, st.vault, expect, null);
               if (first.unexplained.length) return await person(stray(first.unexplained[0]), hash);
               await wait(SCAN_GAP_MS);
               second = await look();
            } catch (err) {
               return {
                  status: 'needs_check',
                  txHash: hash,
                  error: `Couldn't look for the transfer on Base (${message(err)}). Nothing was sent. Try again.`
               };
            }
            if (second.ours) return await confirmed({ id: live.id, outcome: 'broadcast' }, hash, st.vault, expect, null);
            if (second.unexplained.length) return await person(stray(second.unexplained[0]), hash);
            const last = await deps.chain.receipt(hash, expect).catch(() => 'unknown' as const);
            if (last === 'success') return await confirmed({ id: live.id, outcome: 'broadcast' }, hash, st.vault, expect, null);
            if (last === 'unknown')
               return { status: 'needs_check', txHash: hash, error: "Couldn't re-read the receipt. Nothing was sent. Try again." };
            const proof = {
               blocks_since_signed: blocks,
               scan1_at: first.at,
               scan2_at: second.at,
               scan1_unexplained: 0,
               scan2_unexplained: 0
            };
            let closed: { ok: true } | { error: string };
            if (last === 'reverted') {
               closed = await deps.store.result(live.id, 'reverted', seen, 'mined and failed', { ...proof, receipt_reverted: true });
            } else if (consumer) {
               closed = await deps.store.result(live.id, 'dead', seen, `nonce ${live.nonce} was used by ${consumer}; no transfer on Base`, {
                  ...proof,
                  nonce_used_by: consumer
               });
            } else {
               // The revert we started from is no longer what the node says, and there is no other proof.
               return await person(`${hash} showed a failed receipt that can no longer be read`, hash);
            }
            if ('error' in closed) {
               if (closed.error === 'proof_required')
                  return await person('the database did not accept the proof that this transaction moved no money', hash);
               return { status: 'in_flight', error: closed.error, txHash: hash };
            }
         } else {
            // No hash on file: it was never broadcast. Only the admin action goes on, and it looks on Base first.
            if (mode !== 'admin') return { status: 'in_flight' };
            if (now() - new Date(live.created_at).getTime() < HASHLESS_MIN_AGE_MS) return { status: 'in_flight' };
            let found: string[];
            try {
               found = await deps.chain.findTransfers(expect, live.created_at);
            } catch (err) {
               return {
                  status: 'needs_check',
                  error: `Couldn't look for the transfer on Base (${message(err)}). Nothing was sent. Try again, or check the reserve wallet on Basescan.`
               };
            }
            for (const found_hash of found) {
               if (await deps.store.explained(found_hash, loanId)) continue; // another loan's top-up
               // An unexplained matching transfer: take it as this top-up (the save refuses a hash that is taken).
               const ours = await deps.store.saveSigned(live.id, found_hash, -1, '', null).catch(() => false);
               if (ours) return await confirmed({ id: live.id, outcome: 'broadcast' }, found_hash, st.vault, expect, null);
               return await person(`a matching transfer is on Base (${found_hash}) but could not be recorded for this loan`, found_hash);
            }
            const dead = await deps.store.result(
               live.id,
               'dead',
               { outcome: 'prepared', txHash: null },
               'never broadcast; no transfer found on Base'
            );
            // 'moved' = the first run saved its hash meanwhile: that attempt is alive, nothing new is sent.
            if ('error' in dead) return { status: 'in_flight', error: dead.error };
         }
      }

      // ── a fresh attempt ───────────────────────────────────────────────────────────────────────────
      let spender: string;
      let allowance: bigint;
      let balance: bigint;
      let fresh: TopUpState | null;
      try {
         spender = await deps.chain.spender();
         fresh = await deps.store.state(loanId);
         if (!fresh || fresh.state !== 'top_up_pending') {
            if (fresh?.state === 'sent') return { status: 'sent', txHash: fresh.tx_hash ?? undefined };
            if (fresh?.state === 'absorbed') return { status: 'absorbed' };
            return { status: 'in_flight' };
         }
         if (fresh.needs_person) return { status: 'needs_person', error: 'Marked "needs a person". The owner resolves it by hand.' };
         if (!fresh.reserve_wallet) {
            await alertPending('no_reserve');
            return { status: 'pending', error: 'no_reserve' };
         }
         allowance = await deps.chain.allowance(fresh.reserve_wallet, spender);
         balance = await deps.chain.balance(fresh.reserve_wallet);
      } catch (err) {
         await alertPending(`rpc: ${message(err)}`);
         return { status: 'pending', error: 'rpc' };
      }
      const need = micros(fresh.amount);
      // Would the transfer fail right now? Then nothing is claimed or signed. (The claim re-checks the numbers.)
      if (fresh.destination && allowance >= need && balance >= need) {
         try {
            await deps.chain.preflight({ from: fresh.reserve_wallet, to: fresh.destination, amount: need });
         } catch (err) {
            await alertPending(`the transfer would fail: ${message(err)}`);
            return { status: 'pending', error: 'preflight' };
         }
      }

      // One sender at a time on the server wallet (the gas drips take the same turn).
      const release = await deps.chain.takeTurn().catch(() => null);
      if (!release) return { status: 'pending', error: 'busy' };
      let claim: Claim;
      let expect: TransferArgs;
      let signed: { hash: string; raw: string; nonce: number; block: number | null };
      let broadcastTrouble: string | null = null;
      try {
         const claimed = await deps.store.claim(loanId, allowance, balance, spender);
         if (claimed.absorbed) return { status: 'absorbed' };
         if (!claimed.claim) {
            const why = claimed.error ?? 'claim_failed';
            if (why === 'in_flight' || why === 'not_pending') return { status: 'in_flight' };
            if (why === 'needs_person') return { status: 'needs_person' };
            if (why === 'destination_changed') {
               if (claimed.alert) await tell('needs a person: the lender wallet changed after the repayment');
               return { status: 'needs_person', error: 'The lender wallet changed after the repayment.' };
            }
            await alertPending(why, true, claimed.alert === true);
            return { status: 'pending', error: why };
         }
         claim = claimed.claim;
         expect = { from: claim.from, to: claim.to, amount: BigInt(claim.amount_micros) };
         destination = claim.to;

         try {
            signed = await deps.chain.sign(expect);
         } catch (err) {
            // Nothing was signed, so nothing can land. The attempt stays (no hash) for the admin action:
            // the automatic paths never declare anything dead.
            await alertPending(`not signed: ${message(err)}`);
            return { status: 'needs_check', error: 'sign_failed' };
         }

         let saved = false;
         try {
            saved = await deps.store.saveSigned(claim.attempt_id, signed.hash, signed.nonce, signed.raw, signed.block);
         } catch {
            saved = false;
         }
         if (!saved) {
            // The hash is not (provably) on file → do NOT broadcast.
            await alertPending('could not save the transaction hash; nothing was sent');
            return { status: 'needs_check', error: 'hash_not_saved' };
         }

         try {
            await deps.chain.broadcast(signed.raw);
         } catch (err) {
            const text = message(err);
            // A timeout, a network error, or "nonce already used" (which can also mean THIS transaction was
            // mined a moment ago): it MAY have landed. The receipt decides; nothing is re-signed here.
            if (!alreadyKnown(text)) broadcastTrouble = text;
         }
      } finally {
         await release().catch(() => undefined);
      }

      const got = await pollReceipt(deps, signed.hash, expect);
      if (got === 'success')
         return await confirmed({ id: claim.attempt_id, outcome: 'broadcast' }, signed.hash, claim.vault, expect, spender);
      if (got === 'reverted') {
         // Mined and failed. The attempt stays as it is: a new one is only allowed 10 minutes and 20 blocks after
         // signing, after two clean looks at Base (the hourly retry or the admin action does that).
         await alertPending('the transfer failed on Base; it is tried again after 10 minutes');
         return { status: 'pending', error: 'reverted', txHash: signed.hash };
      }
      if (broadcastTrouble) {
         await alertPending(
            nonceUsed(broadcastTrouble) ? `not confirmed: ${broadcastTrouble}` : `sent but not confirmed yet (${broadcastTrouble})`
         );
         return { status: 'in_flight', error: nonceUsed(broadcastTrouble) ? 'nonce' : 'broadcast_unknown', txHash: signed.hash };
      }
      await alertPending('sent but not confirmed yet');
      return { status: 'in_flight', txHash: signed.hash };
   } catch (err) {
      console.error('[feeDiscount] sendTopUp failed', message(err));
      await alertPending(`error: ${message(err)}`);
      return { status: 'needs_check', error: message(err) };
   }
};
