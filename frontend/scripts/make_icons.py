"""Draws the app icon (PWA, Android, Play Store) with Pillow. Run: python frontend/scripts/make_icons.py

Writes frontend/public/icons/*.png and android-store/feature-graphic.png (Play Store banner, 1024x500).
"""
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[2]
ICONS = ROOT / 'frontend' / 'public' / 'icons'
STORE = ROOT / 'android-store'
S = 1024  # drawn large, then downscaled for smooth edges

TEAL_TOP, TEAL_BOTTOM = (20, 184, 166), (15, 118, 110)
SUN = (251, 146, 60)
WHITE = (255, 255, 255)


def gradient(w, h, top, bottom):
    g = Image.new('RGB', (1, h))
    for y in range(h):
        t = y / (h - 1)
        g.putpixel((0, y), tuple(round(a + (b - a) * t) for a, b in zip(top, bottom)))
    return g.resize((w, h))


def art(size, scale):
    """Pin + sun + waves on transparent background; `scale` = how much of the canvas the pin uses (maskable: smaller)."""
    im = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    cx, cy = size / 2, size / 2
    r = size * 0.165 * scale  # head radius of the pin
    head_cy = cy - size * 0.12 * scale
    tip_y = head_cy + r * 2.25
    # pin: circle + triangle to the tip
    d.ellipse([cx - r, head_cy - r, cx + r, head_cy + r], fill=WHITE)
    d.polygon([(cx - r * 0.86, head_cy + r * 0.5), (cx + r * 0.86, head_cy + r * 0.5), (cx, tip_y)], fill=WHITE)
    # sun inside the pin
    sr = r * 0.52
    d.ellipse([cx - sr, head_cy - sr, cx + sr, head_cy + sr], fill=SUN)
    # two waves under the pin
    w = size * 0.42 * scale
    for i, yy in enumerate((tip_y + size * 0.055 * scale, tip_y + size * 0.115 * scale)):
        pts = []
        for k in range(0, 401):
            x = cx - w / 2 + w * k / 400
            pts.append((x, yy + (size * 0.016 * scale) * math.sin(k / 400 * 4 * math.pi)))
        d.line(pts, fill=WHITE + ((255 if i == 0 else 170),), width=max(2, round(size * 0.028 * scale)), joint='curve')
    return im


def icon(size, maskable=False, rounded=False):
    bg = gradient(S, S, TEAL_TOP, TEAL_BOTTOM).convert('RGBA')
    pin = art(S, 0.78 if maskable else 1.0)
    shadow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    shadow.paste((0, 0, 0, 70), mask=pin.split()[3])
    bg.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(S * 0.012)), (0, round(S * 0.012)))
    bg.alpha_composite(pin)
    if rounded:  # PWA "any" icon: rounded square on transparency
        mask = Image.new('L', (S, S), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=round(S * 0.22), fill=255)
        bg.putalpha(mask)
    return bg.resize((size, size), Image.LANCZOS)


def feature_graphic():
    w, h = 1024, 500
    im = gradient(w, h, (17, 94, 89), (14, 165, 233)).convert('RGBA')
    ic = icon(300, rounded=True)
    im.alpha_composite(ic, (70, 100))
    d = ImageDraw.Draw(im)
    try:
        big = ImageFont.truetype('segoeuib.ttf', 72)
        small = ImageFont.truetype('segoeui.ttf', 32)
    except OSError:
        big = small = ImageFont.load_default()
    d.text((420, 150), 'Bali Pin Map', font=big, fill=WHITE)
    d.text((424, 250), 'Pin places · popular spots · cinemas', font=small, fill=(224, 242, 254))
    d.text((424, 295), 'road distance from where you are', font=small, fill=(224, 242, 254))
    return im.convert('RGB')


if __name__ == '__main__':
    ICONS.mkdir(parents=True, exist_ok=True)
    STORE.mkdir(parents=True, exist_ok=True)
    icon(192, rounded=True).save(ICONS / 'icon-192.png')
    icon(512, rounded=True).save(ICONS / 'icon-512.png')
    icon(512, maskable=True).save(ICONS / 'maskable-512.png')
    icon(180).convert('RGB').save(ICONS / 'apple-touch-icon.png')
    icon(48, rounded=True).save(ICONS / 'favicon-48.png')
    icon(512).convert('RGB').save(STORE / 'play-icon-512.png')  # Play Console: 512x512, no transparency needed
    feature_graphic().save(STORE / 'feature-graphic.png')
    print('icons written to', ICONS, 'and', STORE)
