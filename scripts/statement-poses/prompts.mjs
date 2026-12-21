// Moodeng's "income proof" warning poses: the exact prompts used to make public/intake-interview/h-sad.webp,
// h-disappointed.webp and h-serious.webp (Gemini image model gemini-2.5-flash-image, 2026-12-01).
//
// How it was run:
//   1. `node scripts/statement-poses/prompts.mjs <out-dir>` writes one <id>.txt per pose. No key, no network here.
//   2. Each prompt was sent to an image helper that reads the prompt from a file and the API key from its own
//      mode-600 key file (never an argument or env print), with three reference pictures, the same for every try:
//      h-think.webp, h-calm.webp and h-phone.webp from public/intake-interview/, flattened onto white as PNG.
//      Two tries per pose; the best one was picked by eye.
//   3. The flat green background was removed with cut() from scripts/wardrobe-art/cutout.py, then the hippo
//      was cropped to its alpha box (feet on the bottom edge), resized to about 340 px tall and saved as WebP
//      (~15-25 KB), like the other h-*.webp card poses.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const STYLE =
   'Character: Moodeng, the cute baby grey pygmy hippo from the reference images. Draw the SAME character in exactly the same soft plush 3D render style (velvety felt texture, soft studio light), same proportions, same colours: round chubby grey body, small round ears with pink insides, rosy pink cheeks, big shiny black eyes, light pink belly, short legs with pink toe pads. She wears EXACTLY the same outfit as in the references, unchanged: a woven golden-tan straw hat tilted on her head, a tiny gold bell hanging from the ear on the left side of the picture, and a sleeveless cream vest with white floral embroidery and small round gold buttons down the front, open over her pink belly. Nothing else is worn.';
const FRAME =
   'Framing: full body, standing upright on her two feet, facing the viewer (slightly turned is fine), whole body visible from the top of the hat to the feet, centred, filling about 85% of the image height. Portrait image, taller than wide.';
const RULES =
   'Rules: mouth closed, NO teeth, NO open mouth. No text, no letters, no numbers, no logos. No tears, no sweat drops, no rain cloud, no symbols, no sparkles, no hearts, no question marks, no props, nothing in her hands. Exactly two arms and two legs, no extra limbs, no other characters, no shadow on the ground.';
const BG =
   'Background: one flat solid pure chroma-key green (#00FF00) colour filling the whole background, perfectly even, no gradient, no floor, no shadow, no vignette.';

/** id -> the mood and body language. Moods differ by posture as well as face, since the cards are small. */
export const POSE_PROMPTS = {
   sad: 'Mood: gently SAD, a little down, still sweet and soft. Her head is tilted slightly down and to one side, eyes looking up a little with a soft sad look, the inner ends of her brows raised, a small downturned closed-mouth frown. Her ears droop a little. Shoulders slumped, both arms hanging loosely in front of her with the paws lightly touching each other in front of her belly. Not crying.',
   disappointed:
      'Mood: DISAPPOINTED, firmer than sad. She stands straight with both arms crossed over her chest (paws tucked, still exactly two arms), head turned a little to one side, eyes half-lidded looking at the viewer, a flat closed-mouth line that dips slightly at the corners. A "really? again?" disappointed look, calm, not angry, not crying.',
   // Try 1 asked for a raised "stop" paw: both results smiled and looked like a friendly wave. Retry: no gesture,
   // NOT smiling, flat mouth, paws on hips.
   serious:
      'Mood: SERIOUS and CONCERNED, a firm but kind last warning. She is NOT smiling and NOT happy: her mouth is a short, flat, straight closed line with the corners neither up nor down. She stands tall and straight with both paws resting firmly on her hips (elbows out), facing the viewer directly and looking straight into the viewer\'s eyes with a steady, earnest, worried look; brows slightly lowered and drawn together in concern. Firm and caring like a strict but kind teacher, not angry, no scowl, no snarl.'
};

export const promptFor = (id) => [`Draw this pose. ${POSE_PROMPTS[id]}`, STYLE, FRAME, BG, RULES].join('\n\n') + '\n';

const out = process.argv[2];
if (out) {
   mkdirSync(out, { recursive: true });
   for (const id of Object.keys(POSE_PROMPTS)) writeFileSync(join(out, `${id}.txt`), promptFor(id));
   console.log(`wrote ${Object.keys(POSE_PROMPTS).length} prompts to ${out}`);
}
