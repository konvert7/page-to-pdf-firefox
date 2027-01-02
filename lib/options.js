export const MARGINS_PT = { none: 0, small: 18, normal: 36 };
// 2026-12-16: measured on a 24,000px Wikipedia page as A4: scale 2 gave 18.8 MB, scale 1 about 7 MB; 1.5 is the default middle.
export const SHARPNESS_SCALE = { small: 1, balanced: 1.5, sharp: 2 };
// 2026-12-16: en.wikipedia.org/wiki/PDF at A4 and scale 1 weighed 7.2 MB at quality 90, 4.9 MB at 80 and 4.2 MB at 70; the same lines looked at about twice enlarged:
// 80 shows only a faint grain beside letters, 70 shows ringing around them and stays readable.
export const JPEG_QUALITY = { small: 70, balanced: 80, sharp: 90 };
export const DEFAULT_OPTIONS = { paper: "continuous", margin: "none", sharpness: "balanced", askWhere: false };

export function normaliseOptions(stored = {}) {
  const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);
  return {
    paper: pick(stored.paper, ["continuous", "a4", "letter"], DEFAULT_OPTIONS.paper),
    margin: pick(stored.margin, Object.keys(MARGINS_PT), DEFAULT_OPTIONS.margin),
    sharpness: pick(stored.sharpness, Object.keys(SHARPNESS_SCALE), DEFAULT_OPTIONS.sharpness),
    askWhere: stored.askWhere === true,
  };
}
