// Is a photo sent on Messenger worth keeping? (George, 2026-12-02: "make sure the actual stuff in it is
// relevant".) One small Gemini look per photo, before messengerAttachmentArchive.ts stores it.
// Kept: IDs, proof of income, payment/transfer proof, screenshots of an app, wallet, error or chat, any
// other document or bill, and photos of their work or business (a borrower's sacks of onions in a storeroom
// were dropped as 'other_photo' on the first backfill, 2026-12-03). Dropped: selfies and photos of people, memes, stickers and reaction GIFs, food,
// places, objects, anything else unrelated. Files (PDF…) are documents and skip the look.
// When the AI can't answer (no key, error, unreadable reply) the photo is KEPT: never lose a real one.
// Key: DB vault GEMINI_API_KEY via public.gemini_api_key() (service_role only).
import { withToday } from './aiToday.ts';
import { geminiTokens, logAiUsage } from './aiUsage.ts';
import { GEMINI_MODEL } from './geminiModel.ts';
import { gifToPng, isGif } from './gifToPng.ts';

const URL_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export const KEEP = ['id', 'proof_of_income', 'payment_proof', 'screenshot', 'document', 'work_or_business'] as const;
export const DROP = ['person_photo', 'meme_or_sticker', 'other_photo'] as const;
export type Category = (typeof KEEP)[number] | (typeof DROP)[number];

export type Relevance = { keep: boolean; category: Category | 'file' | 'unchecked' };

const SYSTEM = `A borrower of Moodeng (a small-loan app in the Philippines and Indonesia) sent this picture to our Facebook Page on Messenger. Say what it is, so we keep only what matters for their account.

Categories:
- id: an ID card, passport, license, or a selfie holding an ID
- proof_of_income: payslip, certificate of employment, salary notice, job contract, bank / GCash / Maya / e-wallet history or balance, remittance slip
- payment_proof: a receipt or screenshot of a transfer, payment, cash-in or cash-out, crypto send, a QR payment
- screenshot: a screenshot of an app, website, wallet, error message, or a chat or text conversation
- document: any other paper or document: a bill, a letter, a form, a medical or school document, a barangay certificate
- work_or_business: anything that shows how they earn: their shop, stall, stock or goods for sale (sacks of produce, sari-sari store shelves), farm, workplace, work tools or vehicle, a uniform or company ID lanyard, them at work, an order or delivery
- person_photo: a selfie or photo of people with no document in it and not at work
- meme_or_sticker: a meme, sticker, emoji art, reaction image or GIF, greeting card
- other_photo: food, places, animals, objects, anything else with nothing to do with their work

When unsure between work_or_business and other_photo, pick work_or_business.

Answer JSON only: {"category": "<one of the above>"}`;

const toBase64 = (bytes: Uint8Array) => {
   let s = '';
   const chunk = 0x8000;
   for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
   return btoa(s);
};

/** The category from Gemini's reply, or null when it isn't one of ours. Pure. */
export const readCategory = (raw: unknown): Category | null => {
   const c = raw && typeof raw === 'object' ? (raw as { category?: unknown }).category : null;
   const s = typeof c === 'string' ? c.trim().toLowerCase() : '';
   return (KEEP as readonly string[]).includes(s) || (DROP as readonly string[]).includes(s) ? (s as Category) : null;
};

/** The category from the reply text, even when the JSON was cut off after the value. Pure. */
export const categoryFromText = (text: string): Category | null => {
   try {
      const parsed = readCategory(JSON.parse(text || '{}'));
      if (parsed) return parsed;
   } catch {
      // cut off: look for the value below
   }
   const m = /"category"\s*:\s*"([a-z_]+)"/i.exec(text);
   return m ? readCategory({ category: m[1] }) : null;
};

export const keepCategory = (c: Category) => (KEEP as readonly string[]).includes(c);

// Gemini reads jpeg, png, webp, heic, heif. A GIF (GCash screens sometimes come as one) is read by its first frame.
const GEMINI_IMAGES = /^image\/(jpeg|png|webp|heic|heif)$/;

export async function photoRelevance(
   // deno-lint-ignore no-explicit-any
   svc: any,
   file: { mime: string; bytes: Uint8Array }
): Promise<Relevance> {
   if (!file.mime.startsWith('image/')) return { keep: true, category: 'file' };
   try {
      let img = file;
      if (!GEMINI_IMAGES.test(file.mime)) {
         const png = isGif(file.bytes) ? await gifToPng(file.bytes) : null;
         if (!png) return { keep: true, category: 'unchecked' };
         img = { mime: 'image/png', bytes: png };
      }
      const { data: key } = await svc.rpc('gemini_api_key');
      if (typeof key !== 'string' || !key) return { keep: true, category: 'unchecked' };
      const res = await fetch(`${URL_BASE}/${GEMINI_MODEL}:generateContent`, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
         signal: AbortSignal.timeout(30_000),
         body: JSON.stringify({
            systemInstruction: { parts: [{ text: withToday(SYSTEM) }] },
            contents: [{ role: 'user', parts: [{ inlineData: { mimeType: img.mime, data: toBase64(img.bytes) } }] }],
            // Thinking counts against maxOutputTokens: 200 cut 1 in 7 answers off mid-JSON (2026-12-03).
            generationConfig: {
               responseMimeType: 'application/json',
               temperature: 0,
               maxOutputTokens: 1500,
               thinkingConfig: { thinkingLevel: 'low' }
            }
         })
      });
      if (!res.ok) {
         console.error('messenger relevance: gemini', res.status, (await res.text().catch(() => '')).slice(0, 200));
         return { keep: true, category: 'unchecked' };
      }
      const json = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> };
      logAiUsage('messenger_archive_relevance', GEMINI_MODEL, geminiTokens(json));
      const text = (json.candidates?.[0]?.content?.parts ?? [])
         .filter((p) => !p.thought && typeof p.text === 'string')
         .map((p) => p.text)
         .join('');
      const category = categoryFromText(text);
      return category ? { keep: keepCategory(category), category } : { keep: true, category: 'unchecked' };
   } catch (err) {
      console.error('messenger relevance failed', err instanceof Error ? err.message : err);
      return { keep: true, category: 'unchecked' };
   }
}
