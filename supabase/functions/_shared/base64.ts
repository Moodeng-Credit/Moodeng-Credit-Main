// Files as base64 text for an AI request, and back. One place, because this was the biggest use of processor time in a
// grading: an edge worker may use 2 s of it in all, whatever it waits for, and is then stopped half-way (2026-12-24: an
// application with 21 MB of videos and photos was stopped four times out of four, and nobody would have graded it).
// apply in small pieces instead of a spread, and a plain loop instead of Uint8Array.from with a callback: the same text
// and the same bytes for about a seventh (packing) and a twentieth (unpacking) of the time.
const PIECE = 0x2000;

export const toBase64 = (bytes: Uint8Array): string => {
   let s = '';
   for (let i = 0; i < bytes.length; i += PIECE) s += String.fromCharCode.apply(null, bytes.subarray(i, i + PIECE) as unknown as number[]);
   return btoa(s);
};

export const fromBase64 = (text: string): Uint8Array<ArrayBuffer> => {
   const s = atob(text);
   const out = new Uint8Array(s.length);
   for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
   return out;
};
