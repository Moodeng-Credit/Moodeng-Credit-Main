import sys, numpy as np
from PIL import Image
src, dst, x0, x1 = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
im = Image.open(src).convert('RGB'); a = np.asarray(im).astype(np.float32)
hsv = np.asarray(im.convert('HSV')).astype(np.float32)
h, s = hsv[..., 0] * 360 / 255, hsv[..., 1] / 255
mask = ((h > 180) & (h < 225) & (s > 0.18)).astype(np.float32)
cols = np.zeros(mask.shape, np.float32); cols[:, x0:x1] = 1; mask *= cols
# soften edges
from PIL import ImageFilter
m = np.asarray(Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))).astype(np.float32) / 255
lum = (0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2])
# neutral warm grey, keep shading: screen (very light) stays light
grey = np.stack([lum * 1.0 + 6, lum * 0.98 + 4, lum * 0.95], -1)
# slightly darken the body so it reads as a phone (screen pixels are bright, keep them)
out = a * (1 - m[..., None]) + np.clip(grey, 0, 255) * m[..., None]
Image.fromarray(out.astype(np.uint8)).save(dst, quality=88)
