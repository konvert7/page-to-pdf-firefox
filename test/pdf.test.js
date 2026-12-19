import { expect, test } from "bun:test";
import { inflateSync } from "node:zlib";
import { EVERY_CODE_TO_GLYPH_ONE_DEFLATED, UNPAINTED_FONT_FILE } from "../lib/unpainted-font.js";
import { buildPdf, fileNameFor, asDrawn, invisibleText, linesOf, jpegSize, pdfDate, pdfText, searchableText } from "../lib/pdf.js";

// Smallest useful JPEG header: SOI, APP0 (16 bytes), SOF0 saying 3 components, 300 high, 500 wide.
const jpeg = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
  0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0x2c, 0x01, 0xf4, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9,
]);
const latin1 = (bytes) => Array.from(bytes, (b) => String.fromCharCode(b)).join("");
const COMPRESSED_STREAM = /<< \/Length (\d+) \/Filter \/FlateDecode >>\nstream\n/g;
function inflatedStreams(bytes) {
  const text = latin1(bytes);
  return Array.from(text.matchAll(COMPRESSED_STREAM), (found) => {
    const start = found.index + found[0].length;
    return inflateSync(bytes.slice(start, start + Number(found[1]))).toString("latin1");
  });
}
const onePage = (extra = {}) => ({
  widthPt: 375, heightPt: 225,
  images: [{ jpeg, xPt: 0, yTopPt: 0, widthPt: 375, heightPt: 225 }],
  ...extra,
});

test("JPEG size is read from the frame header", () => {
  expect(jpegSize(jpeg)).toEqual({ width: 500, height: 300, components: 3 });
  expect(() => jpegSize(new Uint8Array([1, 2, 3]))).toThrow("Not a JPEG");
});

test("text is written as UTF-16 hex so any language survives", () => {
  expect(pdfText("Aő")).toBe("<FEFF00410151>");
});

test("dates are written in UTC", () => {
  expect(pdfDate(new Date(Date.UTC(2026, 11, 16, 9, 5, 7)))).toBe("(D:20261216090507Z)");
});

test("every cross-reference entry points at its object", async () => {
  const bytes = await buildPdf({ pages: [onePage(), onePage()], title: "T", created: new Date(0) });
  const text = latin1(bytes);
  expect(text.startsWith("%PDF-1.4\n")).toBe(true);
  expect(text.endsWith("%%EOF\n")).toBe(true);
  const xrefAt = Number(text.match(/startxref\n(\d+)\n%%EOF/)[1]);
  expect(text.slice(xrefAt, xrefAt + 4)).toBe("xref");
  const entries = text.slice(xrefAt).split("\n").slice(3).filter((l) => / n $/.test(l));
  expect(entries.length).toBe(Number(text.slice(xrefAt).match(/0 (\d+)\n/)[1]) - 1);
  entries.forEach((line, index) => {
    const offset = Number(line.slice(0, 10));
    expect(text.slice(offset, offset + `${index + 1} 0 obj`.length)).toBe(`${index + 1} 0 obj`);
  });
  expect(text).toContain("/Count 2");
});

test("an image is placed from the top of the page, as on screen", async () => {
  const text = latin1(await buildPdf({ pages: [{ widthPt: 400, heightPt: 300, images: [{ jpeg, xPt: 20, yTopPt: 30, widthPt: 360, heightPt: 100 }] }] }));
  expect(text).not.toContain("/Im0 Do");
  expect(inflatedStreams(await buildPdf({ pages: [{ widthPt: 400, heightPt: 300, images: [{ jpeg, xPt: 20, yTopPt: 30, widthPt: 360, heightPt: 100 }] }] })).join("")).toContain("q 360 0 0 100 20 170 cm /Im0 Do Q");
  expect(text).toContain("/Width 500 /Height 300 /ColorSpace /DeviceRGB");
  expect(text).toContain(`/Length ${jpeg.length} `);
});

test("links become clickable areas and cannot break out of the file", async () => {
  const text = latin1(await buildPdf({ pages: [onePage({ links: [{ uri: "https://example.com/a(b)?q=ő", xPt: 10, yTopPt: 20, widthPt: 100, heightPt: 15 }] })] }));
  expect(text).toContain("/Rect [10 190 110 205]");
  expect(text).toContain("/URI (https://example.com/a%28b%29?q=%C5%91)");
});

test("an empty document is refused", () => {
  expect(buildPdf({ pages: [] })).rejects.toThrow("at least one page");
});

test("file names are safe on every system", () => {
  expect(fileNameFor('  a/b\\c: d*e?"f<g>h|  ')).toBe("a b c d e f g h.pdf");
  expect(fileNameFor("")).toBe("page.pdf");
  expect(fileNameFor("..hidden")).toBe("hidden.pdf");
  expect(fileNameFor("x".repeat(300)).length).toBe(104);
});

test("only characters with a two-byte code go into the invisible text", () => {
  expect(searchableText("smile😀face\u0007 ok")).toBe("smileface ok");
  expect(searchableText("日本語 Ελληνικά")).toBe("日本語 Ελληνικά");
});

test("a word is written unpainted and stretched over the place it is shown", () => {
  // 3 characters, each one em (20pt) wide before stretching, over a 30pt wide box: half width.
  const content = invisibleText([{ text: "abc", xPt: 10, yTopPt: 50, widthPt: 30, heightPt: 20 }], 200);
  expect(content).toBe("BT 3 Tr /F0 20 Tf 50 Tz 1 0 0 1 10 134 Tm <006100620063> Tj ET\n");
});

const wordAt = (text, xPt, yTopPt) => ({ text, xPt, yTopPt, widthPt: 20, heightPt: 10 });

test("words are grouped into the lines they are drawn on", () => {
  const [a, b, c] = [wordAt("a", 80, 0), wordAt("b", 50, 1), wordAt("c", 80, 12)];
  expect(linesOf([a, b, c])).toEqual([[a, b], [c]]);
});

test("a line holding right-to-left words is written from left to right, keeping its sizes when its gaps are narrow", () => {
  const firstRead = wordAt("\u05d0\u05d1", 75, 0);
  const secondRead = wordAt("\u05d2\u05d3", 50, 0);
  expect(asDrawn([firstRead, secondRead])).toEqual([secondRead, firstRead]);
});

test("a right-to-left line with a gap too wide for its words gets one font size that fits the gap", () => {
  const firstRead = wordAt("\u05d0\u05d1", 99, 0);
  const secondRead = wordAt("\u05d2\u05d3", 50, 0);
  // The gap of 29pt is to be 0.58 of the font size: 50pt.
  expect(asDrawn([firstRead, secondRead])).toEqual([{ ...secondRead, fontSizePt: 50 }, { ...firstRead, fontSizePt: 50 }]);
});

test("marks on letters count as no width when the gap is judged, as Firefox's viewer sees them", () => {
  // The pointed word is 20pt wide with two letters and two points: the viewer sees it end after 10pt, so the gap is 15pt, not 5pt.
  const line = [wordAt("\u05d0\u05b4\u05d1\u05b4", 50, 0), wordAt("\u05d2\u05d3", 75, 0)];
  expect(asDrawn(line).map((word) => word.fontSizePt)).toEqual([15 / 0.58, 15 / 0.58]);
});

test("a narrow gap limits the font size when the gaps of a line differ too much to fit together", () => {
  const line = [wordAt("\u05d0", 0, 0), wordAt("\u05d1", 23, 0), wordAt("\u05d2", 343, 0)];
  expect(asDrawn(line).map((word) => word.fontSizePt)).toEqual([25, 25, 25]);
});

test("words that touch never shrink a line's font size below its lowest word", () => {
  const line = [wordAt("\u05d0", 0, 0), wordAt("\u05d1", 20.05, 0), wordAt("\u05d2", 46.05, 0)];
  expect(asDrawn(line).map((word) => word.fontSizePt)).toEqual([10, 10, 10]);
});

test("a line without right-to-left words keeps the order of the page and its own sizes", () => {
  const line = [wordAt("right", 80, 0), wordAt("left", 50, 0)];
  expect(asDrawn(line)).toEqual(line);
});

test("a word given a font size for its line is flattened back to its own height", () => {
  const content = invisibleText([wordAt("\u05d0\u05d1", 99, 50), wordAt("\u05d2\u05d3", 50, 50)], 200);
  expect(content).toBe("BT 3 Tr /F0 50 Tf 20 Tz 1 0 0 0.2 50 142 Tm <05D205D3> Tj ET\nBT 3 Tr /F0 50 Tf 20 Tz 1 0 0 0.2 99 142 Tm <05D005D1> Tj ET\n");
});

test("a word with nothing writable or no size is left out", () => {
  expect(invisibleText([{ text: "😀", xPt: 0, yTopPt: 0, widthPt: 10, heightPt: 10 }, { text: "a", xPt: 0, yTopPt: 0, widthPt: 0, heightPt: 10 }], 100)).toBe("");
});

test("a page with words gets the unpainted font, a page without stays as it was", async () => {
  const withWords = latin1(await buildPdf({ pages: [onePage({ words: [{ text: "abc", xPt: 10, yTopPt: 50, widthPt: 30, heightPt: 20 }] })] }));
  expect(withWords).toContain("/Font << /F0 ");
  expect(withWords).toContain("/Encoding /Identity-H");
  expect(withWords).toContain("<4100> <41FF> <4100>");
  expect(latin1(await buildPdf({ pages: [onePage()] }))).not.toContain("/Font");
});

test("the font's file is embedded, and every code is sent to its one block glyph by a compressed map", async () => {
  const withWords = latin1(await buildPdf({ pages: [onePage({ words: [{ text: "abc", xPt: 10, yTopPt: 50, widthPt: 30, heightPt: 20 }] })] }));
  const fontFile = Buffer.from(UNPAINTED_FONT_FILE, "base64");
  expect(withWords).toMatch(/\/FontFile2 \d+ 0 R/);
  expect(withWords).toContain(`<< /Length ${fontFile.length} /Length1 ${fontFile.length} >>`);
  expect(withWords).toContain(fontFile.toString("latin1"));
  expect(withWords).toMatch(/\/CIDToGIDMap \d+ 0 R/);
  expect(withWords).toContain(`<< /Length ${Buffer.from(EVERY_CODE_TO_GLYPH_ONE_DEFLATED, "base64").length} /Filter /FlateDecode >>`);
  expect(withWords).not.toContain("/CIDToGIDMap /Identity");
});

test("the font file is a TrueType font with the tables readers ask for", () => {
  const fontFile = Buffer.from(UNPAINTED_FONT_FILE, "base64");
  expect(fontFile.subarray(0, 4).toString("hex")).toBe("00010000");
  const tableCount = fontFile.readUInt16BE(4);
  const tables = Array.from({ length: tableCount }, (_, i) => fontFile.subarray(12 + 16 * i, 16 + 16 * i).toString("latin1")).sort();
  expect(tables).toEqual(["OS/2", "cmap", "glyf", "head", "hhea", "hmtx", "loca", "maxp", "name", "post"]);
});

test("the compressed map holds 65,536 entries, each naming glyph 1", () => {
  const map = inflateSync(Buffer.from(EVERY_CODE_TO_GLYPH_ONE_DEFLATED, "base64"));
  expect(map.length).toBe(2 * 65536);
  expect(map.every((byte, at) => byte === at % 2)).toBe(true);
});
