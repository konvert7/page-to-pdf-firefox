// Pure: decides from measured facts whether a page's content sits in a box that scrolls on its own.

const DOCUMENT_BARELY_SCROLLS = 1.2;
const BOX_COVERS_VIEWPORT = 0.5;
const HIDDEN_SHARE_OF_VIEWPORT = 0.5;

function isMainScroller(box, viewport) {
  const coversViewport = box.visibleWidth * box.visibleHeight >= BOX_COVERS_VIEWPORT * viewport.width * viewport.height;
  return coversViewport && box.hiddenHeight >= HIDDEN_SHARE_OF_VIEWPORT * viewport.height;
}

// Returns the box to follow instead of the document, or null when the document itself holds the content.
export function mainScrollingBox({ docHeight, viewport, scrollingBoxes = [] }) {
  if (!viewport || docHeight > viewport.height * DOCUMENT_BARELY_SCROLLS) return null;
  const candidates = scrollingBoxes.filter((box) => isMainScroller(box, viewport));
  if (candidates.length === 0) return null;
  return candidates.reduce((largest, box) => (box.hiddenHeight > largest.hiddenHeight ? box : largest));
}

// The tallest strip that fits in the part of the box nothing lies over.
export function tallestStripInBox(box) {
  return Math.max(1, Math.floor(box.viewHeight - box.coveredTop - box.coveredBottom));
}

// Where to scroll the box so that the strip shows just below whatever covers the box's top.
export function scrollTopForStrip(strip, box) {
  return Math.max(0, strip.top - box.coveredTop);
}

// Where on the document to capture one strip of a box that has been scrolled to `scrolledTo`.
export function stripRectInBox(strip, box, scrolledTo, docWidth) {
  return { x: box.left, y: box.top + (strip.top - scrolledTo), width: docWidth, height: strip.height };
}
