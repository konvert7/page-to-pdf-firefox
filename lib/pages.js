// Pure layout maths: where to cut a tall web page into PDF pages and capture strips.

export const CSS_PX_TO_PT = 0.75;
export const MAX_PDF_PAGE_PT = 14400;
export const MAX_STRIP_CSS_PX = 4000;

export const PAPER_SIZES_PT = {
  a4: { width: 595.28, height: 841.89 },
  letter: { width: 612, height: 792 },
};

const BREAK_SEARCH_FRACTION = 0.2;

export function mergeIntervals(intervals) {
  const sorted = intervals
    .filter(([top, bottom]) => bottom > top)
    .sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [top, bottom] of sorted) {
    const last = merged[merged.length - 1];
    if (last && top <= last[1]) last[1] = Math.max(last[1], bottom);
    else merged.push([top, bottom]);
  }
  return merged;
}

function intervalContaining(merged, y) {
  return merged.find(([top, bottom]) => y > top && y < bottom) ?? null;
}

// Moves a wanted cut upwards to the nearest row that slices through no text line or image.
export function safeBreakAt(wantedY, previousY, pageHeight, mergedKeepTogether) {
  const lowestAllowed = Math.max(previousY + 1, wantedY - pageHeight * BREAK_SEARCH_FRACTION);
  let y = wantedY;
  for (;;) {
    const blocker = intervalContaining(mergedKeepTogether, y);
    if (!blocker) return y;
    if (blocker[0] < lowestAllowed) return wantedY;
    y = blocker[0];
  }
}

export function chooseBreaks(totalHeight, pageHeight, keepTogether = []) {
  const merged = mergeIntervals(keepTogether);
  const breaks = [];
  let previous = 0;
  while (totalHeight - previous > pageHeight) {
    const cut = safeBreakAt(previous + pageHeight, previous, pageHeight, merged);
    breaks.push(cut);
    previous = cut;
  }
  return breaks;
}

function stripsFor(top, bottom, maxStripPx) {
  const strips = [];
  for (let y = top; y < bottom; y += maxStripPx) {
    strips.push({ top: y, height: Math.min(maxStripPx, bottom - y) });
  }
  return strips;
}

// Returns the PDF pages for a document: each has a size in points and the page strips drawn on it.
export function planPages({ docWidth, docHeight, paper, marginPt, keepTogether = [], maxStripPx = MAX_STRIP_CSS_PX }) {
  const continuous = paper === "continuous";
  const paperSize = continuous ? null : PAPER_SIZES_PT[paper];
  if (!continuous && !paperSize) throw new Error(`Unknown paper: ${paper}`);

  const contentWidthPt = continuous ? docWidth * CSS_PX_TO_PT : paperSize.width - 2 * marginPt;
  if (contentWidthPt <= 0) throw new Error("Margins leave no room for the page");
  const ptPerPx = contentWidthPt / docWidth;
  const contentHeightPt = continuous ? MAX_PDF_PAGE_PT - 2 * marginPt : paperSize.height - 2 * marginPt;
  const sliceHeightPx = Math.floor(contentHeightPt / ptPerPx);

  const breaks = continuous && docHeight <= sliceHeightPx ? [] : chooseBreaks(docHeight, sliceHeightPx, keepTogether);
  const edges = [0, ...breaks, docHeight];

  return edges.slice(0, -1).map((top, index) => {
    const bottom = edges[index + 1];
    return {
      widthPt: continuous ? contentWidthPt + 2 * marginPt : paperSize.width,
      heightPt: continuous ? (bottom - top) * ptPerPx + 2 * marginPt : paperSize.height,
      marginPt,
      ptPerPx,
      top,
      bottom,
      strips: stripsFor(top, bottom, maxStripPx),
    };
  });
}
