// Proof of income sent as photos in the Messenger chat (George, 2026-11-21: "if they can't upload … send it
// via Messenger … can our system pick it up automatically, input it into our system and update the cards").
//
// Since 2026-12-16 (George: "i want it to stop being sent to messenger") nothing asks for papers in the chat any
// more: the pages open Chrome / Safari instead and the bot gives their website link (sendLink.ts). What people still
// send here is read exactly as before, and the reply says where the next one goes. Messenger's webhook carries each photo's URL (fbcdn, it
// expires), so we download it right away into income-docs/<user>/messenger-*.jpg and create an income
// document exactly like a /documents upload: the usual AI read, the team card, the borrower's answers.
//
// Only when we are expecting proof from them — otherwise a selfie or a meme would become a "payslip":
//   opted_in           they tapped "Send it in Messenger" (users.messenger_photo_intake_until, 2 days)
//   prescreen_open     they're in the middle of pre-screening (started in the last 24 hours), no proof yet;
//                      an income-questions pre-screening still open (waiting for its proof, 2026-12-01: proof is
//                      required) for 7 days, even after a first photo that was not proof
//   prescreen_skipped  their pre-screening went in without proof (last 14 days) and nothing came since
//   prescreen_recent   their pre-screening went in WITH proof in the last 48 hours: a photo now is more proof
//                      (George, 2026-11-21: "during and after … it is clear that would be for that purpose")
//   docs               they typed DOCS in the last 24 hours
//   loan_requested     a loan request of theirs is waiting for approval (last 14 days): a returning borrower's
//                      payslip / bank screenshots at reloan time (George, 2026-12-01: these went to a ticket only)
//   payslip_screenshot their latest proof of income has the payslip question "screenshot of the chat where you
//                      got it" (p2) still open: the photo becomes that ANSWER, not a new document, and the
//                      chat-date check runs (incomeDocs.reviewWithAnswers). Nothing reads an answer for betting, so
//                      a money history (or a PDF) is never one: it goes in as a paper with all the checks, and the
//                      question stays open (2026-12-26: a GCash history was saved as the answer and nobody saw the
//                      betting on it). See intakeExpectedPhotos.
//   unasked            none of the above (George, 2026-12-02: an approved borrower asking for a bigger limit sent
//                      her COE + GCash history here and nothing happened). The photo still goes to their support
//                      ticket as before, and the AI reads it too, saying nothing yet: proof → the team's usual
//                      proof post + "got your proof" to them; anything else → the document is removed quietly.
//                      Switch: telegram_bot_settings.messenger_photo_read_all ('off' = ticket only, as before).
// Several photos sent together arrive as separate messages seconds apart: they join one document, and the
// check starts ~40 s after the first one.
import { gifToPng, isGif } from './gifToPng.ts';
import { inGroups } from './inGroups.ts';
import { langOf, questionsOpen } from './messengerIncomeDocReply.ts';
import { APP_NAMES, daysOnThem, daysWords, lookAtPicture, type PictureLook } from './pictureLook.ts';
import { nextTimeLine, sendLinkFor } from './sendLink.ts';
import { sendMessengerMessage } from './sendpulse.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

export type IntakeReason =
   | 'opted_in'
   | 'prescreen_open'
   | 'prescreen_skipped'
   | 'prescreen_recent'
   | 'docs'
   | 'payslip_screenshot'
   | 'loan_requested'
   | 'unasked';

const DAY = 86_400_000;
const NOTE = 'Sent on Messenger';
/** Same as incomeDocs.MESSENGER_PHOTO_NOTE_UNASKED: photos nobody asked for, read without a reply. */
export const NOTE_UNASKED = 'Sent on Messenger · unasked';
/** Messenger photos/files are images (GIF too: long GCash screenshots come as GIFs) or PDFs. Pure. */
export const PROOF_IMAGE_RE = /^image\/(jpeg|png|webp|gif)$/;
const JOIN_WINDOW_MS = 3 * 60_000;
const START_CHECK_AFTER_MS = 40_000;
// A whole month of app history (George 2026-12-02: "not just 1 or 2") is often more than 6 screens; one came as 17
// (2026-12-23). The income_documents trigger (fg_income_documents) keeps the same number.
export const MAX_FILES = 30;
const AT_ONCE = 5;
const LOOKS_AT_ONCE = 8;
const LOOKS_LIMIT_MS = 45_000;
const MAX_BYTES = 10 * 1024 * 1024;
const DOCS_RE = /^\s*docs?\s*[.!]*\s*$/i;

type Lang = 'en' | 'fil' | 'id';
// kind: 'photo' unless a PDF came in the batch ('file').
// Their pre-screening is still open and waits for this proof (2026-12-01, proof required): a link back.
const CONTINUE_LINK = 'https://moodeng.app/continue?via=bot';
const BACK_TO_APP: Record<Lang, string> = {
   en: `Then go back to Moodeng to continue 👉 ${CONTINUE_LINK}`,
   fil: `Bumalik sa Moodeng para tumuloy 👉 ${CONTINUE_LINK}`,
   id: `Lalu kembali ke Moodeng untuk lanjut 👉 ${CONTINUE_LINK}`
};
/**
 * Proof required at registration (migration 20261202070000): statement_required on AND proof_required not off.
 * The 7-day wait and the way-back line apply only then (switch off = the 24-hour rule and today's reply).
 */
export const proofRequiredFrom = (rows: Array<{ key: string; value: string | null }> | null | undefined) => {
   const v = (k: string) => String(rows?.find((r) => r.key === k)?.value ?? '').trim().toLowerCase();
   return v('statement_required') === 'on' && v('proof_required') !== 'off';
};
const proofRequiredOn = async (svc: Svc): Promise<boolean> => {
   const { data } = await svc.from('telegram_bot_settings').select('key, value').in('key', ['statement_required', 'proof_required']);
   return proofRequiredFrom(data as Array<{ key: string; value: string | null }> | null);
};

/**
 * The reply to their photos; `waiting`: their pre-screening is open and waits for proof (adds the way back, one link
 * only); otherwise `url`, their website link, says where the next paper goes. Pure.
 */
export const photoReply = (lang: Lang, n: number, kind: 'photo' | 'file', waiting: boolean, url: string | null = null, looks: readonly PictureLook[] = []) =>
   [REPLY[lang](n, kind), gotDays(lang, looks), waiting ? BACK_TO_APP[lang] : url ? nextTimeLine(lang, url) : null].filter(Boolean).join('\n\n');

/**
 * A history sent as many screenshots: which days arrived (2026-12-31: a borrower sent 80 pictures in one evening and had to be told by hand,
 * three times, what we already had). Only what is on these pictures; what is missing is on the loan form's calendar.
 * FIL + ID: native check. Pure.
 */
const gotDays = (lang: Lang, looks: readonly PictureLook[]): string | null => {
   const got = daysOnThem(looks);
   if (!got) return null;
   const app = got.app && APP_NAMES[got.app];
   const days = daysWords(got.days, lang);
   return {
      en: `We got your ${app ? `${app} ` : ''}history for ${days}. No need to send those days again, unless we ask.`,
      fil: `Nasa amin na ang ${app ? `${app} ` : ''}history mo para sa ${days}. Hindi na kailangang i-send ulit ang mga araw na iyon, maliban kung hingin namin.`,
      id: `Riwayat ${app ? `${app} ` : ''}kamu untuk ${days} sudah kami terima. Tidak perlu kirim hari-hari itu lagi, kecuali kami minta.`
   }[lang];
};
/** One small look at each picture, for the reply only. Never throws, and never holds the reply up for long. */
const looksFor = async (svc: Svc, files: ReadonlyArray<{ mime: string; bytes: Uint8Array }>): Promise<PictureLook[]> => {
   try {
      const { data } = await svc.rpc('gemini_api_key');
      const key = typeof data === 'string' ? data : null;
      if (!key) return [];
      const looks = inGroups([...files], LOOKS_AT_ONCE, (f) => lookAtPicture(key, f));
      return await Promise.race([looks, new Promise<PictureLook[]>((r) => setTimeout(() => r([]), LOOKS_LIMIT_MS))]);
   } catch (err) {
      console.error('messenger photo intake: looks failed', err instanceof Error ? err.message : err);
      return [];
   }
};

const REPLY: Record<Lang, (n: number, kind?: 'photo' | 'file') => string> = {
   en: (n, kind = 'photo') =>
      `Got it ✅ We received your ${n === 1 ? kind : `${n} ${kind}s`}. We're checking ${n === 1 ? 'it' : 'them'} now and will message you here. Thank you! 🦛`,
   fil: (n, kind = 'photo') =>
      `Natanggap na namin ✅ ang ${n === 1 ? kind : `${n} ${kind}s`} mo. Chine-check na namin ngayon at magme-message kami dito. Salamat! 🦛`,
   id: (n, kind = 'photo') =>
      `Sudah kami terima ✅ ${n === 1 ? (kind === 'file' ? 'filenya' : 'fotonya') : `${n} ${kind === 'file' ? 'file' : 'foto'}`}. Sedang kami cek, nanti kami kabari di sini. Terima kasih! 🦛`
};

const SCREENSHOT_QID = 'p2';
const SCREENSHOT_REPLY: Record<Lang, string> = {
   en: 'Got your screenshot ✅ Thank you! The team will look at it with your payslip and message you here. 🦛',
   fil: 'Natanggap na namin ang screenshot mo ✅ Salamat! Titingnan ito ng team kasama ng payslip mo at magme-message kami dito. 🦛',
   id: 'Screenshot kamu sudah kami terima ✅ Terima kasih! Tim kami akan melihatnya bersama slip gajimu dan mengabari di sini. 🦛'
};

type DocQs = {
   id: string;
   doc_type?: string | null;
   note?: string | null;
   decision: string | null;
   decided_by: string | null;
   questions: Array<{ id: string; kind?: string }> | null;
   answers: Array<{ id: string }> | null;
};

/** A money history they sent on Messenger: it may come while the question about their payslip is still open. Pure. */
const historyFromChat = (doc: DocQs) => (doc.note ?? '').startsWith(NOTE) && ['gcash_history', 'maya_history', 'bank_statement'].includes(doc.doc_type ?? '');

/**
 * Their latest proof of income (14 days) whose payslip screenshot question is still open, or null. Histories from the
 * chat are looked past: the screenshot is still welcome after one.
 */
export async function openPayslipScreenshot(svc: Svc, userId: string, now = Date.now()): Promise<string | null> {
   const { data: docs } = (await svc
      .from('income_documents')
      .select('id, doc_type, note, decision, decided_by, questions, answers')
      .eq('user_id', userId)
      .eq('status', 'done')
      .gte('created_at', new Date(now - 14 * DAY).toISOString())
      .order('created_at', { ascending: false })
      .limit(10)) as { data: DocQs[] | null };
   const doc = (docs ?? []).find((d) => !historyFromChat(d));
   return doc && screenshotOpen(doc) ? doc.id : null;
}

/** The payslip screenshot question is asked and not answered, and answers are still taken. Pure. */
export const screenshotOpen = (doc: DocQs) =>
   questionsOpen(doc) &&
   (doc.questions ?? []).some((q) => q.id === SCREENSHOT_QID && q.kind === 'photo') &&
   !(doc.answers ?? []).some((a) => a.id === SCREENSHOT_QID);

/** Their latest pre-screening (last 14 days) → why a photo now is proof, or null. Pure. */
export const prescreenReason = (
   ps: { created_at: string; sent_at?: string | null; income_files: unknown; status: string; intake_flow?: boolean | null },
   docsSince: number,
   now: number,
   waitsForProof = false
): IntakeReason | null => {
   const hadProof = Array.isArray(ps.income_files) && ps.income_files.length > 0;
   if (ps.status === 'open') {
      const age = now - Date.parse(ps.created_at);
      // Income questions: the pre-screening stays open until a readable proof arrives (submit gate).
      if (ps.intake_flow && waitsForProof && age < 7 * DAY) return 'prescreen_open';
      return age < DAY && !docsSince ? 'prescreen_open' : null;
   }
   if (!hadProof) return docsSince ? null : 'prescreen_skipped';
   const sentAt = Date.parse(ps.sent_at ?? ps.created_at);
   return now - sentAt < 2 * DAY ? 'prescreen_recent' : null;
};

/** Are we expecting proof from them right now? Pure parts are in the queries' order. */
export async function photoIntakeReason(svc: Svc, userId: string, now = Date.now()): Promise<IntakeReason | null> {
   const { data: user } = await svc.from('users').select('messenger_photo_intake_until, user_role').eq('id', userId).maybeSingle();
   if (!user || user.user_role === 'lender') return null;
   // Asked for the screenshot of the chat their payslip came in: a photo now is that answer.
   if (await openPayslipScreenshot(svc, userId, now)) return 'payslip_screenshot';
   if (user.messenger_photo_intake_until && Date.parse(user.messenger_photo_intake_until) > now) return 'opted_in';

   const { data: ps } = await svc
      .from('pre_screenings')
      .select('created_at, sent_at, income_files, status, intake_flow')
      .eq('user_id', userId)
      .in('status', ['open', 'sent', 'graded', 'failed'])
      .gte('created_at', new Date(now - 14 * DAY).toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
   if (ps) {
      const { count } = await svc
         .from('income_documents')
         .select('id', { count: 'exact', head: true })
         .eq('user_id', userId)
         .gte('created_at', ps.created_at);
      const reason = prescreenReason(ps, count ?? 0, now, ps.status === 'open' && ps.intake_flow ? await proofRequiredOn(svc).catch(() => false) : false);
      if (reason) return reason;
   }

   // A loan request waiting for approval: photos now are proof for it (not repay screenshots: nothing is lent yet).
   const { count: requested } = await svc
      .from('loans')
      .select('id', { count: 'exact', head: true })
      .eq('borrower_user_id', userId)
      .eq('loan_status', 'Requested')
      .gte('created_at', new Date(now - 14 * DAY).toISOString());
   if (requested) return 'loan_requested';

   const { data: events } = await svc
      .from('messenger_contact_events')
      .select('payload')
      .eq('user_id', userId)
      .gte('occurred_at', new Date(now - DAY).toISOString())
      .limit(50);
   const typedDocs = ((events ?? []) as Array<{ payload: { last_message?: unknown } | null }>).some(
      (e) => typeof e.payload?.last_message === 'string' && DOCS_RE.test(e.payload.last_message)
   );
   return typedDocs ? 'docs' : null;
}

/**
 * Photos that match none of the reasons above: read them anyway (as 'unasked')? Borrowers only (not lenders),
 * unless the messenger_photo_read_all switch is 'off'.
 */
export async function readUnaskedPhotos(svc: Svc, userId: string): Promise<boolean> {
   const [{ data: sw }, { data: user }] = await Promise.all([
      svc.from('telegram_bot_settings').select('value').eq('key', 'messenger_photo_read_all').maybeSingle(),
      svc.from('users').select('user_role').eq('id', userId).maybeSingle()
   ]);
   if (String((sw as { value?: string } | null)?.value ?? 'on').trim().toLowerCase() === 'off') return false;
   return Boolean(user) && (user as { user_role?: string }).user_role !== 'lender';
}

// "PROOF", sent from the page's "Open our Messenger chat" button (or typed): a real message, so Meta's 24 hours
// open and the bot can ask for the photo right away. An m.me link tap alone isn't a message.
export const isProofKeyword = (text: string) => /^\s*(proofs?|photos?|litrato)\s*[.!]*\s*$/i.test(text);
const PROOF_ASK: Record<Lang, string> = {
   en: 'Great, send your proof of income here 📎 Tap the 📷 or + below and pick the photo (payslip, GCash history, bank statement…). We check it automatically 🦛',
   fil: 'Sige, ipadala mo dito ang proof of income mo 📎 Pindutin ang 📷 o + sa baba at piliin ang photo (payslip, GCash history, bank statement…). Kami na ang magche-check 🦛',
   id: 'Oke, kirim bukti penghasilanmu di sini 📎 Tekan 📷 atau + di bawah dan pilih fotonya (slip gaji, riwayat e-wallet, rekening koran…). Kami cek otomatis 🦛'
};

/** PROOF typed, with their website link: the paper goes there, not in the chat. Pure. */
export const proofAsk = (lang: Lang, url: string | null) =>
   !url
      ? PROOF_ASK[lang]
      : {
           en: `Great! Add your proof of income here 👉 ${url}\n\nA payslip, GCash history or bank statement. We check it automatically 🦛`,
           // FIL: native check
           fil: `Sige! Dito mo i-add ang proof of income mo 👉 ${url}\n\nPayslip, GCash history o bank statement. Kami na ang magche-check 🦛`,
           // ID: native check
           id: `Oke! Tambahkan bukti penghasilanmu di sini 👉 ${url}\n\nSlip gaji, riwayat e-wallet atau rekening koran. Kami cek otomatis 🦛`
        }[lang];

/** PROOF typed: their website link (photos sent here in the next 2 days still count). True when handled. */
export async function handleProofKeyword(svc: Svc, userId: string, contactId: string, text: string): Promise<boolean> {
   if (!isProofKeyword(text)) return false;
   const { data: user } = await svc.from('users').select('user_role, preferred_locale, market, loan_access_status').eq('id', userId).maybeSingle();
   // Turned down: they were told there is nothing more to send (closedWords.ts). Their message goes to the team.
   if (!user || user.user_role === 'lender' || user.loan_access_status === 'rejected') return false;
   await svc
      .from('users')
      .update({ messenger_photo_intake_until: new Date(Date.now() + 2 * DAY).toISOString() })
      .eq('id', userId);
   const sent = await sendMessengerMessage(contactId, { text: proofAsk(langOf(user.preferred_locale, user.market) as Lang, await sendLinkFor(svc, userId)), answers: true });
   if (!sent.ok) console.error('messenger photo intake: PROOF reply failed', sent.reason);
   return true;
}

/** A GIF (first frame) as PNG: the AI reads are proven on JPEG/PNG/WebP. Null when it can't be read. */
const asPng = async (gif: Uint8Array): Promise<{ bytes: Uint8Array; mime: string } | null> => {
   const png = await gifToPng(gif);
   return png ? { bytes: png, mime: 'image/png' } : null;
};

/** Download one Messenger photo. Null when it isn't a usable image. A GIF comes back as a PNG. */
export async function download(url: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
   try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) return null;
      const mime = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
      if (!PROOF_IMAGE_RE.test(mime)) return null;
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (!bytes.length || bytes.length > MAX_BYTES) return null;
      return mime === 'image/gif' ? await asPng(bytes) : { bytes, mime };
   } catch {
      return null;
   }
}

/**
 * A photo, or a PDF sent as a file (proof of income only). fbcdn often labels files octet-stream, so a PDF is
 * known by its first bytes. Null when it's neither.
 */
export async function downloadProof(url: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
   try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) return null;
      const header = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (!bytes.length || bytes.length > MAX_BYTES) return null;
      if (String.fromCharCode(...bytes.subarray(0, 5)) === '%PDF-') return { bytes, mime: 'application/pdf' };
      if (header === 'image/gif' || isGif(bytes)) return await asPng(bytes);
      return PROOF_IMAGE_RE.test(header) ? { bytes, mime: header } : null;
   } catch {
      return null;
   }
}

const extOf = (mime: string) => (mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg');

const startCheck = (docId: string) => {
   const base = Deno.env.get('SUPABASE_URL') ?? '';
   const token = Deno.env.get('ADMIN_API_TOKEN') ?? '';
   const run = (async () => {
      await new Promise((r) => setTimeout(r, START_CHECK_AFTER_MS));
      // Runs once: the check only picks up a document that is still 'pending'.
      await fetch(`${base}/functions/v1/kyc-cross-check`, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token },
         body: JSON.stringify({ income_doc: docId }),
         signal: AbortSignal.timeout(100_000)
      }).catch((err) => console.error('messenger photo intake: start check failed', err instanceof Error ? err.message : err));
   })();
   if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(run);
};

/** What the photo sorter calls each photo (messengerScreenHelp.photoLabels); null = no word. */
type Labels = { each: () => Promise<(url: string) => string | null> };
/** Not a chat, but a receipt or a wallet screen: kept as the answer, and read for betting too. */
const ALSO_LOOK = new Set(['payment_proof', 'wallet_screen']);

/**
 * Photos that came while we wait for the screenshot of the chat their payslip came in. Pure.
 *   papers  a money history, with everything sent next to it that is not a chat: read as papers, with every check
 *   answer  the rest: the first one is the answer, as before
 *   look    of those, the ones nobody could name, a receipt or a wallet screen: also read quietly ('unasked'), so
 *           betting on them is still seen when the sorter is down
 */
export const splitForScreenshot = (urls: string[], labelOf: (url: string) => string | null) => {
   const isChat = (u: string) => labelOf(u) === 'screenshot';
   if (urls.some((u) => labelOf(u) === 'money_history'))
      return { papers: urls.filter((u) => !isChat(u) && labelOf(u) !== 'meme_or_sticker'), answer: urls.filter(isChat), look: [] as string[] };
   return { papers: [] as string[], answer: urls, look: urls.filter((u) => labelOf(u) === null || ALSO_LOOK.has(labelOf(u) as string)) };
};

/**
 * Photos we expect, to where they belong: every reason goes straight to intakeMessengerPhotos, except the payslip
 * screenshot question, where a money history is a paper of its own. True when something was kept.
 */
export async function intakeExpectedPhotos(svc: Svc, userId: string, contactId: string, urls: string[], reason: IntakeReason, labels: Labels): Promise<boolean> {
   if (reason !== 'payslip_screenshot') return await intakeMessengerPhotos(svc, userId, contactId, urls, reason);
   const { papers, answer, look } = splitForScreenshot(urls, await labels.each());
   // The histories first: a problem with the answer must not cost them their check.
   const kept = papers.length > 0 && (await intakeMessengerPhotos(svc, userId, contactId, papers, 'docs'));
   const answered = answer.length > 0 && (await intakeMessengerPhotos(svc, userId, contactId, answer, reason));
   if (look.length && (await readUnaskedPhotos(svc, userId).catch(() => false))) {
      await intakeMessengerPhotos(svc, userId, contactId, look, 'unasked').catch((err) =>
         console.error('messenger photo intake: quiet read failed', err instanceof Error ? err.message : err)
      );
   }
   return kept || answered;
}

/**
 * Their photos → an income document (new, or the one they started sending in the last few minutes), a
 * reply on Messenger, and a note on their pre-screening card. Returns false when nothing usable came.
 */
export async function intakeMessengerPhotos(
   svc: Svc,
   userId: string,
   contactId: string,
   urls: string[],
   reason: IntakeReason
): Promise<boolean> {
   // The payslip screenshot question: the first photo is the answer (no new document).
   if (reason === 'payslip_screenshot') return await answerPayslipScreenshot(svc, userId, contactId, urls);
   const note = reason === 'unasked' ? NOTE_UNASKED : NOTE;
   const pictures: Array<{ mime: string; bytes: Uint8Array }> = [];
   const kept = await inGroups(urls.slice(0, MAX_FILES), AT_ONCE, async (url) => {
      const img = await downloadProof(url);
      if (!img) return null;
      const ext = extOf(img.mime);
      const path = `${userId}/messenger-${crypto.randomUUID()}.${ext}`;
      const { error } = await svc.storage.from('income-docs').upload(path, img.bytes, { contentType: img.mime, upsert: false });
      if (error) {
         console.error('messenger photo intake: upload failed', error.message);
         return null;
      }
      pictures.push(img);
      return { path, name: `messenger-${ext === 'pdf' ? 'file' : 'photo'}.${ext}`, mime: img.mime, size: img.bytes.length };
   });
   const saved = kept.filter((f) => f !== null);
   if (!saved.length) return false;

   // Photos a few seconds apart join the document they started, while it hasn't been checked yet.
   const { data: recent } = await svc
      .from('income_documents')
      .select('id, files, status')
      .eq('user_id', userId)
      .eq('note', note)
      .eq('status', 'pending')
      .gte('created_at', new Date(Date.now() - JOIN_WINDOW_MS).toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
   let docId: string;
   let total: number;
   // Too many for one document: they start a new one, none is dropped.
   if (recent && (recent.files?.length ?? 0) + saved.length <= MAX_FILES) {
      const files = [...(recent.files ?? []), ...saved];
      const { error } = await svc.from('income_documents').update({ files }).eq('id', recent.id).eq('status', 'pending');
      if (error) throw new Error(error.message);
      docId = recent.id;
      total = files.length;
   } else {
      const { data: row, error } = await svc
         .from('income_documents')
         .insert({ user_id: userId, files: saved, note })
         .select('id')
         .single();
      if (error || !row) throw new Error(error?.message ?? 'insert failed');
      docId = row.id;
      total = saved.length;
      startCheck(docId);
   }
   // Nobody asked for it: no "we're checking" yet. The check says "got your proof" only if it is proof
   // (incomeDocs.ackUnaskedProof); anything else stays in their support ticket.
   if (reason === 'unasked') return true;

   const { data: user } = await svc.from('users').select('preferred_locale, market').eq('id', userId).maybeSingle();
   const lang = langOf(user?.preferred_locale, user?.market) as Lang;
   const kind = saved.some((f) => f.mime === 'application/pdf') ? 'file' : 'photo';
   const { data: open } = !(await proofRequiredOn(svc).catch(() => false)) ? { data: null } : await svc
      .from('pre_screenings')
      .select('id')
      .eq('user_id', userId)
      .eq('status', 'open')
      .eq('intake_flow', true)
      .gte('created_at', new Date(Date.now() - 7 * DAY).toISOString())
      .limit(1)
      .maybeSingle();
   const sent = await sendMessengerMessage(contactId, { text: photoReply(lang, total, kind, Boolean(open), open ? null : await sendLinkFor(svc, userId), await looksFor(svc, pictures)), answers: true });
   if (!sent.ok) console.error('messenger photo intake: reply failed', sent.reason);

   // No team post here: the check posts under their pre-screening card once the AI has seen it, and a photo
   // that isn't proof of income (a Moodeng screen, an error) is never posted as one (2026-11-30).
   return true;
}

/**
 * A photo sent on Messenger as the answer to "screenshot of the chat where you got this payslip" (p2): saved
 * to income-docs/<user>/answers/ and recorded with save_income_doc_answer, so the last answer starts the AI
 * re-read and the chat-date check, same as an upload on /documents. False when nothing could be saved.
 */
async function answerPayslipScreenshot(svc: Svc, userId: string, contactId: string, urls: string[]): Promise<boolean> {
   const docId = await openPayslipScreenshot(svc, userId);
   if (!docId) return false;
   let img: { bytes: Uint8Array; mime: string } | null = null;
   for (const url of urls.slice(0, MAX_FILES)) {
      img = await download(url);
      if (img) break;
   }
   if (!img) return false;
   const ext = img.mime === 'image/png' ? 'png' : img.mime === 'image/webp' ? 'webp' : 'jpg';
   const path = `${userId}/answers/messenger-${crypto.randomUUID()}.${ext}`;
   const { error } = await svc.storage.from('income-docs').upload(path, img.bytes, { contentType: img.mime, upsert: false });
   if (error) {
      console.error('messenger photo intake: screenshot upload failed', error.message);
      return false;
   }
   const { data: left, error: saveError } = await svc.rpc('save_income_doc_answer', {
      p_doc: docId,
      p_user: userId,
      p_qid: SCREENSHOT_QID,
      p_answer: `photo:${path}`,
      p_via: 'messenger'
   });
   if (saveError || typeof left !== 'number' || left < 0) {
      if (saveError) console.error('messenger photo intake: screenshot answer failed', saveError.message);
      return false;
   }
   const { data: user } = await svc.from('users').select('preferred_locale, market').eq('id', userId).maybeSingle();
   const sent = await sendMessengerMessage(contactId, { text: SCREENSHOT_REPLY[langOf(user?.preferred_locale, user?.market) as Lang], answers: true });
   if (!sent.ok) console.error('messenger photo intake: screenshot reply failed', sent.reason);
   return true;
}
