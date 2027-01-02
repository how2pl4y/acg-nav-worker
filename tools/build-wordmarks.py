"""Regenerate the wordmarks from the supplied source font (pip install fonttools)."""
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

root = Path(__file__).resolve().parents[1]
font = TTFont(root / "tools/fonts/Minecraft.ttf")
glyphs = font.getGlyphSet()
cmap = font.getBestCmap()


def outline(char, left, gradient):
    name = cmap[ord(char)]
    box = font["glyf"][name]
    scale = 58 / (box.yMax - box.yMin)
    pen = SVGPathPen(glyphs, ntos=lambda n: f"{n:.4f}".rstrip("0").rstrip("."))
    glyphs[name].draw(TransformPen(pen, (scale, 0, 0, -scale,
        left - scale * box.xMin, 34 + scale * box.yMax)))
    return f'<path d="{pen.getCommands()}" fill="url(#word-gradient-{gradient})"/>'


# Match the reference logo's ink bounds, including its narrower advance after #.
for variant in ("zh", "en", "bilingual"):
    file = root / f"public/assets/echo/logo/1017-echo-unified-{variant}.svg"
    header = file.read_text(encoding="utf8").split('<path d="M48 20', 1)
    prefix = header[0] + '<path d="M48 20' + header[1].split("/>", 1)[0] + "/>"
    paths = []
    if variant != "en":
        positions = [138, 207.333333, 276.666667, 349.625]
        paths.extend(outline(c, x, 0) for c, x in zip("拾柒遗声", positions))
    if variant != "zh":
        offset = 313.65 if variant == "bilingual" else 0
        positions = [138, 189.114, 240.229, 291.343, 360.429, 403.258, 454.372, 505.486, 556.6]
        paths.extend(outline(c, x + offset, int(bool(offset))) for c, x in zip("ECHO#1017", positions))
    file.write_text(prefix + "\n" + "\n".join(paths) + "</svg>\n", encoding="utf8", newline="\n")
