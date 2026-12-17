# Favicon from the emblem (run from site/):
#   py -I scripts/favicon.py icons/Organization_of_Ukrainian_Nationalists-M.webp public
# Needs Python with Pillow. Makes favicon.ico (16-64 px), icon-192.png, icon-512.png,
# icon-maskable-512.png (installed app on Android) and apple-touch-icon.png.
import sys
from PIL import Image

src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGBA')
w, h = im.size
side = max(w, h)
# The shield is taller than wide: centre it on a transparent square.
sq = Image.new('RGBA', (side, side), (0, 0, 0, 0))
sq.paste(im, ((side - w) // 2, (side - h) // 2), im)


def size(n):
    return sq.resize((n, n), Image.LANCZOS)


sq.resize((256, 256), Image.LANCZOS).save(f'{out}/favicon.ico', sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])
size(192).save(f'{out}/icon-192.png', optimize=True)
size(512).save(f'{out}/icon-512.png', optimize=True)
# Android crops installed-app icons to a circle or squircle: keep the shield inside the central 80 %.
mask = Image.new('RGBA', (512, 512), (246, 244, 239, 255))
m = size(340)
mask.paste(m, (86, 86), m)
mask.convert('RGB').save(f'{out}/icon-maskable-512.png', optimize=True)
# iOS fills transparency with black: put the shield on the site background (--bg) with a margin.
bg = Image.new('RGBA', (180, 180), (246, 244, 239, 255))
s = size(150)
bg.paste(s, (15, 15), s)
bg.convert('RGB').save(f'{out}/apple-touch-icon.png', optimize=True)
print('ok')
