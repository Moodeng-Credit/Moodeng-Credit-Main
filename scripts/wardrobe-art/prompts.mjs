// Moodeng's wardrobe art: the exact prompts used to make public/wardrobe/*.webp (Gemini image model, 2026-12-01).
// `node scripts/wardrobe-art/prompts.mjs <out-dir>` writes one <id>.txt per picture for an image helper that reads
// prompts from files. No key, no network here. Order of work: `base` first (the bare pose), then every outfit with
// the accepted base as the FIRST reference (so all eight share one pose) and one existing Moodeng painting as the
// second (style only). Backgrounds are a flat key colour that the outfit does not use; cutout.py removes it.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const STYLE =
   'Character: Moodeng, a cute baby grey pygmy hippo, female, soft plush 3D render look (like a soft vinyl toy with velvety felt texture), round chubby body, small round ears with pink insides, rosy pink cheeks, big shiny black eyes, gentle closed-mouth smile, NO teeth visible, light pink belly, short legs with pink toe pads, a tiny gold bell on her left ear. Match the rendering style, colours and proportions of the reference images exactly.';
const POSE =
   'Pose: the SAME pose as the first reference image: standing upright on her hind legs, facing the viewer, full body visible from the top of the head to the feet, arms relaxed at her sides, feet together, centred, filling about 80% of the image height. Square image.';
const RULES =
   'Rules: no text, no letters, no numbers, no logos, no brand marks, no weapons, nothing religious or political, no extra limbs, exactly two arms and two legs, no shadow on the ground, nothing in her hands, no other characters. Ignore any clothing or hat in the reference images: she wears ONLY the outfit described here and nothing else.';
const bg = (c) =>
   `Background: one flat solid ${c} colour filling the whole background, perfectly even, no gradient, no floor, no shadow, no vignette.`;
const GREEN = 'pure chroma-key green (#00FF00)';
const BLUE = 'pure royal blue (#0033FF)';

/** id -> [what she wears, background key colour]. The key colour is never a colour of that outfit. */
export const WARDROBE_PROMPTS = {
   base: [
      'Draw Moodeng standing, wearing NO clothes and NO hat (only her tiny gold ear bell). This picture is the base pose that all her outfits will reuse. Use the reference images for character style only.',
      GREEN
   ],
   salakot: [
      'Draw Moodeng wearing a traditional Filipino salakot: a wide, shallow, cone-shaped woven bamboo hat in warm tan and honey colours with a visible woven pattern and a small knob on top, sitting on her head with a thin chin cord. Nothing else is worn.',
      GREEN
   ],
   barong: [
      'Draw Moodeng wearing a barong-style vest: a sleeveless, hip-length, sheer cream-and-ivory vest with delicate white embroidery panels down the front (inspired by the Filipino barong tagalog), small pearl buttons. No hat. Nothing else is worn.',
      GREEN
   ],
   jeepney: [
      'Draw Moodeng wearing a jeepney-driver cap: a casual cotton baseball cap in bright red with a yellow brim and a small row of shiny chrome studs along the front panel, like the decorations of a Filipino jeepney, plus a small white face towel draped over one shoulder. No writing or logo on the cap. Nothing else is worn.',
      GREEN
   ],
   chef: [
      'Draw Moodeng as a little baker: a tall puffy white chef hat and a white apron tied at the back, with a small light-brown bread-roll shaped pocket patch on the front (a simple round bread shape, no text). Nothing else is worn.',
      GREEN
   ],
   crown: [
      // Try 1 had a blue key and leaves: the blue keyed into the purple shade under her belly. Try 2: flowers only, green key.
      'Draw Moodeng wearing a fiesta flower crown: a ring of small fresh tropical flowers on her head (white jasmine buds, pink, orange and yellow blossoms), flowers only, no leaves, no green anywhere. Nothing else is worn.',
      GREEN
   ],
   raincoat: [
      'Draw Moodeng wearing a bright sunny-yellow hooded raincoat that reaches her knees, with big round buttons and the hood up around her ears, plus small yellow rain boots. Nothing else is worn.',
      BLUE
   ],
   jersey: [
      'Draw Moodeng wearing a sleeveless basketball jersey and matching shorts in purple with gold trim at the neck and arm holes. The jersey front is completely plain: no number, no name, no letters, no team logo. Nothing else is worn.',
      GREEN
   ],
   gradcap: [
      'Draw Moodeng wearing a black graduation cap (square mortarboard) with a gold tassel hanging to one side, and a small black graduation gown with a white collar. Nothing in her hands, no text. Nothing else is worn.',
      GREEN
   ]
};

export const promptFor = (id) => {
   const [what, key] = WARDROBE_PROMPTS[id];
   return [what, STYLE, POSE, bg(key), RULES].join('\n\n') + '\n';
};

const out = process.argv[2];
if (out) {
   mkdirSync(out, { recursive: true });
   for (const id of Object.keys(WARDROBE_PROMPTS)) writeFileSync(join(out, `${id}.txt`), promptFor(id));
   console.log(`wrote ${Object.keys(WARDROBE_PROMPTS).length} prompts to ${out}`);
}
