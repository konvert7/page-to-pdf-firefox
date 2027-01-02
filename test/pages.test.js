import { expect, test } from "bun:test";
import { chooseBreaks, mergeIntervals, planPages, safeBreakAt } from "../lib/pages.js";

test("overlapping keep-together areas merge into one", () => {
  expect(mergeIntervals([[10, 20], [15, 30], [40, 50], [50, 60], [5, 5]])).toEqual([[10, 30], [40, 60]]);
});

test("a cut through a text line moves up to the top of that line", () => {
  expect(safeBreakAt(1000, 0, 1000, [[990, 1010]])).toBe(990);
});

test("a cut in free space stays where it is", () => {
  expect(safeBreakAt(1000, 0, 1000, [[100, 200]])).toBe(1000);
});

test("a cut inside something taller than the search range is made anyway", () => {
  expect(safeBreakAt(1000, 0, 1000, [[500, 1500]])).toBe(1000);
});

test("a cut lands in the gap between two touching lines", () => {
  expect(safeBreakAt(1000, 0, 1000, [[960, 980], [980, 1005]])).toBe(980);
});

test("overlapping lines are stepped over together", () => {
  expect(safeBreakAt(1000, 0, 1000, mergeIntervals([[960, 985], [980, 1005]]))).toBe(960);
});

test("breaks always advance, even through a wall of unbreakable content", () => {
  const breaks = chooseBreaks(5000, 1000, [[0, 5000]]);
  expect(breaks).toEqual([1000, 2000, 3000, 4000]);
});

test("a page that fits needs no breaks", () => {
  expect(chooseBreaks(900, 1000)).toEqual([]);
});

test("A4 with 36pt margins: a 1000px wide page scales to the printable width", () => {
  const pages = planPages({ docWidth: 1000, docHeight: 3000, paper: "a4", marginPt: 36 });
  expect(pages[0].widthPt).toBe(595.28);
  expect(pages[0].heightPt).toBe(841.89);
  expect(pages[0].ptPerPx).toBeCloseTo(0.52328, 5);
  // printable height 769.89pt / 0.52328 = 1471px per page -> 3000px needs 3 pages
  expect(pages.map((p) => [p.top, p.bottom])).toEqual([[0, 1471], [1471, 2942], [2942, 3000]]);
});

test("continuous: one page the size of the document at 0.75pt per px", () => {
  const [page, ...rest] = planPages({ docWidth: 1200, docHeight: 9000, paper: "continuous", marginPt: 0 });
  expect(rest).toEqual([]);
  expect(page.widthPt).toBe(900);
  expect(page.heightPt).toBe(6750);
  expect(page.strips).toEqual([{ top: 0, height: 4000 }, { top: 4000, height: 4000 }, { top: 8000, height: 1000 }]);
});

test("continuous: a document taller than a PDF page can be is split", () => {
  const pages = planPages({ docWidth: 1000, docHeight: 50000, paper: "continuous", marginPt: 0 });
  expect(pages.length).toBe(3);
  expect(Math.max(...pages.map((p) => p.heightPt))).toBeLessThanOrEqual(14400);
  expect(pages[pages.length - 1].bottom).toBe(50000);
});

test("pages cover the document with no gap and no overlap", () => {
  const keep = Array.from({ length: 200 }, (_, i) => [i * 37, i * 37 + 22]);
  const pages = planPages({ docWidth: 800, docHeight: 7400, paper: "letter", marginPt: 18, keepTogether: keep });
  expect(pages[0].top).toBe(0);
  for (let i = 1; i < pages.length; i++) expect(pages[i].top).toBe(pages[i - 1].bottom);
  expect(pages[pages.length - 1].bottom).toBe(7400);
  for (const page of pages.slice(0, -1)) expect(keep.some(([t, b]) => page.bottom > t && page.bottom < b)).toBe(false);
});

test("unknown paper and impossible margins are refused", () => {
  expect(() => planPages({ docWidth: 1, docHeight: 1, paper: "b5", marginPt: 0 })).toThrow("Unknown paper");
  expect(() => planPages({ docWidth: 1, docHeight: 1, paper: "a4", marginPt: 400 })).toThrow("no room");
});

test("strips are no taller than what a scrolling box can show at once", () => {
  const [page] = planPages({ docWidth: 1000, docHeight: 3000, paper: "continuous", marginPt: 0, maxStripPx: 800 });
  expect(page.strips.map((strip) => [strip.top, strip.height])).toEqual([[0, 800], [800, 800], [1600, 800], [2400, 600]]);
});
