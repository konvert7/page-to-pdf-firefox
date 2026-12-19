import { expect, test } from "bun:test";
import { DEFAULT_OPTIONS, JPEG_QUALITY, MARGINS_PT, SHARPNESS_SCALE, normaliseOptions } from "../lib/options.js";

test("nothing stored gives the defaults", () => {
  expect(normaliseOptions(undefined)).toEqual({ paper: "continuous", margin: "none", sharpness: "balanced", askWhere: false });
  expect(normaliseOptions({})).toEqual(DEFAULT_OPTIONS);
});

test("valid choices are kept", () => {
  expect(normaliseOptions({ paper: "a4", margin: "normal", sharpness: "small", askWhere: true }))
    .toEqual({ paper: "a4", margin: "normal", sharpness: "small", askWhere: true });
});

test("values from an older version or a damaged store fall back to defaults", () => {
  expect(normaliseOptions({ paper: "b5", margin: 12, sharpness: "standard", askWhere: "yes" })).toEqual(DEFAULT_OPTIONS);
});

test("every choice maps to a number the layout can use", () => {
  expect(MARGINS_PT).toEqual({ none: 0, small: 18, normal: 36 });
  expect(SHARPNESS_SCALE).toEqual({ small: 1, balanced: 1.5, sharp: 2 });
});

test("every sharpness level has a scale and a JPEG quality, and neither falls as sharpness rises", () => {
  const levels = ["small", "balanced", "sharp"];
  expect(Object.keys(SHARPNESS_SCALE)).toEqual(levels);
  expect(Object.keys(JPEG_QUALITY)).toEqual(levels);
  for (const table of [SHARPNESS_SCALE, JPEG_QUALITY]) {
    expect(table.small).toBeLessThanOrEqual(table.balanced);
    expect(table.balanced).toBeLessThanOrEqual(table.sharp);
  }
});
