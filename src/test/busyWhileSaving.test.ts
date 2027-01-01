import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * A button that is working must not go grey: grey looks dead and gets tapped again (George, 2026-12-30). Every purple
 * button that is off "because it is busy" also says so with `busy`, which keeps it purple and pressed.
 */
const FOLDERS = ['src/components', 'src/views', 'src/app'];
const files = FOLDERS.flatMap((dir) =>
   readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.tsx') && !/(^|\/)admin\//.test(name))
      .map((name) => `${dir}/${name}`)
);

describe('purple buttons while they work', () => {
   it('never only `disabled`', () => {
      const grey = files.flatMap((file) =>
         [...readFileSync(file, 'utf8').matchAll(/<PrimaryButton\b[^]*?\n?\s*(?:onClick|>)/g)]
            .map((m) => m[0])
            .filter((tag) => /disabled=\{[^}]*\b(?:busy|saving|sending|submitting|isSubmitting|isPending|isChecking)\b/.test(tag))
            .filter((tag) => !/\sbusy=\{/.test(tag))
            .map((tag) => `${file}: ${tag.replace(/\s+/g, ' ').slice(0, 90)}`)
      );
      expect(grey).toEqual([]);
   });
});
