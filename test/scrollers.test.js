import { expect, test } from "bun:test";
import { mainScrollingBox, scrollTopForStrip, stripRectInBox, tallestStripInBox } from "../lib/scrollers.js";

const viewport = { width: 1280, height: 800 };
const appPane = { visibleWidth: 1000, visibleHeight: 800, hiddenHeight: 2200 };
const codeBlock = { visibleWidth: 600, visibleHeight: 200, hiddenHeight: 900 };

test("an app whose main pane scrolls hides content", () => {
  expect(mainScrollingBox({ docHeight: 800, viewport, scrollingBoxes: [appPane] })).toBe(appPane);
});

test("a small scrolling box on a short page is not the page", () => {
  expect(mainScrollingBox({ docHeight: 800, viewport, scrollingBoxes: [codeBlock] })).toBeNull();
});

test("a page that scrolls as a whole is saved whole, whatever boxes it holds", () => {
  expect(mainScrollingBox({ docHeight: 3000, viewport, scrollingBoxes: [appPane, codeBlock] })).toBeNull();
});

test("a large pane with only a few hidden pixels is not worth a warning", () => {
  expect(mainScrollingBox({ docHeight: 800, viewport, scrollingBoxes: [{ ...appPane, hiddenHeight: 120 }] })).toBeNull();
});

test("no boxes and no viewport facts mean no warning", () => {
  expect(mainScrollingBox({ docHeight: 800, viewport, scrollingBoxes: [] })).toBeNull();
  expect(mainScrollingBox({ docHeight: 800 })).toBeNull();
});

test("of two large panes the one hiding more is followed", () => {
  const longer = { ...appPane, hiddenHeight: 9000 };
  expect(mainScrollingBox({ docHeight: 800, viewport, scrollingBoxes: [appPane, longer] })).toBe(longer);
});

test("a strip is captured where the box shows it after scrolling", () => {
  const box = { left: 240, top: 60 };
  expect(stripRectInBox({ top: 1600, height: 800 }, box, 1600, 1000)).toEqual({ x: 240, y: 60, width: 1000, height: 800 });
});

test("the last strip sits lower in the box, because the box cannot scroll past its end", () => {
  const box = { left: 240, top: 60 };
  expect(stripRectInBox({ top: 2400, height: 600 }, box, 2200, 1000)).toEqual({ x: 240, y: 260, width: 1000, height: 600 });
});

const coveredBox = { left: 0, top: 50, viewHeight: 850, coveredTop: 30, coveredBottom: 40 };

test("strips are no taller than the part of the box nothing lies over", () => {
  expect(tallestStripInBox(coveredBox)).toBe(780);
});

test("the first strip keeps the box at its start, so a bar over the top is captured once", () => {
  expect(scrollTopForStrip({ top: 0, height: 780 }, coveredBox)).toBe(0);
});

test("a later strip is scrolled to just below what covers the top, and captured there", () => {
  const strip = { top: 780, height: 780 };
  const scrolledTo = scrollTopForStrip(strip, coveredBox);
  expect(scrolledTo).toBe(750);
  expect(stripRectInBox(strip, coveredBox, scrolledTo, 1000)).toEqual({ x: 0, y: 80, width: 1000, height: 780 });
});
