// Made by design-assets/games-frames-2027-01-01/booth/pack.mjs: do not edit by hand.
// The photo booth's close-up: her shoulders, her head with its face, and her paws, in the doll's own canvas (layers.ts), so that
// hats, earrings, collars and blouses sit on her as they do on the standing doll.
import type { Layer } from '@/views/pandesal/dress/layers';

/** In the order they sit in thumbs-poses.webp (5 in a row). */
export const POSES: Readonly<Record<string, readonly Layer[]>> = {
   'pose-smile': [
      ['pose-smile-back', 1, 108, 340.67, 408.67, 171.33],
      ['pose-smile-head', 10, 119.33, 110.67, 368, 316.67]
   ],
   'pose-finger_heart': [
      ['pose-finger_heart-back', 1, 92, 340.67, 413.33, 171.33],
      ['pose-finger_heart-head', 10, 120.67, 110, 382, 317.33],
      ['pose-finger_heart-paws', 20, 400.67, 299.33, 104.67, 202.67]
   ],
   'pose-peace': [
      ['pose-peace-back', 1, 106, 340.67, 422.67, 171.33],
      ['pose-peace-head', 10, 107.33, 110, 380.67, 317.33],
      ['pose-peace-paws', 20, 106, 292, 113.33, 202]
   ],
   'pose-shy': [
      ['pose-shy-back', 1, 104, 340.67, 417.33, 171.33],
      ['pose-shy-head', 10, 119.33, 110.67, 368, 316.67],
      ['pose-shy-paws', 20, 134.67, 330.67, 366, 181.33]
   ],
   'pose-cheek_heart': [
      ['pose-cheek_heart-back', 1, 130, 340.67, 358, 171.33],
      ['pose-cheek_heart-head', 10, 120.67, 110, 367.33, 317.33],
      ['pose-cheek_heart-paws', 20, 130, 368.67, 354.67, 143.33]
   ],
   'pose-kiss': [
      ['pose-kiss-back', 1, 104, 340.67, 391.33, 171.33],
      ['pose-kiss-head', 10, 119.33, 110.67, 370, 316.67],
      ['pose-kiss-paws', 20, 346, 308.67, 143.33, 203.33]
   ],
   'pose-cat_paws': [
      ['pose-cat_paws-back', 1, 105.33, 340.67, 416.67, 171.33],
      ['pose-cat_paws-head', 10, 119.33, 110.67, 368, 316.67],
      ['pose-cat_paws-paws', 20, 140.67, 349.33, 353.33, 162.67]
   ],
   'pose-pogi': [
      ['pose-pogi-back', 1, 128.67, 340.67, 386.67, 171.33],
      ['pose-pogi-head', 10, 119.33, 110.67, 368, 316.67],
      ['pose-pogi-paws', 20, 152.67, 376, 218.67, 136]
   ],
   'pose-wai': [
      ['pose-wai-back', 1, 137.33, 340.67, 350, 171.33],
      ['pose-wai-head', 10, 119.33, 110.67, 368.67, 316.67],
      ['pose-wai-paws', 20, 178.67, 386, 272, 126]
   ],
   'pose-cheer': [
      ['pose-cheer-back', 1, 97.33, 340.67, 426.67, 171.33],
      ['pose-cheer-head', 10, 97.33, 112, 426.67, 315.33],
      ['pose-cheer-paws', 20, 97.33, 329.33, 426.67, 182.67]
   ]
};
