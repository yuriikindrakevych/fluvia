"""Малює тему курсорів: стрілка зі складеної стрічки, кольори стрічок макета. Формат описано в man Xcursor"""

import math
import os
import struct
import sys

from PIL import Image, ImageChops, ImageDraw

SIZES = (24, 32, 48)
SAMPLES = 8  # згладжування: малюємо більшим і зменшуємо
FRAMES, DELAY = 12, 70

EDGE = (8, 9, 13, 235)
LIGHT = ("#FFFFFF", "#D8E4F5")
BLUE = ("#43E0FF", "#1F5BFF")
CORAL = ("#FFB347", "#FF2E74")


def curve(*points):
    """Квадратична крива Без'є через три точки"""
    (ax, ay), (bx, by), (cx, cy) = points
    for step in range(25):
        t = step / 24
        a, b, c = (1 - t) ** 2, 2 * t * (1 - t), t * t
        yield a * ax + b * bx + c * cx, a * ay + b * by + c * cy


class Canvas:
    """Полотно 24x24 одиниці. Спершу збирає фігури, потім підкладає під усі темний край"""

    def __init__(self, size):
        self.size = size
        self.scale = size * SAMPLES / 24
        self.side = size * SAMPLES
        self.paint = Image.new("RGBA", (self.side, self.side))
        self.outline = Image.new("L", (self.side, self.side))

    def _px(self, points):
        return [(x * self.scale, y * self.scale) for x, y in points]

    def _stroke(self, mask, points, width):
        draw, points, radius = ImageDraw.Draw(mask), self._px(points), width * self.scale / 2
        draw.line(points, 255, round(radius * 2))
        for x, y in points:
            draw.ellipse((x - radius, y - radius, x + radius, y + radius), 255)

    def _fill(self, mask, colors):
        box = mask.getbbox()
        ramp = Image.linear_gradient("L").resize((box[2] - box[0], box[3] - box[1]))
        full = Image.new("L", mask.size)
        full.paste(ramp, box)
        color = Image.composite(Image.new("RGBA", mask.size, colors[1]), Image.new("RGBA", mask.size, colors[0]), full)
        self.paint.paste(color, (0, 0), mask)

    def shape(self, points, colors):
        points = list(points)
        mask = Image.new("L", self.outline.size)
        ImageDraw.Draw(mask).polygon(self._px(points), 255)
        self._stroke(mask, points + points[:1], 0.5)
        self._stroke(self.outline, points + points[:1], 2.3)
        self.outline = ImageChops.lighter(self.outline, mask)
        self._fill(mask, colors)

    def line(self, points, width, colors, edge=1.8):
        points = list(points)
        mask = Image.new("L", self.outline.size)
        self._stroke(mask, points, width)
        self._stroke(self.outline, points, width + edge)
        self._fill(mask, colors)

    def result(self):
        image = Image.new("RGBA", self.paint.size, EDGE[:3] + (0,))
        image.paste(EDGE, (0, 0), self.outline)
        image.alpha_composite(self.paint)
        # Зменшуємо з домноженою прозорістю, інакше край сіріє. Xcursor чекає саме такі пікселі
        return image.convert("RGBa").resize((self.size, self.size), Image.Resampling.BOX)


def arc(x, y, radius, start, end):
    for step in range(41):
        angle = math.radians(start + (end - start) * step / 40)
        yield x + radius * math.cos(angle), y + radius * math.sin(angle)


def arrow(c, left=LIGHT, right=BLUE):
    tip, bottom, fold, side = (3, 2.4), (6.6, 20.6), (10.6, 13), (19.6, 11.2)
    c.shape([*curve(tip, (8.8, 6.2), side), *curve(side, (13.6, 10.6), fold)], right)
    c.shape([*curve(tip, (2.6, 12), bottom), *curve(bottom, (7.4, 14.6), fold)], left)


def head(c, x, y, angle, colors):
    """Наконечник стрілки, що дивиться під кутом angle"""
    turn = math.radians(angle)
    points = [*curve((5, 0), (1.6, 1), (0, 4)), *curve((0, 4), (0.9, 0), (0, -4)), *curve((0, -4), (1.6, -1), (5, 0))]
    c.shape(
        [(x + a * math.cos(turn) - b * math.sin(turn), y + a * math.sin(turn) + b * math.cos(turn)) for a, b in points],
        colors,
    )


def double(c, angle):
    turn = math.radians(angle)
    dx, dy = math.cos(turn), math.sin(turn)
    c.line([(12 - 6 * dx, 12 - 6 * dy), (12 + 6 * dx, 12 + 6 * dy)], 1.6, LIGHT)
    head(c, 12 + 5 * dx, 12 + 5 * dy, angle, BLUE)
    head(c, 12 - 5 * dx, 12 - 5 * dy, angle + 180, LIGHT)


def move(c):
    for angle, colors in ((0, BLUE), (90, BLUE), (180, LIGHT), (270, LIGHT)):
        turn = math.radians(angle)
        head(c, 12 + 5 * math.cos(turn), 12 + 5 * math.sin(turn), angle, colors)
    c.line([(12, 12), (12, 12)], 2.4, LIGHT)


def hold(c, spread):
    for angle, colors in ((45, BLUE), (135, LIGHT), (225, LIGHT), (315, BLUE)):
        c.line(arc(12, 12, spread, angle - 27, angle + 27), 2, colors)
    c.line([(12, 12), (12, 12)], 3.4, LIGHT)


def text(c, angle=0):
    beam = [*curve((9.4, 3.8), (12, 3.6), (12, 5.4)), *curve((12, 18.6), (12, 20.4), (14.6, 20.2))]
    hook = [*curve((14.6, 3.8), (12, 3.6), (12, 5.4))], [*curve((12, 18.6), (12, 20.4), (9.4, 20.2))]
    for points in (*hook, beam):
        c.line([(24 - y, x) if angle else (x, y) for x, y in points], 1.3, LIGHT, 1.6)


def ring(c, x, y, radius, width, turn):
    c.line(arc(x, y, radius, 0, 360), width, ("#5A6478", "#5A6478"))
    c.line(arc(x, y, radius, turn, turn + 120), width, BLUE, 0)


def plus(c, x, y, reach, minus=False):
    c.line([(x - reach, y), (x + reach, y)], 1.6, LIGHT)
    if not minus:
        c.line([(x, y - reach), (x, y + reach)], 1.6, LIGHT)


def forbidden(c, x, y, radius, width):
    slant = radius * math.sqrt(0.5)
    c.line(arc(x, y, radius, 0, 360), width, CORAL)
    c.line([(x - slant, y - slant), (x + slant, y + slant)], width, CORAL)


def question(c, x, y):
    c.line([*arc(x, y - 2, 2, -180, 50), (x, y + 1)], 1.5, LIGHT)
    c.line([(x, y + 3.4), (x, y + 3.4)], 1.7, LIGHT)


def cross(c):
    for dx, dy in ((1, 0), (0, 1), (-1, 0), (0, -1)):
        c.line([(12 + 3 * dx, 12 + 3 * dy), (12 + 9 * dx, 12 + 9 * dy)], 1.3, LIGHT, 1.6)


def zoom(c, minus=False):
    c.line([(15, 15), (20.4, 20.4)], 2.6, BLUE)
    c.line(arc(10, 10, 6.6, 0, 360), 1.9, LIGHT)
    plus(c, 10, 10, 2.8, minus)


def badge(extra):
    def draw(c):
        arrow(c)
        extra(c)

    return draw


def menu(c):
    for y in (15.4, 18.4, 21.4):
        c.line([(14.6, y), (20.6, y)], 1.3, LIGHT, 1.6)


def link(c):
    c.line(curve((14, 21), (14.4, 17), (18, 17)), 1.6, LIGHT)
    head(c, 17.4, 17, 0, LIGHT)


CORNER, MIDDLE = (3, 2.4), (12, 12)

# Ім'я: точка дії, малюнок, інші імена того самого курсора
CURSORS = {
    "default": (CORNER, arrow, "left_ptr arrow top_left_arrow"),
    "pointer": (CORNER, lambda c: arrow(c, ("#FFE3B8", "#FFA24D"), CORAL), "hand1 hand2"),
    "text": (MIDDLE, text, "xterm"),
    "vertical-text": (MIDDLE, lambda c: text(c, 90), ""),
    "crosshair": (MIDDLE, cross, "cross cross_reverse diamond_cross tcross cell"),
    "move": (MIDDLE, move, "fleur all-scroll all-resize dnd-move"),
    "grab": (MIDDLE, lambda c: hold(c, 8), ""),
    "grabbing": (MIDDLE, lambda c: hold(c, 5.6), ""),
    "not-allowed": (MIDDLE, lambda c: forbidden(c, 12, 12, 8, 2.4), "X_cursor"),
    "no-drop": (CORNER, badge(lambda c: forbidden(c, 17.6, 18, 3.6, 1.6)), ""),
    "copy": (CORNER, badge(lambda c: plus(c, 17.6, 18, 3.4)), ""),
    "alias": (CORNER, badge(link), ""),
    "help": (CORNER, badge(lambda c: question(c, 17.6, 17.6)), "question_arrow dnd-ask"),
    "context-menu": (CORNER, badge(menu), ""),
    "zoom-in": ((10, 10), zoom, ""),
    "zoom-out": ((10, 10), lambda c: zoom(c, True), ""),
    "ew-resize": (MIDDLE, lambda c: double(c, 0), "e-resize w-resize col-resize sb_h_double_arrow left_side right_side"),
    "ns-resize": (MIDDLE, lambda c: double(c, 90), "n-resize s-resize row-resize sb_v_double_arrow top_side bottom_side"),
    "nwse-resize": (
        MIDDLE,
        lambda c: double(c, 45),
        "nw-resize se-resize bd_double_arrow top_left_corner bottom_right_corner",
    ),
    "nesw-resize": (
        MIDDLE,
        lambda c: double(c, -45),
        "ne-resize sw-resize fd_double_arrow top_right_corner bottom_left_corner",
    ),
}
ANIMATED = {
    "wait": (MIDDLE, lambda c, turn: ring(c, 12, 12, 7.6, 2.8, turn), "watch"),
    "progress": (CORNER, lambda c, turn: (arrow(c), ring(c, 18, 18, 3.4, 1.8, turn)), ""),
}


def render(draw, *args):
    images = []
    for size in SIZES:
        canvas = Canvas(size)
        draw(canvas, *args)
        images.append((size, canvas.result()))
    return images


def write(path, spot, images, delay):
    position = 16 + 12 * len(images)
    toc, chunks = b"", b""
    for size, image in images:
        toc += struct.pack("<3I", 0xFFFD0002, size, position + len(chunks))
        x, y = (int(value * size / 24) for value in spot)
        chunks += struct.pack("<9I", 36, 0xFFFD0002, size, 1, size, size, x, y, delay)
        chunks += image.tobytes("raw", "BGRa")
    with open(path, "wb") as file:
        file.write(b"Xcur" + struct.pack("<3I", 16, 0x10000, len(images)) + toc + chunks)


def main(theme):
    folder = f"{theme}/cursors"
    os.makedirs(folder)
    with open(f"{theme}/index.theme", "w") as file:
        file.write("[Icon Theme]\nName=Ribbons\nInherits=Adwaita\n")

    for name, (spot, draw, aliases) in CURSORS.items():
        write(f"{folder}/{name}", spot, render(draw), 0)
        for alias in aliases.split():
            os.symlink(name, f"{folder}/{alias}")
    for name, (spot, draw, aliases) in ANIMATED.items():
        frames = [frame for step in range(FRAMES) for frame in render(draw, step * 360 / FRAMES)]
        write(f"{folder}/{name}", spot, sorted(frames, key=lambda frame: frame[0]), DELAY)
        for alias in aliases.split():
            os.symlink(name, f"{folder}/{alias}")


if __name__ == "__main__":
    main(sys.argv[1])
