#!/usr/bin/env python3
"""
Builds every app icon from app/resources/icon.png (square, at least 1024 px).

  python3 -m pip install pillow   # once
  python3 scripts/make-icons.py

Writes the iOS app icon, Android launcher icons (square, round and the
adaptive-icon foreground), web icons in app/public, and app/resources/icon.icns
(macOS only: needs iconutil). App icons are flattened onto the icon's dark
tone because iOS rejects icons with transparency.
"""
import os, shutil, subprocess, sys, tempfile
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BG = (30, 28, 26)  # matches ic_launcher_background (#1E1C1A)

src = Image.open(f'{ROOT}/app/resources/icon.png').convert('RGBA')
if src.size[0] != src.size[1] or src.size[0] < 1024:
    sys.exit('icon.png must be square and at least 1024 px')
flat = Image.new('RGB', src.size, BG)
flat.paste(src, mask=src.split()[3])

def sized(n):
    return flat.resize((n, n), Image.LANCZOS)

# iOS: one 1024 px universal icon.
sized(1024).save(f'{ROOT}/app/ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png', optimize=True)

# Android.
res = f'{ROOT}/app/android/app/src/main/res'
for d, n in {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}.items():
    sized(n).save(f'{res}/mipmap-{d}/ic_launcher.png', optimize=True)
    big = sized(n * 4)
    mask = Image.new('L', big.size, 0)
    ImageDraw.Draw(mask).ellipse((0, 0, n * 4 - 1, n * 4 - 1), fill=255)
    round_ = Image.new('RGBA', big.size, (0, 0, 0, 0))
    round_.paste(big, mask=mask)
    round_.resize((n, n), Image.LANCZOS).save(f'{res}/mipmap-{d}/ic_launcher_round.png', optimize=True)
    # Adaptive layer is 108 dp and launchers show about the middle 72 dp:
    # the image fills 80 dp so the logo keeps a margin inside any mask shape.
    size, inner = int(n * 108 / 48), int(n * 80 / 48)
    layer = Image.new('RGB', (size, size), BG)
    layer.paste(sized(inner), ((size - inner) // 2,) * 2)
    layer.save(f'{res}/mipmap-{d}/ic_launcher_foreground.png', optimize=True)

# Web.
for name, n in {'favicon-32.png': 32, 'icon-192.png': 192, 'icon-512.png': 512, 'apple-touch-icon.png': 180}.items():
    sized(n).save(f'{ROOT}/app/public/{name}', optimize=True)

# macOS .icns (keeps transparency).
if shutil.which('iconutil'):
    tmp = tempfile.mkdtemp()
    iconset = f'{tmp}/icon.iconset'
    os.makedirs(iconset)
    for n in (16, 32, 128, 256, 512):
        src.resize((n, n), Image.LANCZOS).save(f'{iconset}/icon_{n}x{n}.png')
        src.resize((n * 2, n * 2), Image.LANCZOS).save(f'{iconset}/icon_{n}x{n}@2x.png')
    subprocess.run(['iconutil', '-c', 'icns', iconset, '-o', f'{ROOT}/app/resources/icon.icns'], check=True)
    shutil.rmtree(tmp)
else:
    print('iconutil not found (not macOS): skipped icon.icns')
print('Icons written.')
