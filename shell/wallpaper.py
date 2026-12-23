"""Складає нерухомі шпалери зі стрічок макета. Координати взято з docs/design/02-desktop.html"""

import sys

from PIL import Image

SCALE = 4 / 3  # макет 1440x900, шпалери 1920x1200
RIBBONS = [("blue", -20, -232, 1640, 705), ("lime", -20, 392, 1640, 705), ("coral", -20, 87, 1700, 730)]
BACKGROUNDS = {"dark": "#08090D", "light": "#EDF0F3"}

assets, output = sys.argv[1:]

for theme, color in BACKGROUNDS.items():
    image = Image.new("RGBA", (1920, 1200), color)
    for name, left, top, width, height in RIBBONS:
        size = (round(width * SCALE), round(height * SCALE))
        ribbon = Image.open(f"{assets}/ribbon-{name}.webp").convert("RGBA").resize(size, Image.Resampling.LANCZOS)
        layer = Image.new("RGBA", image.size)
        layer.paste(ribbon, (round(left * SCALE), round(top * SCALE)))
        image.alpha_composite(layer)
    image.convert("RGB").save(f"{output}/{theme}.png", optimize=True)
