// Statement step: a picture that came out blank because the app blocks screenshots (GCash, Maya and many bank
// apps keep their screen private: the screenshot is a near-uniform dark image). Checked on the phone before
// anything is uploaded (decoding images in the edge runtime is heavy), so the card can say at once "That came
// out blank. Your app may block screenshots." Thresholds from HANDOFF section 4 (mean luminance < 12/255 and
// spread < 6); to tune on real blocked screenshots, none were available. A plain one-colour picture of any
// brightness (spread < 2) counts too. Pure pixel maths; the canvas part is a thin wrapper.

export const BLANK_MEAN_MAX = 12;
export const BLANK_SD_MAX = 6;
export const UNIFORM_SD_MAX = 2;

/** RGBA pixels → is it a blocked (blank) screenshot? Pure. */
export const isBlankPixels = (rgba: ArrayLike<number>): boolean => {
   const n = Math.floor(rgba.length / 4);
   if (!n) return false;
   let sum = 0;
   let sq = 0;
   for (let i = 0; i < n; i++) {
      const y = 0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2];
      sum += y;
      sq += y * y;
   }
   const mean = sum / n;
   const sd = Math.sqrt(Math.max(0, sq / n - mean * mean));
   return (mean < BLANK_MEAN_MAX && sd < BLANK_SD_MAX) || sd < UNIFORM_SD_MAX;
};

/** Decodes an image file small (48×48) and checks it. Any failure (HEIC, no canvas) → not blank. */
export const isBlankImageFile = async (file: File): Promise<boolean> => {
   if (!file.type.startsWith('image/') || typeof document === 'undefined') return false;
   try {
      const url = URL.createObjectURL(file);
      try {
         const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const i = new Image();
            i.onload = () => resolve(i);
            i.onerror = () => reject(new Error('decode'));
            i.src = url;
         });
         const c = document.createElement('canvas');
         c.width = 48;
         c.height = 48;
         const g = c.getContext('2d');
         if (!g || !img.naturalWidth) return false;
         g.drawImage(img, 0, 0, 48, 48);
         return isBlankPixels(g.getImageData(0, 0, 48, 48).data);
      } finally {
         URL.revokeObjectURL(url);
      }
   } catch {
      return false;
   }
};
