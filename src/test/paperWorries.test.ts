// What is wrong with a paper, in words, and red only with evidence. Every file and amount is invented.
import { describe, expect, it } from 'vitest';

import { allWorries, paperWorries, STAMP_TITLE } from '@/app/admin/proof/paperWorries';

import { aiStamp } from '../../supabase/functions/_shared/fileForensics';

const flag = (code: string, severity: string, detail: string | null = `${code} detail`) => ({ code, severity, detail });
const files = ['a.jpg', 'b.jpg'].map((name) => ({ name, path: `u1/${name}` }));
const stamp = (name: string) => flag('ai_label', 'red', `${name} is labelled as AI-made (Content Credentials).`);

describe('paperWorries', () => {
   it('an AI stamp: which photos, and what they answered', () => {
      const [w, ...rest] = paperWorries({
         files,
         flags: [stamp('a.jpg'), flag('ai_generator', 'red', 'a.jpg carries a tag.')],
         questions: [{ id: 'p1', en: 'Did you edit or enhance this photo in any app before sending it to us?' }],
         answers: [{ id: 'p1', a: 'no' }]
      });
      expect(rest).toEqual([]);
      expect(w).toMatchObject({ level: 'red', stamped: [{ name: 'a.jpg', path: 'u1/a.jpg' }], said: 'no' });
   });

   it('names the AI tool the file names, and says so when it names none', () => {
      const made = (tool: string) => flag('ai_generator', 'red', `a.jpg carries a ${tool} tag — made with an AI image tool.`);
      const gpt = paperWorries({ files, flags: [stamp('a.jpg'), made('OpenAI / ChatGPT')] })[0];
      expect(gpt).toMatchObject({ level: 'red', title: 'Made with ChatGPT, the photo file says' });
      expect(gpt.fact).toContain('It names ChatGPT.');
      expect(gpt.fact).not.toContain('Remini');
      expect(paperWorries({ files, flags: [made('Google Gemini / Imagen')] })[0].title).toBe('Made with Google Gemini / Imagen, the photo file says');
      // Two papers from the same tool are one line, with both photos.
      const both = allWorries([{ files, flags: [made('Midjourney')] }, { files, flags: [made('Midjourney')] }]);
      expect(both).toHaveLength(1);
      const none = paperWorries({ files, flags: [flag('ai_generator', 'red', 'a.jpg carries a tag.')] })[0];
      expect(none.title).toBe('The photo file says AI made it');
      expect(none.fact).toContain('It does not name the tool.');
   });

   it('a stamp with no AI maker named: amber, maybe an enhancer, the photo still shown', () => {
      const [w] = paperWorries({ files, flags: [stamp('a.jpg')] });
      expect(w).toMatchObject({ level: 'check', title: STAMP_TITLE, stamped: [{ name: 'a.jpg' }] });
      expect(w.fact).toContain('Remini');
   });

   it('a date or address that can not be real is red, with the words', () => {
      const [w] = paperWorries({ flags: [flag('made_up_paper', 'red', 'The address on it is an example: “123 Main Street”')] });
      expect(w).toMatchObject({ level: 'red', title: 'A name, a date or an address on it can’t be real' });
      expect(w.fact).toContain('123 Main Street');
   });

   it.each(['balance_math', 'running_balance', 'payslip_math', 'name_mismatch', 'ai_image_size', 'something_new'])(
      '%s is never red',
      (code) => {
         expect(paperWorries({ flags: [flag(code, 'red')] })).toMatchObject([{ level: 'check' }]);
      }
   );

   it('a hard sign is red only when the check was sure and saved why', () => {
      const level = (severity: string, detail?: null) =>
         paperWorries({ flags: [flag('same_file_other_account', severity, detail)] })[0].level;
      expect([level('red'), level('orange'), level('red', null)]).toEqual(['red', 'check', 'check']);
   });

   it('notes, other small signs and approved papers say nothing', () => {
      expect(paperWorries({ flags: [flag('edited_after_creation', 'info'), flag('story_mismatch', 'orange')] })).toEqual([]);
      expect(paperWorries({ flags: [stamp('a.jpg')], decision: 'approved' })).toEqual([]);
      for (const flags of [undefined, null, 'x', {}]) expect(paperWorries({ flags })).toEqual([]);
   });

   it('says the same worry on two papers once, red first', () => {
      const all = allWorries([
         { files, flags: [flag('balance_math', 'red'), stamp('a.jpg')] },
         { files, flags: [stamp('b.jpg'), flag('same_file_other_account', 'red')] }
      ]);
      expect(all.map((w) => w.level)).toEqual(['red', 'check', 'check']);
      expect(all.find((w) => w.stamped)?.stamped?.map((f) => f.name)).toEqual(['a.jpg', 'b.jpg']);
   });
});

describe('aiStamp', () => {
   const cbor = (s: string) =>
      `kdescription${s.length < 24 ? String.fromCharCode(0x60 + s.length) : `\x78${String.fromCharCode(s.length)}`}${s}`;
   const file = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

   it('reads the stamp in its own words, each once', () => {
      const made = cbor('Created by Google Generative AI.');
      expect(aiStamp(file(`Google C2PA ${made}q trainedAlgorithmicMedia ${made} ${cbor('Edited with AI')}z`))).toEqual({
         maker: 'Google',
         notes: ['Created by Google Generative AI', 'Edited with AI']
      });
   });

   it('no stamp is null; a stamp without words has none', () => {
      expect(aiStamp(file('a normal photo kdescription'))).toBeNull();
      expect(aiStamp(file('trainedAlgorithmicMedia'))).toEqual({ maker: null, notes: [] });
   });
});
