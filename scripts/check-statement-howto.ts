// Checks the statement step's how-to table (src/lib/statement/howto.ts) before a deploy:
//   pnpm run check:howto
// Fails when a step has more than 10 words, a route more than 5 steps, any English or Filipino text is empty or
// says PLACEHOLDER, a video link is not https, a banned word appears, or own_video is set without the file
// public/statement-howto/<provider>.mp4. Prints which routes are still not checked on a real phone.
import { existsSync } from 'node:fs';

import { HOWTO, PROVIDER_IDS } from '../src/lib/statement/howto.ts';

const BANNED = /\b(wallet|loan shark|tier|score|rejected|gambling|desperate|lying)\b/i;
const problems: string[] = [];
const unchecked: string[] = [];
for (const id of PROVIDER_IDS) {
   const p = HOWTO[id];
   if (p.video && !/^https:\/\//.test(p.video.url)) problems.push(`${id}: video link is not https`);
   if (p.own_video && !existsSync(`public/statement-howto/${id}.mp4`)) problems.push(`${id}: own_video is on but public/statement-howto/${id}.mp4 is missing`);
   for (const r of p.routes) {
      if (!r.verified) unchecked.push(`${id}:${r.id}`);
      if (!r.steps.length || r.steps.length > 5) problems.push(`${id}:${r.id}: ${r.steps.length} steps (1 to 5)`);
      const texts = [...r.steps.flatMap((s) => [s.en, s.fil]), ...(r.note ? [r.note.en, r.note.fil] : []), ...(r.password_note ? [r.password_note.en, r.password_note.fil] : [])];
      for (const s of r.steps) for (const t of [s.en, s.fil]) if (t.trim().split(/\s+/).length > 10) problems.push(`${id}:${r.id}: more than 10 words: "${t}"`);
      for (const t of texts) {
         if (!t.trim()) problems.push(`${id}:${r.id}: an empty text`);
         if (/PLACEHOLDER/.test(t)) problems.push(`${id}:${r.id}: PLACEHOLDER`);
         if (BANNED.test(t)) problems.push(`${id}:${r.id}: banned word in "${t}"`);
      }
   }
}
console.log(`how-to table: ${PROVIDER_IDS.length} providers; not yet checked on a phone: ${unchecked.length ? unchecked.join(', ') : 'none'}`);
if (problems.length) {
   console.error(problems.map((p) => `  ✗ ${p}`).join('\n'));
   process.exit(1);
}
console.log('how-to table: OK');
