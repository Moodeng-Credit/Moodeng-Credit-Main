import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { draftApplicantAsk, sendApplicantAsk } from '../_shared/applicantAsk.ts';
import { readAsk } from '../_shared/applicantAskWords.ts';
import { askMissing } from '../_shared/askMissing.ts';
import { checkBetAnswer } from '../_shared/betExplain.ts';
import { tryMissing } from '../_shared/borrowerPapers.ts';
import { refreshChecks } from '../_shared/checkRefresh.ts';
import { postClaudeReads } from '../_shared/claudeReadsPost.ts';
import { readCoeBackfill, readCoeFor } from '../_shared/coeSalary.ts';
import { checkCronAuth } from '../_shared/cronAuth.ts';
import { postDiscord } from '../_shared/discord.ts';
import { postDuplicateAccount } from '../_shared/duplicateAccount.ts';
import { emailPapersDeps, emailPapersDry, processEmailPapers } from '../_shared/emailPapers.ts';
import { gamblingBenchText } from '../_shared/gamblingBenchText.ts';
import { backupGamblingPhotos, retryGamblingPhotos } from '../_shared/gamblingRetry.ts';
import { hearGateTry } from '../_shared/hearGate.ts';
import { runHeldAgain, wakeHeld } from '../_shared/heldAgain.ts';
import { paperTry } from '../_shared/paperTry.ts';
import { apart } from '../_shared/paperTryNet.ts';
import { numbersLookDry } from '../_shared/changedNumbers.ts';
import { dryPictures, incomeDocReadDry } from '../_shared/incomeDocDry.ts';
import { geminiKeyOf } from '../_shared/incomeDocPapers.ts';
import { payPapersFor } from '../_shared/incomeDocPapers.ts';
import {
   ackUnaskedProof,
   analyseIncomeDocument,
   askWhosePaper,
   backfillBorrowerQuestions,
   notifyIncomeDecision,
   payslipAskDry,
   payslipMonthDry,
   recheckIncomeNamesAfterId,
   recheckIncomeNamesFor,
   reviewWithAnswers
} from '../_shared/incomeDocs.ts';
import { tryInterview } from '../_shared/intakeInterviewTry.ts';
import { runLastCheck, startLastChecks } from '../_shared/lastCheck.ts';
import { lateLook, startLateLooks } from '../_shared/lateLooks.ts';
import { latePaperDeps, readLatePaper, startLatePaperPhotos, startOneLatePaper } from '../_shared/latePaperPhotos.ts';
import { readLatePapers } from '../_shared/latePapersRead.ts';
import { linkedSweep } from '../_shared/linkedAccounts.ts';
import { runLoanOffer } from '../_shared/loanOffer.ts';
import { tryPdfPassword } from '../_shared/lockedPdfAsk.ts';
import { tryChatPassword } from '../_shared/lockedPdfChat.ts';
import { openStoredPdfs } from '../_shared/lockedPdfs.ts';
import { idOutsideMarket } from '../_shared/marketCountry.ts';
import { checkPapersOnFile, formBalanceDry, linkNumbersDry, trySamplePapers } from '../_shared/paperChecksRun.ts';
import { runPaperNudge } from '../_shared/paperNudge.ts';
import { retryPapers, wakeClaudePapers } from '../_shared/paperRetry.ts';
import { payLandingBackfill, refreshPayLandingAfterRead, spendingSweep } from '../_shared/payLanding.ts';
import { tryPictureLook } from '../_shared/pictureKindTry.ts';
import { tryPicturePdfs } from '../_shared/picturePdfTry.ts';
import { preScreeningDaily } from '../_shared/preScreenDaily.ts';
import { wakeSignups } from '../_shared/preScreenCatchUp.ts';
import { gradePreScreening, notifyPreScreeningClaimed, preScreeningWeekly } from '../_shared/preScreening.ts';
import { evaluateFollowup, preScreeningSweep } from '../_shared/preScreeningAsk.ts';
import { applyPreScreeningDecision } from '../_shared/preScreeningDecision.ts';
import { readPrescreenPayslips } from '../_shared/prescreenPayslip.ts';
import { checkProofBets } from '../_shared/proofBets.ts';
import { gapsForPreScreening } from '../_shared/proofGaps.ts';
import { postBackOnBoard, postFundAnyway, postPapersWaiting, runProofGuard } from '../_shared/proofGuard.ts';
import { tellRequestRead } from '../_shared/requestRead.ts';
import {
   pingProofRequest,
   readProofAnswers,
   recheckProof,
   rereadProof,
   sendProofRequest,
   tryProofQuestions
} from '../_shared/proofRequests.ts';
import { tellAboutQuestions } from '../_shared/questionsNudge.ts';
import { trySettled } from '../_shared/settledInChat.ts';
import { tryReceiptBets } from '../_shared/receiptBets.ts';
import { secondListenOne, secondListenRun } from '../_shared/secondListener.ts';
import { postStatementCard } from '../_shared/statementCard.ts';
import { gamblingBench } from '../_shared/statementGambling.ts';
import { recheckDeps, recheckStatementPhotos, startOneRecheck, startStatementRecheck } from '../_shared/statementPhotoRecheck.ts';
import { statementBench } from '../_shared/statementRead.ts';
import { runStuckChats } from '../_shared/stuckChats.ts';
import { postStuckPeople } from '../_shared/stuckPeople.ts';
import { sendTelegramMessage } from '../_shared/telegram.ts';
import { regradeWithMain, videoRetry } from '../_shared/videoRetry.ts';
import { webPayAskRun } from '../_shared/webPayAskRun.ts';
import { streetKey } from './address.ts';

// KYC cross-check. Pulls every Didit KYC session (declined attempts too), stores the identity Didit
// extracted from the ID (name, DOB, ID number, address + geocode), compares every account against
// every other, and reports NEW findings to Discord #kyc and the Telegram fraud group.
//
// Findings (all between DIFFERENT accounts unless noted):
//   🔴 same_document        same ID number
//   🔴 same_person          same name + date of birth
//   🔴 same_address         same street line + RT/RW, or geocodes within 50 m
//   🔴 multiple_ids         ONE account submitted IDs with different ID numbers (tried somebody else's)
//   🔴 outside_market       the ID isn't from the Philippines or Indonesia (loans blocked by the DB)
//   🔴 didit_warning        Didit flagged a duplicate face / device / blocklist hit on the session
//   🟠 similar_address      street line ≥55% alike (OCR-tolerant) in the same NIK district; ≥72% + same RT/RW = 🔴
//   🟠 nearby_address       precise geocodes within 300 m
//   🟠 family_district      same surname + same NIK district (first 6 digits: province/city/kecamatan)
//
// Called on every Didit result by the kyc_cross_check_on_didit_change trigger with {} (posts only
// when there's something new), daily by pg_cron with {"report":"daily"} (always posts a summary), and
// on demand. Pass {"refetch":true} to re-pull every session, and
// {"dry":true} to preview findings without posting or marking them reported.

const corsHeaders = {
   'Access-Control-Allow-Origin': '*',
   'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-admin-token',
   'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const jsonResponse = (body: Record<string, unknown>, status = 200) =>
   new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAME_ADDRESS_M = 50;
const NEARBY_M = 300;
const PRECISE_GEO = new Set(['ROOFTOP', 'RANGE_INTERPOLATED']);
const SKIP_STATUSES = new Set(['Not Started']);

type Identity = {
   session_id: string;
   vendor_data: string | null;
   user_id: string | null;
   session_status: string | null;
   session_created_at: string | null;
   full_name: string | null;
   first_name: string | null;
   last_name: string | null;
   date_of_birth: string | null;
   document_type: string | null;
   document_number: string | null;
   issuing_state: string | null;
   address: string | null;
   formatted_address: string | null;
   latitude: number | null;
   longitude: number | null;
   geo_precision: string | null;
   nik_district: string | null;
   gender: string | null;
   marital_status: string | null;
   region: string | null;
   province: string | null;
   city: string | null;
   warnings: string[];
};

type Finding = {
   kind: string;
   severity: 'red' | 'orange';
   session_a: string;
   session_b: string | null;
   user_a: string | null;
   user_b: string | null;
   detail: string;
   distance_m: number | null;
};

const norm = (value: string | null | undefined) =>
   (value ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

const docKey = (value: string | null) => (value ?? '').replace(/[^0-9a-z]/gi, '').toUpperCase() || null;

// KTP OCR mangles street names ("Melati Indah Blok C.5/21" can come back as "Mellnlndahblok C V21"),
// so exact matching misses real households. Dice similarity over character bigrams of the compacted
// street line tolerates that: on real cards the same house scored about 0.6–0.9, unrelated streets
// 0.3 at most. Only applied within the same NIK district, which keeps "Jl. Raya …" lookalikes apart.
const SIMILAR_STREET = 0.55;
const SAME_STREET = 0.72;
const compactStreet = (address: string | null) => norm(address?.split(',')[0]).replace(/ /g, '');
const rtRwOf = (address: string | null) =>
   address
      ?.split(',')
      .slice(1, 3)
      .map((p) => p.trim())
      .find((p) => /^\d{1,3}\s*\/\s*\d{1,3}$/.test(p))
      ?.replace(/\s/g, '') ?? null;
const streetSimilarity = (a: string, b: string) => {
   if (a.length < 8 || b.length < 8) return 0;
   const grams = (t: string) => {
      const counts = new Map<string, number>();
      for (let i = 0; i < t.length - 1; i++) counts.set(t.slice(i, i + 2), (counts.get(t.slice(i, i + 2)) ?? 0) + 1);
      return counts;
   };
   const ga = grams(a);
   const gb = grams(b);
   let shared = 0;
   for (const [g, n] of ga) shared += Math.min(n, gb.get(g) ?? 0);
   return (2 * shared) / (a.length - 1 + (b.length - 1));
};

const distanceM = (a: Identity, b: Identity) => {
   if (a.latitude == null || a.longitude == null || b.latitude == null || b.longitude == null) return null;
   const rad = Math.PI / 180;
   const dLat = (b.latitude - a.latitude) * rad;
   const dLng = (b.longitude - a.longitude) * rad;
   const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
   return Math.round(2 * 6371000 * Math.asin(Math.sqrt(h)));
};

// deno-lint-ignore no-explicit-any
const collectWarnings = (decision: any): string[] => {
   const codes = new Set<string>();
   // deno-lint-ignore no-explicit-any
   const visit = (list: any) => {
      if (!Array.isArray(list)) return;
      for (const item of list) {
         // deno-lint-ignore no-explicit-any
         for (const w of (item?.warnings ?? []) as any[]) {
            const code = typeof w === 'string' ? w : (w?.risk ?? w?.code);
            if (typeof code === 'string') codes.add(code);
         }
      }
   };
   for (const key of ['id_verifications', 'face_matches', 'liveness_checks', 'ip_analyses', 'nfc_verifications']) visit(decision?.[key]);
   return [...codes];
};

// Google's address parts from Didit's address lookup: level 1 = region ("Cagayan Valley"),
// level 2 = province ("Nueva Vizcaya"), locality = city. Feeds Admin → Borrower profile.
// deno-lint-ignore no-explicit-any
const addressPart = (parsed: any, type: string): string | null => {
   // deno-lint-ignore no-explicit-any
   const part = (parsed?.raw_results?.address_components ?? []).find((c: any) => Array.isArray(c?.types) && c.types.includes(type));
   return typeof part?.long_name === 'string' && part.long_name.trim() ? part.long_name.trim() : null;
};

// deno-lint-ignore no-explicit-any
const toIdentity = (decision: any, userIds: Set<string>): Identity => {
   const iv = decision?.id_verifications?.[0] ?? null;
   const parsed = iv?.parsed_address ?? null;
   const location = parsed?.raw_results?.geometry?.location ?? null;
   const docNumber = docKey(iv?.document_number ?? iv?.personal_number ?? null);
   const vendorData = typeof decision?.vendor_data === 'string' ? decision.vendor_data : null;
   return {
      session_id: decision.session_id,
      vendor_data: vendorData,
      user_id: vendorData && UUID_RE.test(vendorData) && userIds.has(vendorData) ? vendorData : null,
      session_status: decision?.status ?? null,
      session_created_at: decision?.created_at ?? null,
      full_name: iv?.full_name ?? null,
      first_name: iv?.first_name ?? null,
      // Didit writes "N/A" when the ID has a single name (common on Indonesian KTPs).
      last_name: iv?.last_name && !/^n\/?a$/i.test(iv.last_name.trim()) ? iv.last_name : null,
      date_of_birth: iv?.date_of_birth ?? null,
      document_type: iv?.document_type ?? null,
      document_number: docNumber,
      issuing_state: iv?.issuing_state ?? null,
      address: iv?.address ?? null,
      formatted_address: iv?.formatted_address ?? parsed?.formatted_address ?? null,
      latitude: typeof location?.lat === 'number' ? location.lat : null,
      longitude: typeof location?.lng === 'number' ? location.lng : null,
      geo_precision: parsed?.raw_results?.geometry?.location_type ?? null,
      nik_district: iv?.issuing_state === 'IDN' && docNumber && /^\d{16}$/.test(docNumber) ? docNumber.slice(0, 6) : null,
      gender: typeof iv?.gender === 'string' && /^[MF]/i.test(iv.gender) ? iv.gender.slice(0, 1).toUpperCase() : null,
      marital_status: typeof iv?.marital_status === 'string' && iv.marital_status.trim() ? iv.marital_status.trim() : null,
      region: addressPart(parsed, 'administrative_area_level_1') ?? (typeof parsed?.region === 'string' ? parsed.region : null),
      province: addressPart(parsed, 'administrative_area_level_2'),
      city: addressPart(parsed, 'locality'),
      warnings: collectWarnings(decision)
   };
};

const findMatches = (identities: Identity[]): Finding[] => {
   const findings: Finding[] = [];
   const owner = (i: Identity) => i.user_id ?? i.vendor_data ?? i.session_id;
   const withDocs = identities.filter((i) => i.document_number || i.address || i.full_name);

   // ID from outside the Philippines and Indonesia: loans are blocked by the DB (marketCountry.ts); say so once.
   for (const i of identities) {
      if (!idOutsideMarket(i.issuing_state)) continue;
      findings.push({
         kind: 'outside_market',
         severity: 'red',
         session_a: i.session_id,
         session_b: null,
         user_a: i.user_id,
         user_b: null,
         detail: `ID from ${i.issuing_state}${i.document_type ? ` (${i.document_type})` : ''}, not the Philippines or Indonesia — they can't request a loan with it`,
         distance_m: null
      });
   }

   for (const i of identities) {
      const flagged = i.warnings.filter((w) => /DUPLICATED|BLOCKLIST/i.test(w));
      if (flagged.length) {
         findings.push({
            kind: 'didit_warning',
            severity: 'red',
            session_a: i.session_id,
            session_b: null,
            user_a: i.user_id,
            user_b: null,
            detail: `Didit flagged: ${flagged.join(', ')}`,
            distance_m: null
         });
      }
   }

   for (let x = 0; x < withDocs.length; x++) {
      for (let y = x + 1; y < withDocs.length; y++) {
         // Order each pair by session id so the unique index dedupes it across runs.
         const [a, b] = withDocs[x].session_id < withDocs[y].session_id ? [withDocs[x], withDocs[y]] : [withDocs[y], withDocs[x]];
         const base = { session_a: a.session_id, session_b: b.session_id, user_a: a.user_id, user_b: b.user_id };

         if (owner(a) === owner(b)) {
            // Same account: only interesting if it tried more than one identity.
            if (a.document_number && b.document_number && a.document_number !== b.document_number) {
               findings.push({
                  ...base,
                  kind: 'multiple_ids',
                  severity: 'red',
                  detail: `One account submitted two different IDs: ${a.full_name ?? '?'} and ${b.full_name ?? '?'}`,
                  distance_m: null
               });
            }
            continue;
         }

         if (a.document_number && a.document_number === b.document_number) {
            findings.push({
               ...base,
               kind: 'same_document',
               severity: 'red',
               detail: `Same ID number (${a.full_name ?? '?'})`,
               distance_m: null
            });
         }
         if (a.full_name && a.date_of_birth && norm(a.full_name) === norm(b.full_name) && a.date_of_birth === b.date_of_birth) {
            findings.push({
               ...base,
               kind: 'same_person',
               severity: 'red',
               detail: `Same name + date of birth: ${a.full_name}, ${a.date_of_birth}`,
               distance_m: null
            });
         }

         const precise = PRECISE_GEO.has(a.geo_precision ?? '') && PRECISE_GEO.has(b.geo_precision ?? '');
         const meters = precise ? distanceM(a, b) : null;
         const sameStreet = streetKey(a.address) !== null && streetKey(a.address) === streetKey(b.address);
         if (sameStreet || (meters !== null && meters <= SAME_ADDRESS_M)) {
            findings.push({
               ...base,
               kind: 'same_address',
               severity: 'red',
               detail: `Same address: ${a.address ?? a.formatted_address ?? '?'}`,
               distance_m: meters
            });
         } else if (
            a.nik_district &&
            a.nik_district === b.nik_district &&
            streetSimilarity(compactStreet(a.address), compactStreet(b.address)) >= SIMILAR_STREET
         ) {
            const score = streetSimilarity(compactStreet(a.address), compactStreet(b.address));
            const rtA = rtRwOf(a.address);
            const rtB = rtRwOf(b.address);
            const sameHouse = score >= SAME_STREET && (!rtA || !rtB || rtA === rtB);
            findings.push({
               ...base,
               kind: sameHouse ? 'same_address' : 'similar_address',
               severity: sameHouse ? 'red' : 'orange',
               detail: `${sameHouse ? 'Same address' : 'Very similar address'} (${Math.round(score * 100)}% match, same district): ${a.address ?? '?'} / ${b.address ?? '?'}`,
               distance_m: meters
            });
         } else if (meters !== null && meters <= NEARBY_M) {
            findings.push({
               ...base,
               kind: 'nearby_address',
               severity: 'orange',
               detail: `Addresses ${meters} m apart: ${a.formatted_address ?? a.address ?? '?'} / ${b.formatted_address ?? b.address ?? '?'}`,
               distance_m: meters
            });
         }

         const surnameA = norm(a.last_name);
         if (a.nik_district && a.nik_district === b.nik_district && surnameA.length >= 3 && surnameA === norm(b.last_name)) {
            findings.push({
               ...base,
               kind: 'family_district',
               severity: 'orange',
               detail: `Same surname "${a.last_name}" in the same district (NIK ${a.nik_district}…)`,
               distance_m: null
            });
         }
      }
   }
   return findings;
};

const handle = async (req: Request): Promise<Response> => {
   if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
   if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

   const auth = checkCronAuth(req, Deno.env.get('ADMIN_API_TOKEN'), corsHeaders);
   if (!auth.ok) return auth.response;

   const body = (await req.json().catch(() => ({}))) as {
      report?: string;
      refetch?: boolean;
      dry?: boolean;
      income_doc?: string;
      statement_card?: string;
      payslip_dry?: string;
      ask_only?: boolean;
      /** An income_documents id, or { files: [{ mime, base64 }] }. */
      income_doc_read_dry?: unknown;
      /** The look for changed numbers on the pictures of one paper, always dry (_shared/changedNumbers.ts). */
      numbers_look_dry?: unknown;
      /** One made-up paper through the whole flow, nothing kept (_shared/paperTry.ts). */
      paper_try?: unknown;
      prescreen_payslip?: string;
      photos?: unknown[];
      keep?: boolean;
      income_decision?: string;
      income_answers?: string;
      income_questions?: string;
      income_whose_paper?: string;
      income_names?: unknown;
      sample_papers?: { ids?: unknown };
      /** Copies off proof links of the last so many days whose numbers do not follow, or look changed (_shared/paperChecksRun.ts). Read only. */
      link_numbers_dry?: unknown;
      /** The same for papers sent on the form: which would lose or keep their balance flag today. Read only. */
      form_balance_dry?: unknown;
      paper_checks?: { user?: unknown; ids?: unknown; before?: unknown; limit?: unknown; days?: unknown };
      income_card?: { chat?: string; message?: number };
      proof_request?: string;
      proof_request_send?: string;
      applicant_ask?: string;
      id?: string;
      ask?: unknown;
      by?: string;
      proof_answers?: string;
      /** An email_paper_pickups id: papers a borrower emailed (emailPapers.ts). */
      email_papers?: string;
      /** A Message-ID: what would happen with that email. Writes nothing. */
      email_papers_dry?: string;
      bet_explain_try?: string;
      proof_questions_try?: string;
      asks?: unknown;
      proof_guard?: boolean;
      /** A loan id: the last check of a request that waits on papers they sent back (lastCheck.ts). */
      last_check?: string;
      paper_nudge?: boolean;
      paper_questions_tell?: boolean;
      settled_try?: string[];
      more_asks_try?: number;
      proof_recheck?: string;
      /** A proof link with something still missing: the app asks again by itself (askMissing.ts). "dry": true = the words only. */
      proof_ask_missing?: string;
      /** A link that asks for a screenshot of one "Web Pay" payment (webPayAskRun.ts). "dry": true = who and the words only. */
      web_pay_ask?: boolean;
      /** People whose newest history was not looked at for "the account they spend from" (payLanding.ts spendingSweep). "ids" = only these, "dry": true = only shows it. */
      spending_sweep?: boolean;
      /** Betting in a proof link's files, again (proofBets.ts); only shows it unless "dry": false. */
      proof_bets?: string;
      /** A photo in income-docs: the betting look a Messenger receipt gets (receiptBets.ts). Saves and sends nothing. */
      receipt_bets_try?: string;
      /** Saved files as "bucket/path": what the drawn-picture look says and how long it takes (pictureKindTry.ts). Reads only. */
      picture_look_try?: unknown;
      picture_pdf_try?: unknown;
      /** With proof_recheck: skip Gemini, to test the backup AI. */
      backup?: boolean;
      refresh_checks?: boolean;
      proof_fund_anyway?: string;
      proof_back_on_board?: string;
      papers_waiting?: string;
      request_up?: string;
      request_needs?: string;
      pay_landing_backfill?: boolean;
      after?: string;
      prescreen?: string;
      prescreen_claimed?: string;
      prescreen_decided?: string;
      prescreen_weekly?: boolean;
      prescreen_sweep?: boolean;
      video_retry?: boolean;
      paper_retry?: boolean;
      claude_wake?: boolean;
      claude_reads_post?: boolean;
      /** 'run', or one pre-screening id. */
      second_listen?: string;
      goal_check?: string;
      /** A pre_screenings id that used up its grading tries: saved as "no score", and the team gets its card. */
      prescreen_gave_up?: string;
      hear_gate?: string;
      /** A pre_screenings id: "That's not right, let me explain" tried on their papers. Writes nothing. */
      interview_try?: string;
      say?: unknown;
      open?: unknown;
      locale?: unknown;
      prescreen_main_retry?: string;
      prescreen_late?: string;
      prescreen_gambling_retry?: string;
      /** 'run', or one borrower_statements id: its history photos nobody checked for betting (statementPhotoRecheck.ts). */
      statement_photo_recheck?: string;
      /** 'run', or one income_documents or proof_requests id: the same for its photos (latePaperPhotos.ts). */
      late_paper_photos?: unknown;
      /** 'run', or one income_documents id: its photos whose look for "SAMPLE" or garbled print got no answer (lateLooks.ts). */
      late_looks?: unknown;
      /** With one of these two: the next photos of a paper a run just read some of. */
      again?: boolean;
      /** With one of these two and an id: start it and answer at once. */
      start?: boolean;
      prescreen_held?: string;
      clean_for_loan?: string;
      /** With prescreen_gambling_retry: read by the backup reader instead of Gemini. */
      backup_reader?: boolean;
      proof_gaps?: string;
      prescreen_daily?: boolean;
      /** 'post': who is stuck, on what and whose move (_shared/stuckPeople.ts). */
      stuck_people?: string;
      /** With stuck_people: the scheduled run, once per Bangkok day. */
      daily?: boolean;
      prescreen_followup_read?: string;
      pdf_password_try?: string;
      pdf_password_user?: string;
      pdf_open_stored?: string;
      text?: string;
      linked_sweep?: boolean;
      dup_account?: number | string;
      quiet?: boolean;
      coe_read?: string;
      income_doc_papers?: string;
      force?: boolean;
      limit?: number;
      gambling_bench?: boolean;
      /** With gambling_bench: read the photos with DeepSeek's text reader instead (gamblingBenchText.ts). Test only. */
      reader?: string;
      statement_bench?: { bucket?: unknown; path?: unknown; max_pages?: unknown; timeout_ms?: unknown };
      ids?: string[];
   };

   // Pre-screening rides here too: {"prescreen": id} = the clips are in, grade them;
   // {"prescreen_claimed": id} = that person signed up. See _shared/preScreening.ts.
   // Monday cron: how often the AI agreed with the team's ✅ / ❌ last week.
   // The gambling check run again over past applicants (telegram_bot_settings.gambling_benchmark). Writes nothing.
   // How long the statement reader takes on one stored file at a given page limit. Writes nothing.
   if (body.statement_bench && typeof body.statement_bench === 'object') {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await statementBench(svc, Deno.env.get('DEEPSEEK_API_KEY'), body.statement_bench));
   }
   if (body.gambling_bench === true) {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const ids = Array.isArray(body.ids) ? body.ids.filter((x) => typeof x === 'string' && UUID_RE.test(x)) : null;
      if (typeof body.reader === 'string')
         return jsonResponse(await gamblingBenchText(svc, Deno.env.get('DEEPSEEK_API_KEY'), body.reader, ids));
      // In the log one line per case as it ends, so a run that is stopped half way keeps what it has.
      const bench = gamblingBench(svc, ids, ({ bet, ...r }) =>
         console.log(`[gamblingBench] ${JSON.stringify({ ...r, php: bet?.php ?? null })}`)
      );
      if (body.start === true && typeof EdgeRuntime !== 'undefined') {
         EdgeRuntime.waitUntil(
            bench.then(
               (r) => console.log(`[gamblingBench] score ${JSON.stringify('score' in r ? r.score : r)}`),
               (err) => console.error('[gamblingBench] failed', err instanceof Error ? err.message : err)
            )
         );
         return jsonResponse({ ok: true, started: true });
      }
      return jsonResponse(await bench);
   }
   if (body.prescreen_weekly === true) {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await preScreeningWeekly(svc));
   }
   // Every 30 min (cron prescreen-sweep): nudge people who haven't answered the follow-up questions,
   // remind the team about cards still without ✅/❌. {"dry": true} = say what it would do.
   // New accounts linked to rejected / ghosted / overdue ones (every 30 min; "dry": true previews).
   // Two accounts, one person: the sign-up card showed, or they tapped "This isn't me" (my_other_account /
   // duplicate_account_not_me call this with the duplicate_account_events id). One line to the admin chat.
   if (body.dup_account !== undefined) {
      const eventId = Number(body.dup_account);
      if (!Number.isInteger(eventId) || eventId <= 0) return jsonResponse({ error: 'bad dup_account id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await postDuplicateAccount(svc, eventId, { dry: body.dry === true }));
   }
   if (body.linked_sweep === true) {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await linkedSweep(svc, { dry: body.dry === true }));
   }
   // 03:30 Bangkok (cron prescreen-daily): who from the last 24 hours nobody decided yet. {"dry": true} = text only.
   if (body.prescreen_daily === true) {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await preScreeningDaily(svc, { dry: body.dry === true }));
   }
   // 09:10 Bangkok (cron stuck-people-daily): who is stuck, on what and whose move, to the team's Telegram group
   // (_shared/stuckPeople.ts, docs/STUCK_PEOPLE.md). {"dry": true} = return the text, send nothing. Messages no borrower.
   if (body.stuck_people !== undefined) {
      if (body.stuck_people !== 'post' && body.stuck_people !== 'read')
         return jsonResponse({ error: 'stuck_people must be "post" or "read"' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      // Every 10 minutes (cron stuck-chats-10min): read the chats with something new, say what is missing (stuckChats.ts).
      if (body.stuck_people === 'read') {
         const ids = Array.isArray(body.ids)
            ? body.ids.filter((x: unknown): x is string => typeof x === 'string' && UUID_RE.test(x))
            : undefined;
         const run = runStuckChats(svc, { dry: body.dry === true, ids });
         if (body.start === true && typeof EdgeRuntime !== 'undefined') {
            EdgeRuntime.waitUntil(run.then((r) => console.log(`[stuck chats] ${JSON.stringify({ ...r, people: undefined })}`)));
            return jsonResponse({ ok: true, started: true });
         }
         return jsonResponse(await run);
      }
      return jsonResponse(await postStuckPeople(svc, { dry: body.dry === true, daily: body.daily === true }));
   }
   // ~75 s after a follow-up reply on Messenger (sendpulse-events): read the round (preScreenLoop.ts).
   if (typeof body.prescreen_followup_read === 'string') {
      if (!UUID_RE.test(body.prescreen_followup_read)) return jsonResponse({ error: 'bad id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await evaluateFollowup(svc, body.prescreen_followup_read));
   }
   // A reply after the 🔒 locked-PDF ask (sendpulse-events via lockedPdfAsk.copyUnlockReply): try it as the password.
   if (typeof body.pdf_password_try === 'string') {
      if (!UUID_RE.test(body.pdf_password_try)) return jsonResponse({ error: 'bad id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await tryPdfPassword(svc, body.pdf_password_try, String(body.text ?? '')));
   }
   // A password typed in the chat, asked or not, tried on every locked PDF of theirs that waits (lockedPdfChat.ts).
   if (typeof body.pdf_password_user === 'string') {
      if (!UUID_RE.test(body.pdf_password_user)) return jsonResponse({ error: 'bad id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(
         await tryChatPassword(
            svc,
            body.pdf_password_user,
            String(body.text ?? ''),
            { reread: (id) => rereadProof(svc, id) },
            body.quiet === true
         )
      );
   }
   // One person's PDFs sent before lockedPdfs.ts existed: {"pdf_open_stored": "<user id>"}. Opens what the published
   // rule or a password from their chat opens, saves the copies, reads an opened proof link again. Messages no borrower.
   if (typeof body.pdf_open_stored === 'string') {
      if (!UUID_RE.test(body.pdf_open_stored)) return jsonResponse({ error: 'bad id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const done = await openStoredPdfs(svc, body.pdf_open_stored);
      for (const id of done.proofs) await rereadProof(svc, id);
      return jsonResponse({ ...done });
   }
   // What exactly is missing from one pre-screening's proof (proofGaps.ts), read-only: {"proof_gaps": "<id>"}.
   if (typeof body.proof_gaps === 'string') {
      if (!UUID_RE.test(body.proof_gaps)) return jsonResponse({ error: 'bad id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const { data } = await svc
         .from('pre_screenings')
         .select('name, user_id, intake_reads, grade')
         .eq('id', body.proof_gaps)
         .maybeSingle();
      if (!data) return jsonResponse({ error: 'not found' }, 404);
      const row = data as { name: string; user_id: string | null; intake_reads: Record<string, never> | null; grade: never };
      const market = row.user_id
         ? (((await svc.from('users').select('market').eq('id', row.user_id).maybeSingle()).data as { market?: string } | null)?.market ??
           null)
         : null;
      return jsonResponse({ gaps: gapsForPreScreening(row, { market }) });
   }
   if (body.prescreen_sweep === true) {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await preScreeningSweep(svc, { dry: body.dry === true }));
   }
   // Videos our AI could not read, tried again (_shared/videoRetry.ts; the sweep above starts it). {"dry": true} = say
   // what it would do. "prescreen_main_retry": one pre-screening the backup AI graded, read by the main AI.
   if (body.video_retry === true) {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await videoRetry(svc, { dry: body.dry === true }));
   }
   // Papers our AI could not read, read again (_shared/paperRetry.ts; the sweep starts it). {"dry": true} = say what it would do.
   if (body.paper_retry === true) {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await retryPapers(svc, { dry: body.dry === true }));
   }
   // Claude's batch has answered the papers that waited for it (_shared/claudeLine.ts): read them now. {"dry": true} = only count.
   if (body.claude_wake === true) {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      // And the sign-ups that wait for their score (_shared/signupGrader.ts): each is graded in a call of its own.
      const signups = await wakeSignups(svc, { dry: body.dry === true });
      // And the people whose red-flag check waited (_shared/heldAgain.ts wakeHeld): the check runs again, each in a call of its own.
      const checks = await wakeHeld(svc, { dry: body.dry === true });
      return jsonResponse({ ...(await wakeClaudePapers(svc, { dry: body.dry === true })), ...signups, ...checks });
   }
   // Claude's batch has saved its suggestions: each goes to the team as one post (_shared/claudeReadsPost.ts). {"dry": true} = only count.
   if (body.claude_reads_post === true) {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await postClaudeReads(svc, { dry: body.dry === true }));
   }
   if (typeof body.prescreen_main_retry === 'string') {
      if (!UUID_RE.test(body.prescreen_main_retry)) return jsonResponse({ error: 'bad id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await regradeWithMain(svc, body.prescreen_main_retry));
   }
   // The sound check tried on one person's saved recordings (_shared/hearGate.ts). Says what it would say; saves nothing.
   if (typeof body.hear_gate === 'string') {
      if (!UUID_RE.test(body.hear_gate)) return jsonResponse({ error: 'bad id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await hearGateTry(svc, body.hear_gate));
   }
   // A second AI listens to the recorded answers, for the team only (_shared/secondListener.ts; the sweep starts it).
   // "run" = who was graded lately, or one id. {"dry": true} = show it, save nothing.
   if (typeof body.second_listen === 'string') {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const dry = body.dry === true;
      if (body.second_listen === 'run') return jsonResponse(await secondListenRun(svc, { dry }));
      if (!UUID_RE.test(body.second_listen)) return jsonResponse({ error: 'bad id' }, 400);
      return jsonResponse(await secondListenOne(svc, body.second_listen, { dry }));
   }
   // A sign-up that used up its grading tries (_shared/preScreenCatchUp.ts noScoreCards): saved as "no score" and the team gets its card.
   // Nothing is loaded and no AI is asked. {"dry": true} = say what would be saved and the card's first line, for any sign-up; writes nothing.
   if (typeof body.prescreen_gave_up === 'string') {
      if (!UUID_RE.test(body.prescreen_gave_up)) return jsonResponse({ error: 'bad id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await gradePreScreening(svc, body.prescreen_gave_up, Deno.env.get('DEEPSEEK_API_KEY'), { gaveUp: true, dry: body.dry === true }));
   }
   // One past person graded by goals (_shared/goalCheck.ts) next to the grade they have. Always dry: nothing is saved,
   // posted or sent. Costs one grade.
   if (typeof body.goal_check === 'string') {
      if (!UUID_RE.test(body.goal_check)) return jsonResponse({ error: 'bad id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await gradePreScreening(svc, body.goal_check, Deno.env.get('DEEPSEEK_API_KEY'), { tryGoals: true }));
   }
   // "That's not right, let me explain" (_shared/intakeInterviewTry.ts) on one past person's papers with the real AI:
   // {"say": ["…", "…"]}, or {"open": true} for the open question. Always dry: nothing is saved, posted or sent.
   if (typeof body.interview_try === 'string') {
      if (!UUID_RE.test(body.interview_try)) return jsonResponse({ error: 'bad id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await tryInterview(svc, body.interview_try, body));
   }
   // Papers one person sent after applying: the gambling check and the score (_shared/latePapersRead.ts; the sweep
   // starts it). Nobody is turned down or approved. {"dry": true} = work it out and say it; nothing is saved or posted.
   if (typeof body.prescreen_late === 'string') {
      if (!UUID_RE.test(body.prescreen_late)) return jsonResponse({ error: 'bad id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const read = await readLatePapers(svc, body.prescreen_late, { dry: body.dry === true });
      if (read.saved) void refreshPayLandingAfterRead(svc, 'pre_screenings', body.prescreen_late);
      return jsonResponse(read);
   }
   // The automatic check run again for someone our own failure held (_shared/heldAgain.ts; the sweep starts it). Same
   // rules as the first time. {"dry": true} = who it is and what stops them; nothing is asked, saved or decided.
   if (typeof body.prescreen_held === 'string') {
      if (!UUID_RE.test(body.prescreen_held)) return jsonResponse({ error: 'bad id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await runHeldAgain(svc, body.prescreen_held, { dry: body.dry === true }));
   }
   // Everything is in and nothing is odd: the team is told once, with "Approve for loan" (_shared/loanOffer.ts; the sweep
   // starts it). {"dry": true} = what the rule says about them; nothing is checked, saved or posted.
   if (typeof body.clean_for_loan === 'string') {
      if (!UUID_RE.test(body.clean_for_loan)) return jsonResponse({ error: 'bad id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await runLoanOffer(svc, body.clean_for_loan, { dry: body.dry === true }));
   }
   // "Ask them" on New applicants → Approve or reject (_shared/applicantAsk.ts). loan-weekly-digest checked who is asking.
   // {"applicant_ask": "draft", "id"} = the question we would ask; saves and sends nothing.
   // {"applicant_ask": "send", "id", "ask": {en, local, kind} | null, "by"} = saves it and sends their link.
   if (typeof body.applicant_ask === 'string') {
      if (!UUID_RE.test(body.id ?? '')) return jsonResponse({ error: 'bad id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      if (body.applicant_ask === 'draft') return jsonResponse(await draftApplicantAsk(svc, body.id!));
      if (body.applicant_ask !== 'send') return jsonResponse({ error: 'draft or send' }, 400);
      const ask = body.ask == null ? null : readAsk(body.ask);
      if (body.ask != null && !ask) return jsonResponse({ ok: false, why: 'Write the question first.' });
      return jsonResponse(await sendApplicantAsk(svc, body.id!, ask, body.by?.trim().slice(0, 60) || 'the team'));
   }
   // One person's photos the gambling check could not read, read again (_shared/gamblingRetry.ts; the sweep starts it).
   // Nobody is turned down or approved, the score stays. {"dry": true} = read and say it; nothing is saved or posted.
   // {"backup_reader": true} = by the backup reader (_shared/gamblingBackup.ts), for what Gemini could not read.
   if (typeof body.prescreen_gambling_retry === 'string') {
      if (!UUID_RE.test(body.prescreen_gambling_retry)) return jsonResponse({ error: 'bad id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(
         await (body.backup_reader === true ? backupGamblingPhotos : retryGamblingPhotos)(svc, body.prescreen_gambling_retry, {
            dry: body.dry === true
         })
      );
   }
   // History photos nobody checked for betting, checked now (_shared/statementPhotoRecheck.ts; the sweep starts it).
   // Nobody is turned down, held or messaged; only the photo's mark is written. "run" = what the sweep does.
   // {"dry": true} = read and say it; nothing is saved or posted. {"start": true} = start it and answer at once.
   if (typeof body.statement_photo_recheck === 'string') {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const dry = body.dry === true;
      if (body.statement_photo_recheck === 'run') return jsonResponse({ started: await startStatementRecheck(svc, { dry }) });
      if (!UUID_RE.test(body.statement_photo_recheck)) return jsonResponse({ error: 'bad id' }, 400);
      if (body.start === true && !dry) return jsonResponse(await startOneRecheck(recheckDeps(svc), body.statement_photo_recheck));
      return jsonResponse(
         await recheckStatementPhotos(recheckDeps(svc), body.statement_photo_recheck, { dry, again: body.again === true })
      );
   }
   // Photos on proof of income and proof links nobody checked for betting, checked now (_shared/latePaperPhotos.ts; the
   // sweep starts it). Nobody is turned down, held or messaged and the paper itself is not changed. "run", "dry" and
   // "start" as above. Anything else under this name is refused here: further down the call would run the ID cross-check.
   if (body.late_paper_photos !== undefined) {
      const id = body.late_paper_photos;
      if (typeof id !== 'string' || (id !== 'run' && !UUID_RE.test(id))) return jsonResponse({ error: 'bad id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const dry = body.dry === true;
      if (id === 'run') return jsonResponse({ started: await startLatePaperPhotos(svc, { dry }) });
      if (body.start === true && !dry) return jsonResponse(await startOneLatePaper(latePaperDeps(svc), id));
      return jsonResponse(await readLatePaper(latePaperDeps(svc), id, { dry, again: body.again === true }));
   }
   // Looks at a paper's photos that got no answer when it was read, made again (_shared/lateLooks.ts; the sweep starts it). Nothing is decided
   // and nobody but the team is told. Anything else under this name is refused here, as above.
   if (body.late_looks !== undefined) {
      const id = body.late_looks;
      if (typeof id !== 'string' || (id !== 'run' && !UUID_RE.test(id))) return jsonResponse({ error: 'bad id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const dry = body.dry === true;
      return jsonResponse(id === 'run' ? { started: await startLateLooks(svc, { dry }) } : await lateLook(svc, id, { dry }));
   }
   // The salary on a COE the grader scored 9+, for the credit ladder (_shared/coeSalary.ts):
   // {"coe_read": "<pre-screening id>"} or {"coe_read": "all", "limit": 20}. DRY unless "dry": false
   // (dry = read and show, save nothing). "force": true reads a file again.
   if (typeof body.coe_read === 'string') {
      if (body.coe_read !== 'all' && !UUID_RE.test(body.coe_read)) return jsonResponse({ error: 'bad coe_read id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const key = await svc.rpc('gemini_api_key').then(
         (r) => (typeof r.data === 'string' && r.data.trim() ? r.data.trim() : null),
         () => null
      );
      if (!key) return jsonResponse({ error: 'no Gemini key' }, 500);
      const dry = body.dry !== false;
      return jsonResponse(
         body.coe_read === 'all'
            ? await readCoeBackfill(svc, key, { dry, limit: typeof body.limit === 'number' ? body.limit : undefined })
            : await readCoeFor(svc, body.coe_read, key, { dry, force: body.force === true })
      );
   }
   // A pay paper sent with a money history (_shared/incomeDocPapers.ts): {"income_doc_papers": "<income document id>"}
   // reads the unused pages of that saved send against its STORED read and returns what it found. DRY unless
   // "dry": false, which writes ONLY metrics.pay_papers on that row: no status, re-grade, message or card.
   if (typeof body.income_doc_papers === 'string') {
      if (!UUID_RE.test(body.income_doc_papers)) return jsonResponse({ error: 'bad income_doc_papers id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await payPapersFor(svc, body.income_doc_papers, { dry: body.dry !== false }));
   }
   if (body.prescreen || body.prescreen_claimed || body.prescreen_decided) {
      const id = body.prescreen ?? body.prescreen_claimed ?? body.prescreen_decided ?? '';
      if (!UUID_RE.test(id)) return jsonResponse({ error: 'bad prescreen id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      // The team's ✅/❌ from Admin (decide_pre_screening); Telegram taps act in telegram-webhook.
      if (body.prescreen_decided) return jsonResponse(await applyPreScreeningDecision(svc, id));
      if (body.prescreen_claimed) {
         const told = await notifyPreScreeningClaimed(svc, id);
         // ❌ decided before they had an account: turn it down now.
         const applied = await applyPreScreeningDecision(svc, id);
         return jsonResponse({ ...told, decision: applied.summary });
      }
      const graded = await gradePreScreening(svc, id, Deno.env.get('DEEPSEEK_API_KEY'), { quiet: body.quiet === true });
      // Their papers were just read: does the pay land? In the background; the reply is unchanged.
      void refreshPayLandingAfterRead(svc, 'pre_screenings', id);
      return jsonResponse(graded);
   }

   // Proof of income rides on this function (edge function cap): submit_income_document() sends
   // {"income_doc": id} and decide_income_document() sends {"income_decision": id}. See _shared/incomeDocs.ts.
   if (body.income_decision) {
      if (!UUID_RE.test(body.income_decision)) return jsonResponse({ error: 'bad income_decision id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await notifyIncomeDecision(svc, body.income_decision, body.income_card));
   }
   // Does the pay land (_shared/payLanding.ts): {"pay_landing_backfill": true} works it out for everyone with a payslip or
   // a history from the last 120 days, "limit" people a run (default 300; "after" = the last run's "next"). DRY unless
   // "dry": false, which writes ONLY public.pay_landings:
   // nothing is re-graded, approved or sent.
   if (body.pay_landing_backfill === true) {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(
         await payLandingBackfill(svc, {
            dry: body.dry !== false,
            limit: typeof body.limit === 'number' ? body.limit : undefined,
            after: typeof body.after === 'string' ? body.after : undefined
         })
      );
   }
   // Papers a borrower emailed to support@ (email_papers_note, and its retry job). Answers at once and works on after it:
   // pg_net waits 30 s, and downloading, sorting and reading takes longer.
   if (typeof body.email_papers === 'string') {
      if (!UUID_RE.test(body.email_papers)) return jsonResponse({ error: 'bad email_papers id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const work = processEmailPapers(emailPapersDeps(svc), body.email_papers).catch((err) =>
         console.error('email papers failed', err instanceof Error ? err.message : err)
      );
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
      else await work;
      return jsonResponse({ ok: true });
   }
   if (typeof body.email_papers_dry === 'string') {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(
         await emailPapersDry(svc, body.email_papers_dry).catch((err) => ({
            ok: false,
            error: err instanceof Error ? err.message : String(err)
         }))
      );
   }
   // Proof requests ride here too: {"proof_request": id} = tell the team it came in,
   // {"proof_request_send": id} = send the link to the applicant. See _shared/proofRequests.ts.
   if (body.proof_request || body.proof_request_send) {
      const id = body.proof_request ?? body.proof_request_send ?? '';
      if (!UUID_RE.test(id)) return jsonResponse({ error: 'bad proof request id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(body.proof_request ? await pingProofRequest(svc, id) : await sendProofRequest(svc, id));
   }
   // Quiet: {"bet_explain_try": "<an answer>"} = what the AI makes of an answer about betting payments. Saves and sends nothing.
   if (typeof body.bet_explain_try === 'string') {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const row = {
         id: 'try',
         items: [{ id: 'bet_explain', bet: { php: 300, open: 0, names: ['Play Zone'] } }],
         answers: { bet_explain: { text: body.bet_explain_try.slice(0, 1000) } }
      };
      return jsonResponse(await checkBetAnswer(svc, row, 'Test', { dry: true }));
   }
   // Every 15 min: remind the borrower and the team about info that was asked for and never came, then remove the
   // request ({"dry": true} only shows it). {"proof_fund_anyway": id} = someone funds without it. See _shared/proofGuard.ts.
   // {"proof_answers": id} = they answered the AI's questions about what they sent on a proof link (answer_proof_question).
   if (typeof body.proof_answers === 'string') {
      if (!UUID_RE.test(body.proof_answers)) return jsonResponse({ error: 'bad proof request id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await readProofAnswers(svc, body.proof_answers));
   }
   // {"proof_questions_try": id, "asks"?: [ready questions]} = what we would ask about this link. Writes nothing.
   if (typeof body.proof_questions_try === 'string') {
      if (!UUID_RE.test(body.proof_questions_try)) return jsonResponse({ error: 'bad proof request id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(
         await tryProofQuestions(svc, body.proof_questions_try, Array.isArray(body.asks) ? body.asks.map(String).slice(0, 4) : [])
      );
   }
   // {"proof_ask_missing": id}: something on this link is still missing after the read: the app opens it again and sends
   // the "Ask again" message in fixed words (askMissing.ts). {"dry": true} = only the words, nothing saved or sent.
   if (typeof body.proof_ask_missing === 'string') {
      if (!UUID_RE.test(body.proof_ask_missing)) return jsonResponse({ error: 'bad proof request id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await askMissing(svc, body.proof_ask_missing, { dry: body.dry === true }));
   }
   // Every 30 min (cron web-pay-ask-30min): many "Web Pay" payments on one day, so a link asks for a screenshot of one, once,
   // in fixed words (webPayAskRun.ts, switch web_pay_ask, no row = off). {"dry": true} = who and the words, nothing saved or sent.
   if (body.web_pay_ask === true) {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await webPayAskRun(svc, { dry: body.dry === true }));
   }
   // Every 15 min, only when somebody is due (cron spending-sweep-15min): which account they spend from, and did we see a month
   // of it (spendingAccount.ts). Reads what is saved already, saves one row a person, tells nobody anything.
   if (body.spending_sweep === true) {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const users = Array.isArray(body.ids) ? body.ids.filter((x: unknown): x is string => typeof x === 'string' && UUID_RE.test(x)) : undefined;
      return jsonResponse(await spendingSweep(svc, { dry: body.dry === true, users, limit: typeof body.limit === 'number' ? body.limit : undefined }));
   }
   // Quiet: {"proof_recheck": id} reads a request's files again with the sum and payday checks; dry unless "dry": false
   // (then only the read on the admin page changes). Nobody is messaged. {"refresh_checks": true} = checkRefresh.ts.
   if (typeof body.proof_recheck === 'string') {
      if (!UUID_RE.test(body.proof_recheck)) return jsonResponse({ error: 'bad proof request id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await recheckProof(svc, body.proof_recheck, { dry: body.dry !== false, backupOnly: body.backup === true }));
   }
   // {"proof_bets": id}: the betting check of a proof link's files again (proofBets.ts). Dry unless "dry": false: then it is
   // saved, the team is told (once for the same find) and the automatic rule runs. "start": true answers at once and works
   // on: a dry check then says what it found in the log only (a call that waits holds up the database's other calls).
   if (typeof body.proof_bets === 'string') {
      if (!UUID_RE.test(body.proof_bets)) return jsonResponse({ error: 'bad proof request id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const check = checkProofBets(svc, body.proof_bets, { dry: body.dry !== false, waitMs: 0 });
      if (body.start === true && typeof EdgeRuntime !== 'undefined') {
         EdgeRuntime.waitUntil(check);
         return jsonResponse({ ok: true, started: true });
      }
      return jsonResponse(await check);
   }
   // {"receipt_bets_try": "<path in income-docs>"}: what the betting look at a Messenger receipt says (receiptBets.ts). Saves
   // and sends nothing. "start": true answers at once, and what it found is in the log.
   if (typeof body.receipt_bets_try === 'string') {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const look = tryReceiptBets(svc, body.receipt_bets_try);
      if (body.start === true && typeof EdgeRuntime !== 'undefined') {
         EdgeRuntime.waitUntil(look);
         return jsonResponse({ ok: true, started: true });
      }
      return jsonResponse(await look);
   }
   if (body.refresh_checks === true) {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const ids = Array.isArray(body.ids) ? body.ids.filter((x) => typeof x === 'string' && UUID_RE.test(x)) : [];
      return jsonResponse(await refreshChecks(svc, { dry: body.dry !== false, users: ids }));
   }
   if (body.proof_guard === true) {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const guard = await runProofGuard(svc, { dry: body.dry === true });
      if (body.dry === true) return jsonResponse(guard);
      const rest = (async () => {
         // Same job: requests that wait on papers they sent back, when no call of their own came (lastCheck.ts, switch last_check).
         const lastChecks = await startLastChecks(svc);
         // Same 15-minute job: one message when our questions about a paper wait for them (questionsNudge.ts, switch off = nothing).
         const questions = await tellAboutQuestions(svc);
         // Same job: papers asked for with no request held for them (paperNudge.ts, switch paper_nudge off = nothing).
         const papers = await runPaperNudge(svc, { dry: false });
         return { questions, papers, lastChecks };
      })();
      // It reads chats, and the database's own calls wait only 30 seconds: answer now and work on.
      if (typeof EdgeRuntime === 'undefined') return jsonResponse({ ...guard, ...(await rest) });
      EdgeRuntime.waitUntil(
         rest
            .then((r) => console.log('[after proof guard]', JSON.stringify(r).slice(0, 1500)))
            .catch((err) => console.error('after proof guard failed', err instanceof Error ? err.message : err))
      );
      return jsonResponse({ ...guard, started: true });
   }
   // {"last_check": loan id}: is anything still open on this request? ({"dry": true} only shows it.) It answers at once and
   // works on: the database's own calls wait only 30 seconds.
   if (typeof body.last_check === 'string') {
      if (!UUID_RE.test(body.last_check)) return jsonResponse({ error: 'bad loan id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const work = runLastCheck(svc, body.last_check, { dry: body.dry === true })
         .then((r) => (console.log('[lastCheck]', JSON.stringify(r).slice(0, 1500)), r))
         .catch((err) => (console.error('last check failed', err instanceof Error ? err.message : err), { ok: false }));
      if (body.dry === true && body.start !== true) return jsonResponse(await work);
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
      return jsonResponse({ ok: true, started: true });
   }
   // {"paper_nudge": true} = who would get a paper reminder now, with the words. Dry unless "dry": false.
   if (body.paper_nudge === true) {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await runPaperNudge(svc, { dry: body.dry !== false }));
   }
   // {"more_asks_try": 30} = who with a paper from the last 30 days is missing their other wallet or part of their pay. Reads only.
   if (typeof body.more_asks_try === 'number') {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await tryMissing(svc, Math.min(90, Math.max(1, body.more_asks_try))));
   }
   // {"paper_questions_tell": true} = who would get that message now, and the exact words. Sends and saves nothing.
   if (body.paper_questions_tell === true) {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await tellAboutQuestions(svc, { dry: true }));
   }
   // {"settled_try": [paper ids]} = which questions on these papers the Messenger chat settles already. Sends and saves nothing.
   if (Array.isArray(body.settled_try)) {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await trySettled(svc, body.settled_try.filter((x) => typeof x === 'string' && UUID_RE.test(x))));
   }
   if (body.proof_fund_anyway || body.proof_back_on_board) {
      const id = body.proof_fund_anyway ?? body.proof_back_on_board ?? '';
      if (!UUID_RE.test(id)) return jsonResponse({ error: 'bad proof request id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(body.proof_fund_anyway ? await postFundAnyway(svc, id) : await postBackOnBoard(svc, id));
   }
   // {"request_up": loan id} / {"request_needs": loan id}: a request that was sent before we had read its papers is on the board now, or
   // needs one more thing (called by app_private.request_read_up and read_wait_tell, 20261231235500).
   if (body.request_up || body.request_needs) {
      const id = body.request_up ?? body.request_needs ?? '';
      if (!UUID_RE.test(id)) return jsonResponse({ error: 'bad loan id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await tellRequestRead(svc, id, body.request_up ? 'up' : 'needs'));
   }
   // {"papers_waiting": id}: papers they sent wait for a person to look (called by app_private.papers_ask).
   if (body.papers_waiting) {
      if (!UUID_RE.test(body.papers_waiting)) return jsonResponse({ error: 'bad proof request id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await postPapersWaiting(svc, body.papers_waiting));
   }
   // Every AI question answered (save_income_doc_answer): the opinion again with the answers.
   if (body.income_answers) {
      if (!UUID_RE.test(body.income_answers)) return jsonResponse({ error: 'bad income_answers id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await reviewWithAnswers(svc, body.income_answers, Deno.env.get('DEEPSEEK_API_KEY')));
   }
   // Borrower questions for an older send: {"income_questions": id, "dry": false} saves them (dry by default).
   if (body.income_questions) {
      if (!UUID_RE.test(body.income_questions)) return jsonResponse({ error: 'bad income_questions id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(
         await backfillBorrowerQuestions(svc, body.income_questions, Deno.env.get('DEEPSEEK_API_KEY'), body.dry !== false)
      );
   }
   // "Whose paper is this?" for a send read before the question existed: {"income_whose_paper": id, "dry": false} saves it
   // (dry by default). Nobody is messaged.
   if (body.income_whose_paper) {
      if (!UUID_RE.test(body.income_whose_paper)) return jsonResponse({ error: 'bad income_whose_paper id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await askWhosePaper(svc, body.income_whose_paper, body.dry !== false));
   }
   // Names on papers sent before their ID was checked: {"income_names": [user ids, max 20], "dry": false} compares and saves
   // them (dry by default). Only the team is told, and only about a name that differs.
   if (body.income_names) {
      const ids = Array.isArray(body.income_names)
         ? body.income_names.filter((x): x is string => typeof x === 'string' && UUID_RE.test(x))
         : [];
      if (!ids.length || ids.length > 20) return jsonResponse({ error: 'bad income_names' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(await recheckIncomeNamesFor(svc, [...new Set(ids)], body.dry !== false));
   }
   // The paper checks (_shared/paperChecks.ts) for papers already on file: {"paper_checks": {"user": id}, "dry": false} saves
   // them (dry by default; a second look at a name is paid for either way). Nobody is messaged.
   if (body.paper_checks && typeof body.paper_checks === 'object') {
      const o = body.paper_checks;
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(
         await checkPapersOnFile(svc, {
            userId: typeof o.user === 'string' && UUID_RE.test(o.user) ? o.user : null,
            ids: Array.isArray(o.ids) ? o.ids.filter((x): x is string => typeof x === 'string' && UUID_RE.test(x)) : null,
            before: typeof o.before === 'string' ? o.before : null,
            ...(typeof o.limit === 'number' ? { limit: o.limit } : {}),
            ...(typeof o.days === 'number' ? { days: o.days } : {}),
            dry: body.dry !== false
         })
      );
   }
   if (body.form_balance_dry !== undefined) {
      // A number = that many days at once; {"days": 30, "from": 0, "count": 30} = a slice of them, and "next" says where the next one starts.
      const o = typeof body.form_balance_dry === 'object' && body.form_balance_dry ? (body.form_balance_dry as Record<string, unknown>) : { days: body.form_balance_dry };
      const days = Number(o.days);
      if (!(days >= 1 && days <= 90)) return jsonResponse({ error: 'form_balance_dry: 1 to 90 days' }, 400);
      const part = o.from === undefined && o.count === undefined ? null : { from: Number(o.from ?? 0), count: Number(o.count ?? 30) };
      if (part && !(Number.isInteger(part.from) && part.from >= 0 && Number.isInteger(part.count) && part.count >= 1 && part.count <= 500))
         return jsonResponse({ error: 'form_balance_dry: from 0, count 1 to 500' }, 400);
      return jsonResponse(await formBalanceDry(createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''), days, part));
   }
   if (body.link_numbers_dry !== undefined) {
      const days = Number(body.link_numbers_dry);
      if (!(days >= 1 && days <= 90)) return jsonResponse({ error: 'link_numbers_dry: 1 to 90 days' }, 400);
      return jsonResponse(await linkNumbersDry(createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''), days));
   }
   // Saved papers looked at for "this is a sample" (_shared/samplePaper.ts): {"sample_papers": {"ids": [document_scans ids]}}.
   // Only shows what it finds: nothing is saved, nobody is messaged or turned down.
   if (body.sample_papers && typeof body.sample_papers === 'object') {
      const ids = Array.isArray(body.sample_papers.ids)
         ? body.sample_papers.ids.filter((x): x is string => typeof x === 'string' && UUID_RE.test(x))
         : [];
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse({ ok: true, dry: true, papers: await trySamplePapers(svc, ids) });
   }
   // {"picture_look_try": ["income-docs/<path>"]}: what the drawn-picture look says for saved files, and how long it took here.
   if (Array.isArray(body.picture_look_try)) {
      const list = body.picture_look_try.filter((x): x is string => typeof x === 'string');
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse({ ok: true, files: await tryPictureLook(svc, list) });
   }
   // {"picture_pdf_try": ["income-docs/<path>"]}: what the checks say about the wrapper of saved PDFs, before and after (_shared/picturePdfTry.ts).
   if (Array.isArray(body.picture_pdf_try)) {
      const list = body.picture_pdf_try.filter((x): x is string => typeof x === 'string');
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse({ ok: true, files: await tryPicturePdfs(svc, list) });
   }
   // Pre-screening payslips added up to a month (_shared/prescreenPayslip.ts). DRY unless "dry": false. "photos" =
   // follow-up photos to add; "keep" = an older row's doubled half stays as it is until the other half comes.
   if (typeof body.prescreen_payslip === 'string') {
      if (!UUID_RE.test(body.prescreen_payslip)) return jsonResponse({ error: 'bad prescreen_payslip id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      return jsonResponse(
         await readPrescreenPayslips(svc, body.prescreen_payslip, Deno.env.get('DEEPSEEK_API_KEY'), {
            dry: body.dry !== false,
            keep: body.keep === true,
            photos: Array.isArray(body.photos) ? body.photos.filter((p): p is string => typeof p === 'string') : []
         })
      );
   }
   // Read-only: what the payslip list reads on a saved send (nothing saved, posted or sent).
   if (typeof body.payslip_dry === 'string') {
      if (!UUID_RE.test(body.payslip_dry)) return jsonResponse({ error: 'bad payslip_dry id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      // "ask_only": what they would be asked about the missing payslip, from the saved read (no AI).
      if (body.ask_only === true) return jsonResponse(await payslipAskDry(svc, body.payslip_dry));
      return jsonResponse(await payslipMonthDry(svc, body.payslip_dry, Deno.env.get('DEEPSEEK_API_KEY')));
   }
   // Read-only: what the live reader makes of one saved send, or of 1 to 6 pictures in the body, and whether it would be
   // refused for cut-off amounts (nothing saved, posted or sent). See _shared/incomeDocDry.ts.
   if (body.income_doc_read_dry !== undefined) {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const { status, ...out } = await incomeDocReadDry(svc, body.income_doc_read_dry, Deno.env.get('DEEPSEEK_API_KEY'));
      return jsonResponse(out, status);
   }
   if (body.numbers_look_dry !== undefined) {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const { status, ...out } = await numbersLookDry(svc, body.numbers_look_dry, dryPictures, () => geminiKeyOf(svc));
      return jsonResponse(out, status);
   }
   // Read-only: one made-up paper through the whole flow (the read, the checks, the questions, the words to everybody), with a stand-in
   // person in memory. Nothing saved, posted or sent. See _shared/paperTry.ts.
   if (body.paper_try !== undefined) {
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const { status, ...out } = await paperTry(body.paper_try, { svc, apiKey: Deno.env.get('DEEPSEEK_API_KEY') });
      return jsonResponse(out, status);
   }
   // A finished 30-day statement (trigger borrower_statements_finished_card, migration 20261206180000): its card in
   // the Pre Screening group, once per statement. See _shared/statementCard.ts.
   if (body.statement_card) {
      if (!UUID_RE.test(body.statement_card)) return jsonResponse({ error: 'bad statement_card id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const posted = await postStatementCard(svc, body.statement_card);
      void refreshPayLandingAfterRead(svc, 'borrower_statements', body.statement_card);
      return jsonResponse(posted);
   }
   if (body.income_doc) {
      if (!UUID_RE.test(body.income_doc)) return jsonResponse({ error: 'bad income_doc id' }, 400);
      const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
      const result = await analyseIncomeDocument(svc, body.income_doc, Deno.env.get('DEEPSEEK_API_KEY'));
      // Photos sent on Messenger without being asked: "got your proof" only once the read kept them as proof.
      await ackUnaskedProof(svc, body.income_doc);
      void refreshPayLandingAfterRead(svc, 'income_documents', body.income_doc);
      return jsonResponse(result);
   }

   const dailyReport = body.report === 'daily';

   const apiKey = Deno.env.get('DIDIT_API_KEY');
   if (!apiKey) return jsonResponse({ error: 'DIDIT_API_KEY not configured' }, 500);
   const apiBase = (Deno.env.get('DIDIT_API_BASE')?.trim() || 'https://verification.didit.me/v3').replace(/\/$/, '');
   const diditHeaders = { 'x-api-key': apiKey, Accept: 'application/json' };

   const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');

   // Once a day: notes that a later paper or a fixed check proved wrong are put right (checkRefresh.ts).
   if (dailyReport && !body.dry) {
      const work = refreshChecks(supabase, { dry: false, users: [] }).catch((err) =>
         console.error('refresh checks failed', err instanceof Error ? err.message : err)
      );
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
      else await work;
   }

   // ---- 1. Every KYC session Didit has --------------------------------------------------------------
   const sessions: { session_id: string; status: string }[] = [];
   let next: string | null = `${apiBase}/sessions/?session_kind=user&limit=100`;
   while (next) {
      const res: Response = await fetch(next, { headers: diditHeaders });
      if (!res.ok) return jsonResponse({ error: `Didit list failed: ${res.status} ${await res.text()}` }, 502);
      const page: { results?: { session_id: string; status: string }[]; next?: string | null } = await res.json();
      for (const s of page.results ?? []) sessions.push({ session_id: s.session_id, status: s.status });
      next = page.next ?? null;
   }

   // ---- 2. Fetch decisions we don't have yet (or whose status changed) -------------------------------
   const { data: stored } = await supabase.from('kyc_identities').select('session_id, session_status');
   const storedStatus = new Map((stored ?? []).map((r) => [r.session_id, r.session_status]));
   const toFetch = sessions.filter((s) => !SKIP_STATUSES.has(s.status) && (body.refetch || storedStatus.get(s.session_id) !== s.status));

   const { data: userRows } = await supabase.from('users').select('id, username');
   const usernames = new Map((userRows ?? []).map((u) => [u.id, u.username as string]));
   const userIds = new Set(usernames.keys());

   const fetched: Identity[] = [];
   const fetchErrors: string[] = [];
   for (let i = 0; i < toFetch.length; i += 5) {
      await Promise.all(
         toFetch.slice(i, i + 5).map(async (s) => {
            const res = await fetch(`${apiBase}/session/${s.session_id}/decision/`, { headers: diditHeaders });
            if (!res.ok) {
               fetchErrors.push(`${s.session_id}: ${res.status}`);
               return;
            }
            fetched.push(toIdentity(await res.json(), userIds));
         })
      );
   }
   if (fetched.length) {
      const { error } = await supabase.from('kyc_identities').upsert(
         fetched.map((f) => ({ ...f, fetched_at: new Date().toISOString() })),
         { onConflict: 'session_id' }
      );
      if (error) return jsonResponse({ error: `store identities: ${error.message}` }, 500);
      // Proof of income sent before Didit: compare its name now (never blocks; a mismatch pings the team).
      for (const f of fetched) {
         const uid = (f as { user_id?: string | null }).user_id;
         const name = (f as { full_name?: string | null }).full_name;
         if (!uid || !name?.trim() || body.dry) continue;
         // The checks on every paper they already sent: until now there was no ID name to compare with. First, so a name we
         // misread is put right before anyone is told about it.
         await checkPapersOnFile(supabase, { userId: uid, dry: false, ms: 35_000 }).catch((err) =>
            console.error('paper checks after the ID failed', err instanceof Error ? err.message : err)
         );
         // An ID that was turned down can be another person's or misread, and a name is compared only once: wait for the good one.
         if (f.session_status !== 'Approved') continue;
         await recheckIncomeNamesAfterId(supabase, uid, name).catch((err) =>
            console.error('income name recheck failed', err instanceof Error ? err.message : err)
         );
      }
   }

   // ---- 3. Compare everyone, keep what's new ----------------------------------------------------------
   const { data: all } = await supabase.from('kyc_identities').select('*');
   const findings = findMatches((all ?? []) as Identity[]);
   if (findings.length) {
      const { error } = await supabase.from('kyc_identity_matches').upsert(
         findings.map((f) => ({ ...f, pair_key: `${f.kind}:${f.session_a}:${f.session_b ?? '-'}` })),
         { onConflict: 'pair_key', ignoreDuplicates: true }
      );
      if (error) return jsonResponse({ error: `store matches: ${error.message}` }, 500);
   }
   // Claim unreported findings before posting: runs now fire on every KYC result, so two can overlap,
   // and the conditional update means each finding is handed to exactly one of them. A dry run only
   // peeks, leaving everything unreported.
   const findingColumns = 'id, kind, severity, user_a, user_b, detail, distance_m, session_a, session_b, created_at';
   const { data: unreported } = body.dry
      ? await supabase.from('kyc_identity_matches').select(findingColumns).is('reported_at', null)
      : await supabase
           .from('kyc_identity_matches')
           .update({ reported_at: new Date().toISOString() })
           .is('reported_at', null)
           .select(findingColumns);
   const newFindings = (unreported ?? []).sort((a, b) =>
      a.severity === b.severity ? a.created_at.localeCompare(b.created_at) : a.severity === 'red' ? -1 : 1
   );

   // ---- 4. Report --------------------------------------------------------------------------------------
   const who = (id: string | null, session: string | null) =>
      id ? (usernames.get(id) ?? id.slice(0, 8)) : session ? `session ${session.slice(0, 8)} (no account)` : '—';
   // Several KYC attempts per account would repeat a finding once per session pair — collapse to one
   // line per kind per pair of accounts.
   const grouped = new Map<string, { line: string; count: number }>();
   for (const f of newFindings) {
      const owners = [f.user_a ?? f.session_a, f.user_b ?? f.session_b ?? ''].sort().join('|');
      const key = `${f.kind}|${owners}`;
      const existing = grouped.get(key);
      if (existing) {
         existing.count += 1;
         continue;
      }
      const icon = f.severity === 'red' ? '🔴' : '🟠';
      const pair = f.session_b
         ? `**${who(f.user_a, f.session_a)}** ↔ **${who(f.user_b, f.session_b)}**`
         : `**${who(f.user_a, f.session_a)}**`;
      grouped.set(key, { line: `${icon} ${pair} — ${f.detail}`, count: 1 });
   }
   const lines = [...grouped.values()].map((g) => (g.count > 1 ? `${g.line} (×${g.count} attempts)` : g.line));
   const red = newFindings.filter((f) => f.severity === 'red').length;
   const orange = newFindings.length - red;
   const withDocs = (all ?? []).filter((i) => i.document_number).length;
   const summary =
      `Scanned ${sessions.length} Didit sessions (${fetched.length} new/updated, ${withDocs} with an ID). ` +
      (newFindings.length
         ? `**${newFindings.length} new finding${newFindings.length === 1 ? '' : 's'}** — ${red} 🔴, ${orange} 🟠.`
         : 'No new findings.');

   // dry: store and compare, but post nothing and leave findings unreported (for previewing a run).
   if (!body.dry && (newFindings.length || dailyReport)) {
      const chunks: string[] = [];
      let current = '';
      for (const line of lines) {
         if ((current + '\n' + line).length > 3800) {
            chunks.push(current);
            current = line;
         } else current = current ? `${current}\n${line}` : line;
      }
      if (current) chunks.push(current);

      await postDiscord(
         {
            embeds: [
               {
                  title: dailyReport ? '🛡️ Daily KYC cross-check' : '🛡️ KYC cross-check — new findings',
                  description: `${summary}${chunks[0] ? `\n\n${chunks[0]}` : ''}`,
                  color: red ? 0xe74c3c : orange ? 0xf39c12 : 0x2ecc71,
                  timestamp: new Date().toISOString()
               }
            ]
         },
         { prefer: ['DISCORD_KYC_WEBHOOK_URL'] }
      );
      for (const chunk of chunks.slice(1)) {
         await postDiscord({ embeds: [{ description: chunk, color: red ? 0xe74c3c : 0xf39c12 }] }, { prefer: ['DISCORD_KYC_WEBHOOK_URL'] });
      }

      if (newFindings.length) {
         const { data: chat } = await supabase.from('telegram_bot_settings').select('value').eq('key', 'fraud_alert_chat_id').maybeSingle();
         if (chat?.value) {
            const plain = [
               `🛡️ KYC cross-check: ${newFindings.length} new (${red} red, ${orange} orange)`,
               ...lines.slice(0, 25).map((l) => l.replace(/\*\*/g, ''))
            ];
            if (lines.length > 25) plain.push(`…and ${lines.length - 25} more in Discord #kyc`);
            try {
               await sendTelegramMessage(chat.value, plain.join('\n'));
            } catch (e) {
               console.error('[kyc-cross-check] telegram failed:', e instanceof Error ? e.message : e);
            }
         }
      }
   }

   return jsonResponse({
      ok: true,
      sessions: sessions.length,
      fetched: fetched.length,
      fetch_errors: fetchErrors,
      identities_with_id: withDocs,
      new_findings: newFindings.length,
      ...(body.dry ? { preview: lines } : {}),
      red,
      orange
   });
};
// Each request on its own: a paper that is only tried (paperTry.ts) must never reach into another one.
serve((req) => apart(() => handle(req)));
