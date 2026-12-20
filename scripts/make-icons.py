"""Draws build/icon.png, icon.ico and tray.png. Needs Pillow: python scripts/make-icons.py"""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "build"
TRACK, CHALK, BATON = "#1d5f87", "#f3f8fa", "#ffc526"


def draw(size, detailed=True):
    s = 1024
    image = Image.new("RGBA", (s, s))
    plate = Image.new("L", (s, s))
    ImageDraw.Draw(plate).rounded_rectangle((32, 32, s - 32, s - 32), 210, fill=255)
    face = Image.new("RGBA", (s, s), TRACK)
    pen = ImageDraw.Draw(face)
    if detailed:  # lane lines of the bend
        for radius in (420, 640, 860):
            pen.ellipse((s - radius, s - radius, s + radius, s + radius), outline=CHALK, width=26)
    image.paste(face, (0, 0), plate)
    baton = Image.new("RGBA", (s, s))
    pen = ImageDraw.Draw(baton)
    half = 88 if detailed else 120
    pen.rounded_rectangle((s / 2 - half, 150, s / 2 + half, s - 150), half, fill=BATON)
    pen.rectangle((s / 2 - half, 420, s / 2 + half, 480), fill=TRACK)
    image.alpha_composite(baton.rotate(-38, Image.Resampling.BICUBIC))
    return image.resize((size, size), Image.Resampling.LANCZOS)


OUT.mkdir(exist_ok=True)
draw(512).save(OUT / "icon.png")
draw(256).save(OUT / "icon.ico", sizes=[(n, n) for n in (16, 24, 32, 48, 64, 128, 256)])
draw(32, detailed=False).save(OUT / "tray.png")
