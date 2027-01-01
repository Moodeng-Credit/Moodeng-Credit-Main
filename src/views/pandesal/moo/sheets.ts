// Moodeng's frame sheets (public/pandesal/moo/<id>.webp, 4 x 4): the numbers each one is cut by, written by the packer
// (design-assets, room2/alive/pack-alive.mjs). In px of the sheet: one cell, where her feet stand in it, how tall she
// stands, and the tip of the watering can's spout from her feet (to the side, up). Four px under her feet are empty.
import type { WardrobeId } from '@/views/pandesal/types';

export type MooSheet = { w: number; h: number; ax: number; stand: number; spout: readonly [number, number] };
export const MOO_FOOT = 4;
export const MOO_SHEETS: Record<'default' | WardrobeId, MooSheet> = {
   default: { w: 246, h: 302, ax: 136, stand: 282, spout: [-56, 80] },
   barong: { w: 260, h: 293, ax: 144, stand: 269, spout: [-112, 89] },
   chef: { w: 217, h: 314, ax: 121, stand: 290, spout: [-103, 68] },
   crown: { w: 285, h: 333, ax: 150, stand: 296, spout: [-103, 77] },
   gradcap: { w: 231, h: 315, ax: 119, stand: 282, spout: [-88, 64] },
   jeepney: { w: 229, h: 312, ax: 124, stand: 293, spout: [-116, 71] },
   jersey: { w: 242, h: 314, ax: 125, stand: 289, spout: [-88, 80] },
   raincoat: { w: 257, h: 303, ax: 131, stand: 290, spout: [-103, 65] },
   salakot: { w: 239, h: 305, ax: 123, stand: 280, spout: [-86, 59] }
};
