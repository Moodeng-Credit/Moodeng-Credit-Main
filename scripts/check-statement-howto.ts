// Checks the statement step's how-to table (src/lib/statement/howto.ts) before a deploy:
//   pnpm run check:howto
// Fails when a step has more than 10 words, a route more than 5 steps, any English or Filipino text is empty or
// says PLACEHOLDER, a video or source link is not https, a banned word appears, own_video is set without the file
// public/statement-howto/<provider>.mp4, or a route is verified without a matching confidence (phone, official,
// two_sources) and, unless checked on a phone, at least one source. Prints which routes are desk-verified only and
// which are still unconfirmed. The guides for the other papers (src/lib/paperGuides.ts): at most four steps, 14 words, an https
// source when a menu is named.
import { existsSync } from 'node:fs';

import { OTHER_GUIDE_IDS, OTHER_GUIDES, type OtherGuide } from '../src/lib/paperGuides.ts';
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
for (const id of OTHER_GUIDE_IDS) {
   const g: OtherGuide = OTHER_GUIDES[id];
   if (!g.steps.length || g.steps.length > 4) problems.push(`${id}: ${g.steps.length} steps (1 to 4)`);
   if (g.menus && !g.sources.length) problems.push(`${id}: names a menu without a source`);
   for (const x of g.sources) if (!/^https:\/\//.test(x.url)) problems.push(`${id}: source link is not https: ${x.url}`);
   for (const s of g.steps)
      for (const t of [s, s.known, ...(s.lines ?? [])].flatMap((x) => (x ? [x.en, x.fil] : []))) {
         if (!t.trim()) problems.push(`${id}: an empty text`);
         if (t.trim().split(/\s+/).length > 14) problems.push(`${id}: more than 14 words: "${t}"`);
         // "GScore" is the paper's own name.
         if (BANNED.test(t)) problems.push(`${id}: banned word in "${t}"`);
      }
}
console.log(`how-to table: ${PROVIDER_IDS.length} providers, ${OTHER_GUIDE_IDS.length} other guides`);
console.log(`  verified from official / two sources, not checked on a phone: ${deskOnly.length ? deskOnly.join(', ') : 'none'}`);
console.log(`  not verified: ${unconfirmed.length ? unconfirmed.join(', ') : 'none'}`);
if (problems.length) {
   console.error(problems.map((p) => `  ✗ ${p}`).join('\n'));
   process.exit(1);
}
console.log('how-to table: OK');
