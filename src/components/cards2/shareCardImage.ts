import type { Cards2Copy } from '@/components/cards2/copy';
import { art } from '@/components/cards2/primitives';
import { SHARE_SITE } from '@/components/cards2/ShareCard';

// Draws the D2 share picture (1080 × 1350) from the same art as ShareCard. Runs on the phone; nothing is uploaded.

const W = 1080;
const H = 1350;

const load = (src: string) =>
   new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
   });

const roundRect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
   ctx.beginPath();
   ctx.moveTo(x + r, y);
   ctx.arcTo(x + w, y, x + w, y + h, r);
   ctx.arcTo(x + w, y + h, x, y + h, r);
   ctx.arcTo(x, y + h, x, y, r);
   ctx.arcTo(x, y, x + w, y, r);
   ctx.closePath();
};

export async function drawShareCardImage(copy: Cards2Copy, code: string): Promise<Blob> {
   const canvas = document.createElement('canvas');
   canvas.width = W;
   canvas.height = H;
   const ctx = canvas.getContext('2d');
   if (!ctx) throw new Error('no canvas');
   const [bg, hug] = await Promise.all([load(art('bg-earn')), load(art('h-hug'))]);
   // Background: cover, focused a little left of centre (like background-position 38% 50%).
   const scale = Math.max(W / bg.width, H / bg.height);
   const bw = bg.width * scale;
   const bh = bg.height * scale;
   ctx.drawImage(bg, (W - bw) * 0.38, (H - bh) / 2, bw, bh);
   const shade = ctx.createLinearGradient(0, 0, 0, H);
   shade.addColorStop(0, 'rgba(255,255,255,0.25)');
   shade.addColorStop(0.3, 'rgba(255,255,255,0)');
   shade.addColorStop(0.62, 'rgba(255,255,255,0)');
   shade.addColorStop(1, 'rgba(20,40,10,0.38)');
   ctx.fillStyle = shade;
   ctx.fillRect(0, 0, W, H);
   const font = 'ui-rounded, "SF Pro Rounded", Nunito, system-ui, sans-serif';
   // The bubble.
   ctx.fillStyle = '#fff';
   roundRect(ctx, 46, 52, W - 92, 150, 60);
   ctx.fill();
   ctx.fillStyle = '#2b2340';
   ctx.font = `900 76px ${font}`;
   ctx.textBaseline = 'middle';
   ctx.fillText(copy.shareLine, 96, 128, W - 190);
   // Moodeng, half the height, bottom left.
   const hh = H * 0.5;
   const hw = (hug.width / hug.height) * hh;
   ctx.drawImage(hug, W * 0.06, H * 0.91 - hh, hw, hh);
   // The plate.
   ctx.save();
   ctx.translate(W * 0.95, H * 0.87);
   ctx.rotate((-3 * Math.PI) / 180);
   ctx.font = `900 64px ui-monospace, Menlo, Consolas, monospace`;
   const pw = Math.max(ctx.measureText(code).width, 260) + 72;
   ctx.fillStyle = 'rgba(0,0,0,0.3)';
   roundRect(ctx, -pw, -150, pw, 150, 30);
   ctx.fill();
   ctx.fillStyle = '#ffd21f';
   roundRect(ctx, -pw, -162, pw, 150, 30);
   ctx.fill();
   ctx.lineWidth = 9;
   ctx.strokeStyle = '#23201a';
   ctx.stroke();
   ctx.fillStyle = '#23201a';
   ctx.textAlign = 'center';
   ctx.font = `800 32px ${font}`;
   ctx.fillText(copy.myCode.toUpperCase(), -pw / 2, -126);
   ctx.font = `900 64px ui-monospace, Menlo, Consolas, monospace`;
   ctx.fillText(code, -pw / 2, -64);
   ctx.restore();
   // The site.
   ctx.textAlign = 'right';
   ctx.fillStyle = '#fff';
   ctx.shadowColor = 'rgba(0,0,0,0.6)';
   ctx.shadowBlur = 9;
   ctx.font = `800 42px ${font}`;
   ctx.fillText(SHARE_SITE, W * 0.95, H * 0.96);
   return new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('no picture'))), 'image/png')
   );
}
