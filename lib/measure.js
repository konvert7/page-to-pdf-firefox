// These functions run inside the page. Each must stay self-contained: the browser copies one function into the tab.

// Facts about every box that scrolls on its own. The elements themselves stay in this tab's extension scope, and
// `handle` names one of them there: pages add and remove elements while they scroll, so a place in the document does not.
export function findScrollingBoxes() {
  const boxes = [];
  const remembered = (globalThis.pageToPdfScrollingBoxes = []);
  if (!document.body) return { docHeight: 0, viewport: { width: window.innerWidth, height: window.innerHeight }, scrollingBoxes: boxes };
  const root = document.scrollingElement || document.documentElement;
  for (const element of document.body.querySelectorAll("*")) {
    const hiddenHeight = element.scrollHeight - element.clientHeight;
    if (hiddenHeight <= 0 || !/auto|scroll/.test(getComputedStyle(element).overflowY)) continue;
    const rect = element.getBoundingClientRect();
    const visibleWidth = Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0);
    const visibleHeight = Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0);
    if (visibleWidth > 0 && visibleHeight > 0) boxes.push({ handle: remembered.push(element) - 1, visibleWidth, visibleHeight, hiddenHeight });
  }
  return {
    docHeight: Math.max(root.scrollHeight, root.clientHeight),
    viewport: { width: window.innerWidth, height: window.innerHeight },
    scrollingBoxes: boxes,
  };
}

// Measures the document, or the content of the scrolling box `boxHandle` when the page scrolls inside one.
export async function preparePageAndMeasure(boxHandle = null) {
  const MAX_TEXT_NODES = 30000;
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));
  const root = document.scrollingElement || document.documentElement;
  const candidate = boxHandle === null ? null : globalThis.pageToPdfScrollingBoxes?.[boxHandle];
  const box = candidate && candidate.isConnected && candidate.scrollHeight > candidate.clientHeight ? candidate : null;
  const scroller = box || root;
  const container = box || document.body;

  function contentOrigin() {
    if (!box) return { x: -window.scrollX, y: -window.scrollY };
    const rect = box.getBoundingClientRect();
    return { x: rect.left + box.clientLeft - box.scrollLeft, y: rect.top + box.clientTop - box.scrollTop };
  }

  async function wakeLazyContent() {
    const viewHeight = box ? box.clientHeight : window.innerHeight;
    const step = Math.max(400, viewHeight);
    const deadline = Date.now() + 8000;
    const scrollTo = (y) => (box || window).scrollTo({ left: 0, top: y, behavior: "instant" });
    for (let y = 0; y < scroller.scrollHeight && Date.now() < deadline; y += step) {
      scrollTo(y);
      await pause(60);
    }
    scrollTo(0);
    const pending = Array.from(document.images).filter((image) => !image.complete);
    await Promise.race([Promise.all(pending.map((image) => image.decode().catch(() => {}))), pause(3000)]);
    await pause(150);
  }

  // Firefox lets an extension see closed shadow trees too, under a name of its own.
  const shadowTreeOf = (element) => element.openOrClosedShadowRoot || element.shadowRoot;

  // Every element and text node under `root`, in document order. Web components keep their content in shadow trees,
  // which a walk over the document passes by, so each one is entered.
  function* nodesIncludingShadowTrees(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      yield node;
      if (node.nodeType === Node.ELEMENT_NODE && shadowTreeOf(node)) yield* nodesIncludingShadowTrees(shadowTreeOf(node));
    }
  }

  function textLineAreas(origin) {
    const areas = [];
    const range = document.createRange();
    let seen = 0;
    for (const node of nodesIncludingShadowTrees(container)) {
      if (node.nodeType !== Node.TEXT_NODE || !node.nodeValue.trim()) continue;
      if (++seen > MAX_TEXT_NODES) break;
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (rect.width > 0 && rect.height > 0) areas.push([rect.top - origin.y, rect.bottom - origin.y]);
      }
    }
    return areas;
  }

  function mediaAreas(origin) {
    return Array.from(nodesIncludingShadowTrees(container))
      .filter((node) => node.nodeType === Node.ELEMENT_NODE && node.matches("img, svg, video, canvas, picture"))
      .map((element) => element.getBoundingClientRect())
      .filter((rect) => rect.width > 0 && rect.height > 0)
      .map((rect) => [rect.top - origin.y, rect.bottom - origin.y]);
  }

  function linkAreas(origin) {
    const MAX_LINK_AREAS = 5000;
    const links = [];
    for (const node of nodesIncludingShadowTrees(container)) {
      if (node.nodeType !== Node.ELEMENT_NODE || !node.matches("a[href]") || !/^https?:$/.test(node.protocol)) continue;
      for (const rect of node.getClientRects()) {
        if (rect.width > 0 && rect.height > 0) {
          links.push({ uri: node.href, x: rect.left - origin.x, y: rect.top - origin.y, width: rect.width, height: rect.height });
        }
      }
      if (links.length >= MAX_LINK_AREAS) break;
    }
    return links.slice(0, MAX_LINK_AREAS);
  }

  // Every visible word with the place it is drawn at, so the PDF's text can be selected and searched.
  function wordAreas(origin) {
    const MAX_WORDS = 60000;
    const EVERYWHERE = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
    const words = [];
    const windows = new Map();
    const shown = new Map();
    const range = document.createRange();

    // The element one step out in what is drawn: the slot an element is shown in, or the host of its shadow tree.
    const whatDraws = (element) => element.assignedSlot || element.parentElement || element.getRootNode().host || null;

    function windowOnto(element) {
      if (!element || element === container) return EVERYWHERE;
      if (windows.has(element)) return windows.get(element);
      let seenThrough = windowOnto(whatDraws(element));
      const style = getComputedStyle(element);
      if (style.overflowX !== "visible" || style.overflowY !== "visible") {
        const rect = element.getBoundingClientRect();
        seenThrough = {
          left: Math.max(seenThrough.left, rect.left),
          top: Math.max(seenThrough.top, rect.top),
          right: Math.min(seenThrough.right, rect.right),
          bottom: Math.min(seenThrough.bottom, rect.bottom),
        };
      }
      windows.set(element, seenThrough);
      return seenThrough;
    }

    function isShown(element) {
      if (!shown.has(element)) shown.set(element, element.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
      return shown.get(element);
    }

    function drawnRects(node, start, end) {
      range.setStart(node, start);
      range.setEnd(node, end);
      return Array.from(range.getClientRects()).filter((rect) => rect.width > 0 && rect.height > 0);
    }

    function keep(text, rect, seenThrough) {
      const middleX = rect.left + rect.width / 2;
      const middleY = rect.top + rect.height / 2;
      if (middleX < seenThrough.left || middleX > seenThrough.right || middleY < seenThrough.top || middleY > seenThrough.bottom) return;
      words.push({ text, x: rect.left - origin.x, y: rect.top - origin.y, width: rect.width, height: rect.height });
    }

    // A word that wraps inside itself is drawn on several lines: each line's run of characters becomes its own piece.
    function keepLineByLine(node, start, end, seenThrough) {
      const value = node.nodeValue;
      let piece = null;
      for (let at = start; at < end; ) {
        const next = at + String.fromCodePoint(value.codePointAt(at)).length;
        const [rect] = drawnRects(node, at, next);
        if (rect && piece && Math.abs(rect.top - piece.top) < 1) {
          piece.text += value.slice(at, next);
          piece.right = rect.right;
        } else if (rect) {
          if (piece) keep(piece.text, new DOMRect(piece.left, piece.top, piece.right - piece.left, piece.height), seenThrough);
          piece = { text: value.slice(at, next), left: rect.left, top: rect.top, right: rect.right, height: rect.height };
        }
        at = next;
      }
      if (piece) keep(piece.text, new DOMRect(piece.left, piece.top, piece.right - piece.left, piece.height), seenThrough);
    }

    // Readers take the characters of a PDF as drawn from left to right and put right-to-left ones back into reading
    // order themselves, so such a word is handed over the way the page drew it.
    const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

    // A letter and the marks set on it (vowel points, accents) are one thing drawn in one place.
    function lettersWithTheirMarks(text) {
      return text.match(/\P{M}\p{M}*|\p{M}+/gu) ?? [];
    }

    const backwards = (text) => Array.from(text).reverse().join("");

    function charactersAsDrawn(node, start, end) {
      const drawn = [];
      let at = start;
      for (const letter of lettersWithTheirMarks(node.nodeValue.slice(start, end))) {
        const [rect] = drawnRects(node, at, at + letter.length);
        drawn.push({ letter, left: rect ? rect.left : drawn.at(-1)?.left ?? 0, order: drawn.length });
        at += letter.length;
      }
      return drawn.sort((a, b) => a.left - b.left || b.order - a.order).map((one) => backwards(one.letter)).join("");
    }

    function keepWordsOf(node) {
      const parent = node.parentElement;
      if (!parent || !node.nodeValue.trim() || !isShown(parent)) return;
      const seenThrough = windowOnto(parent);
      for (const match of node.nodeValue.matchAll(/\S+/g)) {
        const end = match.index + match[0].length;
        const rects = drawnRects(node, match.index, end);
        if (rects.length === 1) keep(RIGHT_TO_LEFT.test(match[0]) ? charactersAsDrawn(node, match.index, end) : match[0], rects[0], seenThrough);
        else if (rects.length > 1) keepLineByLine(node, match.index, end, seenThrough);
      }
    }

    for (const node of nodesIncludingShadowTrees(container)) {
      if (words.length >= MAX_WORDS) break;
      if (node.nodeType === Node.TEXT_NODE) keepWordsOf(node);
    }
    return words;
  }

  // Sticky parts would follow the scrolling and land in every strip; for the capture they rest where the page laid them out.
  function letStickyPartsRest() {
    const resting = (globalThis.pageToPdfRestingParts = []);
    for (const element of box.querySelectorAll("*")) {
      if (getComputedStyle(element).position !== "sticky") continue;
      const style = element.style;
      resting.push({ element, top: style.getPropertyValue("top"), topPriority: style.getPropertyPriority("top"), bottom: style.getPropertyValue("bottom"), bottomPriority: style.getPropertyPriority("bottom") });
      style.setProperty("top", "auto", "important");
      style.setProperty("bottom", "auto", "important");
    }
  }

  function isCoveredAt(x, y) {
    const onTop = document.elementFromPoint(x, y);
    return Boolean(onTop) && !box.contains(onTop);
  }

  // How many pixels at one edge of the box lie under something that is not part of it (a fixed bar, a cookie banner).
  function coveredInset(rect, fromTop) {
    const MOST_OF_THE_VIEW = 0.4;
    const columns = [0.25, 0.5, 0.75].map((share) => rect.left + box.clientLeft + box.clientWidth * share);
    const limit = Math.floor(box.clientHeight * MOST_OF_THE_VIEW);
    const edge = rect.top + box.clientTop;
    let inset = 0;
    while (inset < limit) {
      const y = fromTop ? edge + inset + 0.5 : edge + box.clientHeight - inset - 0.5;
      if (!columns.some((x) => isCoveredAt(x, y))) break;
      inset++;
    }
    return inset;
  }

  function boxOnThePage() {
    const rect = box.getBoundingClientRect();
    return {
      handle: boxHandle,
      left: rect.left + box.clientLeft + window.scrollX,
      top: rect.top + box.clientTop + window.scrollY,
      viewHeight: box.clientHeight,
      coveredTop: coveredInset(rect, true),
      coveredBottom: coveredInset(rect, false),
    };
  }

  const title = document.title;
  const url = location.href;
  const startedAt = { x: window.scrollX, y: window.scrollY, boxHandle: box ? boxHandle : null, boxTop: box ? box.scrollTop : 0 };
  await wakeLazyContent();
  if (box) letStickyPartsRest();
  const origin = contentOrigin();
  return {
    title,
    url,
    docWidth: box ? box.clientWidth : Math.max(root.scrollWidth, root.clientWidth),
    docHeight: box ? box.scrollHeight : Math.max(root.scrollHeight, root.clientHeight),
    keepTogether: container ? [...textLineAreas(origin), ...mediaAreas(origin)] : [],
    links: container ? linkAreas(origin) : [],
    words: container ? wordAreas(origin) : [],
    box: box ? boxOnThePage() : null,
    startedAt,
  };
}

// Scrolls the box so that `top` is in view and returns where it really ended up once the page has painted.
export async function scrollBoxTo(boxHandle, top) {
  const box = globalThis.pageToPdfScrollingBoxes?.[boxHandle];
  if (!box?.isConnected) throw new Error("The page changed while it was being saved. Please try again.");
  box.scrollTo({ top, behavior: "instant" });
  await new Promise((painted) => requestAnimationFrame(() => requestAnimationFrame(painted)));
  await new Promise((done) => setTimeout(done, 60));
  return box.scrollTop;
}

export function restoreScroll(position) {
  for (const part of globalThis.pageToPdfRestingParts || []) {
    part.element.style.setProperty("top", part.top, part.topPriority);
    part.element.style.setProperty("bottom", part.bottom, part.bottomPriority);
  }
  delete globalThis.pageToPdfRestingParts;
  window.scrollTo({ left: position.x, top: position.y, behavior: "instant" });
  if (position.boxHandle !== null && position.boxHandle !== undefined) {
    globalThis.pageToPdfScrollingBoxes?.[position.boxHandle]?.scrollTo({ left: 0, top: position.boxTop, behavior: "instant" });
  }
  delete globalThis.pageToPdfScrollingBoxes;
}
