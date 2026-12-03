"""Draw the app icon: answer-card red sheet, timing marks, four bubbles with the second one filled in pencil.
Run with any Python that has Pillow:  python tools/make_icons.py"""
import os
from PIL import Image, ImageDraw
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '..', 'icons')
RED, PAPER, INK = (196, 51, 75), (255, 255, 255), (29, 33, 38)
def icon(size, pad_ratio=0.0):
    S = size * 4
    im = Image.new('RGB', (S, S), RED); d = ImageDraw.Draw(im)
    # timing marks down the left edge
    m = int(S * 0.11)
    for k in range(7):
        y = int(S * (0.17 + k * 0.1)); d.rectangle([int(S * 0.08), y, int(S * 0.08) + m // 2, y + int(S * 0.045)], fill=PAPER)
    # white answer row
    x0, y0, x1, y1 = int(S * 0.22), int(S * 0.36), int(S * 0.9), int(S * 0.64)
    d.rounded_rectangle([x0, y0, x1, y1], radius=int(S * 0.06), fill=PAPER)
    r = int(S * 0.06); cy = (y0 + y1) // 2
    for i in range(4):
        cx = int(x0 + (x1 - x0) * (0.14 + i * 0.24))
        if i == 1: d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=INK)
        else: d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=RED, width=int(S * 0.014))
    return im.resize((size, size), Image.LANCZOS)
icon(192).save(os.path.join(OUT, 'icon-192.png'))
icon(512).save(os.path.join(OUT, 'icon-512.png'))
icon(180).save(os.path.join(OUT, 'apple-touch-icon.png'))
print('icons written')
