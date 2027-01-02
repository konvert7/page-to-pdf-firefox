"""Writes lib/unpainted-font.js: the font embedded in every PDF that carries selectable text.

The font has two glyphs, each one em wide (1000 units): an empty one for "no such glyph", and a plain block filling
the line from descent to ascent. The PDF writes its text unpainted, so the block is never seen; it is there because
some readers size the selection highlight by the glyph's outline, and an empty outline gives a highlight of no height.
Readers take the characters from the PDF's own ToUnicode map.
The second constant is the PDF's CIDToGIDMap: 65,536 two-byte entries that send every character code to glyph 1,
zlib-compressed (the form a PDF FlateDecode stream holds).

Needs fontTools (pip install fonttools). Run from anywhere: python3 tools/make_unpainted_font.py
The output is the same on every run; the unit tests read it back.
"""
import base64, io, os, zlib
from datetime import datetime

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

UNITS_PER_EM = 1000
ASCENT = 800
DESCENT = -200
GLYPHS = [".notdef", "block"]
# head.created and head.modified in the font format's own count (seconds since 1904), fixed so that the bytes never change between runs
FIXED_TIME = int((datetime(2026, 12, 16) - datetime(1904, 1, 1)).total_seconds())


def empty_glyph():
    return TTGlyphPen(None).glyph()


def block_glyph():
    pen = TTGlyphPen(None)
    pen.moveTo((0, DESCENT))
    pen.lineTo((0, ASCENT))
    pen.lineTo((UNITS_PER_EM, ASCENT))
    pen.lineTo((UNITS_PER_EM, DESCENT))
    pen.closePath()
    return pen.glyph()


def font_bytes():
    builder = FontBuilder(UNITS_PER_EM, isTTF=True)
    builder.setupGlyphOrder(GLYPHS)
    builder.setupCharacterMap({0x20: "block"})
    builder.setupGlyf({".notdef": empty_glyph(), "block": block_glyph()})
    builder.setupHorizontalMetrics({name: (UNITS_PER_EM, 0) for name in GLYPHS})
    builder.setupHorizontalHeader(ascent=ASCENT, descent=DESCENT)
    builder.setupNameTable({"familyName": "PageToPdfUnpainted", "styleName": "Regular"})
    builder.setupOS2(sTypoAscender=ASCENT, sTypoDescender=DESCENT, usWinAscent=ASCENT, usWinDescent=-DESCENT)
    builder.setupPost(isFixedPitch=1)
    builder.updateHead(created=FIXED_TIME, modified=FIXED_TIME)
    builder.font.recalcTimestamp = False
    out = io.BytesIO()
    builder.save(out)
    return out.getvalue()


def every_code_to_glyph_one():
    return zlib.compress(b"\x00\x01" * 65536, 9)


def as_constant(name, data):
    text = base64.b64encode(data).decode()
    lines = "\n".join(f'  "{text[i:i + 120]}"' + (" +" if i + 120 < len(text) else ";") for i in range(0, len(text), 120))
    return f"export const {name} =\n{lines}\n"


def main():
    target = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib", "unpainted-font.js")
    with open(target, "w") as file:
        file.write("// Written by tools/make_unpainted_font.py (which says what these are); change that, not this. Both are base64.\n\n")
        file.write(as_constant("UNPAINTED_FONT_FILE", font_bytes()))
        file.write("\n")
        file.write(as_constant("EVERY_CODE_TO_GLYPH_ONE_DEFLATED", every_code_to_glyph_one()))


if __name__ == "__main__":
    main()
