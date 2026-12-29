// Fake-document checks that read the file itself, in plain code — no AI involved, so they work the
// same whichever model reads the document. Used by incomeDocs.ts.
//
//   imageInfo       width/height from the PNG / JPEG / WebP header
//   aiSize          a "screenshot" in a standard AI-generator size (1024×1024, 1024×1536…) — real
//                   phone screenshots are the phone's screen size
//   fileMarkers     tags hidden in the file: "made with AI" labels (C2PA / IPTC trainedAlgorithmicMedia),
//                   generator names (OpenAI, Midjourney, Stable Diffusion's prompt text…) and photo
//                   editors. Finding one proves it; not finding one proves nothing (re-saving strips them).
//   rowKeys         date|amount per transaction, to spot the same history sent by different accounts
//   gcashRefIssues  GCash reference numbers are 13 digits and never repeat; made-up ones often aren't

export type ImageInfo = { format: 'png' | 'jpeg' | 'webp'; width: number; height: number };

const u16be = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
const u16le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8);
const u24le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const u32be = (b: Uint8Array, i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));

/** Width and height from the image header, or null for anything else. Pure. */
export const imageInfo = (b: Uint8Array): ImageInfo | null => {
   if (b.length > 24 && b[0] === 0x89 && ascii(b, 1, 3) === 'PNG') return { format: 'png', width: u32be(b, 16), height: u32be(b, 20) };
   if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
      let i = 2;
      while (i + 9 < b.length) {
         if (b[i] !== 0xff) {
            i++;
            continue;
         }
         const marker = b[i + 1];
         // SOF markers carry the frame size (C4 = DHT, C8 = JPG, CC = DAC are not frames).
         if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
            return { format: 'jpeg', height: u16be(b, i + 5), width: u16be(b, i + 7) };
         }
         if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
            i += 2;
            continue;
         }
         i += 2 + u16be(b, i + 2);
      }
      return null;
   }
   if (b.length > 30 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') {
      const chunk = ascii(b, 12, 4);
      if (chunk === 'VP8X') return { format: 'webp', width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
      if (chunk === 'VP8L') {
         const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
         return { format: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
      }
      if (chunk === 'VP8 ') return { format: 'webp', width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
   }
   return null;
};

// Output sizes of the common image generators (ChatGPT/DALL·E, Midjourney, Stable Diffusion/SDXL,
// Flux, Gemini/Imagen). No phone screen is one of these.
const AI_SIZES = new Set(
   [
      [1024, 1024],
      [1024, 1536],
      [1024, 1792],
      [2048, 2048],
      [512, 512],
      [768, 768],
      [896, 1152],
      [832, 1216],
      [768, 1344],
      [640, 1536],
      [1088, 1920],
      [928, 1664],
      [864, 1536],
      [1536, 2048]
   ].flatMap(([w, h]) => [`${w}x${h}`, `${h}x${w}`])
);

/** True when the image is exactly a standard AI-generator size. Pure. */
export const isAiSize = (info: ImageInfo | null) => Boolean(info && AI_SIZES.has(`${info.width}x${info.height}`));

export type FileMarkers = { aiLabel: string | null; generator: string | null; editor: string | null };

const GENERATORS: Array<[RegExp, string]> = [
   [/OpenAI|ChatGPT|DALL[-·]?E/, 'OpenAI / ChatGPT'],
   [/Midjourney/i, 'Midjourney'],
   [/Stable Diffusion|Negative prompt:|Steps: \d+, Sampler:/, 'Stable Diffusion'],
   [/ComfyUI|"class_type"/, 'ComfyUI'],
   [/Adobe Firefly/i, 'Adobe Firefly'],
   [/Google Gemini|Imagen/, 'Google Gemini / Imagen'],
   [/Ideogram/, 'Ideogram'],
   [/black-forest-labs|FLUX\.1/, 'Flux'],
   [/Leonardo\.Ai/i, 'Leonardo'],
   [/Grok|xAI Aurora/, 'Grok']
];

const EDITORS: Array<[RegExp, string]> = [
   [/Adobe Photoshop/, 'Photoshop'],
   [/Snapseed/, 'Snapseed'],
   [/PicsArt/i, 'PicsArt'],
   [/Canva/, 'Canva'],
   [/GIMP/, 'GIMP'],
   [/Pixelmator/, 'Pixelmator'],
   [/Lightroom/, 'Lightroom'],
   [/Meitu/, 'Meitu']
];

/**
 * Google's own words for its AI pictures ("Created by Google Generative AI", "Added imperceptible SynthId watermark"),
 * written in capitals as it likes. They count as the STAMP (aiLabel), never as a maker's name in GENERATORS: a photo enhancer
 * such as Remini leaves the very same words (ENHANCER_NOTE), and a name in that list turns people down by itself.
 */
const GOOGLE_AI = /Google Generative AI|SynthID/i;

/** A picture in a PDF whose short side is under this many pixels is a logo or a banner, never the page itself. */
const DECORATION_PX = 500;

/**
 * The PDF without its small pictures (logos, banners). A bank's own banner can carry "Adobe Photoshop": the one on
 * BPI's statements does (2026-12-28), which says nothing about who touched the statement. A page-size picture stays in, because a PDF
 * can be one edited photo. Anything that is not a PDF comes back as it is. Pure.
 */
export const withoutDecoration = (b: Uint8Array): Uint8Array => {
   if (ascii(b, 0, 5) !== '%PDF-') return b;
   const text = new TextDecoder('latin1').decode(b);
   const out = b.slice();
   const starts = /stream\r?\n(?=\xff\xd8\xff)/g;
   for (let m = starts.exec(text); m; m = starts.exec(text)) {
      const from = m.index + m[0].length;
      const end = text.indexOf('endstream', from);
      if (end < 0) break;
      const info = imageInfo(b.subarray(from, end));
      if (info && Math.min(info.width, info.height) < DECORATION_PX) out.fill(0, from, end);
      starts.lastIndex = end;
   }
   return out;
};

const markerText = (b: Uint8Array): string => {
   const window = 256 * 1024;
   let head = b;
   if (b.length > window * 2) {
      head = new Uint8Array(window * 2);
      head.set(b.subarray(0, window));
      head.set(b.subarray(b.length - window), window);
   }
   return new TextDecoder('latin1').decode(head);
};

/**
 * Tags hidden in the file's metadata. Only the first and last 256 KB are searched: metadata lives in
 * the header (and C2PA sometimes at the end), and the compressed pixels in between are noise. Pure.
 */
export const fileMarkers = (b: Uint8Array): FileMarkers => {
   const text = markerText(b);
   // The IPTC "digital source type" that C2PA Content Credentials and Google/OpenAI/Adobe use for AI images.
   const aiLabel = /trainedAlgorithmicMedia|algorithmicMedia/.test(text) || GOOGLE_AI.test(text) ? 'labelled as AI-made (Content Credentials)' : null;
   const generator = GENERATORS.find(([re]) => re.test(text))?.[1] ?? null;
   const editorIn = (t: string) => EDITORS.find(([re]) => re.test(t))?.[1] ?? null;
   // Only a file that shows an editor is looked at again without its small pictures: that reads the whole file.
   const editor = editorIn(text) && editorIn(markerText(withoutDecoration(b)));
   return { aiLabel, generator, editor };
};

/**
 * What an AI stamp can also mean (George, 2026-12-22): a photo enhancer such as Remini redraws the picture with Google's AI
 * and leaves the same stamp. So the stamp alone (`ai_label`) never calls a paper fake: we ask for the original, and it is
 * never approved by itself, because a redrawn picture can show other numbers. A maker's own name in the file
 * (`ai_generator`: ChatGPT, Midjourney…) stays a hard sign.
 */
export const ENHANCER_NOTE = 'A photo enhancer like Remini leaves the same stamp: ask for the original';

export type AiStamp = { maker: string | null; notes: string[] };
/**
 * The stamp's own words, for the team to read: Content Credentials keep each step's "description" as text ("Created by
 * Google Generative AI."). Null when the file has no AI stamp; notes can be empty (a stamp without words). Pure.
 */
export const aiStamp = (b: Uint8Array): AiStamp | null => {
   if (!fileMarkers(b).aiLabel) return null;
   const text = new TextDecoder('latin1').decode(b);
   const notes: string[] = [];
   for (let k = text.indexOf('kdescription'); k >= 0; k = text.indexOf('kdescription', k + 1)) {
      // CBOR text: 0x60 + length for a short one, or 0x78 and one byte of length.
      const at = k + 12;
      const long = b[at] === 0x78;
      const length = long ? b[at + 1] : b[at] >= 0x60 && b[at] < 0x78 ? b[at] - 0x60 : 0;
      const from = at + (long ? 2 : 1);
      const note = text.slice(from, from + length).replace(/\.$/, '').trim();
      if (note.length > 3 && /^[\x20-\x7e]+$/.test(note) && !notes.includes(note)) notes.push(note);
   }
   const maker = /Google C2PA/.test(text) ? 'Google' : /OpenAI|ChatGPT/.test(text) ? 'OpenAI' : /Adobe/.test(text) ? 'Adobe' : null;
   return { maker, notes: notes.slice(0, 4) };
};

/** date|amount for each transaction, to compare histories across accounts. Pure. */
export const rowKeys = (rows: Array<{ date: string; amount: number }>) => [...new Set(rows.map((r) => `${r.date}|${Math.round(r.amount * 100) / 100}`))];

/** Share of this history's rows that also appear in another document (0–1). Pure. */
export const rowOverlap = (mine: string[], theirs: string[]) => {
   if (!mine.length) return 0;
   const set = new Set(theirs);
   return mine.filter((k) => set.has(k)).length / mine.length;
};

/**
 * GCash reference numbers (printed as "Ref No. 1234 567 890123") are 13 digits and unique per
 * transaction. Reads them out of the rows' source text. Pure.
 */
export const gcashRefIssues = (rows: Array<{ source_text: string }>) => {
   const refs: string[] = [];
   for (const r of rows) {
      // At most 3 space-separated digit groups ("1234 567 890123"), so an amount after it isn't swallowed.
      const m = r.source_text.match(/Ref(?:erence)?\.?\s*(?:No\.?|#|Number)?\s*:?\s*(\d{1,13}(?: \d{1,13}){0,2})(?!\d)/i);
      if (m) refs.push(m[1].replace(/\D/g, ''));
   }
   const wrongLength = refs.filter((r) => r.length !== 13);
   const repeated = refs.filter((r, i) => refs.indexOf(r) !== i);
   return { found: refs.length, wrongLength, repeated: [...new Set(repeated)] };
};
