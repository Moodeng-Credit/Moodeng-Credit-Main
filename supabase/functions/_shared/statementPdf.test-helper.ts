// TEST ONLY (statementRead.test.ts): builds a small text PDF, optionally locked with a user password using
// the PDF Standard Security Handler, revision 2 (RC4, 40-bit key: PDF 1.7 spec, 7.6.3, algorithms 2, 3, 4).
// GCash and most bank statements use a stronger revision, but every revision is opened by the same pdf.js
// code path given a password, which is what the statement reader relies on. Invented text only.
import { createHash } from 'node:crypto';

const PAD = new Uint8Array([
   0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08, 0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c,
   0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a
]);
const md5 = (...parts: Uint8Array[]) => {
   const h = createHash('md5');
   for (const p of parts) h.update(p);
   return new Uint8Array(h.digest());
};
const rc4 = (key: Uint8Array, data: Uint8Array) => {
   const s = new Uint8Array(256).map((_, i) => i);
   for (let i = 0, j = 0; i < 256; i++) {
      j = (j + s[i] + key[i % key.length]) & 255;
      [s[i], s[j]] = [s[j], s[i]];
   }
   const out = new Uint8Array(data.length);
   for (let k = 0, i = 0, j = 0; k < data.length; k++) {
      i = (i + 1) & 255;
      j = (j + s[i]) & 255;
      [s[i], s[j]] = [s[j], s[i]];
      out[k] = data[k] ^ s[(s[i] + s[j]) & 255];
   }
   return out;
};
const padded = (pw: string) => {
   const b = new TextEncoder().encode(pw).slice(0, 32);
   const out = new Uint8Array(32);
   out.set(b);
   out.set(PAD.slice(0, 32 - b.length), b.length);
   return out;
};
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const latin1 = (b: Uint8Array) => String.fromCharCode(...b);

/** Escapes a PDF literal string. */
const lit = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);

/**
 * A one-page PDF whose page prints `lines` (one per line). With `password` it is encrypted so that it opens
 * only with that user password (owner password = a different invented string).
 */
export const makeStatementPdf = (lines: string[], password: string | null = null): Uint8Array<ArrayBuffer> => {
   const content = ['BT', '/F1 10 Tf', '12 TL', '40 800 Td', ...lines.map((l) => `(${lit(l)}) '`), 'ET'].join('\n');
   const id = md5(new TextEncoder().encode(`statement-test-${lines.join('|')}`));
   const P = -4;
   let key: Uint8Array | null = null;
   let O = '';
   let U = '';
   if (password !== null) {
      const ownerKey = md5(padded('owner-not-the-borrower')).slice(0, 5);
      const o = rc4(ownerKey, padded(password));
      const p = new Uint8Array(4);
      new DataView(p.buffer).setInt32(0, P, true);
      key = md5(padded(password), o, p, id).slice(0, 5);
      O = hex(o);
      U = hex(rc4(key, PAD));
   }
   const objKey = (n: number) => {
      const extra = new Uint8Array([n & 255, (n >> 8) & 255, (n >> 16) & 255, 0, 0]);
      const k = md5(key as Uint8Array, extra);
      return k.slice(0, Math.min(16, (key as Uint8Array).length + 5));
   };
   const stream = (n: number, raw: string) => {
      const bytes = new TextEncoder().encode(raw);
      return key ? latin1(rc4(objKey(n), bytes)) : raw;
   };
   const c4 = stream(4, content);
   const objs = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
      `<< /Length ${c4.length} >>\nstream\n${c4}\nendstream`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      ...(key ? [`<< /Filter /Standard /V 1 /R 2 /O <${O}> /U <${U}> /P ${P} >>`] : [])
   ];
   let out = '%PDF-1.4\n';
   const offsets: number[] = [];
   objs.forEach((body, i) => {
      offsets.push(out.length);
      out += `${i + 1} 0 obj\n${body}\nendobj\n`;
   });
   const xref = out.length;
   out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
   out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R${key ? ` /Encrypt ${objs.length} 0 R` : ''} /ID [<${hex(id)}> <${hex(id)}>] >>\nstartxref\n${xref}\n%%EOF\n`;
   const bytes = new Uint8Array(out.length);
   for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255;
   return bytes;
};

/** A PDF whose letters are nameless drawings, numbered from 0 as they come up: what Ghostscript makes of a printed page. */
export const brokenPdf = (pages: string[][]): Uint8Array<ArrayBuffer> => {
   const codes = new Map<string, number>();
   for (const c of pages.flat().join('')) if (!codes.has(c)) codes.set(c, codes.size);
   const hex = (s: string) => [...s].map((c) => (codes.get(c) as number).toString(16).padStart(2, '0')).join('');
   const n = codes.size;
   const font = 3;
   const stream = (body: string) => `<</Length ${body.length}>>stream\n${body}\nendstream`;
   const objects = [
      '<</Type/Catalog/Pages 2 0 R>>',
      `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}]>>`,
      `<</Type/Font/Subtype/Type3/FontBBox[0 0 1000 1000]/FontMatrix[.001 0 0 .001 0 0]/FirstChar 0/LastChar ${n - 1}/Widths[${'600 '.repeat(n)}]/Resources<<>>` +
         `/Encoding<</Type/Encoding/Differences[0 ${Array.from({ length: n }, (_, i) => `/a${i}`).join('')}]>>/CharProcs<<${Array.from({ length: n }, (_, i) => `/a${i} 4 0 R`).join('')}>>>>`,
      stream('600 0 0 0 500 700 d1 0 0 500 700 re f'),
      ...pages.flatMap((lines, i) => [
         `<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F ${font} 0 R>>>>/Contents ${6 + i * 2} 0 R>>`,
         stream(`BT /F 10 Tf 14 TL 40 750 Td ${lines.map((l) => `<${hex(l)}> Tj T*`).join(' ')} ET`)
      ])
   ];
   let out = '%PDF-1.4\n';
   const at = objects.map((o, i) => {
      const start = out.length;
      out += `${i + 1} 0 obj\n${o}\nendobj\n`;
      return `${String(start).padStart(10, '0')} 00000 n \n`;
   });
   const xref = out.length;
   out += `xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.join('')}trailer\n<</Size ${at.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
   return new TextEncoder().encode(out) as Uint8Array<ArrayBuffer>;
};
