// "Save as PDF" for the credit record: the same page on one A4 sheet, with the QR code and the date.
//
// No PDF library: the sheet is drawn on a <canvas> with the same words as the page (RecordDocument.tsx),
// saved as one JPEG and wrapped in a small hand-written PDF. The QR block is a link to the live page, so a
// reader can check the PDF is real. Everything stays in the browser: nothing is uploaded.
import {
   formatLongDay,
   formatSince,
   formatStampDay,
   lateLine,
   overdueLine,
   RECORD_COPY,
   recordLink,
   recordLinkText,
   recordSentence,
   SEAL_PATH,
   sealTilt,
   type SharedRecord,
   TICK_PATH
} from '@/lib/creditRecord';

// ── The PDF wrapper (pure: unit-tested) ─────────────────────────────────────────────────────────────────
const A4 = { width: 595.28, height: 841.89 };

/** A link on the page, in PDF points from the bottom-left corner: [left, bottom, right, top]. */
export type PdfLink = { url: string; rect: [number, number, number, number] };

const ascii = (text: string): Uint8Array => Uint8Array.from(text, (char) => char.charCodeAt(0) & 0xff);
const pdfString = (text: string): string => text.replace(/[^\x20-\x7e]/g, '?').replace(/([\\()])/g, '\\$1');
const num = (n: number): string => String(Math.round(n * 100) / 100);

/** One A4 page showing one JPEG edge to edge, with an optional link. */
export const jpegToPdf = (
   jpeg: Uint8Array,
   image: { width: number; height: number },
   options: { title?: string; link?: PdfLink | null } = {}
): Uint8Array => {
   const chunks: Uint8Array[] = [];
   const offsets: number[] = [];
   let length = 0;
   const push = (chunk: Uint8Array | string) => {
      const bytes = typeof chunk === 'string' ? ascii(chunk) : chunk;
      chunks.push(bytes);
      length += bytes.length;
   };
   const object = (body: string, stream?: Uint8Array): number => {
      const id = offsets.length + 1;
      offsets.push(length);
      push(`${id} 0 obj\n${body}\n`);
      if (stream) {
         push('stream\n');
         push(stream);
         push('\nendstream\n');
      }
      push('endobj\n');
      return id;
   };

   push('%PDF-1.4\n');
   push(Uint8Array.from([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

   const link = options.link ?? null;
   // Ids are fixed by the order below: 1 catalog, 2 pages, 3 page, 4 contents, 5 image, then the link, then info.
   const linkId = link ? 6 : null;
   const infoId = link ? 7 : 6;
   const contents = ascii(`q ${num(A4.width)} 0 0 ${num(A4.height)} 0 0 cm /Im0 Do Q`);

   object('<< /Type /Catalog /Pages 2 0 R >>');
   object('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
   object(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(A4.width)} ${num(A4.height)}] ` +
         `/Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R${linkId ? ` /Annots [${linkId} 0 R]` : ''} >>`
   );
   object(`<< /Length ${contents.length} >>`, contents);
   object(
      `<< /Type /XObject /Subtype /Image /Width ${Math.round(image.width)} /Height ${Math.round(image.height)} ` +
         `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`,
      jpeg
   );
   if (link) {
      object(
         `<< /Type /Annot /Subtype /Link /Rect [${link.rect.map(num).join(' ')}] /Border [0 0 0] ` +
            `/A << /S /URI /URI (${pdfString(link.url)}) >> >>`
      );
   }
   object(`<< /Title (${pdfString(options.title ?? 'Credit record')}) /Producer (Moodeng Credit) >>`);

   const xrefAt = length;
   push(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`);
   for (const offset of offsets) push(`${String(offset).padStart(10, '0')} 00000 n \n`);
   push(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`);

   const out = new Uint8Array(length);
   let at = 0;
   for (const chunk of chunks) {
      out.set(chunk, at);
      at += chunk.length;
   }
   return out;
};

export const recordPdfName = (code: string): string => `moodeng-credit-record${code ? `-${code}` : ''}.pdf`;

// ── Drawing the sheet ───────────────────────────────────────────────────────────────────────────────────
const W = 1240;
const H = 1754;
const M = 100;
const CW = W - 2 * M;
const INK = '#141216';
const SOFT = '#45413a';
const MUTED = '#6b665c';
const LINE = '#e3dccb';
const CREAM = '#f6f2e8';
const YELLOW = '#ffd43b';
const FACE = "-apple-system, BlinkMacSystemFont, 'Helvetica Neue', 'Segoe UI', Roboto, Arial, sans-serif";
const face = (weight: number, size: number) => `${weight} ${size}px ${FACE}`;

type Ctx = CanvasRenderingContext2D;
type Piece = { text: string; bold?: boolean };

const fitSize = (ctx: Ctx, text: string, weight: number, size: number, maxWidth: number, floor = 28): number => {
   let s = size;
   ctx.font = face(weight, s);
   while (s > floor && ctx.measureText(text).width > maxWidth) {
      s -= 2;
      ctx.font = face(weight, s);
   }
   return s;
};

/** Wrapped text with bold parts. Returns the y below the last line. */
const drawRich = (
   ctx: Ctx,
   pieces: Piece[],
   box: { x: number; y: number; width: number },
   style: { size: number; lineHeight: number; color: string; boldColor?: string; weight?: number }
): number => {
   const words: Array<{ word: string; bold: boolean }> = [];
   for (const piece of pieces) for (const word of piece.text.split(/\s+/).filter(Boolean)) words.push({ word, bold: Boolean(piece.bold) });
   const fontOf = (bold: boolean) => face(bold ? 800 : (style.weight ?? 500), style.size);
   ctx.font = fontOf(false);
   const space = ctx.measureText(' ').width;
   let x = box.x;
   let y = box.y + style.size;
   for (const { word, bold } of words) {
      ctx.font = fontOf(bold);
      const width = ctx.measureText(word).width;
      if (x > box.x && x + width > box.x + box.width) {
         x = box.x;
         y += style.lineHeight;
      }
      ctx.fillStyle = bold ? (style.boldColor ?? INK) : style.color;
      ctx.fillText(word, x, y);
      x += width + space;
   }
   return y + (style.lineHeight - style.size);
};

const roundRect = (ctx: Ctx, x: number, y: number, width: number, height: number, radius: number) => {
   const r = Math.min(radius, width / 2, height / 2);
   ctx.beginPath();
   ctx.moveTo(x + r, y);
   ctx.arcTo(x + width, y, x + width, y + height, r);
   ctx.arcTo(x + width, y + height, x, y + height, r);
   ctx.arcTo(x, y + height, x, y, r);
   ctx.arcTo(x, y, x + width, y, r);
   ctx.closePath();
};

const drawSeal = (ctx: Ctx, kind: 'on_time' | 'late', x: number, y: number, size: number, tiltDeg = 0) => {
   ctx.save();
   ctx.translate(x + size / 2, y + size / 2);
   ctx.rotate((tiltDeg * Math.PI) / 180);
   ctx.save();
   ctx.scale(size / 54, size / 54);
   ctx.translate(-24, -24);
   const seal = new Path2D(SEAL_PATH);
   if (kind === 'on_time') {
      ctx.fillStyle = YELLOW;
      ctx.fill(seal);
   } else {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.stroke(seal);
   }
   ctx.restore();
   if (kind === 'on_time') {
      const tick = (size * 0.48) / 24;
      ctx.scale(tick, tick);
      ctx.translate(-12, -12);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke(new Path2D(TICK_PATH));
   } else {
      ctx.fillStyle = INK;
      ctx.font = face(800, Math.max(11, Math.round(size * 0.26)));
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Late', 0, 1);
   }
   ctx.restore();
};

const pill = (ctx: Ctx, text: string, x: number, y: number, strong: boolean): number => {
   ctx.font = face(700, 25);
   const width = ctx.measureText(text).width + 44;
   roundRect(ctx, x, y, width, 48, 24);
   ctx.lineWidth = 2.5;
   ctx.strokeStyle = strong ? INK : LINE;
   ctx.stroke();
   ctx.fillStyle = strong ? INK : SOFT;
   ctx.fillText(text, x + 22, y + 33);
   return x + width + 14;
};

const loadImage = (src: string): Promise<HTMLImageElement | null> =>
   new Promise((resolve) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => resolve(null);
      image.src = src;
   });

/** Draws the sheet. Returns how tall it came out and where the QR block sits (for the link). */
const drawSheet = (
   ctx: Ctx,
   record: SharedRecord,
   extra: { qr: HTMLCanvasElement | null; logo: HTMLImageElement | null; sample: boolean }
): { bottom: number; qrBox: { x: number; y: number; size: number } | null } => {
   ctx.textAlign = 'left';
   ctx.textBaseline = 'alphabetic';

   // Top line: who made it, and the day.
   let y = M;
   if (extra.logo) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(M + 24, y + 6, 24, 0, Math.PI * 2);
      ctx.fillStyle = YELLOW;
      ctx.fill();
      ctx.clip();
      ctx.drawImage(extra.logo, M, y - 18, 48, 48);
      ctx.restore();
   }
   ctx.fillStyle = INK;
   ctx.font = face(800, 32);
   ctx.fillText('Moodeng Credit', extra.logo ? M + 62 : M, y + 17);
   ctx.fillStyle = SOFT;
   ctx.font = face(600, 26);
   ctx.textAlign = 'right';
   ctx.fillText(formatLongDay(record.asOf), W - M, y + 15);
   ctx.textAlign = 'left';

   // What it is, and whose.
   y = 190;
   ctx.fillStyle = INK;
   ctx.font = face(800, 28);
   ctx.fillText(RECORD_COPY.creditRecord, M, y);
   if (extra.sample) {
      ctx.font = face(800, 22);
      const width = ctx.measureText(RECORD_COPY.sample).width + 36;
      roundRect(ctx, W - M - width, y - 28, width, 38, 19);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.fillText(RECORD_COPY.sample, W - M - width + 18, y - 2);
   }
   const nameSize = fitSize(ctx, record.name, 800, 84, CW, 44);
   ctx.font = face(800, nameSize);
   ctx.fillText(record.name, M, 282);

   let x = M;
   if (record.idVerified) x = pill(ctx, RECORD_COPY.idVerified, x, 308, true);
   if (record.payslipChecked) x = pill(ctx, RECORD_COPY.payslipChecked, x, 308, true);
   if (record.job) pill(ctx, record.job, x, 308, false);

   // The sentence, with the second half marked.
   const say = recordSentence(record);
   const full = record.loansRepaid > 0 ? `${say.lead} ${say.mark}` : say.lead;
   const saySize = fitSize(ctx, full, 800, 72, CW, 40);
   ctx.font = face(800, saySize);
   y = 452;
   if (record.loansRepaid > 0) {
      const leadWidth = ctx.measureText(`${say.lead} `).width;
      const markWidth = ctx.measureText(say.mark).width;
      ctx.fillStyle = YELLOW;
      ctx.fillRect(M + leadWidth - 4, y - saySize * 0.34, markWidth + 8, saySize * 0.44);
   }
   ctx.fillStyle = INK;
   ctx.fillText(full, M, y);

   // One stamp per repaid loan, oldest first. More loans = more per row, never fewer stamps.
   y = 496;
   const count = record.stamps.length;
   if (count) {
      const cols = count <= 12 ? 6 : count <= 30 ? 10 : 14;
      const cell = CW / cols;
      const seal = Math.min(84, Math.floor(cell - 14));
      const label = seal >= 70 ? 22 : 16;
      const rowHeight = seal + label + 26;
      record.stamps.forEach((stamp, index) => {
         const cx = M + (index % cols) * cell + (cell - seal) / 2;
         const cy = y + Math.floor(index / cols) * rowHeight;
         drawSeal(ctx, stamp.kind, cx, cy, seal, sealTilt(index));
         ctx.fillStyle = MUTED;
         ctx.font = face(700, label);
         ctx.textAlign = 'center';
         ctx.fillText(formatStampDay(stamp.day), cx + seal / 2, cy + seal + label + 6);
         ctx.textAlign = 'left';
      });
      y += Math.ceil(count / cols) * rowHeight;
   }

   // The numbers.
   const late = record.late > 0 ? lateLine(record.lateDays) : null;
   const overdue = record.overdueNow > 0 ? overdueLine(record.overdueDays) : null;
   const since = formatSince(record.buildingSince);
   const rows: Array<{ label: string; value: string; small?: string | null }> = [
      { label: RECORD_COPY.loansRepaid, value: String(record.loansRepaid) },
      { label: RECORD_COPY.onTime, value: String(record.onTime) },
      { label: RECORD_COPY.late, value: String(record.late), small: late },
      { label: RECORD_COPY.notPaid, value: String(record.notPaid) },
      { label: RECORD_COPY.openNow, value: String(record.openNow), small: record.openNow > 0 ? RECORD_COPY.notDueYet : null },
      ...(record.overdueNow > 0 ? [{ label: RECORD_COPY.overdueNow, value: String(record.overdueNow), small: overdue }] : []),
      ...(since ? [{ label: RECORD_COPY.buildingSince, value: since }] : [])
   ];
   y += 10;
   for (const row of rows) {
      ctx.fillStyle = LINE;
      ctx.fillRect(M, y, CW, 2);
      ctx.fillStyle = SOFT;
      ctx.font = face(600, 29);
      ctx.fillText(row.label, M, y + 39);
      ctx.fillStyle = INK;
      ctx.font = face(800, 29);
      ctx.textAlign = 'right';
      ctx.fillText(row.value, W - M, y + 39);
      if (row.small) {
         ctx.fillStyle = MUTED;
         ctx.font = face(600, 23);
         ctx.fillText(row.small, W - M, y + 70);
      }
      ctx.textAlign = 'left';
      y += row.small ? 86 : 56;
   }

   // How to read this.
   y += 18;
   const boxTop = y;
   const colGap = 26;
   const colWidth = (CW - 56 - 2 * colGap) / 3;
   // Measure first (drawn off the sheet), so the box is as tall as its longest text.
   const measure = (text: Piece[]) =>
      drawRich(ctx, text, { x: -9999, y: 0, width: colWidth - 76 }, { size: 23, lineHeight: 32, color: SOFT });
   const meanings = RECORD_COPY.meanings.map((meaning) => ({
      ...meaning,
      pieces: [{ text: meaning.title, bold: true }, { text: meaning.text }]
   }));
   const textHeight = Math.max(64, ...meanings.map((meaning) => measure(meaning.pieces)));
   const boxHeight = 28 + 30 + 18 + textHeight + 24;
   roundRect(ctx, M, boxTop, CW, boxHeight, 26);
   ctx.fillStyle = CREAM;
   ctx.fill();
   ctx.fillStyle = INK;
   ctx.font = face(800, 27);
   ctx.fillText(RECORD_COPY.howToRead, M + 28, boxTop + 28 + 24);
   meanings.forEach((meaning, index) => {
      const cx = M + 28 + index * (colWidth + colGap);
      const cy = boxTop + 28 + 30 + 18;
      if (meaning.key === 'not_paid') {
         ctx.beginPath();
         ctx.arc(cx + 32, cy + 32, 24, 0, Math.PI * 2);
         ctx.lineWidth = 3;
         ctx.strokeStyle = INK;
         ctx.stroke();
         ctx.fillStyle = INK;
         ctx.font = face(800, 24);
         ctx.textAlign = 'center';
         ctx.fillText('0', cx + 32, cy + 41);
         ctx.textAlign = 'left';
      } else {
         drawSeal(ctx, meaning.key, cx, cy, 64);
      }
      drawRich(ctx, meaning.pieces, { x: cx + 76, y: cy, width: colWidth - 76 }, { size: 23, lineHeight: 32, color: SOFT });
   });
   y = boxTop + boxHeight + 26;

   // What this is, and what it is not.
   y = drawRich(
      ctx,
      [
         { text: 'This is' },
         { text: 'Moodeng Credit’s own record', bold: true },
         {
            text: `of loans made on moodeng.app. It is not a credit score and it is not a credit bureau report. It does not show amounts, pay, or where ${record.firstName} works.`
         }
      ],
      { x: M, y, width: CW },
      { size: 23, lineHeight: 34, color: SOFT }
   );

   // Check it is real: the link and the QR code.
   let qrBox: { x: number; y: number; size: number } | null = null;
   if (record.code) {
      y += 20;
      ctx.save();
      ctx.setLineDash([10, 8]);
      ctx.strokeStyle = LINE;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(M, y);
      ctx.lineTo(W - M, y);
      ctx.stroke();
      ctx.restore();
      y += 26;
      const qrSize = 150;
      const qrX = W - M - qrSize - 14;
      roundRect(ctx, qrX - 14, y, qrSize + 28, qrSize + 28, 18);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = INK;
      ctx.stroke();
      if (extra.qr) {
         ctx.imageSmoothingEnabled = false;
         ctx.drawImage(extra.qr, qrX, y + 14, qrSize, qrSize);
         ctx.imageSmoothingEnabled = true;
      }
      qrBox = { x: qrX - 14, y, size: qrSize + 28 };
      const textWidth = CW - qrSize - 28 - 40;
      ctx.fillStyle = INK;
      ctx.font = face(800, 26);
      const head = `Shared by ${record.firstName} on ${formatLongDay(record.sharedOn)}.`;
      const headSize = fitSize(ctx, head, 800, 26, textWidth, 18);
      ctx.font = face(800, headSize);
      ctx.fillText(head, M, y + 30);
      const textBottom = drawRich(
         ctx,
         [
            { text: 'Check it is real: open' },
            { text: recordLinkText(record.code), bold: true },
            { text: `yourself. ${record.firstName} can turn this link off at any time.` }
         ],
         { x: M, y: y + 46, width: textWidth },
         { size: 23, lineHeight: 33, color: SOFT }
      );
      y = Math.max(y + qrSize + 28, textBottom);
   }

   return { bottom: y + 60, qrBox };
};

/** The record as an A4 picture, plus where its link sits. */
export const drawRecordCanvas = async (
   record: SharedRecord,
   options: { qr?: HTMLCanvasElement | null; sample?: boolean } = {}
): Promise<{ canvas: HTMLCanvasElement; link: PdfLink | null } | null> => {
   const tall = document.createElement('canvas');
   tall.width = W;
   tall.height = H * 4;
   const ctx = tall.getContext('2d');
   if (!ctx) return null;
   ctx.fillStyle = '#ffffff';
   ctx.fillRect(0, 0, tall.width, tall.height);
   const logo = await loadImage('/landing/assets/brand/moodeng-logo-small.png');
   const { bottom, qrBox } = drawSheet(ctx, record, { qr: options.qr ?? null, logo, sample: Boolean(options.sample) });

   // A long record is made smaller to stay on one sheet: nothing is ever left off.
   const used = Math.min(Math.max(bottom, H), tall.height);
   const scale = H / used;
   const left = (W - W * scale) / 2;
   const canvas = document.createElement('canvas');
   canvas.width = W;
   canvas.height = H;
   const out = canvas.getContext('2d');
   if (!out) return null;
   out.fillStyle = '#ffffff';
   out.fillRect(0, 0, W, H);
   out.drawImage(tall, 0, 0, W, used, left, 0, W * scale, H);

   const toPoint = A4.width / W;
   const link: PdfLink | null =
      qrBox && record.code
         ? {
              url: recordLink(record.code),
              rect: [
                 (left + qrBox.x * scale) * toPoint,
                 A4.height - (qrBox.y + qrBox.size) * scale * toPoint,
                 (left + (qrBox.x + qrBox.size) * scale) * toPoint,
                 A4.height - qrBox.y * scale * toPoint
              ]
           }
         : null;
   return { canvas, link };
};

const canvasJpeg = (canvas: HTMLCanvasElement): Promise<Uint8Array | null> =>
   new Promise((resolve) => {
      canvas.toBlob(
         (blob) => {
            if (!blob) resolve(null);
            else void blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)));
         },
         'image/jpeg',
         0.92
      );
   });

export const buildRecordPdf = async (
   record: SharedRecord,
   options: { qr?: HTMLCanvasElement | null; sample?: boolean } = {}
): Promise<Uint8Array | null> => {
   const drawn = await drawRecordCanvas(record, options);
   if (!drawn) return null;
   const jpeg = await canvasJpeg(drawn.canvas);
   if (!jpeg) return null;
   return jpegToPdf(jpeg, { width: drawn.canvas.width, height: drawn.canvas.height }, { title: 'Credit record', link: drawn.link });
};

/** Makes the PDF and hands it over: the phone's share sheet where there is one, a download otherwise. */
export const saveRecordPdf = async (
   record: SharedRecord,
   options: { qr?: HTMLCanvasElement | null; sample?: boolean } = {}
): Promise<boolean> => {
   const bytes = await buildRecordPdf(record, options);
   if (!bytes) return false;
   const name = recordPdfName(record.code);
   const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });

   const onPhone = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
   if (onPhone && typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
      const file = new File([blob], name, { type: 'application/pdf' });
      if (navigator.canShare({ files: [file] })) {
         const shared = await navigator.share({ files: [file], title: RECORD_COPY.creditRecord }).then(
            () => true,
            (error: unknown) => (error instanceof DOMException && error.name === 'AbortError' ? true : false)
         );
         if (shared) return true;
      }
   }

   const url = URL.createObjectURL(blob);
   const anchor = document.createElement('a');
   anchor.href = url;
   anchor.download = name;
   document.body.appendChild(anchor);
   anchor.click();
   anchor.remove();
   window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
   return true;
};
