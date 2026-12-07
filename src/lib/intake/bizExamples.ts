// EVIDENCE business branch (switch evidence_business): "what a good one looks like" on every business photo card. One
// short tip per kind of photo, keyed by the photo's id in the business table (src/lib/intake/business.ts). The small
// drawing that goes with it is drawn in code (src/app/screen/intake/BizExample.tsx); there is no real photo anywhere.
//   - Phone only: decoration. Never uploaded, never sent to the server, never in any AI prompt. The business table
//     stays byte-for-byte mirrored with the server (supabase/functions/_shared/intakeBusiness.ts), so this lives here.
//   - A photo id with no tip here gets the table's own hint line, and the drawing "the whole thing in the frame".
//   - Titles style: **…** is drawn bold. Few words. Every Filipino line is marked "FIL: native check".
// Pure: no imports, no I/O.

export type ExampleText = { en: string; fil: string };
const t = (en: string, fil: string): ExampleText => ({ en, fil });

/** The drawings there are (BizExample.tsx). 'frame' = the generic one: the whole thing in the frame. */
export type ExampleDrawing =
   | 'menu'
   | 'stove'
   | 'shelves'
   | 'stall'
   | 'boxes'
   | 'receipt'
   | 'tricycle'
   | 'toolbox'
   | 'permit'
   | 'notebook'
   | 'phone'
   | 'frame';

export type BizExample = { drawing: ExampleDrawing; tip: ExampleText };

/** By the business table's photo id. */
export const BIZ_EXAMPLES: Record<string, BizExample> = {
   // Food
   menu: { drawing: 'menu', tip: t('The **whole menu**, prices easy to read.', 'Ang **buong menu**, kita ang mga presyo.') }, // FIL: native check
   kitchen: { drawing: 'stove', tip: t('Step back. The **stove and pots** in one photo.', 'Umatras. Kita ang **kalan at kaldero** sa isang picture.') }, // FIL: native check
   food: { drawing: 'frame', tip: t('**All the food** on display, as customers see it.', '**Lahat ng pagkain** na naka-display, gaya ng nakikita ng customer.') }, // FIL: native check
   receipt: { drawing: 'receipt', tip: t('The **whole receipt**, top to bottom.', 'Ang **buong resibo**, mula taas hanggang baba.') }, // FIL: native check
   // Sari-sari store
   shelves: { drawing: 'shelves', tip: t('Step back. **All the shelves** in one photo.', 'Umatras. **Lahat ng estante** sa isang picture.') }, // FIL: native check
   utang: { drawing: 'notebook', tip: t('The **whole page**, names and amounts readable.', 'Ang **buong page**, kita ang pangalan at halaga.') }, // FIL: native check
   // Market or street stall
   stall: { drawing: 'stall', tip: t('Your **whole stall**, counter and goods.', 'Ang **buong puwesto** mo, kasama ang paninda.') }, // FIL: native check
   ticket: { drawing: 'receipt', tip: t('The **whole ticket**, date readable.', 'Ang **buong ticket**, kita ang petsa.') }, // FIL: native check
   // Online selling
   dashboard: { drawing: 'phone', tip: t('The **whole screen**, this month’s sales showing.', 'Ang **buong screen**, kita ang benta ngayong buwan.') }, // FIL: native check
   orders: { drawing: 'phone', tip: t('The **orders list**, dates showing.', 'Ang **listahan ng order**, kita ang mga petsa.') }, // FIL: native check
   stock: { drawing: 'boxes', tip: t('Step back. **All your stock** in one photo.', 'Umatras. **Lahat ng stock** mo sa isang picture.') }, // FIL: native check
   // Rides or delivery
   earnings: { drawing: 'phone', tip: t('The **whole earnings screen**, total showing.', 'Ang **buong earnings screen**, kita ang total.') }, // FIL: native check
   vehicle: { drawing: 'tricycle', tip: t('The **whole vehicle**, plate readable.', 'Ang **buong sasakyan**, kita ang plaka.') }, // FIL: native check
   licence: { drawing: 'frame', tip: t('The **front of the card**, not blurry.', 'Ang **harap ng card**, hindi malabo.') }, // FIL: native check
   // Services
   workarea: { drawing: 'frame', tip: t('Step back. The **whole place** in one photo.', 'Umatras. Ang **buong lugar** sa isang picture.') }, // FIL: native check
   tools: { drawing: 'toolbox', tip: t('**All your tools** together, in one photo.', '**Lahat ng gamit** mo, magkakasama sa isang picture.') }, // FIL: native check
   prices: { drawing: 'menu', tip: t('The **whole price list**, every price readable.', 'Ang **buong listahan ng presyo**, kita lahat.') }, // FIL: native check
   messages: { drawing: 'phone', tip: t('**Two chats** about a job, dates showing.', '**Dalawang chat** tungkol sa trabaho, kita ang petsa.') }, // FIL: native check
   // Farming or fishing
   land: { drawing: 'frame', tip: t('Step back. **All of it**, wide.', 'Umatras. **Kita lahat**, malawak.') }, // FIL: native check
   buyer_receipt: { drawing: 'receipt', tip: t('The **whole slip**, date and total readable.', 'Ang **buong slip**, kita ang petsa at total.') }, // FIL: native check
   // Every kind: the permit and, paid in cash, the sales notebook
   permit: { drawing: 'permit', tip: t('The **whole permit**, every corner in.', 'Ang **buong permit**, kita lahat ng gilid.') }, // FIL: native check
   notebook: { drawing: 'notebook', tip: t('The **open page**, this month’s rows readable.', 'Ang **bukas na page**, kita ang sulat ngayong buwan.') } // FIL: native check
};

/** The small corner tag on every example, so a screenshot of it can never pass as their own photo. */
export const EXAMPLE_TAG: ExampleText = t('Example', 'Halimbawa'); // FIL: native check

/** The example for one photo of the table: its drawing and tip, else the frame and the table's hint. Pure. */
export const bizExampleFor = (photo: { id: string; hint: ExampleText }): BizExample =>
   BIZ_EXAMPLES[photo.id] ?? { drawing: 'frame', tip: photo.hint };
