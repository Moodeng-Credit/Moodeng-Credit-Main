// Runs the "drawn by an image generator?" check (supabase/functions/_shared/pictureKind.ts) over a folder of files and
// writes one JSON line per file. For trying a rule on thousands of real good papers before it goes live.
// Only for your own computer: it never runs on the server, sends nothing anywhere, and only reads the folder.
//
// A JPEG is measured twice: "own" is what the check reads from the file's own numbers, "smooth" is the same from the pixels of
// a full JPEG reader (jpeg-js), so that the two can be compared. The answer ("kind", "drawn") is always the check's.
//
//   deno run --no-config --no-lock --allow-read --allow-write scripts/picture-kind/trial.ts <folder> <out.jsonl>
//
// (--no-config: the JPEG reader is not one of the app's own packages. --no-lock: leaves deno.lock alone.)
// The out file names real papers: keep it out of the repo.

import { createHash } from 'node:crypto';

import jpeg from 'npm:jpeg-js@0.4.4';

import { imageInfo } from '../../supabase/functions/_shared/fileForensics.ts';
import { hasCameraData, jpegHead, jpegMiddleSmooth, pictureLook, pngHead, pngMiddleGrey, smoothness } from '../../supabase/functions/_shared/pictureKind.ts';
import type { JpegHead, JpegSmooth, PictureLook, Smooth } from '../../supabase/functions/_shared/pictureKind.ts';

type Line = {
   path: string;
   md5?: string;
   size?: number;
   format: 'png' | 'jpeg' | 'other';
   width?: number;
   height?: number;
   bytesPerPixel?: number | null;
   kind?: PictureLook['kind'];
   /** PNG: what the check itself measured (null = it did not open the picture). JPEG: from the pixels of jpeg-js. */
   smooth?: Smooth | null;
   /** PNG: measured always, also when the check took its short cut, to see if the short cut ever hides something. */
   smoothAll?: Smooth | null;
   /** JPEG only: size, kind and quality, and what the check reads from the file's own numbers when it does not stop early. */
   head?: JpegHead | null;
   own?: JpegSmooth | null;
   /** JPEG only: what the check did with it. */
   way?: 'in full' | 'stopped early' | 'camera photo' | 'unread';
   camera?: boolean;
   drawn?: boolean;
   /** Time of the check itself, in milliseconds. */
   ms?: number;
   error?: string;
};

const filesIn = async (folder: string, under = ''): Promise<string[]> => {
   const entries = await Array.fromAsync(Deno.readDir(`${folder}/${under}`));
   entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
   const out: string[] = [];
   for (const e of entries) {
      if (e.isDirectory) out.push(...(await filesIn(folder, `${under}${e.name}/`)));
      else if (e.isFile) out.push(under + e.name);
   }
   return out;
};

const readPng = async (b: Uint8Array): Promise<Partial<Line>> => {
   const head = pngHead(b);
   const start = performance.now();
   const look = await pictureLook(b);
   const ms = Math.round((performance.now() - start) * 100) / 100;
   const middle = await pngMiddleGrey(b);
   return {
      width: head?.width,
      height: head?.height,
      ...look,
      smoothAll: middle && smoothness(middle.grey, middle.width, middle.height),
      drawn: look.kind === 'drawn',
      ms
   };
};

const JPEG_OPTIONS = { maxMemoryUsageInMB: 1024, maxResolutionInMP: 120, useTArray: true as const, formatAsRGBA: true as const };

/** The check itself, and next to it the same middle measured on the pixels. */
const readJpeg = async (b: Uint8Array): Promise<Partial<Line>> => {
   const start = performance.now();
   const { kind, smooth: seen } = await pictureLook(b);
   const ms = Math.round((performance.now() - start) * 100) / 100;
   const info = imageInfo(b);
   const camera = hasCameraData(b);
   const known: Partial<Line> = {
      width: info?.width,
      height: info?.height,
      bytesPerPixel: info ? b.length / (info.width * info.height) : null,
      kind,
      head: jpegHead(b),
      own: jpegMiddleSmooth(b, { whole: true })?.smooth ?? null,
      way: kind === 'unread' ? 'unread' : seen ? 'in full' : camera ? 'camera photo' : 'stopped early',
      camera,
      drawn: kind === 'drawn',
      ms
   };
   try {
      const { width: w, height: h, data } = jpeg.decode(b, JPEG_OPTIONS);
      const cw = Math.min(w, 1600);
      const ch = Math.min(h, 1600);
      const x0 = Math.floor((w - cw) / 2);
      const y0 = Math.floor((h - ch) / 2);
      const grey = new Uint8Array(cw * ch);
      for (let y = 0, out = 0; y < ch; y++) {
         for (let x = 0, i = ((y + y0) * w + x0) * 4; x < cw; x++, i += 4) {
            grey[out++] = Math.floor((299 * data[i] + 587 * data[i + 1] + 114 * data[i + 2] + 500) / 1000);
         }
      }
      return { ...known, width: w, height: h, bytesPerPixel: b.length / (w * h), smooth: smoothness(grey, cw, ch) };
   } catch (e) {
      return { ...known, error: e instanceof Error ? e.message : String(e) };
   }
};

const look = async (folder: string, path: string): Promise<Line> => {
   let line: Line = { path, format: 'other' };
   try {
      const b = await Deno.readFile(`${folder}/${path}`);
      line = { path, md5: createHash('md5').update(b).digest('hex'), size: b.length, format: 'other' };
      if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { ...line, format: 'png', ...(await readPng(b)) };
      if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ...line, format: 'jpeg', ...(await readJpeg(b)) };
      return line;
   } catch (e) {
      return { ...line, error: e instanceof Error ? e.message : String(e) };
   }
};

const [folder, outFile] = Deno.args;
if (!folder || !outFile) {
   console.error('Use: trial.ts <folder> <out.jsonl> (the full command is at the top of this file)');
   Deno.exit(1);
}

const paths = await filesIn(folder);
const counts: Record<string, number> = {};
const count = (key: string) => (counts[key] = (counts[key] ?? 0) + 1);
let opened = 0;
const times = { png: { total: 0, worst: 0, path: '' }, jpeg: { total: 0, worst: 0, path: '' } };

const out = await Deno.open(outFile, { write: true, create: true, truncate: true });
const writer = out.writable.getWriter();
const encoder = new TextEncoder();
for (const [i, path] of paths.entries()) {
   const line = await look(folder, path);
   await writer.write(encoder.encode(JSON.stringify(line) + '\n'));
   count(`format ${line.format}`);
   if (line.kind) count(`${line.format} ${line.kind}`);
   if (line.way && line.way !== 'unread') count(`jpeg read: ${line.way}`);
   if (line.error) count('errors');
   if (line.format === 'png' && line.smooth) opened++;
   if (line.ms !== undefined && line.format !== 'other') {
      const t = times[line.format];
      t.total += line.ms;
      if (line.ms > t.worst) Object.assign(t, { worst: line.ms, path });
   }
   if ((i + 1) % 250 === 0) console.log(`${i + 1} of ${paths.length}`);
}
await writer.close();

console.log(`\n${paths.length} files`);
for (const key of Object.keys(counts).sort()) console.log(`  ${key}: ${counts[key]}`);
console.log(`  PNG opened by the check: ${opened}`);
for (const [format, t] of Object.entries(times)) {
   console.log(`  time of the check, ${format}: ${Math.round(t.total)} ms in all, worst ${t.worst} ms${t.path ? ` (${t.path})` : ''}`);
}
