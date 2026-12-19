// Pure PDF writer: pages made of JPEG strips, clickable link areas, and the page's words as unpainted text, with each page's drawing commands deflated. No dependencies.

import { EVERY_CODE_TO_GLYPH_ONE_DEFLATED, UNPAINTED_FONT_FILE } from "./unpainted-font.js";

const encoder = new TextEncoder();
const ascii = (text) => encoder.encode(text);

async function deflated(bytes) {
  const compressed = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(compressed).arrayBuffer());
}

const num = (value) => (Math.round(value * 100) / 100).toString();

export function jpegSize(bytes) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error("Not a JPEG");
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) throw new Error("Broken JPEG marker");
    const marker = bytes[offset + 1];
    const isFrameHeader = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrameHeader) {
      return {
        height: (bytes[offset + 5] << 8) | bytes[offset + 6],
        width: (bytes[offset + 7] << 8) | bytes[offset + 8],
        components: bytes[offset + 9],
      };
    }
    offset += 2 + ((bytes[offset + 2] << 8) | bytes[offset + 3]);
  }
  throw new Error("JPEG has no frame header");
}

export function pdfText(text) {
  let hex = "FEFF";
  for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).padStart(4, "0").toUpperCase();
  return `<${hex}>`;
}

export function pdfDate(date) {
  const p = (n) => String(n).padStart(2, "0");
  return `(D:${date.getUTCFullYear()}${p(date.getUTCMonth() + 1)}${p(date.getUTCDate())}${p(date.getUTCHours())}${p(date.getUTCMinutes())}${p(date.getUTCSeconds())}Z)`;
}

function safeUri(uri) {
  let decoded = uri;
  try {
    decoded = decodeURI(uri);
  } catch {
    decoded = uri;
  }
  return encodeURI(decoded).replace(/[()\\]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
}

// Characters the invisible text can carry: one two-byte code each, so nothing beyond the Basic Multilingual Plane and no control codes.
export function searchableText(text) {
  return Array.from(text)
    .filter((character) => character.length === 1 && character.charCodeAt(0) >= 0x20 && character.charCodeAt(0) < 0xfffe)
    .join("");
}

const bytesFromBase64 = (base64) => Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));

const hexCodes = (text) => Array.from(text, (c) => c.charCodeAt(0).toString(16).padStart(4, "0").toUpperCase()).join("");

const INVISIBLE = 3;
const ASCENT = 0.8;

// Text that is never painted (render mode 3) but can be selected, searched and copied: each word is stretched over
// the place the picture shows it. Every character is the same block, one em wide before stretching.
const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

const overlapPt = (a, b) => Math.min(a.yTopPt + a.heightPt, b.yTopPt + b.heightPt) - Math.max(a.yTopPt, b.yTopPt);
const onOneLine = (a, b) => overlapPt(a, b) > 0.5 * Math.min(a.heightPt, b.heightPt);

export function linesOf(words) {
  const lines = [];
  for (const word of words) {
    if (lines.length && onOneLine(lines.at(-1).at(-1), word)) lines.at(-1).push(word);
    else lines.push([word]);
  }
  return lines;
}

// Firefox's viewer (pdf.js, read 2026-12-16 in Firefox 153) keeps two words in one run of text, with a space between
// them, only when the gap is between 0.102 and 0.6 of the font size named in the file; it puts right-to-left text
// back into reading order one run at a time. So a right-to-left line with a wider gap gets a font size of its own
// that fits its gaps, and each word is flattened back to its real height. Other readers judge gaps by the font size
// too, so the size is raised only as far as needed.
const WIDEST_GAP_SHARE = 0.58;
const NARROWEST_GAP_SHARE = 0.12;

// The same viewer gives marks set on a letter (vowel points) no width, so to it a word ends that much earlier.
function endSeenByFirefoxPt(word) {
  const characters = Array.from(word.text);
  const withWidth = characters.filter((character) => !/\p{M}/u.test(character)).length;
  return word.xPt + (word.widthPt * withWidth) / characters.length;
}

function fontSizeKeepingTheLineTogether(line) {
  const gaps = line.slice(1).map((word, before) => word.xPt - endSeenByFirefoxPt(line[before])).filter((gap) => gap > 0);
  const lowestWordPt = Math.min(...line.map((word) => word.heightPt));
  if (!gaps.length || Math.max(...gaps) <= WIDEST_GAP_SHARE * lowestWordPt) return null;
  return Math.max(lowestWordPt, Math.min(Math.max(...gaps) / WIDEST_GAP_SHARE, Math.min(...gaps) / NARROWEST_GAP_SHARE));
}

// Readers expect a line the way it is drawn, from left to right, and put its right-to-left words back into reading
// order themselves.
export function asDrawn(line) {
  if (!line.some((word) => RIGHT_TO_LEFT.test(word.text))) return line;
  const drawn = [...line].sort((a, b) => a.xPt - b.xPt);
  const fontSizePt = fontSizeKeepingTheLineTogether(drawn);
  return fontSizePt ? drawn.map((word) => ({ ...word, fontSizePt })) : drawn;
}

export function invisibleText(words, pageHeightPt) {
  let content = "";
  for (const word of linesOf(words).flatMap(asDrawn)) {
    const text = searchableText(word.text);
    if (!text || word.widthPt <= 0 || word.heightPt <= 0) continue;
    const size = word.fontSizePt ?? word.heightPt;
    const stretch = (100 * word.widthPt) / (text.length * size);
    const baseline = pageHeightPt - word.yTopPt - word.heightPt * ASCENT;
    content += `BT ${INVISIBLE} Tr /F0 ${num(size)} Tf ${num(stretch)} Tz 1 0 0 ${num(word.heightPt / size)} ${num(word.xPt)} ${num(baseline)} Tm <${hexCodes(text)}> Tj ET\n`;
  }
  return content;
}

// Maps every two-byte code to the Unicode character of the same number. A range may not cross a first byte, hence 256 ranges.
function identityToUnicodeMap() {
  const hex = (n) => n.toString(16).padStart(2, "0").toUpperCase();
  let ranges = "";
  for (let block = 0; block < 256; block += 64) {
    ranges += "64 beginbfrange\n";
    for (let high = block; high < block + 64; high++) ranges += `<${hex(high)}00> <${hex(high)}FF> <${hex(high)}00>\n`;
    ranges += "endbfrange\n";
  }
  return `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${ranges}endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n`;
}

// The PDF format lets a font of this kind go by character codes only when its font file is inside the PDF, so the
// file is embedded, with every code sent to its one glyph: a plain block, which is never painted.
function writeUnpaintedFont(file) {
  const fontId = file.reserve();
  const descendantId = file.reserve();
  const descriptorId = file.reserve();
  const toUnicodeId = file.reserve();
  const glyphMapId = file.reserve();
  const fontFileId = file.reserve();
  const toUnicode = ascii(identityToUnicodeMap());
  const glyphMap = bytesFromBase64(EVERY_CODE_TO_GLYPH_ONE_DEFLATED);
  const fontFile = bytesFromBase64(UNPAINTED_FONT_FILE);
  file.write(fontId, `<< /Type /Font /Subtype /Type0 /BaseFont /PageToPdfUnpainted /Encoding /Identity-H /DescendantFonts [${descendantId} 0 R] /ToUnicode ${toUnicodeId} 0 R >>`);
  file.write(descendantId, `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /PageToPdfUnpainted /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptorId} 0 R /DW 1000 /CIDToGIDMap ${glyphMapId} 0 R >>`);
  file.write(descriptorId, `<< /Type /FontDescriptor /FontName /PageToPdfUnpainted /Flags 5 /FontBBox [0 ${num(-1000 * (1 - ASCENT))} 1000 ${num(1000 * ASCENT)}] /ItalicAngle 0 /Ascent ${num(1000 * ASCENT)} /Descent ${num(-1000 * (1 - ASCENT))} /CapHeight ${num(1000 * ASCENT)} /StemV 80 /FontFile2 ${fontFileId} 0 R >>`);
  file.write(toUnicodeId, `<< /Length ${toUnicode.length} >>`, toUnicode);
  file.write(glyphMapId, `<< /Length ${glyphMap.length} /Filter /FlateDecode >>`, glyphMap);
  file.write(fontFileId, `<< /Length ${fontFile.length} /Length1 ${fontFile.length} >>`, fontFile);
  return fontId;
}

class PdfFile {
  constructor() {
    this.chunks = [ascii("%PDF-1.4\n%âãÏÓ\n")];
    this.length = this.chunks[0].length;
    this.offsets = [];
    this.reserved = 0;
  }
  reserve() {
    return ++this.reserved;
  }
  push(bytes) {
    this.chunks.push(bytes);
    this.length += bytes.length;
  }
  write(id, dictionary, stream = null) {
    this.offsets[id] = this.length;
    if (stream) {
      this.push(ascii(`${id} 0 obj\n${dictionary}\nstream\n`));
      this.push(stream);
      this.push(ascii("\nendstream\nendobj\n"));
    } else {
      this.push(ascii(`${id} 0 obj\n${dictionary}\nendobj\n`));
    }
  }
  finish(rootId, infoId) {
    const xrefAt = this.length;
    let xref = `xref\n0 ${this.reserved + 1}\n0000000000 65535 f \n`;
    for (let id = 1; id <= this.reserved; id++) xref += `${String(this.offsets[id]).padStart(10, "0")} 00000 n \n`;
    this.push(ascii(`${xref}trailer\n<< /Size ${this.reserved + 1} /Root ${rootId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`));
    const out = new Uint8Array(this.length);
    let at = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, at);
      at += chunk.length;
    }
    return out;
  }
}

// pages: [{ widthPt, heightPt, images: [{ jpeg, xPt, yTopPt, widthPt, heightPt }], links: [{ uri, xPt, yTopPt, widthPt, heightPt }], words: [{ text, xPt, yTopPt, widthPt, heightPt }] }]
// yTopPt is measured from the top of the page, as on screen.
export async function buildPdf({ pages, title = "", sourceUrl = "", created = new Date(), producer = "" }) {
  if (!pages.length) throw new Error("A PDF needs at least one page");
  const file = new PdfFile();
  const catalogId = file.reserve();
  const pagesId = file.reserve();
  const infoId = file.reserve();
  const pageIds = [];
  const fontId = pages.some((page) => page.words?.length) ? writeUnpaintedFont(file) : null;

  for (const page of pages) {
    const pageId = file.reserve();
    pageIds.push(pageId);
    const imageRefs = [];
    let content = "";
    page.images.forEach((image, index) => {
      const size = jpegSize(image.jpeg);
      const imageId = file.reserve();
      const colorSpace = size.components === 1 ? "/DeviceGray" : "/DeviceRGB";
      file.write(
        imageId,
        `<< /Type /XObject /Subtype /Image /Width ${size.width} /Height ${size.height} /ColorSpace ${colorSpace} /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.jpeg.length} >>`,
        image.jpeg,
      );
      imageRefs.push(`/Im${index} ${imageId} 0 R`);
      const yBottom = page.heightPt - image.yTopPt - image.heightPt;
      content += `q ${num(image.widthPt)} 0 0 ${num(image.heightPt)} ${num(image.xPt)} ${num(yBottom)} cm /Im${index} Do Q\n`;
    });
    content += invisibleText(page.words ?? [], page.heightPt);
    const contentBytes = await deflated(ascii(content));
    const contentId = file.reserve();
    file.write(contentId, `<< /Length ${contentBytes.length} /Filter /FlateDecode >>`, contentBytes);

    const annotationIds = (page.links ?? []).map((link) => {
      const id = file.reserve();
      const top = page.heightPt - link.yTopPt;
      file.write(
        id,
        `<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${num(link.xPt)} ${num(top - link.heightPt)} ${num(link.xPt + link.widthPt)} ${num(top)}] /A << /S /URI /URI (${safeUri(link.uri)}) >> >>`,
      );
      return id;
    });
    const annots = annotationIds.length ? ` /Annots [${annotationIds.map((id) => `${id} 0 R`).join(" ")}]` : "";
    file.write(
      pageId,
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${num(page.widthPt)} ${num(page.heightPt)}] /Resources << /XObject << ${imageRefs.join(" ")} >>${fontId ? ` /Font << /F0 ${fontId} 0 R >>` : ""} >> /Contents ${contentId} 0 R${annots} >>`,
    );
  }

  file.write(pagesId, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`);
  file.write(catalogId, `<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  file.write(infoId, `<< /Title ${pdfText(title)} /Subject ${pdfText(sourceUrl)} /Producer ${pdfText(producer)} /CreationDate ${pdfDate(created)} >>`);
  return file.finish(catalogId, infoId);
}

export function fileNameFor(title, fallback = "page") {
  const cleaned = (title || "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 100)
    .trim();
  return `${cleaned || fallback}.pdf`;
}
