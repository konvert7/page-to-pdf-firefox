import { expect, test } from "bun:test";
import { bytesFromDataUrl, pdfPagesFrom } from "../lib/assemble.js";
import { planPages } from "../lib/pages.js";

test("a data URL becomes its bytes", () => {
  expect(Array.from(bytesFromDataUrl("data:image/jpeg;base64,/9j/AA=="))).toEqual([0xff, 0xd8, 0xff, 0x00]);
});

test("strips and links land on the right page at the right place", () => {
  // 1000px wide on A4 with 36pt margins: 0.52328pt per px, 1471px per page.
  const plan = planPages({ docWidth: 1000, docHeight: 3000, paper: "a4", marginPt: 36 });
  const links = [
    { uri: "https://a.example/", x: 100, y: 200, width: 50, height: 20 },
    { uri: "https://b.example/", x: 0, y: 1500, width: 10, height: 10 },
    { uri: "https://cut.example/", x: 0, y: 1465, width: 10, height: 20 },
  ];
  const pages = pdfPagesFrom(plan, (strip) => `jpeg@${strip.top}`, links, 1000);

  expect(pages.length).toBe(3);
  expect(pages[1].images[0].jpeg).toBe("jpeg@1471");
  expect(pages[0].images[0].xPt).toBe(36);
  expect(pages[0].images[0].widthPt).toBeCloseTo(523.28, 2);
  expect(pages[0].images[0].heightPt).toBeCloseTo(769.74, 1);

  expect(pages[0].links.map((l) => l.uri)).toEqual(["https://a.example/"]);
  expect(pages[0].links[0].xPt).toBeCloseTo(36 + 52.328, 2);
  expect(pages[0].links[0].yTopPt).toBeCloseTo(36 + 104.656, 2);
  expect(pages[1].links.map((l) => l.uri)).toEqual(["https://b.example/"]);
  expect(pages[1].links[0].yTopPt).toBeCloseTo(36 + 29 * 0.52328, 2);
  // A link that straddles a page break is dropped rather than drawn in the wrong place.
  expect(pages.flatMap((p) => p.links).some((l) => l.uri === "https://cut.example/")).toBe(false);
});

test("a word goes to the page that holds its middle, at the place the picture shows it", () => {
  const plan = planPages({ docWidth: 1000, docHeight: 3000, paper: "a4", marginPt: 36 });
  const words = [
    { text: "first", x: 100, y: 200, width: 50, height: 20 },
    { text: "mostly-second", x: 0, y: 1465, width: 10, height: 20 },
    { text: "second", x: 0, y: 1500, width: 10, height: 10 },
  ];
  const pages = pdfPagesFrom(plan, () => "jpeg", [], 1000, words);
  expect(pages.map((page) => page.words.map((word) => word.text))).toEqual([["first"], ["mostly-second", "second"], []]);
  expect(pages[0].words[0].xPt).toBeCloseTo(36 + 52.328, 2);
  expect(pages[0].words[0].yTopPt).toBeCloseTo(36 + 104.656, 2);
  expect(pages[0].words[0].widthPt).toBeCloseTo(26.164, 2);
  expect(pages[1].words[1].yTopPt).toBeCloseTo(36 + 29 * 0.52328, 2);
});
