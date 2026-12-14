import { assert, assertEquals } from 'jsr:@std/assert@1';

import {
   type Attempt,
   type ClaimResult,
   DEAD_MIN_AGE_MS,
   type DeadProof,
   HASHLESS_MIN_AGE_MS,
   SCAN_GAP_MS,
   sendTopUp,
   type TopUpDeps,
   type TopUpState,
   type TransferArgs
} from './feeDiscountSender.ts';

// A fake Base + a fake database that follow the same rules as the real ones:
//   chain: a transaction moves money at most once (same hash = same transaction); transferFrom fails without
//          allowance or balance; a nonce is used once, by us or by a gas drip from the same wallet.
//   store: fee_discount_claim_top_up's checks (one live attempt per loan, max per top-up, daily cap, allowance,
//          balance), fee_discount_attempt_signed, and fee_discount_attempt_result with its compare-and-set and
//          its proof rule for "dead". The SQL itself is tested in supabase/tests/fee_discount.test.sql.
// All addresses and the loan are made up.

const RESERVE = '0x00000000000000000000000000000000000000ee';
const LENDER = '0x00000000000000000000000000000000000000aa';
const SPENDER = '0x00000000000000000000000000000000000000cc';
const LOAN = 'loan-1';
const USD = 1_000_000n;
const TEN_MIN = DEAD_MIN_AGE_MS + 5000;

type Tx = { hash: string; raw: string; nonce: number; args: TransferArgs };

const makeWorld = (
   opts: {
      allowance?: bigint;
      balance?: bigint;
      amount?: number;
      maxTopUp?: number;
      dailyCap?: number;
      usedToday?: number;
      vault?: boolean;
   } = {}
) => {
   let clock = Date.parse('2026-12-01T00:00:00Z');
   const chain = {
      allowance: opts.allowance ?? 20n * USD,
      balance: opts.balance ?? 50n * USD,
      nonce: 5, // the server wallet's next nonce
      block: 1000,
      signed: new Map<string, Tx>(), // raw → tx
      pool: new Set<string>(), // raws the node has accepted, not mined yet
      mined: new Map<string, 'success' | 'reverted'>(),
      otherTx: new Map<number, string>(), // nonce → hash of a gas drip that used it
      transfers: [] as Array<{ hash: string; from: string; to: string; amount: bigint }>,
      // knobs
      mineOnBroadcast: true,
      broadcastError: null as string | null, // thrown AFTER the node took the transaction (a timeout)
      receiptError: false,
      receiptLag: false, // a lagging node: mined transactions show no receipt
      scanLag: false, // ...and the transfer index is behind too
      scanError: false,
      landThenNonceError: false, // the send landed, then a retry of it was answered "nonce too low"
      signError: null as string | null,
      preflightError: null as string | null,
      turnBusy: false,
      turnsOpen: 0,
      broadcasts: 0,
      waits: [] as number[]
   };
   const mine = (raw: string) => {
      const tx = chain.signed.get(raw)!;
      if (chain.mined.has(tx.hash)) return;
      if (tx.nonce !== chain.nonce) return; // nonce gap or used: never mined
      chain.nonce += 1;
      chain.pool.delete(raw);
      if (chain.allowance >= tx.args.amount && chain.balance >= tx.args.amount) {
         chain.allowance -= tx.args.amount;
         chain.balance -= tx.args.amount;
         chain.transfers.push({ hash: tx.hash, from: tx.args.from, to: tx.args.to, amount: tx.args.amount });
         chain.mined.set(tx.hash, 'success');
      } else {
         chain.mined.set(tx.hash, 'reverted');
      }
   };
   /** A gas drip from the same wallet uses the next nonce. */
   const drip = () => {
      const hash = `0x${'d'.repeat(60)}${chain.nonce.toString().padStart(4, '0')}`;
      chain.otherTx.set(chain.nonce, hash);
      chain.nonce += 1;
      return hash;
   };

   const db = {
      state: 'top_up_pending' as string,
      amount: opts.amount ?? 1,
      attempts: [] as Attempt[],
      txHash: null as string | null,
      alerted: false,
      needsPerson: null as string | null,
      usedToday: opts.usedToday ?? 0,
      saveFails: false,
      spentHashes: new Set<string>(), // used_payment_hashes
      otherLoanHashes: new Set<string>(), // on file as ANOTHER loan's top-up
      destinationChanged: false
   };
   const liveAttempt = () => db.attempts.find((a) => ['prepared', 'broadcast', 'confirmed'].includes(a.outcome)) ?? null;

   const alerts = { pending: [] as string[], sent: [] as Array<{ vault: boolean; txHash: string; allowanceLeft: bigint | null }> };

   const deps: TopUpDeps = {
      now: () => clock,
      wait: (ms) => {
         chain.waits.push(ms);
         clock += ms;
         chain.block += Math.floor(ms / 2000);
         return Promise.resolve();
      },
      receiptPolls: 2,
      receiptPollMs: 1,
      store: {
         state: (): Promise<TopUpState> => {
            const live = liveAttempt();
            return Promise.resolve({
               state: db.state,
               amount: db.amount,
               destination: LENDER,
               reserve_wallet: RESERVE,
               tx_hash: db.txHash,
               tracking_id: 'TEST-1',
               vault: opts.vault ?? false,
               borrower_user_id: null,
               needs_person: db.needsPerson !== null,
               attempt: live ? { ...live } : null
            });
         },
         claim: (_loan, allowance, balance, spender): Promise<ClaimResult> => {
            if (db.state !== 'top_up_pending') return Promise.resolve({ error: 'not_pending' });
            if (db.needsPerson !== null) return Promise.resolve({ error: 'needs_person' });
            if (liveAttempt()) return Promise.resolve({ error: 'in_flight' });
            if (db.destinationChanged) {
               db.needsPerson = 'the lender wallet changed after the repayment';
               return Promise.resolve({ error: 'destination_changed', alert: true });
            }
            const need = BigInt(Math.round(db.amount * 1e6));
            const error =
               spender !== SPENDER
                  ? 'spender_mismatch'
                  : db.amount > (opts.maxTopUp ?? 2)
                    ? 'over_max'
                    : db.usedToday + db.amount > (opts.dailyCap ?? 20)
                      ? 'daily_cap'
                      : allowance < need
                        ? 'allowance_low'
                        : balance < need
                          ? 'balance_low'
                          : null;
            if (error) {
               const alert = !db.alerted;
               db.alerted = true;
               return Promise.resolve({ error, alert });
            }
            const attempt: Attempt = {
               id: `att-${db.attempts.length + 1}`,
               attempt_no: db.attempts.length + 1,
               tx_hash: null,
               nonce: null,
               raw_tx: null,
               outcome: 'prepared',
               amount: db.amount,
               from_wallet: RESERVE,
               to_wallet: LENDER,
               created_at: new Date(clock).toISOString(),
               signed_at: null,
               signed_block: null
            };
            db.attempts.push(attempt);
            db.state = 'claimed';
            db.usedToday += db.amount;
            return Promise.resolve({
               claim: {
                  attempt_id: attempt.id,
                  attempt_no: attempt.attempt_no,
                  from: RESERVE,
                  to: LENDER,
                  amount_micros: Number(need),
                  vault: opts.vault ?? false,
                  tracking_id: 'TEST-1'
               }
            });
         },
         saveSigned: (attemptId, hash, nonce, raw, block) => {
            if (db.saveFails) return Promise.reject(new Error('database unreachable'));
            const attempt = db.attempts.find((a) => a.id === attemptId)!;
            if (attempt.outcome !== 'prepared' || attempt.tx_hash) return Promise.resolve(false);
            if (db.spentHashes.has(hash) || db.otherLoanHashes.has(hash)) return Promise.resolve(false);
            attempt.tx_hash = hash;
            attempt.nonce = nonce;
            attempt.raw_tx = raw;
            attempt.signed_at = new Date(clock).toISOString();
            attempt.signed_block = block;
            attempt.outcome = 'broadcast';
            db.spentHashes.add(hash); // spent at SIGNED time
            return Promise.resolve(true);
         },
         result: (attemptId, outcome, seen, _detail, proof?: DeadProof) => {
            const attempt = db.attempts.find((a) => a.id === attemptId)!;
            if (attempt.outcome === outcome) return Promise.resolve({ ok: true as const });
            if (!['prepared', 'broadcast'].includes(attempt.outcome)) return Promise.resolve({ error: 'settled' });
            if (attempt.outcome !== seen.outcome || attempt.tx_hash !== seen.txHash) return Promise.resolve({ error: 'moved' });
            if (outcome !== 'dead' && !attempt.tx_hash) return Promise.resolve({ error: 'no_hash' });
            // (the database: a hashless attempt is dead only once it is 15 minutes old)
            if (outcome === 'dead' && !attempt.tx_hash && clock - Date.parse(attempt.created_at) < 15 * 60_000)
               return Promise.resolve({ error: 'too_soon' });
            if (attempt.tx_hash && (outcome === 'dead' || outcome === 'reverted')) {
               const reason =
                  outcome === 'dead'
                     ? /^0x[0-9a-f]{64}$/i.test(proof?.nonce_used_by ?? '') && proof?.nonce_used_by?.toLowerCase() !== attempt.tx_hash
                     : proof?.receipt_reverted === true;
               const ok =
                  !!proof &&
                  reason &&
                  proof.blocks_since_signed >= 20 &&
                  proof.scan1_unexplained === 0 &&
                  proof.scan2_unexplained === 0 &&
                  Date.parse(proof.scan2_at) >= Date.parse(proof.scan1_at) + 30_000 &&
                  !!attempt.signed_at &&
                  Date.parse(proof.scan1_at) >= Date.parse(attempt.signed_at) &&
                  clock - Date.parse(attempt.signed_at) >= 10 * 60_000;
               if (!ok) return Promise.resolve({ error: 'proof_required' });
            }
            attempt.outcome = outcome;
            if (outcome === 'confirmed') {
               db.state = 'sent';
               db.txHash = attempt.tx_hash;
               db.needsPerson = null;
            } else {
               db.state = 'top_up_pending';
               db.usedToday -= Number(attempt.amount);
            }
            return Promise.resolve({ ok: true as const });
         },
         explained: (hash) => Promise.resolve(db.otherLoanHashes.has(hash)),
         needsPerson: (_loan, note) => {
            const first = db.needsPerson === null;
            db.needsPerson = note;
            return Promise.resolve(first);
         },
         markAlerted: () => {
            const first = !db.alerted;
            db.alerted = true;
            return Promise.resolve(first);
         }
      },
      chain: {
         spender: () => Promise.resolve(SPENDER),
         allowance: () => Promise.resolve(chain.allowance),
         balance: () => Promise.resolve(chain.balance),
         preflight: (args) => {
            if (chain.preflightError) return Promise.reject(new Error(chain.preflightError));
            if (chain.allowance < args.amount || chain.balance < args.amount) return Promise.reject(new Error('execution reverted'));
            return Promise.resolve();
         },
         takeTurn: () => {
            if (chain.turnBusy) return Promise.resolve(null);
            chain.turnsOpen += 1;
            return Promise.resolve(() => {
               chain.turnsOpen -= 1;
               return Promise.resolve();
            });
         },
         sign: (args) => {
            if (chain.signError) return Promise.reject(new Error(chain.signError));
            const nonce = chain.nonce;
            const raw = `raw-${nonce}-${chain.signed.size}`;
            const tx: Tx = { hash: `0x${(chain.signed.size + 1).toString(16).padStart(64, '0')}`, raw, nonce, args };
            chain.signed.set(raw, tx);
            return Promise.resolve({ hash: tx.hash, raw, nonce, block: chain.block });
         },
         broadcast: (raw) => {
            chain.broadcasts += 1;
            const tx = chain.signed.get(raw)!;
            if (tx.nonce < chain.nonce && !chain.mined.has(tx.hash)) return Promise.reject(new Error('nonce too low'));
            if (chain.mined.has(tx.hash) || chain.pool.has(raw)) return Promise.reject(new Error('already known'));
            chain.pool.add(raw);
            if (chain.mineOnBroadcast) mine(raw);
            if (chain.landThenNonceError) return Promise.reject(new Error('nonce too low'));
            if (chain.broadcastError) return Promise.reject(new Error(chain.broadcastError));
            return Promise.resolve();
         },
         receipt: (hash) => {
            if (chain.receiptError) return Promise.reject(new Error('rpc down'));
            if (chain.receiptLag) return Promise.resolve(null);
            return Promise.resolve(chain.mined.get(hash) ?? null);
         },
         confirmedNonce: () => Promise.resolve(chain.nonce),
         blockNumber: () => Promise.resolve(chain.block),
         nonceConsumer: (nonce, exceptHash) => {
            const other = chain.otherTx.get(nonce) ?? null;
            return Promise.resolve(other && other !== exceptHash ? other : null);
         },
         findTransfers: (args) => {
            if (chain.scanError) return Promise.reject(new Error('transfer history unavailable'));
            if (chain.scanLag) return Promise.resolve([]);
            return Promise.resolve(
               chain.transfers.filter((t) => t.from === args.from && t.to === args.to && t.amount === args.amount).map((t) => t.hash)
            );
         }
      },
      alerts: {
         pending: (info) => {
            alerts.pending.push(info.why);
            return Promise.resolve();
         },
         sent: (info) => {
            alerts.sent.push({ vault: info.vault, txHash: info.txHash, allowanceLeft: info.allowanceLeft });
            return Promise.resolve();
         }
      }
   };
   return {
      deps,
      chain,
      db,
      alerts,
      drip,
      mineAll: () => [...chain.pool].forEach(mine),
      /** Time passes: the clock and Base's blocks (one every 2 seconds). */
      tick: (ms: number) => {
         clock += ms;
         chain.block += Math.floor(ms / 2000);
      }
   };
};

const outcomes = (w: ReturnType<typeof makeWorld>) => w.db.attempts.map((a) => a.outcome);

// ── the plain cases ─────────────────────────────────────────────────────────────────────────────────────

Deno.test('success: one transferFrom reserve → lender wallet for exactly the discount, saved hash, sent', async () => {
   const w = makeWorld();
   const result = await sendTopUp(w.deps, LOAN, 'auto');
   assertEquals(result.status, 'sent');
   assertEquals(w.chain.transfers, [{ hash: result.txHash!, from: RESERVE, to: LENDER, amount: USD }]);
   assertEquals(w.db.state, 'sent');
   assertEquals(w.db.txHash, result.txHash);
   assertEquals(w.alerts.pending, []);
   assertEquals(w.alerts.sent.length, 1);
   assertEquals(w.alerts.sent[0].allowanceLeft, 19n * USD);
   assertEquals(w.chain.turnsOpen, 0); // the wallet's turn was given back
});

Deno.test('the hash is on file (and spent) BEFORE the broadcast, and the wallet turn is held across sign → broadcast', async () => {
   const w = makeWorld();
   const realBroadcast = w.deps.chain.broadcast;
   let onFile = false;
   let spent = false;
   let turnHeld = false;
   w.deps.chain.broadcast = (raw) => {
      onFile = w.db.attempts[0].tx_hash !== null && w.db.attempts[0].raw_tx === raw && w.db.attempts[0].signed_block === 1000;
      spent = w.db.spentHashes.has(w.db.attempts[0].tx_hash ?? '');
      turnHeld = w.chain.turnsOpen === 1;
      return realBroadcast(raw);
   };
   await sendTopUp(w.deps, LOAN, 'auto');
   assert(onFile && spent && turnHeld);
});

Deno.test('calling again after it was sent sends nothing more (auto, retry and admin)', async () => {
   const w = makeWorld();
   await sendTopUp(w.deps, LOAN, 'auto');
   for (const mode of ['auto', 'retry', 'admin'] as const) assertEquals((await sendTopUp(w.deps, LOAN, mode)).status, 'sent');
   assertEquals(w.chain.transfers.length, 1);
   assertEquals(w.chain.broadcasts, 1);
});

Deno.test(
   'revert: mined and failed → pending, team told once; NO second signature until 10 minutes + 20 blocks + two clean looks',
   async () => {
      const w = makeWorld();
      // The allowance disappears between the checks and the transaction being mined.
      const realSign = w.deps.chain.sign;
      w.deps.chain.sign = async (args) => {
         const signed = await realSign(args);
         w.chain.allowance = 0n;
         return signed;
      };
      const first = await sendTopUp(w.deps, LOAN, 'auto');
      assertEquals(first.status, 'pending');
      assertEquals(first.error, 'reverted');
      assertEquals(w.db.state, 'claimed'); // still held by the reverted attempt: nobody can claim a second one
      assertEquals(w.chain.transfers.length, 0);
      assertEquals(w.alerts.pending.length, 1);

      assertEquals(outcomes(w), ['broadcast']); // the reverted attempt is still the loan's one live attempt

      w.deps.chain.sign = realSign;
      w.chain.allowance = 10n * USD;
      // One minute later: the revert is plain to see, and still nothing new is signed (retry or admin).
      w.tick(60_000);
      for (const mode of ['retry', 'admin', 'auto'] as const) {
         const early = await sendTopUp(w.deps, LOAN, mode);
         assertEquals(early.status, 'in_flight');
      }
      assertEquals(w.chain.signed.size, 1);
      assertEquals(outcomes(w), ['broadcast']);
      // Ten minutes after signing: two looks 30 s apart, then the revert is recorded and ONE new transfer goes out.
      w.tick(TEN_MIN);
      const retry = await sendTopUp(w.deps, LOAN, 'retry');
      assertEquals(retry.status, 'sent');
      assert(w.chain.waits.includes(SCAN_GAP_MS));
      assertEquals(w.chain.transfers.length, 1);
      assertEquals(w.chain.signed.size, 2);
      assertEquals(outcomes(w), ['reverted', 'confirmed']);
      assertEquals(w.alerts.pending.length, 1); // still only the one alert
   }
);

Deno.test(
   'revert, 10 minutes on, but a matching transfer is on Base that nobody can explain: needs a person, no second transfer',
   async () => {
      const w = makeWorld();
      const realSign = w.deps.chain.sign;
      w.deps.chain.sign = async (args) => {
         const signed = await realSign(args);
         w.chain.allowance = 0n;
         return signed;
      };
      await sendTopUp(w.deps, LOAN, 'auto');
      w.deps.chain.sign = realSign;
      w.chain.allowance = 10n * USD;
      w.chain.transfers.push({ hash: `0x${'5'.repeat(64)}`, from: RESERVE, to: LENDER, amount: USD });
      w.tick(TEN_MIN);
      assertEquals((await sendTopUp(w.deps, LOAN, 'retry')).status, 'needs_person');
      assertEquals(w.chain.signed.size, 1);
      assertEquals(outcomes(w), ['broadcast']);
      // ...and when the look itself fails, nothing is decided
      const w2 = makeWorld();
      w2.chain.mineOnBroadcast = false;
      await sendTopUp(w2.deps, LOAN, 'auto');
      w2.chain.allowance = 0n;
      w2.mineAll();
      w2.chain.allowance = 10n * USD;
      w2.tick(TEN_MIN);
      w2.chain.scanError = true;
      assertEquals((await sendTopUp(w2.deps, LOAN, 'admin')).status, 'needs_check');
      assertEquals(outcomes(w2), ['broadcast']);
   }
);

Deno.test('a revert seen later (by the retry): marked reverted from its receipt, then one new transfer', async () => {
   const w = makeWorld();
   w.chain.mineOnBroadcast = false;
   await sendTopUp(w.deps, LOAN, 'auto');
   w.chain.allowance = 0n;
   w.mineAll(); // mined and failed
   w.chain.allowance = 10n * USD;
   w.chain.mineOnBroadcast = true;
   assertEquals((await sendTopUp(w.deps, LOAN, 'retry')).status, 'in_flight'); // too soon after signing
   assertEquals(w.chain.signed.size, 1);
   w.tick(TEN_MIN);
   const retry = await sendTopUp(w.deps, LOAN, 'retry');
   assertEquals(retry.status, 'sent');
   assertEquals(outcomes(w), ['reverted', 'confirmed']);
   assertEquals(w.chain.transfers.length, 1);
});

// ── a send whose fate is not known yet ──────────────────────────────────────────────────────────────────

Deno.test('timeout, then retry = one transfer only (it had landed): the receipt settles it, in retry and admin mode', async () => {
   for (const mode of ['retry', 'admin'] as const) {
      const w = makeWorld();
      w.chain.broadcastError = 'request timed out'; // the node took it, we never heard back
      w.chain.receiptError = true; // and the RPC stays down for the rest of this call
      const first = await sendTopUp(w.deps, LOAN, 'auto');
      assertEquals(first.status, 'in_flight');
      assertEquals(w.db.state, 'claimed');
      assertEquals(w.alerts.pending.length, 1);
      // The automatic path never touches an existing attempt.
      assertEquals((await sendTopUp(w.deps, LOAN, 'auto')).status, 'in_flight');
      assertEquals(w.chain.broadcasts, 1);

      w.chain.broadcastError = null;
      w.chain.receiptError = false;
      const later = await sendTopUp(w.deps, LOAN, mode);
      assertEquals(later.status, 'sent');
      assertEquals(w.chain.transfers.length, 1);
      assertEquals(w.db.attempts.length, 1);
      assertEquals(w.chain.broadcasts, 1); // nothing was sent again
   }
});

Deno.test('still waiting in the pool: the SAME transaction is pushed again, never a second one', async () => {
   const w = makeWorld();
   w.chain.mineOnBroadcast = false; // accepted, not mined
   const first = await sendTopUp(w.deps, LOAN, 'auto');
   assertEquals(first.status, 'in_flight');
   for (const mode of ['retry', 'admin', 'retry', 'admin'] as const)
      assertEquals((await sendTopUp(w.deps, LOAN, mode)).status, 'in_flight');
   assertEquals(w.db.attempts.length, 1);
   assertEquals(w.chain.signed.size, 1);

   w.mineAll();
   assertEquals((await sendTopUp(w.deps, LOAN, 'retry')).status, 'sent');
   assertEquals(w.chain.transfers.length, 1);
   assertEquals(w.chain.signed.size, 1); // only ever one signed transaction
});

Deno.test('the send landed and a retry of it was answered "nonce too low": its own receipt settles it, one transfer', async () => {
   const w = makeWorld();
   w.chain.landThenNonceError = true;
   const result = await sendTopUp(w.deps, LOAN, 'auto');
   assertEquals(result.status, 'sent');
   assertEquals(w.chain.transfers.length, 1);
   assertEquals(w.chain.signed.size, 1); // never re-signed
   assertEquals(outcomes(w), ['confirmed']);
});

// ── "declared dead": only with proof, only by the admin action ──────────────────────────────────────────

/** A top-up whose nonce a gas drip took: it was broadcast, dropped, and can never land. */
const droppedByDrip = async () => {
   const w = makeWorld();
   w.chain.mineOnBroadcast = false;
   w.chain.broadcastError = 'request timed out';
   await sendTopUp(w.deps, LOAN, 'auto');
   w.chain.pool.clear(); // dropped from the pool
   const dripHash = w.drip(); // nonce 5 used by a DIFFERENT transaction
   w.chain.mineOnBroadcast = true;
   w.chain.broadcastError = null;
   return { w, dripHash };
};

Deno.test('nonce used by a gas drip: the automatic retry NEVER declares it dead, however long it waits', async () => {
   const { w } = await droppedByDrip();
   w.tick(3 * 60 * 60_000);
   for (let i = 0; i < 3; i += 1) assertEquals((await sendTopUp(w.deps, LOAN, 'retry')).status, 'in_flight');
   assertEquals(outcomes(w), ['broadcast']);
   assertEquals(w.chain.signed.size, 1);
});

Deno.test('nonce used by a gas drip: the admin action is refused until 10 minutes AND 20 blocks after signing', async () => {
   const { w } = await droppedByDrip();
   w.tick(9 * 60_000);
   const early = await sendTopUp(w.deps, LOAN, 'admin');
   assertEquals(early.status, 'in_flight');
   assertEquals(outcomes(w), ['broadcast']);
   assertEquals(w.chain.signed.size, 1);
   // 10 minutes passed on the clock but Base made only a few blocks (a stall): still no.
   const stalled = makeWorld();
   stalled.chain.mineOnBroadcast = false;
   await sendTopUp(stalled.deps, LOAN, 'auto');
   stalled.chain.pool.clear();
   stalled.drip();
   stalled.tick(TEN_MIN);
   stalled.chain.block = 1005;
   assertEquals((await sendTopUp(stalled.deps, LOAN, 'admin')).status, 'in_flight');
   assertEquals(outcomes(stalled), ['broadcast']);
});

Deno.test(
   'nonce used by a gas drip, 10+ minutes on, two looks 30 s apart find nothing: dead with proof, then exactly one new transfer',
   async () => {
      const { w, dripHash } = await droppedByDrip();
      w.tick(TEN_MIN);
      const realResult = w.deps.store.result;
      let proofSeen: DeadProof | undefined;
      w.deps.store.result = (id, outcome, seen, detail, proof) => {
         if (outcome === 'dead') proofSeen = proof;
         return realResult(id, outcome, seen, detail, proof);
      };
      const retry = await sendTopUp(w.deps, LOAN, 'admin');
      assertEquals(retry.status, 'sent');
      assertEquals(outcomes(w), ['dead', 'confirmed']);
      assertEquals(w.chain.transfers.length, 1);
      assert(w.chain.waits.includes(SCAN_GAP_MS)); // it really waited between the two looks
      assertEquals(proofSeen?.nonce_used_by, dripHash);
      assert((proofSeen?.blocks_since_signed ?? 0) >= 20);
      assert(Date.parse(proofSeen!.scan2_at) - Date.parse(proofSeen!.scan1_at) >= 30_000);
   }
);

Deno.test(
   'REVIEW race 1 — lagging node: mined just before the admin press, receipt and index both behind → needs a person, ONE transfer',
   async () => {
      const w = makeWorld();
      w.chain.mineOnBroadcast = false;
      assertEquals((await sendTopUp(w.deps, LOAN, 'auto')).status, 'in_flight'); // broadcast, not mined within the polls
      w.mineAll(); // mined now: nonce 5 was used by OUR transaction
      w.chain.receiptLag = true; // the receipt node and the transfer index are behind
      w.chain.scanLag = true;
      w.tick(TEN_MIN);
      const admin = await sendTopUp(w.deps, LOAN, 'admin');
      assertEquals(admin.status, 'needs_person'); // the nonce is used, but not by another transaction: it may be ours
      assertEquals(admin.txHash, w.db.attempts[0].tx_hash);
      assertEquals(outcomes(w), ['broadcast']);
      assertEquals(w.chain.signed.size, 1);
      assertEquals(w.chain.transfers.length, 1); // exactly one
      assertEquals(w.alerts.pending.filter((p) => p.startsWith('needs a person')).length, 1);
      // Flagged: the automatic paths leave it alone.
      assertEquals((await sendTopUp(w.deps, LOAN, 'retry')).status, 'needs_person');
      assertEquals((await sendTopUp(w.deps, LOAN, 'auto')).status, 'needs_person');
      // The node catches up: the next admin press reads the receipt, records it, and the flag is gone.
      w.chain.receiptLag = false;
      w.chain.scanLag = false;
      const again = await sendTopUp(w.deps, LOAN, 'admin');
      assertEquals(again.status, 'sent');
      assertEquals(w.db.needsPerson, null);
      assertEquals(w.chain.transfers.length, 1);
      assertEquals(outcomes(w), ['confirmed']);
   }
);

Deno.test('receipt hidden but the transfer index shows OUR hash (first look or second): recorded as sent, never resent', async () => {
   for (const which of ['first', 'second'] as const) {
      const w = makeWorld();
      w.chain.receiptLag = true;
      await sendTopUp(w.deps, LOAN, 'auto'); // mined; no receipt visible
      // To even reach the looks, another transaction must be known for the nonce (a mislabelled log row).
      w.chain.otherTx.set(5, `0x${'d'.repeat(64)}`);
      w.tick(TEN_MIN);
      if (which === 'second') {
         w.chain.scanLag = true;
         const realWait = w.deps.wait!;
         w.deps.wait = async (ms) => {
            await realWait(ms);
            if (ms === SCAN_GAP_MS) w.chain.scanLag = false; // the index catches up between the two looks
         };
      }
      const admin = await sendTopUp(w.deps, LOAN, 'admin');
      assertEquals(admin.status, 'sent');
      assertEquals(w.chain.transfers.length, 1);
      assertEquals(w.chain.signed.size, 1);
      assertEquals(outcomes(w), ['confirmed']);
   }
});

Deno.test('the look at Base fails (either look): nothing is sent, nothing is declared', async () => {
   const { w } = await droppedByDrip();
   w.tick(TEN_MIN);
   w.chain.scanError = true;
   const retry = await sendTopUp(w.deps, LOAN, 'admin');
   assertEquals(retry.status, 'needs_check');
   assertEquals(w.chain.signed.size, 1);
   assertEquals(outcomes(w), ['broadcast']);
});

Deno.test('an unexplained matching transfer is on Base: needs a person. Explained = on file for ANOTHER loan only', async () => {
   const { w } = await droppedByDrip();
   const stray = `0x${'7'.repeat(64)}`;
   w.chain.transfers.push({ hash: stray, from: RESERVE, to: LENDER, amount: USD });
   w.tick(TEN_MIN);
   const admin = await sendTopUp(w.deps, LOAN, 'admin');
   assertEquals(admin.status, 'needs_person');
   assertEquals(w.chain.signed.size, 1);
   assertEquals(outcomes(w), ['broadcast']);

   // The same transfer on file as ANOTHER loan's top-up does not block: ours is dead (with proof) and sent once.
   const { w: w2 } = await droppedByDrip();
   w2.chain.transfers.push({ hash: stray, from: RESERVE, to: LENDER, amount: USD });
   w2.db.otherLoanHashes.add(stray);
   w2.tick(TEN_MIN);
   assertEquals((await sendTopUp(w2.deps, LOAN, 'admin')).status, 'sent');
   assertEquals(outcomes(w2), ['dead', 'confirmed']);
   assertEquals(w2.chain.transfers.length, 2); // the other loan's, and ours
});

Deno.test(
   "this loan's OWN dead attempt showing up on Base is never 'explained': it landed → needs a person, no third transfer",
   async () => {
      const { w } = await droppedByDrip();
      w.tick(TEN_MIN);
      // Attempt 1 is declared dead with proof, attempt 2 is broadcast and also dropped by a drip.
      w.chain.mineOnBroadcast = false;
      assertEquals((await sendTopUp(w.deps, LOAN, 'admin')).status, 'in_flight');
      assertEquals(outcomes(w), ['dead', 'broadcast']);
      w.chain.pool.clear();
      w.drip();
      // Attempt 1's transfer turns up after all (it was not dead).
      const firstHash = w.db.attempts[0].tx_hash!;
      w.chain.transfers.push({ hash: firstHash, from: RESERVE, to: LENDER, amount: USD });
      w.tick(TEN_MIN);
      w.chain.mineOnBroadcast = true;
      const admin = await sendTopUp(w.deps, LOAN, 'admin');
      assertEquals(admin.status, 'needs_person');
      assertEquals(w.chain.signed.size, 2);
      assertEquals(outcomes(w), ['dead', 'broadcast']);
   }
);

Deno.test('the nonce is used but no OTHER transaction is known for it: needs a person (it may be ours)', async () => {
   const w = makeWorld();
   w.chain.mineOnBroadcast = false;
   await sendTopUp(w.deps, LOAN, 'auto');
   w.chain.pool.clear();
   w.chain.nonce = 6; // used, by something not in the nonce log
   w.tick(TEN_MIN);
   const admin = await sendTopUp(w.deps, LOAN, 'admin');
   assertEquals(admin.status, 'needs_person');
   assertEquals(w.chain.signed.size, 1);
});

Deno.test(
   'the node refuses it for a used nonce (a drip slipped in): NOT re-signed on the spot; later the admin proves it dead and sends one',
   async () => {
      const w = makeWorld();
      const realSign = w.deps.chain.sign;
      let first = true;
      w.deps.chain.sign = async (args) => {
         const signed = await realSign(args);
         if (first) {
            first = false;
            w.drip(); // between signing and broadcasting
         }
         return signed;
      };
      const result = await sendTopUp(w.deps, LOAN, 'auto');
      assertEquals(result.status, 'in_flight');
      assertEquals(result.error, 'nonce');
      assertEquals(w.chain.signed.size, 1);
      assertEquals(w.chain.transfers.length, 0);
      assertEquals(w.alerts.pending.length, 1);
      assertEquals((await sendTopUp(w.deps, LOAN, 'retry')).status, 'in_flight');
      w.tick(TEN_MIN);
      const retry = await sendTopUp(w.deps, LOAN, 'admin');
      assertEquals(retry.status, 'sent');
      assertEquals(outcomes(w), ['dead', 'confirmed']);
      assertEquals(w.chain.transfers.length, 1);
   }
);

// ── a claim with no hash ────────────────────────────────────────────────────────────────────────────────

Deno.test('hash could not be saved: nothing is broadcast, and nothing is re-sent automatically', async () => {
   const w = makeWorld();
   w.db.saveFails = true;
   const first = await sendTopUp(w.deps, LOAN, 'auto');
   assertEquals(first.status, 'needs_check');
   assertEquals(w.chain.broadcasts, 0);
   assertEquals(w.chain.transfers.length, 0);
   assertEquals(w.alerts.pending.length, 1);
   assertEquals(w.chain.turnsOpen, 0);
   w.db.saveFails = false;
   assertEquals((await sendTopUp(w.deps, LOAN, 'auto')).status, 'in_flight');
   w.tick(60 * 60_000);
   assertEquals((await sendTopUp(w.deps, LOAN, 'retry')).status, 'in_flight'); // the hourly job never touches it
   assertEquals(w.chain.broadcasts, 0);
   assertEquals(outcomes(w), ['prepared']);
});

Deno.test('claim with no hash: the admin action waits 2 minutes, looks on Base, finds nothing → one new transfer', async () => {
   const w = makeWorld();
   w.db.saveFails = true;
   await sendTopUp(w.deps, LOAN, 'auto');
   w.db.saveFails = false;
   assertEquals((await sendTopUp(w.deps, LOAN, 'admin')).status, 'in_flight'); // too early
   w.tick(HASHLESS_MIN_AGE_MS + 1000);
   const retry = await sendTopUp(w.deps, LOAN, 'admin');
   assertEquals(retry.status, 'sent');
   assertEquals(outcomes(w), ['dead', 'confirmed']);
   assertEquals(w.chain.transfers.length, 1);
});

Deno.test('claim with no hash and the look cannot run: nothing is sent', async () => {
   const w = makeWorld();
   w.db.saveFails = true;
   await sendTopUp(w.deps, LOAN, 'auto');
   w.db.saveFails = false;
   w.tick(HASHLESS_MIN_AGE_MS + 1000);
   w.chain.scanError = true;
   assertEquals((await sendTopUp(w.deps, LOAN, 'admin')).status, 'needs_check');
   assertEquals(w.chain.broadcasts, 0);
   assertEquals(outcomes(w), ['prepared']);
});

Deno.test('claim with no hash but an unexplained transfer IS on Base: recorded as sent, nothing sent again', async () => {
   const w = makeWorld();
   w.db.saveFails = true;
   await sendTopUp(w.deps, LOAN, 'auto');
   w.db.saveFails = false;
   w.tick(HASHLESS_MIN_AGE_MS + 1000);
   // e.g. the owner sent the dollar to the lender by hand meanwhile
   w.chain.transfers.push({ hash: `0x${'9'.repeat(64)}`, from: RESERVE, to: LENDER, amount: USD });
   const retry = await sendTopUp(w.deps, LOAN, 'admin');
   assertEquals(retry.status, 'sent');
   assertEquals(retry.txHash, `0x${'9'.repeat(64)}`);
   assertEquals(w.chain.broadcasts, 0);
   assertEquals(w.chain.transfers.length, 1);
});

Deno.test(
   "claim with no hash: another loan's transfer is not counted for this one; a transfer already used as a repayment needs a person",
   async () => {
      const w = makeWorld();
      w.db.saveFails = true;
      await sendTopUp(w.deps, LOAN, 'auto');
      w.db.saveFails = false;
      w.tick(HASHLESS_MIN_AGE_MS + 1000);
      const other = `0x${'8'.repeat(64)}`;
      w.chain.transfers.push({ hash: other, from: RESERVE, to: LENDER, amount: USD });
      w.db.otherLoanHashes.add(other);
      const retry = await sendTopUp(w.deps, LOAN, 'admin');
      assertEquals(retry.status, 'sent');
      assert(retry.txHash !== other);
      assertEquals(w.chain.transfers.length, 2);

      const w2 = makeWorld();
      w2.db.saveFails = true;
      await sendTopUp(w2.deps, LOAN, 'auto');
      w2.db.saveFails = false;
      w2.tick(HASHLESS_MIN_AGE_MS + 1000);
      const spent = `0x${'6'.repeat(64)}`;
      w2.chain.transfers.push({ hash: spent, from: RESERVE, to: LENDER, amount: USD });
      w2.db.spentHashes.add(spent); // someone already handed it in as their repayment
      assertEquals((await sendTopUp(w2.deps, LOAN, 'admin')).status, 'needs_person');
      assertEquals(w2.chain.broadcasts, 0);
   }
);

Deno.test(
   'REVIEW race 2 — the admin presses while the first run is between claim and save: exactly one transfer, either way round',
   async () => {
      // (a) the first run saves its hash while the admin action is looking on Base → the stale "dead" does nothing.
      {
         const w = makeWorld();
         let releaseSign!: () => void;
         const signGate = new Promise<void>((resolve) => (releaseSign = resolve));
         let releaseBroadcast!: () => void;
         const broadcastGate = new Promise<void>((resolve) => (releaseBroadcast = resolve));
         const slow: TopUpDeps = {
            ...w.deps,
            chain: {
               ...w.deps.chain,
               sign: async (args) => {
                  await signGate;
                  return w.deps.chain.sign(args);
               },
               broadcast: async (raw) => {
                  await broadcastGate;
                  return w.deps.chain.broadcast(raw);
               }
            }
         };
         const auto = sendTopUp(slow, LOAN, 'auto');
         await new Promise((resolve) => setTimeout(resolve, 5));
         w.tick(HASHLESS_MIN_AGE_MS + 1000); // the claim looks abandoned
         const adminDeps: TopUpDeps = {
            ...w.deps,
            chain: {
               ...w.deps.chain,
               findTransfers: async () => {
                  releaseSign(); // the first run signs and saves right now
                  await new Promise((resolve) => setTimeout(resolve, 5));
                  return [];
               }
            }
         };
         const admin = await sendTopUp(adminDeps, LOAN, 'admin');
         releaseBroadcast();
         const first = await auto;
         assertEquals(admin.status, 'in_flight');
         assertEquals(admin.error, 'moved');
         assertEquals(first.status, 'sent');
         assertEquals(outcomes(w), ['confirmed']);
         assertEquals(w.chain.transfers.length, 1);
         assertEquals(w.chain.signed.size, 1);
      }
      // (b) the admin action declares the hashless claim dead first → the first run's save is refused, it never broadcasts.
      {
         const w = makeWorld();
         let releaseSign!: () => void;
         const signGate = new Promise<void>((resolve) => (releaseSign = resolve));
         const slow: TopUpDeps = {
            ...w.deps,
            chain: {
               ...w.deps.chain,
               sign: async (args) => {
                  await signGate;
                  return w.deps.chain.sign(args);
               },
               takeTurn: () => Promise.resolve(() => Promise.resolve()) // its own (expired) turn
            }
         };
         const auto = sendTopUp(slow, LOAN, 'auto');
         await new Promise((resolve) => setTimeout(resolve, 5));
         w.tick(HASHLESS_MIN_AGE_MS + 1000);
         const admin = await sendTopUp(w.deps, LOAN, 'admin'); // dead, then its own new attempt
         releaseSign();
         const first = await auto;
         assertEquals(admin.status, 'sent');
         assertEquals(first.status, 'needs_check'); // "hash not saved": nothing broadcast
         assertEquals(outcomes(w), ['dead', 'confirmed']);
         assertEquals(w.chain.transfers.length, 1);
         assertEquals(w.chain.broadcasts, 1);
      }
   }
);

Deno.test(
   'signing fails after the claim: the attempt is left for the admin action (the automatic path declares nothing dead)',
   async () => {
      const w = makeWorld();
      w.chain.signError = 'nonce read failed';
      const first = await sendTopUp(w.deps, LOAN, 'auto');
      assertEquals(first, { status: 'needs_check', error: 'sign_failed' });
      assertEquals(outcomes(w), ['prepared']);
      assertEquals(w.chain.turnsOpen, 0);
      w.chain.signError = null;
      w.tick(HASHLESS_MIN_AGE_MS + 1000);
      assertEquals((await sendTopUp(w.deps, LOAN, 'retry')).status, 'in_flight');
      assertEquals((await sendTopUp(w.deps, LOAN, 'admin')).status, 'sent');
      assertEquals(outcomes(w), ['dead', 'confirmed']);
      assertEquals(w.chain.transfers.length, 1);
   }
);

// ── refusals before anything is claimed ─────────────────────────────────────────────────────────────────

Deno.test('allowance too low: nothing signed, nothing sent, pending, one alert', async () => {
   const w = makeWorld({ allowance: USD / 2n });
   const result = await sendTopUp(w.deps, LOAN, 'auto');
   assertEquals(result, { status: 'pending', error: 'allowance_low' });
   assertEquals(w.chain.signed.size, 0);
   assertEquals(w.db.state, 'top_up_pending');
   assertEquals(w.alerts.pending, ['allowance_low']);
   await sendTopUp(w.deps, LOAN, 'retry');
   await sendTopUp(w.deps, LOAN, 'admin');
   assertEquals(w.alerts.pending.length, 1); // told once
});

Deno.test('reserve wallet empty: pending', async () => {
   const w = makeWorld({ balance: 0n });
   assertEquals(await sendTopUp(w.deps, LOAN, 'auto'), { status: 'pending', error: 'balance_low' });
   assertEquals(w.chain.signed.size, 0);
});

Deno.test('daily cap reached: nothing sent, pending, one alert; the hourly retry sends it once the cap allows', async () => {
   const w = makeWorld({ dailyCap: 20, usedToday: 19.5 });
   assertEquals(await sendTopUp(w.deps, LOAN, 'auto'), { status: 'pending', error: 'daily_cap' });
   assertEquals(w.chain.signed.size, 0);
   assertEquals(w.alerts.pending, ['daily_cap']);
   w.db.usedToday = 0;
   assertEquals((await sendTopUp(w.deps, LOAN, 'retry')).status, 'sent');
   assertEquals(w.chain.transfers.length, 1);
});

Deno.test('above the max per top-up: nothing sent', async () => {
   const w = makeWorld({ amount: 2.5 });
   assertEquals(await sendTopUp(w.deps, LOAN, 'auto'), { status: 'pending', error: 'over_max' });
   assertEquals(w.chain.signed.size, 0);
});

Deno.test('the server wallet is not the approved spender: nothing sent', async () => {
   const w = makeWorld();
   w.deps.chain.spender = () => Promise.resolve('0x00000000000000000000000000000000000000dd');
   assertEquals(await sendTopUp(w.deps, LOAN, 'auto'), { status: 'pending', error: 'spender_mismatch' });
   assertEquals(w.chain.signed.size, 0);
});

Deno.test('RPC down before the claim: pending, no attempt row, one alert', async () => {
   const w = makeWorld();
   w.deps.chain.allowance = () => Promise.reject(new Error('rpc down'));
   const result = await sendTopUp(w.deps, LOAN, 'auto');
   assertEquals(result, { status: 'pending', error: 'rpc' });
   assertEquals(w.db.attempts.length, 0);
   assertEquals(w.alerts.pending.length, 1);
});

Deno.test('the transfer would fail right now (dry run): nothing is claimed or signed', async () => {
   const w = makeWorld();
   w.chain.preflightError = 'execution reverted: ERC20: transfer amount exceeds allowance';
   const first = await sendTopUp(w.deps, LOAN, 'auto');
   assertEquals(first, { status: 'pending', error: 'preflight' });
   assertEquals(w.db.attempts.length, 0);
   assertEquals(w.chain.turnsOpen, 0);
   w.chain.preflightError = null;
   assertEquals((await sendTopUp(w.deps, LOAN, 'retry')).status, 'sent');
});

Deno.test('the server wallet is busy (a gas drip has the turn): nothing is claimed; the next run sends it', async () => {
   const w = makeWorld();
   w.chain.turnBusy = true;
   assertEquals(await sendTopUp(w.deps, LOAN, 'auto'), { status: 'pending', error: 'busy' });
   assertEquals(w.db.attempts.length, 0);
   assertEquals(w.alerts.pending.length, 0);
   w.chain.turnBusy = false;
   assertEquals((await sendTopUp(w.deps, LOAN, 'retry')).status, 'sent');
   assertEquals(w.chain.transfers.length, 1);
});

Deno.test('the lender wallet changed since the repayment: not sent, needs a person', async () => {
   const w = makeWorld();
   w.db.destinationChanged = true;
   const result = await sendTopUp(w.deps, LOAN, 'auto');
   assertEquals(result.status, 'needs_person');
   assertEquals(w.chain.signed.size, 0);
   assertEquals(w.alerts.pending.length, 1);
   assertEquals((await sendTopUp(w.deps, LOAN, 'retry')).status, 'needs_person');
   assertEquals((await sendTopUp(w.deps, LOAN, 'admin')).status, 'needs_person'); // only "Mark resolved by hand" clears it
   assertEquals(w.chain.signed.size, 0);
   assertEquals(w.alerts.pending.length, 1);
});

Deno.test('vault loan: the sent alert says so (someone must press Pay vault)', async () => {
   const w = makeWorld({ vault: true });
   await sendTopUp(w.deps, LOAN, 'auto');
   assertEquals(w.alerts.sent[0].vault, true);
});

Deno.test('absorbed / released / no discount: nothing to do', async () => {
   for (const state of ['absorbed', 'released', 'attached', 'void']) {
      const w = makeWorld();
      w.db.state = state;
      const result = await sendTopUp(w.deps, LOAN, 'admin');
      assertEquals(result.status, state === 'absorbed' || state === 'released' ? state : 'none');
      assertEquals(w.chain.signed.size, 0);
   }
   const none = makeWorld();
   none.deps.store.state = () => Promise.resolve(null);
   assertEquals((await sendTopUp(none.deps, LOAN, 'auto')).status, 'none');
});

Deno.test('two automatic calls at once: one transfer', async () => {
   const w = makeWorld();
   const results = await Promise.all([sendTopUp(w.deps, LOAN, 'auto'), sendTopUp(w.deps, LOAN, 'auto')]);
   assertEquals(w.chain.transfers.length, 1);
   assertEquals(results.filter((r) => r.status === 'sent').length, 1);
});

Deno.test('a store that throws never escapes sendTopUp', async () => {
   const w = makeWorld();
   w.deps.store.state = () => Promise.reject(new Error('database unreachable'));
   const result = await sendTopUp(w.deps, LOAN, 'auto');
   assertEquals(result.status, 'needs_check');
   assertEquals(w.chain.signed.size, 0);
});
