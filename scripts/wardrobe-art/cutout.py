#!/usr/bin/env python3
"""Moodeng's wardrobe art: remove the flat key-colour background of a generated picture, locally.

usage: python3 cutout.py IN.png OUT.webp [--size 600] [--max-kb 120] [--preview PREVIEW.png]

1. The key colour is the median of the picture's border (the prompts ask for one flat colour).
2. "Keyness" of a pixel = how far its key channel (green or blue) stands above the other two, relative to the
   key's own. Grey fur, pink, cream, tan and black are at or below 0; the background is near 1. Background =
   everything joined to the border with keyness above 0.25, plus any enclosed pocket above 0.7 (the gap between
   an arm and the body) bigger than a few dozen pixels.
3. The edge gets a soft alpha ramp (keyness 0.7 -> 0.25) and the key colour is pulled out of the
   semi-transparent rim (despill), so no green / blue halo shows on light or dark screens. Only the largest
   piece (and what touches it) is kept: specks and haze the model painted into the background are dropped.
4. Cropped to the hippo, placed bottom-centre on a square transparent canvas (feet on the bottom edge, like the
   standing dashboard art), saved as WebP at the highest quality that stays under --max-kb.
--preview writes the cut-out at 2x over a light and a dark checker, side by side, for checking the edges.
Needs Pillow, numpy and scipy. No network.
"""
import argparse
import io

import numpy as np
from PIL import Image
from scipy import ndimage

# Keyness thresholds live in cut(): <= 0.25 is the hippo, >= 0.7 is background, a soft ramp between.


def cut(img: Image.Image) -> Image.Image:
    rgb = np.asarray(img.convert('RGB')).astype(np.float32)
    h, w, _ = rgb.shape
    border = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])
    key = np.median(border, axis=0)
    # Which channel makes the key (green or blue): the despill pulls that one down at the rim.
    kc = int(np.argmax(key - key.mean()))
    others = [c for c in range(3) if c != kc]
    # "Keyness" = how far the key channel stands above the other two, relative to the key's own. Grey fur,
    # pink, cream, tan and black all sit at or below 0; the background sits near 1, however light or dark.
    kd = max(1.0, float(key[kc] - max(key[others[0]], key[others[1]])))
    keyness = (rgb[..., kc] - np.maximum(rgb[..., others[0]], rgb[..., others[1]])) / kd
    lo, hi = 0.25, 0.7

    loose = keyness > lo
    lab, _ = ndimage.label(loose)
    edge_labels = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    bg_region = np.isin(lab, edge_labels[edge_labels > 0])
    # Enclosed pockets of clear key colour (arm gaps): a strong match and not tiny.
    tight = keyness > hi
    tl, n = ndimage.label(tight & ~bg_region)
    if n:
        sizes = ndimage.sum(tight, tl, index=np.arange(1, n + 1))
        for i, s in enumerate(sizes, start=1):
            if s >= 60:
                bg_region |= ndimage.binary_dilation(tl == i, iterations=2) & loose

    alpha = np.ones((h, w), np.float32)
    ramp = np.clip((hi - keyness) / (hi - lo), 0.0, 1.0)
    alpha[bg_region] = ramp[bg_region]
    # Keep only Moodeng: the largest solid piece plus anything touching it (a tassel, a flower). Specks and the
    # soft haze blotches the model sometimes paints into the background are dropped.
    solid = ndimage.binary_opening(alpha > 0.5, iterations=1)
    lab2, n2 = ndimage.label(solid)
    if n2 >= 1:
        sizes = ndimage.sum(solid, lab2, index=np.arange(1, n2 + 1))
        main = lab2 == (1 + int(np.argmax(sizes)))
        near = ndimage.binary_dilation(main, iterations=4)
        touching = np.unique(lab2[near & solid])
        keep = np.isin(lab2, touching[touching > 0])
        alpha[~ndimage.binary_dilation(keep, iterations=3)] = 0.0
    alpha = ndimage.gaussian_filter(alpha, 0.6)
    alpha[alpha < 0.03] = 0.0

    # Despill: within a few pixels of the rim, the key channel may not exceed the other two.
    rim = ndimage.binary_dilation(alpha < 0.98, iterations=4) & (alpha > 0)
    cap = np.maximum(rgb[..., others[0]], rgb[..., others[1]])
    out = rgb.copy()
    out[..., kc] = np.where(rim, np.minimum(rgb[..., kc], cap + 6), rgb[..., kc])
    rgba = np.dstack([out, alpha * 255.0]).clip(0, 255).astype(np.uint8)
    return Image.fromarray(rgba, 'RGBA')


def place(cut_img: Image.Image, size: int) -> Image.Image:
    box = cut_img.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox()
    piece = cut_img.crop(box)
    pad = round(size * 0.02)
    scale = min((size - pad) / piece.height, (size - 2 * pad) / piece.width)
    piece = piece.resize((max(1, round(piece.width * scale)), max(1, round(piece.height * scale))), Image.LANCZOS)
    canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    canvas.alpha_composite(piece, ((size - piece.width) // 2, size - piece.height))
    return canvas


def save_webp(img: Image.Image, path: str, max_kb: int) -> int:
    for q in (90, 86, 82, 78, 74, 70, 66, 62, 58):
        buf = io.BytesIO()
        img.save(buf, 'WEBP', quality=q, alpha_quality=90, method=6)
        if buf.tell() <= max_kb * 1024:
            with open(path, 'wb') as f:
                f.write(buf.getvalue())
            return q
    raise SystemExit(f'{path}: still over {max_kb} KB at quality 58')


def preview(img: Image.Image, path: str) -> None:
    big = img.resize((img.width * 2, img.height * 2), Image.LANCZOS)
    tiles = []
    for a, b in (((250, 250, 250), (225, 225, 225)), ((30, 26, 40), (55, 50, 66))):
        bg = Image.new('RGBA', big.size, a + (255,))
        px = np.asarray(bg).copy()
        yy, xx = np.mgrid[0 : big.height, 0 : big.width]
        px[((yy // 24 + xx // 24) % 2) == 1, :3] = b
        bg = Image.fromarray(px, 'RGBA')
        bg.alpha_composite(big)
        tiles.append(bg)
    sheet = Image.new('RGBA', (big.width * 2, big.height))
    sheet.paste(tiles[0], (0, 0))
    sheet.paste(tiles[1], (big.width, 0))
    sheet.convert('RGB').save(path)


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('dst')
    ap.add_argument('--size', type=int, default=600)
    ap.add_argument('--max-kb', type=int, default=120)
    ap.add_argument('--preview')
    a = ap.parse_args()
    done = place(cut(Image.open(a.src)), a.size)
    q = save_webp(done, a.dst, a.max_kb)
    if a.preview:
        preview(done, a.preview)
    print(f'{a.dst}: quality {q}')
