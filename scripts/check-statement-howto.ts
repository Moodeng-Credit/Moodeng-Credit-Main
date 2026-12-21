// Checks the statement step's how-to table (src/lib/statement/howto.ts) before a deploy:
//   pnpm run check:howto
// Fails when a step has more than 10 words, a route more than 5 steps, any English or Filipino text is empty or
// says PLACEHOLDER, a video or source link is not https, a banned word appears, own_video is set without the file
// public/statement-howto/<provider>.mp4, or a route is verified without a matching confidence (phone, official,
// two_sources) and, unless checked on a phone, at least one source. Prints which routes are desk-verified only and
// which are still unconfirmed.
import { existsSync } from 'node:fs';

import { HOWTO, PROVIDER_IDS } from '../src/lib/statement/howto.ts';

const BANNED = /\b(wallet|loan shark|tier|score|rejected|gambling|desperate|lying)\b/i;
const VERIFIABLE = new Set(['phone', 'official', 'two_sources']);
const problems: string[] = [];
const unconfirmed: string[] = [];
const deskOnly: string[] = [];
for (const id of PROVIDER_IDS) {
   const p = HOWTO[id];
   if (p.video && !/^https:\/\//.test(p.video.url)) problems.push(`${id}: video link is not https`);
   if (p.own_video && !existsSync(`public/statement-howto/${id}.mp4`))
      problems.push(`${id}: own_video is on but public/statement-howto/${id}.mp4 is missing`);
   for (const s of p.sources) if (!/^https:\/\//.test(s.url)) problems.push(`${id}: source link is not https: ${s.url}`);
   for (const r of p.routes) {
      if (!r.verified) unconfirmed.push(`${id}:${r.id}`);
      else if (r.confidence !== 'phone') deskOnly.push(`${id}:${r.id}`);
      if (r.verified && !VERIFIABLE.has(r.confidence)) problems.push(`${id}:${r.id}: verified with confidence ${r.confidence}`);
      if (r.verified && r.confidence !== 'phone' && !p.sources.length) problems.push(`${id}:${r.id}: verified without a source`);
      if (!r.steps.length || r.steps.length > 5) problems.push(`${id}:${r.id}: ${r.steps.length} steps (1 to 5)`);
      const texts = [
         ...r.steps.flatMap((s) => [s.en, s.fil]),
         ...(r.note ? [r.note.en, r.note.fil] : []),
         ...(r.password_note ? [r.password_note.en, r.password_note.fil] : [])
      ];
      for (const s of r.steps)
         for (const t of [s.en, s.fil]) if (t.trim().split(/\s+/).length > 10) problems.push(`${id}:${r.id}: more than 10 words: "${t}"`);
      for (const t of texts) {
         if (!t.trim()) problems.push(`${id}:${r.id}: an empty text`);
         if (/PLACEHOLDER/.test(t)) problems.push(`${id}:${r.id}: PLACEHOLDER`);
         if (BANNED.test(t)) problems.push(`${id}:${r.id}: banned word in "${t}"`);
      }
   }
}
console.log(`how-to table: ${PROVIDER_IDS.length} providers`);
console.log(`  verified from official / two sources, not checked on a phone: ${deskOnly.length ? deskOnly.join(', ') : 'none'}`);
console.log(`  not verified: ${unconfirmed.length ? unconfirmed.join(', ') : 'none'}`);
if (problems.length) {
   console.error(problems.map((p) => `  ✗ ${p}`).join('\n'));
   process.exit(1);
}
console.log('how-to table: OK');
