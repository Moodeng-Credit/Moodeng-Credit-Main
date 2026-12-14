import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { hmac } from 'https://esm.sh/@noble/hashes@1.8.0/hmac?target=deno';
import { sha256 } from 'https://esm.sh/@noble/hashes@1.8.0/sha2?target=deno';
import { keccak_256 } from 'https://esm.sh/@noble/hashes@1.8.0/sha3?target=deno';
import { etc, sign } from 'https://esm.sh/@noble/secp256k1@2.3.0?target=deno';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { needsPreKycGate } from '../_shared/preKycGate.ts';

const corsHeaders = {
   'Access-Control-Allow-Origin': '*',
   'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
   'Access-Control-Allow-Methods': 'POST, OPTIONS',
   'Content-Type': 'application/json'
};

const WORLD_ID_ACTION_ID = 'verify-borrower';
const DEFAULT_RP_SIGNATURE_TTL_SEC = 300;
const RP_SIGNATURE_MSG_VERSION = 1;
const ETHEREUM_MESSAGE_PREFIX = '\x19Ethereum Signed Message:\n';
const textEncoder = new TextEncoder();

type RpSignature = {
   sig: string;
   nonce: string;
   createdAt: number;
   expiresAt: number;
};

type WorldIdRequestBody = {
   type?: 'rp-signature' | 'verify';
   action?: string;
   proof?: Record<string, unknown>;
};

// Credentials that count as a verified borrower: Orb (Proof of Human) and a passport added in
// World App. Anything else World ID can prove (selfie check, mnc, ...) is weaker and rejected.
// The credential is read from the verified proof itself, never from what the browser claims.
const ACCEPTED_SCHEMA_IDS: Record<number, 'orb' | 'passport'> = { 1: 'orb', 9303: 'passport' };
const ACCEPTED_IDENTIFIERS: Record<string, 'orb' | 'passport'> = {
   proof_of_human: 'orb',
   orb: 'orb',
   passport: 'passport'
};

type CredentialCheck = { ok: true; credential: 'orb' | 'passport' | 'unknown'; nullifier?: string } | { ok: false; identifiers: string[] };

const checkCredential = (proof: Record<string, unknown>): CredentialCheck => {
   const responses = Array.isArray(proof.responses)
      ? (proof.responses.filter((item) => item && typeof item === 'object') as Record<string, unknown>[])
      : [];
   // No per-credential responses to inspect (unexpected for World ID 4): keep the old behaviour
   // and let the Developer Portal's verdict decide, but log it so we notice.
   if (responses.length === 0) {
      return { ok: true, credential: 'unknown' };
   }

   for (const item of responses) {
      const schemaId = typeof item.issuer_schema_id === 'number' ? item.issuer_schema_id : undefined;
      const identifier = typeof item.identifier === 'string' ? item.identifier : undefined;
      const credential = schemaId !== undefined ? ACCEPTED_SCHEMA_IDS[schemaId] : identifier ? ACCEPTED_IDENTIFIERS[identifier] : undefined;
      if (credential) {
         return { ok: true, credential, nullifier: typeof item.nullifier === 'string' ? item.nullifier : undefined };
      }
   }

   return {
      ok: false,
      identifiers: responses.map((item) => String(item.identifier ?? item.issuer_schema_id ?? 'unknown'))
   };
};

const errorResponse = (error: string, status: number, errorCode = 'SERVER_ERROR', details?: unknown) => {
   return new Response(JSON.stringify({ success: false, error, errorCode, details }), { status, headers: corsHeaders });
};

const successResponse = (body: Record<string, unknown>, status = 200) => {
   return new Response(JSON.stringify({ success: true, ...body }), { status, headers: corsHeaders });
};

const getRequiredEnv = (name: string, errorCode = 'WORLDID_CONFIG_MISSING') => {
   const value = Deno.env.get(name);

   if (!value) {
      throw Object.assign(new Error(`${name} is not configured`), { status: 500, errorCode });
   }

   return value;
};

const getAction = () => Deno.env.get('WORLD_ID_ACTION_ID') || Deno.env.get('VITE_WORLD_ID_ACTION_ID') || WORLD_ID_ACTION_ID;

const getWorldIdEnvironment = () => {
   const environment = Deno.env.get('WORLD_ID_ENVIRONMENT') || 'production';

   return environment === 'staging' ? 'staging' : 'production';
};

const getDeveloperPortalBaseUrl = () => {
   const configuredUrl = Deno.env.get('WORLD_ID_DEVELOPER_PORTAL_URL');

   if (configuredUrl) {
      return configuredUrl.replace(/\/$/, '');
   }

   return getWorldIdEnvironment() === 'staging' ? 'https://staging-developer.worldcoin.org' : 'https://developer.world.org';
};

const getEnvForWorldId = (base: string) => {
   const env = getWorldIdEnvironment();
   const suffix = env === 'staging' ? '_STAGING' : '_PROD';

   return Deno.env.get(`${base}${suffix}`) || Deno.env.get(base);
};

const getVerifyTarget = () => {
   return getEnvForWorldId('WORLD_ID_RP_ID') || Deno.env.get('WORLD_ID_APP_ID') || Deno.env.get('VITE_WORLD_ID_APP_ID');
};

etc.hmacSha256Sync = (key, ...msgs) => hmac(sha256, key, etc.concatBytes(...msgs));

const hashToField = (input: Uint8Array) => {
   const hash = BigInt(`0x${etc.bytesToHex(keccak_256(input))}`) >> 8n;

   return etc.hexToBytes(hash.toString(16).padStart(64, '0'));
};

const computeRpSignatureMessage = (nonceBytes: Uint8Array, createdAt: number, expiresAt: number, action?: string) => {
   const actionBytes = action === undefined ? undefined : hashToField(textEncoder.encode(action));
   const message = new Uint8Array(49 + (actionBytes?.length ?? 0));
   message[0] = RP_SIGNATURE_MSG_VERSION;
   message.set(nonceBytes, 1);

   const view = new DataView(message.buffer);
   view.setBigUint64(33, BigInt(createdAt), false);
   view.setBigUint64(41, BigInt(expiresAt), false);

   if (actionBytes) {
      message.set(actionBytes, 49);
   }

   return message;
};

const hashEthereumMessage = (message: Uint8Array) => {
   const prefix = textEncoder.encode(`${ETHEREUM_MESSAGE_PREFIX}${message.length}`);

   return keccak_256(etc.concatBytes(prefix, message));
};

const signRpRequest = (signingKeyHex: string, action?: string, ttl = DEFAULT_RP_SIGNATURE_TTL_SEC): RpSignature => {
   const keyHex = signingKeyHex.startsWith('0x') ? signingKeyHex.slice(2) : signingKeyHex;
   if (!/^[0-9a-fA-F]+$/.test(keyHex) || keyHex.length !== 64) {
      throw Object.assign(new Error('WORLD_ID_SIGNING_KEY must be a 32-byte hex private key'), {
         status: 500,
         errorCode: 'WORLDID_CONFIG_INVALID'
      });
   }

   const randomBytes = crypto.getRandomValues(new Uint8Array(32));
   const nonceBytes = hashToField(randomBytes);
   const createdAt = Math.floor(Date.now() / 1000);
   const expiresAt = createdAt + ttl;
   const message = computeRpSignatureMessage(nonceBytes, createdAt, expiresAt, action);
   const recSig = sign(hashEthereumMessage(message), etc.hexToBytes(keyHex));
   const compact = recSig.toCompactRawBytes();
   const sig65 = new Uint8Array(65);
   sig65.set(compact, 0);
   sig65[64] = recSig.recovery + 27;

   return {
      sig: `0x${etc.bytesToHex(sig65)}`,
      nonce: `0x${etc.bytesToHex(nonceBytes)}`,
      createdAt,
      expiresAt
   };
};

const extractNullifier = (proof: Record<string, unknown>, verifyRes: Record<string, unknown>) => {
   if (typeof verifyRes.nullifier === 'string') {
      return verifyRes.nullifier;
   }

   if (typeof proof.nullifier === 'string') {
      return proof.nullifier;
   }

   if (typeof proof.nullifier_hash === 'string') {
      return proof.nullifier_hash;
   }

   const responses = proof.responses;
   if (Array.isArray(responses)) {
      const response = responses.find((item) => item && typeof item === 'object' && 'nullifier' in item) as
         Record<string, unknown> | undefined;

      if (typeof response?.nullifier === 'string') {
         return response.nullifier;
      }
   }

   return null;
};

serve(async (req) => {
   if (req.method === 'OPTIONS') {
      return new Response('ok', { headers: corsHeaders });
   }

   try {
      const body = (await req.json()) as WorldIdRequestBody;
      const authHeader = req.headers.get('Authorization');

      if (!authHeader) {
         return errorResponse('Missing Authorization header', 401, 'AUTH_UNAUTHORIZED');
      }

      const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
         global: { headers: { Authorization: authHeader } }
      });

      const {
         data: { user },
         error: userError
      } = await supabase.auth.getUser();
      if (userError || !user) {
         return errorResponse('Invalid Authorization token', 401, 'AUTH_TOKEN_INVALID');
      }

      const action = getAction();
      if (body.action && body.action !== action) {
         return errorResponse('World ID action does not match server configuration', 400, 'WORLDID_INVALID_PROOF');
      }

      if (body.type === 'rp-signature') {
         // Check the face-check requirement (see the verify step) BEFORE World App opens, so nobody is
         // asked to approve in World App only to be refused afterwards.
         const faceClient = createClient(getRequiredEnv('SUPABASE_URL'), getRequiredEnv('SUPABASE_SERVICE_ROLE_KEY', 'SERVER_ERROR'));
         const { data: faceRow } = await faceClient.from('users').select('liveness_status, is_didit').eq('id', user.id).maybeSingle();
         const faceChecked =
            String(faceRow?.liveness_status ?? '').toUpperCase() === 'APPROVED' ||
            String(faceRow?.is_didit ?? '').toUpperCase() === 'ACTIVE';
         if (!faceChecked) {
            return errorResponse('Complete the face check on the Verify page first', 400, 'LIVENESS_REQUIRED');
         }
         // Pre-KYC gate: a new borrower meets the team (Messenger + intro call, approved after it) before
         // verifying — World ID too, not only Didit (create-didit-session enforces the same rule).
         if (await needsPreKycGate(faceClient, user.id)) {
            return errorResponse('Please meet the team before verifying.', 409, 'APPROVAL_REQUIRED');
         }

         const signingKey = getEnvForWorldId('WORLD_ID_SIGNING_KEY') || Deno.env.get('RP_SIGNING_KEY');
         if (!signingKey) {
            return errorResponse('WORLD_ID_SIGNING_KEY is not configured', 500, 'WORLDID_CONFIG_MISSING');
         }

         const rpId = getEnvForWorldId('WORLD_ID_RP_ID');
         if (!rpId) {
            return errorResponse('WORLD_ID_RP_ID is not configured', 500, 'WORLDID_CONFIG_MISSING');
         }
         const rpSignature = signRpRequest(signingKey, action);

         return successResponse({
            rp_context: {
               rp_id: rpId,
               nonce: rpSignature.nonce,
               created_at: rpSignature.createdAt,
               expires_at: rpSignature.expiresAt,
               signature: rpSignature.sig
            }
         });
      }

      const proof = (body.proof ?? body) as Record<string, unknown>;
      const verifyTarget = getVerifyTarget();

      if (!verifyTarget) {
         return errorResponse('WORLD_ID_RP_ID or WORLD_ID_APP_ID is not configured', 500, 'WORLDID_CONFIG_MISSING');
      }

      if (!proof || Object.keys(proof).length === 0) {
         return errorResponse('World ID proof is required', 400, 'WORLDID_INVALID_PROOF');
      }

      if (typeof proof.action === 'string' && proof.action !== action) {
         return errorResponse('World ID proof is for a different action', 400, 'WORLDID_INVALID_PROOF');
      }

      const credentialCheck = checkCredential(proof);
      if (!credentialCheck.ok) {
         console.warn('[verify-worldid] rejected credential', { userId: user.id, identifiers: credentialCheck.identifiers });
         return errorResponse(
            'This World ID credential is not accepted. Verify at an Orb or add a passport in World App.',
            400,
            'WORLDID_INVALID_LEVEL'
         );
      }

      const verifyResponse = await fetch(`${getDeveloperPortalBaseUrl()}/api/v4/verify/${verifyTarget}`, {
         method: 'POST',
         headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'moodeng-credit-supabase-edge-function'
         },
         body: JSON.stringify(proof)
      });
      const verifyRes = (await verifyResponse.json().catch(() => null)) as Record<string, unknown> | null;

      if (!verifyResponse.ok || !verifyRes?.success) {
         console.error('[verify-worldid] Developer Portal rejected proof', {
            userId: user.id,
            status: verifyResponse.status,
            code: verifyRes?.code,
            detail: verifyRes?.detail
         });
         return errorResponse('World ID verification failed', 400, 'WORLDID_VERIFICATION_FAILED', verifyRes);
      }

      const nullifierHash = credentialCheck.nullifier ?? extractNullifier(proof, verifyRes);
      if (!nullifierHash) {
         return errorResponse('World ID proof did not include a nullifier', 400, 'WORLDID_INVALID_PROOF', verifyRes);
      }

      const adminSupabase = createClient(getRequiredEnv('SUPABASE_URL'), getRequiredEnv('SUPABASE_SERVICE_ROLE_KEY', 'SERVER_ERROR'));

      // Orb and passport both mark the borrower World ID verified (is_world_id), which is what the
      // loan, cash-out and wallet gates already check. Both nullifiers go in the same UNIQUE
      // column, so one proof can't verify two accounts whichever credential it came from.
      const { data: existingUser, error: existingUserError } = await adminSupabase
         .from('users')
         .select('id')
         .eq('nullifier_hash', nullifierHash)
         .neq('id', user.id)
         .maybeSingle();

      if (existingUserError) {
         return errorResponse('Failed to check World ID usage', 500, 'DATABASE_ERROR', existingUserError);
      }

      if (existingUser) {
         return errorResponse('World ID already used', 400, 'WORLDID_ALREADY_USED');
      }

      // World ID only counts after a face check (the liveness pre-gate, or a full Didit ID check, which
      // includes one): that check's 1:N face search is what stops one person holding a Didit-verified
      // account AND a separate World ID account. The app runs it first on the Verify page, but World ID
      // can also be started from Security Settings, so it's enforced here.
      const { data: faceRow } = await adminSupabase.from('users').select('liveness_status, is_didit').eq('id', user.id).maybeSingle();
      const faceChecked =
         String(faceRow?.liveness_status ?? '').toUpperCase() === 'APPROVED' || String(faceRow?.is_didit ?? '').toUpperCase() === 'ACTIVE';
      if (!faceChecked) {
         return errorResponse('Complete the face check on the Verify page first', 400, 'LIVENESS_REQUIRED');
      }
      if (await needsPreKycGate(adminSupabase, user.id)) {
         return errorResponse('Please meet the team before verifying.', 409, 'APPROVAL_REQUIRED');
      }

      const { error: updateError } = await adminSupabase
         .from('users')
         .update({
            is_world_id: 'ACTIVE',
            nullifier_hash: nullifierHash
         })
         .eq('id', user.id);

      if (updateError) {
         // Another account claimed this nullifier between the check above and this write.
         if (updateError.code === '23505') {
            return errorResponse('World ID already used', 400, 'WORLDID_ALREADY_USED');
         }
         return errorResponse('Failed to update user', 500, 'USER_UPDATE_FAILED', updateError);
      }

      console.log('[verify-worldid] verified', { userId: user.id, credential: credentialCheck.credential });
      return successResponse({ nullifier_hash: nullifierHash, credential: credentialCheck.credential });
   } catch (error) {
      const status = typeof error === 'object' && error !== null && 'status' in error ? Number(error.status) : 500;
      const errorCode = typeof error === 'object' && error !== null && 'errorCode' in error ? String(error.errorCode) : 'SERVER_ERROR';
      const message = error instanceof Error ? error.message : 'Internal server error';

      return errorResponse(message, status, errorCode);
   }
});
