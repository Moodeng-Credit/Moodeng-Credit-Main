import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { buildSkillZip, crc32, skillFiles } from '@/app/admin/claudeRules/skillZip';

// Admin → Claude's rules: the file a team member uploads into their own Claude. Made-up text only, never the real rules.
const now = new Date(2026, 11, 28, 14, 30, 20);
const rows = [
   { path: 'RULES.md', body: 'A made-up line: “ten apples” cost ₱100.\n' },
   { path: 'SKILL.md', body: '---\nname: made-up\n---\nHello' },
   { path: 'APPLES.md', body: 'Green or red' }
];
const packed = skillFiles(rows, { changed: '2026-12-27T18:00:00Z', now });
const zip = buildSkillZip(packed, { folder: 'moodeng-credit', now });
const NAMES = ['SKILL.md', 'APPLES.md', 'RULES.md', 'VERSION.md'].map((n) => `moodeng-credit/${n}`);

/** Reads the ZIP the way an unpacker does: from the end record, through the central directory, to each file. */
function unpack(bytes: Uint8Array) {
   const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
   const text = (from: number, length: number) => new TextDecoder().decode(bytes.subarray(from, from + length));
   const end = bytes.length - 22;
   expect(view.getUint32(end, true)).toBe(0x06054b50);
   const count = view.getUint16(end + 10, true);
   const start = view.getUint32(end + 16, true);
   expect(start + view.getUint32(end + 12, true)).toBe(end);
   const files = [];
   let at = start;
   for (let i = 0; i < count; i++) {
      expect(view.getUint32(at, true)).toBe(0x02014b50);
      const nameLength = view.getUint16(at + 28, true);
      const local = view.getUint32(at + 42, true);
      expect(view.getUint32(local, true)).toBe(0x04034b50);
      // Flags to extra length are the same in both headers.
      expect([...bytes.subarray(local + 4, local + 30)]).toEqual([...bytes.subarray(at + 6, at + 32)]);
      const name = text(at + 46, nameLength);
      expect(text(local + 30, nameLength)).toBe(name);
      const from = local + 30 + nameLength;
      const size = view.getUint32(at + 24, true);
      expect(view.getUint32(at + 16, true)).toBe(crc32(bytes.subarray(from, from + size)));
      files.push({
         name,
         body: text(from, size),
         flags: view.getUint16(at + 8, true),
         method: view.getUint16(at + 10, true),
         time: view.getUint16(at + 12, true),
         day: view.getUint16(at + 14, true)
      });
      at += 46 + nameLength;
   }
   expect(at).toBe(end);
   return files;
}

describe('the Moodeng skill file', () => {
   it('counts CRC-32 like everyone else', () => {
      expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
      expect(crc32(new Uint8Array())).toBe(0);
   });

   it('starts like a ZIP and lists SKILL.md first, then the others by name', () => {
      expect([...zip.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
      expect(unpack(zip).map((f) => f.name)).toEqual(NAMES);
      // Claude wants one folder with SKILL.md inside it, and nothing next to that folder.
      expect(NAMES.every((name) => name.startsWith('moodeng-credit/'))).toBe(true);
   });

   it('keeps every file word for word, also ₱ and curly quotes', () => {
      const got = new Map(unpack(zip).map((f) => [f.name, f.body]));
      for (const row of rows) expect(got.get(`moodeng-credit/${row.path}`)).toBe(row.body);
   });

   it('stores without compression, with UTF-8 names and the time of the download', () => {
      for (const file of unpack(zip)) {
         expect(file).toMatchObject({ flags: 0x0800, method: 0 });
         expect([file.time >> 11, (file.time >> 5) & 63, (file.time & 31) * 2]).toEqual([14, 30, 20]);
         expect([(file.day >> 9) + 1980, (file.day >> 5) & 15, file.day & 31]).toEqual([2026, 12, 28]);
      }
   });

   it('says in VERSION.md how old the copy is, in Philippine days', () => {
      const version = (changed: string | null) =>
         skillFiles(rows, { changed, now: new Date('2026-12-28T05:00:00Z') }).find((f) => f.path === 'VERSION.md')?.body;
      expect(version('2026-12-27T18:00:00Z')?.trimEnd().split('\n')).toEqual([
         'Rules last changed: 2026-12-28',
         'Downloaded from moodeng.app/admin/claude-rules on: 2026-12-28'
      ]);
      expect(version(null)).toContain('Rules last changed: unknown\n');
   });

   it('writes VERSION.md once, even when a file with that name was uploaded', () => {
      const files = skillFiles([...rows, { path: 'VERSION.md', body: 'old' }], { changed: null, now });
      expect(files.filter((f) => f.path === 'VERSION.md')).toHaveLength(1);
   });

   it.skipIf(!existsSync('/usr/bin/unzip'))('opens with the computer’s own unzip', () => {
      const dir = mkdtempSync(join(tmpdir(), 'skill-zip-'));
      try {
         const file = join(dir, 'moodeng-credit.zip');
         writeFileSync(file, zip);
         expect(execFileSync('/usr/bin/unzip', ['-t', file], { encoding: 'utf8' })).toContain('No errors detected');
      } finally {
         rmSync(dir, { recursive: true });
      }
   });
});
