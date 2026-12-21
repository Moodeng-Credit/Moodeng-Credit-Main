// Is a photo sent on Messenger worth keeping? (George, 2026-12-02: "make sure the actual stuff in it is
// relevant".) One small Gemini look per photo, before messengerAttachmentArchive.ts stores it.
// Kept: IDs, proof of income, payment/transfer proof, screenshots of an app, wallet, error or chat, any
// other document or bill, and photos of their work or business (a borrower's sacks of onions in a storeroom
// were dropped as 'other_photo' on the first backfill, 2026-12-03). Dropped: selfies and photos of people, memes, stickers and reaction GIFs, food,
// places, objects, anything else unrelated. Files (PDF…) are documents and skip the look.
// "proof_of_income" was one label until 2026-12-19, and took in any wallet balance: GCrypto and PDAX cash-out screens
// were filed as proof of income. Now each paper has its own name, and a balance alone is a wallet_screen, never income.
// When the AI can't answer (no key, error, unreadable reply) the photo is KEPT: never lose a real one. 'unchecked' =
// Google was down or out of credit: messengerAttachmentArchive.ts sorts it again later. 'unsorted' = it answered, but
// not with one of our words: not tried again.
// Two AIs look at every photo, Google and DeepSeek (George 2026-12-19: "use both and check they agree"; he knows DeepSeek
// then sees IDs too). category = Google's label, second = DeepSeek's; the team's file list marks a photo where they name
// different kinds. One of them down = the other one's label alone, and that is not a disagreement.
// A photo is left out only when Google says so and DeepSeek does not object; DeepSeek alone never leaves one out.
// Off: telegram_bot_settings.messenger_second_look = off (Google alone). Compare DeepSeek with labels given by hand, nothing
// saved: admin-messenger { action: 'sort_check', ids: [messenger_attachments id, …] }.
// Keys: DB vault GEMINI_API_KEY via public.gemini_api_key() (service_role only); DEEPSEEK_API_KEY in the environment.
import { withToday } from './aiToday.ts';
import { chatTokens, geminiTokens, logAiUsage } from './aiUsage.ts';
import { GEMINI_MODEL } from './geminiModel.ts';
import { gifToPng, isGif } from './gifToPng.ts';

const URL_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const DEEPSEEK_URL = 'https://api.deepseek.com/chat/completions';
/** DeepSeek's model that sees pictures (as incomeDocs.ts READER_MODEL; that file is too heavy to load for one word). */
const DEEPSEEK_MODEL = 'deepseek-flash';

export const KEEP = [
   'id',
   'payslip',
   'job_paper',
   'money_history',
   'remittance',
   'wallet_screen',
   'payment_proof',
   'screenshot',
   'bill',
   'document',
   'work_or_business'
] as const;
export const DROP = ['person_photo', 'meme_or_sticker', 'other_photo'] as const;
export type Category = (typeof KEEP)[number] | (typeof DROP)[number];

export type Relevance = { keep: boolean; category: Category | 'file' | 'unchecked' | 'unsorted'; /** DeepSeek's label when both looked; null = one AI only. */ second: Category | null };

const SYSTEM = `A borrower of Moodeng (a small-loan app in the Philippines and Indonesia) sent this picture to our Facebook Page on Messenger. Say what it is, so we keep only what matters for their account.

Categories:
- id: an ID card, passport, license, or a selfie holding an ID
- payslip: a payslip, pay advice or salary voucher: what an employer paid one worker, with pay and deductions
- job_paper: a certificate of employment, job contract, appointment paper or salary notice
- money_history: a list of several dated transactions, or a statement, from a bank, GCash, Maya or other wallet, or a rider's, driver's or seller's earnings list
- remittance: a money transfer slip (Western Union, Ria, Palawan, Cebuana) between people
- wallet_screen: one screen of a wallet, bank or crypto app (GCrypto, Coins, PDAX, GCash home) with a balance, a portfolio, a coin, an address or a QR code, and no list of dated transactions
- payment_proof: one single transfer, payment, cash-in, cash-out, crypto send or QR payment: a receipt or its screen
- screenshot: any other screenshot: an app, a website, an error message, a loan page, a chat or text conversation
- bill: an electric, water, internet, phone, rent, school or hospital bill
- document: any other paper: a letter, a form, a medical or school document, a barangay certificate, a business permit
- work_or_business: anything that shows how they earn: their shop, stall, stock or goods for sale (sacks of produce, sari-sari store shelves), farm, workplace, work tools or vehicle, a uniform or company ID lanyard, them at work, an order or delivery
- person_photo: a selfie or photo of people with no document in it and not at work
- meme_or_sticker: a meme, sticker, emoji art, reaction image or GIF, greeting card
- other_photo: food, places, animals, objects, anything else with nothing to do with their work

A balance is not income: a wallet, bank or crypto screen that shows only how much is in it is wallet_screen, even when the amount is large. money_history needs at least two transactions, each with its own amount.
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

type Photo = { mime: string; bytes: Uint8Array };

/** The off switch: telegram_bot_settings.messenger_second_look = off. Not set = on; can't be read = not this time. */
// deno-lint-ignore no-explicit-any
async function secondLookOn(svc: any): Promise<boolean> {
   const { data, error } = await svc.from('telegram_bot_settings').select('value').eq('key', 'messenger_second_look').maybeSingle();
   return !error && String((data as { value?: unknown } | null)?.value ?? 'on').replace(/"/g, '').trim().toLowerCase() !== 'off';
}

/** DeepSeek's word for the photo, or null when it can't say. Never throws. */
export async function deepseekCategory(img: Photo): Promise<Category | null> {
   const key = Deno.env.get('DEEPSEEK_API_KEY');
   if (!key || !/^image\/(jpeg|png|webp)$/.test(img.mime)) return null;
   try {
      // Asked once more when their JSON mode answers blank, or when we asked too much at once (429).
      for (let attempt = 0; attempt < 2; attempt++) {
         const res = await fetch(DEEPSEEK_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
            signal: AbortSignal.timeout(15_000),
            body: JSON.stringify({
               model: DEEPSEEK_MODEL,
               // On by default, and it uses up max_tokens before the answer.
               thinking: { type: 'disabled' },
               max_tokens: 100,
               temperature: 0,
               response_format: { type: 'json_object' },
               messages: [
                  { role: 'system', content: withToday(SYSTEM) },
                  {
                     role: 'user',
                     content: [
                        { type: 'image_url', image_url: { url: `data:${img.mime};base64,${toBase64(img.bytes)}`, detail: 'high' } },
                        { type: 'text', text: 'What is this picture? Reply in json with one category.' }
                     ]
                  }
               ]
            })
         });
         if (res.status === 429 && attempt === 0) {
            await res.body?.cancel();
            await new Promise((r) => setTimeout(r, 1500));
            continue;
         }
         if (!res.ok) throw new Error(`${res.status} ${(await res.text().catch(() => '')).slice(0, 160)}`);
         const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
         logAiUsage('messenger_second_look', DEEPSEEK_MODEL, chatTokens(json));
         const category = categoryFromText(json.choices?.[0]?.message?.content ?? '');
         if (category) return category;
      }
      return null;
   } catch (err) {
      console.error('messenger relevance: deepseek', err instanceof Error ? err.message.slice(0, 200) : err);
      return null;
   }
}

/** DeepSeek's label, or null: switched off, down, or no word of ours. */
// deno-lint-ignore no-explicit-any
async function secondLook(svc: any, img: Photo): Promise<Category | null> {
   try {
      return (await secondLookOn(svc)) ? await deepseekCategory(img) : null;
   } catch (err) {
      console.error('messenger relevance: second look failed', err instanceof Error ? err.message : err);
      return null;
   }
}

/** The picture in a form the AIs read: a GIF becomes its first frame. Null when it can't be opened. */
export async function readablePhoto(file: Photo): Promise<Photo | null> {
   if (GEMINI_IMAGES.test(file.mime)) return file;
   const png = isGif(file.bytes) ? await gifToPng(file.bytes) : null;
   return png ? { mime: 'image/png', bytes: png } : null;
}

/** Google's label. 'unchecked' = it could not look now; 'unsorted' = it can't take this picture, or gave no word of ours. */
// deno-lint-ignore no-explicit-any
async function geminiCategory(svc: any, img: Photo): Promise<Category | 'unsorted' | 'unchecked'> {
   try {
      const { data: key } = await svc.rpc('gemini_api_key');
      if (typeof key !== 'string' || !key) return 'unchecked';
      const res = await fetch(`${URL_BASE}/${GEMINI_MODEL}:generateContent`, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
         signal: AbortSignal.timeout(30_000),
         body: JSON.stringify({
            systemInstruction: { parts: [{ text: withToday(SYSTEM) }] },
            contents: [{ role: 'user', parts: [{ inlineData: { mimeType: img.mime, data: toBase64(img.bytes) } }] }],
            // Thinking counts against maxOutputTokens: 200 cut 1 in 7 answers off mid-JSON (2026-12-03).
            generationConfig: { responseMimeType: 'application/json', temperature: 0, maxOutputTokens: 1500, thinkingConfig: { thinkingLevel: 'low' } }
         })
      });
      if (!res.ok) {
         const why = (await res.text().catch(() => '')).slice(0, 400);
         console.error('messenger relevance: gemini', res.status, why.slice(0, 200));
         // 400 = it can't take this picture (a wrong key is a 400 too). Anything else (402 no credit, 429, 5xx) is
         // Google's side.
         return res.status === 400 && !/api.?key/i.test(why) ? 'unsorted' : 'unchecked';
      }
      const json = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> };
      logAiUsage('messenger_archive_relevance', GEMINI_MODEL, geminiTokens(json));
      const text = (json.candidates?.[0]?.content?.parts ?? [])
         .filter((p) => !p.thought && typeof p.text === 'string')
         .map((p) => p.text)
         .join('');
      return categoryFromText(text) ?? 'unsorted';
   } catch (err) {
      console.error('messenger relevance failed', err instanceof Error ? err.message : err);
      return 'unchecked';
   }
}

/** Never throws. */
export async function photoRelevance(
   // deno-lint-ignore no-explicit-any
   svc: any,
   file: Photo
): Promise<Relevance> {
   if (!file.mime.startsWith('image/')) return { keep: true, category: 'file', second: null };
   const img = await readablePhoto(file).catch(() => null);
   if (!img) return { keep: true, category: 'unsorted', second: null };
   const [google, second] = await Promise.all([geminiCategory(svc, img), secondLook(svc, img)]);
   if (google === 'unsorted' || google === 'unchecked') return { keep: true, category: second ?? google, second: null };
   return { keep: keepCategory(google) || (second !== null && keepCategory(second)), category: google, second };
}
