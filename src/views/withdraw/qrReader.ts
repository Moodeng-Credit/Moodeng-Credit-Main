import jsQR from 'jsqr';

/** The text of a QR in a photo or a screenshot, read on the phone itself. Null = no QR found in it. */
export const readQrFromImage = (file: File) =>
   new Promise<string | null>((resolve) => {
      const url = URL.createObjectURL(file);
      const image = new Image();
      const done = (text: string | null) => {
         URL.revokeObjectURL(url);
         resolve(text);
      };
      image.onload = () => {
         const canvas = document.createElement('canvas');
         const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
         canvas.width = Math.round(image.width * scale);
         canvas.height = Math.round(image.height * scale);
         const context = canvas.getContext('2d');
         if (!context || !canvas.width || !canvas.height) return done(null);
         context.drawImage(image, 0, 0, canvas.width, canvas.height);
         const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
         done(jsQR(data, canvas.width, canvas.height)?.data || null);
      };
      image.onerror = () => done(null);
      image.src = url;
   });
