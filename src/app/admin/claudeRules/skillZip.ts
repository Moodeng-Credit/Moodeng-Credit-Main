// The Moodeng skill as a ZIP file, written by hand: a few short text files need no compression and no library. Pure.

export interface SkillFile {
   path: string;
   body: string;
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
   let c = n;
   for (let bit = 0; bit < 8; bit++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
   return c >>> 0;
});

export function crc32(bytes: Uint8Array): number {
   let c = 0xffffffff;
   for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
   return (c ^ 0xffffffff) >>> 0;
}

const u16 = (n: number) => [n & 0xff, (n >>> 8) & 0xff];
const u32 = (n: number) => [...u16(n), ...u16(n >>> 16)];

const SKILL = 'SKILL.md';
/** SKILL.md first, then by name. */
const inOrder = (a: SkillFile, b: SkillFile) =>
   Number(b.path === SKILL) - Number(a.path === SKILL) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/** A standard ZIP, files "stored" as they are, all inside one folder. */
export function buildSkillZip(files: SkillFile[], { folder, now }: { folder: string; now: Date }): Uint8Array<ArrayBuffer> {
   const encoder = new TextEncoder();
   const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
   const day = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
   const entries: Uint8Array[] = [];
   const directory: Uint8Array[] = [];
   let offset = 0;
   let directorySize = 0;

   for (const file of [...files].sort(inOrder)) {
      const name = encoder.encode(`${folder}/${file.path}`);
      const body = encoder.encode(file.body);
      // The same in both headers: version 2.0, UTF-8 names (bit 11), stored, time, day, CRC-32, both sizes, name length, no extra.
      const shared = [
         ...u16(20),
         ...u16(0x0800),
         ...u16(0),
         ...u16(time),
         ...u16(day),
         ...u32(crc32(body)),
         ...u32(body.length),
         ...u32(body.length),
         ...u16(name.length),
         ...u16(0)
      ];
      const header = Uint8Array.from([...u32(0x04034b50), ...shared]);
      entries.push(header, name, body);
      // Then: comment length, disk, text or not, permissions, and where the file starts.
      const listed = Uint8Array.from([
         ...u32(0x02014b50),
         ...u16(20),
         ...shared,
         ...u16(0),
         ...u16(0),
         ...u16(0),
         ...u32(0),
         ...u32(offset)
      ]);
      directory.push(listed, name);
      offset += header.length + name.length + body.length;
      directorySize += listed.length + name.length;
   }

   const end = Uint8Array.from([
      ...u32(0x06054b50),
      ...u16(0),
      ...u16(0),
      ...u16(files.length),
      ...u16(files.length),
      ...u32(directorySize),
      ...u32(offset),
      ...u16(0)
   ]);
   const zip = new Uint8Array(offset + directorySize + end.length);
   let at = 0;
   for (const part of [...entries, ...directory, end]) {
      zip.set(part, at);
      at += part.length;
   }
   return zip;
}

/** YYYY-MM-DD in Philippine time, like the dates on the page. */
const isoDay = (date: Date) => date.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });

/** What goes into the ZIP: the saved files as they are, and a note saying how old this copy is. */
export function skillFiles(rows: SkillFile[], { changed, now }: { changed: string | null; now: Date }): SkillFile[] {
   const version = [
      `Rules last changed: ${changed ? isoDay(new Date(changed)) : 'unknown'}`,
      `Downloaded from moodeng.app/admin/claude-rules on: ${isoDay(now)}`
   ].join('\n');
   return [
      ...rows.filter((r) => r.path !== 'VERSION.md').map(({ path, body }) => ({ path, body })),
      { path: 'VERSION.md', body: `${version}\n` }
   ];
}
