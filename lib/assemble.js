// Pure: turns the page plan and the captured strips into the input of the PDF writer.

const middleOf = (word) => word.y + word.height / 2;

export function pdfPagesFrom(plan, jpegFor, links, docWidth, words = []) {
  return plan.map((page) => ({
    widthPt: page.widthPt,
    heightPt: page.heightPt,
    images: page.strips.map((strip) => ({
      jpeg: jpegFor(strip),
      xPt: page.marginPt,
      yTopPt: page.marginPt + (strip.top - page.top) * page.ptPerPx,
      widthPt: docWidth * page.ptPerPx,
      heightPt: strip.height * page.ptPerPx,
    })),
    links: links
      .filter((link) => link.y >= page.top && link.y + link.height <= page.bottom)
      .map((link) => ({
        uri: link.uri,
        xPt: page.marginPt + link.x * page.ptPerPx,
        yTopPt: page.marginPt + (link.y - page.top) * page.ptPerPx,
        widthPt: link.width * page.ptPerPx,
        heightPt: link.height * page.ptPerPx,
      })),
    words: words
      .filter((word) => middleOf(word) >= page.top && middleOf(word) < page.bottom)
      .map((word) => ({
        text: word.text,
        xPt: page.marginPt + word.x * page.ptPerPx,
        yTopPt: page.marginPt + (word.y - page.top) * page.ptPerPx,
        widthPt: word.width * page.ptPerPx,
        heightPt: word.height * page.ptPerPx,
      })),
  }));
}

export function bytesFromDataUrl(dataUrl) {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
