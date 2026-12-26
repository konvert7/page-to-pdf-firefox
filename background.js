import { bytesFromDataUrl, pdfPagesFrom } from "./lib/assemble.js";
import { findScrollingBoxes, preparePageAndMeasure, restoreScroll, scrollBoxTo } from "./lib/measure.js";
import { JPEG_QUALITY, MARGINS_PT, SHARPNESS_SCALE, normaliseOptions } from "./lib/options.js";
import { MAX_STRIP_CSS_PX, planPages } from "./lib/pages.js";
import { buildPdf, fileNameFor } from "./lib/pdf.js";
import { mainScrollingBox, scrollTopForStrip, stripRectInBox, tallestStripInBox } from "./lib/scrollers.js";

const PRODUCER = "Save Page as PDF by Promoot Labs (promootlabs.com)";
const ONLY_VISIBLE_PART = "Only the visible part was saved: this page scrolls inside a box, which this version cannot follow.";
const ONLY_SCROLLING_PART = "This page scrolls inside a box: the content of that box was saved, without what surrounds it.";
let busy = false;

function report(state, detail = "") {
  browser.storage.local.set({ lastStatus: { state, detail, at: Date.now() } });
  browser.runtime.sendMessage({ type: "status", state, detail }).catch(() => {});
}

async function runInTab(tabId, func, args = []) {
  const [injection] = await browser.scripting.executeScript({ target: { tabId }, func, args });
  if (injection.error) throw new Error(injection.error.message || String(injection.error));
  return injection.result;
}

async function rectOnThePage(tabId, strip, box, docWidth) {
  if (!box) return { x: 0, y: strip.top, width: docWidth, height: strip.height };
  const scrolledTo = await runInTab(tabId, scrollBoxTo, [box.handle, scrollTopForStrip(strip, box)]);
  return stripRectInBox(strip, box, scrolledTo, docWidth);
}

async function captureStrips(tabId, windowId, plan, measured, sharpness) {
  const captured = new Map();
  const strips = plan.flatMap((page) => page.strips);
  for (const [index, strip] of strips.entries()) {
    report("working", `Capturing ${index + 1} of ${strips.length}`);
    const dataUrl = await browser.tabs.captureVisibleTab(windowId, {
      format: "jpeg",
      quality: JPEG_QUALITY[sharpness],
      scale: SHARPNESS_SCALE[sharpness],
      rect: await rectOnThePage(tabId, strip, measured.box, measured.docWidth),
    });
    captured.set(strip, bytesFromDataUrl(dataUrl));
  }
  return captured;
}

async function download(pdfBytes, fileName, askWhere) {
  const url = URL.createObjectURL(new Blob([pdfBytes], { type: "application/pdf" }));
  const id = await browser.downloads.download({ url, filename: fileName, saveAs: askWhere });
  const release = (delta) => {
    if (delta.id !== id || !delta.state || delta.state.current === "in_progress") return;
    URL.revokeObjectURL(url);
    browser.downloads.onChanged.removeListener(release);
  };
  browser.downloads.onChanged.addListener(release);
}

async function savePageAsPdf(tabId, storedOptions) {
  const options = normaliseOptions(storedOptions);
  report("working", "Reading the page");
  const wantedBox = mainScrollingBox(await runInTab(tabId, findScrollingBoxes));
  const measured = await runInTab(tabId, preparePageAndMeasure, [wantedBox ? wantedBox.handle : null]);
  try {
    const plan = planPages({
      docWidth: measured.docWidth,
      docHeight: measured.docHeight,
      paper: options.paper,
      marginPt: MARGINS_PT[options.margin],
      keepTogether: measured.keepTogether,
      maxStripPx: measured.box ? tallestStripInBox(measured.box) : MAX_STRIP_CSS_PX,
    });
    const { windowId } = await browser.tabs.get(tabId);
    const captured = await captureStrips(tabId, windowId, plan, measured, options.sharpness);
    report("working", "Writing the PDF");
    const pdfBytes = await buildPdf({
      pages: pdfPagesFrom(plan, (strip) => captured.get(strip), measured.links, measured.docWidth, measured.words),
      title: measured.title,
      sourceUrl: measured.url,
      producer: PRODUCER,
    });
    await download(pdfBytes, fileNameFor(measured.title), options.askWhere);
    return { pages: plan.length, bytes: pdfBytes.length, onlyVisiblePart: Boolean(wantedBox) && !measured.box, onlyScrollingPart: Boolean(measured.box) };
  } finally {
    await runInTab(tabId, restoreScroll, [measured.startedAt]).catch(() => {});
  }
}

function plainReason(error) {
  const message = String(error?.message || error);
  if (/Missing host permission|cannot access|not allowed/i.test(message)) {
    return "Firefox does not let extensions read this page (its own pages, the add-ons site and PDF files are protected).";
  }
  return message;
}

async function saveOnce(tabId, storedOptions) {
  if (busy) return report("error", "Still saving the previous page.");
  busy = true;
  try {
    const result = await savePageAsPdf(tabId, storedOptions);
    const size = `${result.pages} page${result.pages === 1 ? "" : "s"}, ${(result.bytes / 1048576).toFixed(1)} MB`;
    const caveat = result.onlyVisiblePart ? ONLY_VISIBLE_PART : result.onlyScrollingPart ? ONLY_SCROLLING_PART : "";
    report("done", caveat ? `${size}. ${caveat}` : size);
  } catch (error) {
    report("error", plainReason(error));
  } finally {
    busy = false;
  }
}

browser.runtime.onMessage.addListener((message) => {
  if (message?.type === "save") saveOnce(message.tabId, message.options);
});

browser.commands.onCommand.addListener(async (command, tab) => {
  if (command !== "save-now" || !tab) return;
  const { options } = await browser.storage.local.get("options");
  saveOnce(tab.id, options);
});
