// Reads a Caltrans frame (plus anything painted on it) and turns it into
// a handful of slow-moving features between 0 and 1.

// Everything is analyzed at 320x180 (16:9, like the live video).
export const W = 320;
export const H = 180;

// Caltrans burns the camera name into the top-left of every frame. Those
// pixels never mean anything about the road, so the analysis skips them.
const MASKS = [[0, 0, 185, 50]];
export const masked = new Uint8Array(W * H);
for (const [x0, y0, x1, y1] of MASKS) {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) masked[y * W + x] = 1;
}

// Uploaded videos have no Caltrans caption, so the mask can be switched off.
export function setCaptionMask(on) {
  masked.fill(0);
  if (!on) return;
  for (const [x0, y0, x1, y1] of MASKS) {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) masked[y * W + x] = 1;
  }
}

export const READABLE = { x0: 4, x1: W - 4, y0: 54, y1: H - 4 };

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

export function hsv(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max / 255 };
}

export const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export function analyze(data, prev) {
  const px = data.data;
  const skyLimit = Math.floor(H * 0.33);
  const groundStart = Math.floor(H * 0.4);

  let n = 0, sumL = 0, sumL2 = 0, sumS = 0, sumWarm = 0;
  let skyN = 0, skyL = 0, groundN = 0, white = 0, green = 0;
  let diff = 0;
  const prevPx = prev ? prev.data : null;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (masked[i]) continue;
      const o = i * 4;
      const r = px[o], g = px[o + 1], b = px[o + 2];
      const l = luma(r, g, b);
      const { h, s } = hsv(r, g, b);

      n++;
      sumL += l;
      sumL2 += l * l;
      sumS += s;
      sumWarm += r - b;

      if (y < skyLimit) { skyN++; skyL += l; }
      if (y >= groundStart) {
        groundN++;
        if (l > 195 && s < 0.12) white++;
      }
      if (h > 70 && h < 170 && s > 0.18 && l > 25) green++;

      if (prevPx) diff += Math.abs(l - luma(prevPx[o], prevPx[o + 1], prevPx[o + 2]));
    }
  }

  const mean = sumL / n;
  const std = Math.sqrt(Math.max(0, sumL2 / n - mean * mean));

  return {
    brightness: clamp(mean / 255),
    saturation: clamp(sumS / n),
    warmth: clamp(0.5 + sumWarm / n / 60),
    contrast: clamp(std / 70),
    sky: clamp(skyN ? skyL / skyN / 255 : 0),
    snow: clamp(groundN ? (white / groundN) * 3 : 0),
    green: clamp((green / n) * 2),
    change: prevPx ? clamp(diff / n / 25) : 0,
  };
}

// Average a small patch of pixels around (x, y).
export function sample(data, x, y) {
  const px = data.data;
  let r = 0, g = 0, b = 0, c = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const xx = Math.round(x) + dx, yy = Math.round(y) + dy;
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const o = (yy * W + xx) * 4;
      r += px[o]; g += px[o + 1]; b += px[o + 2]; c++;
    }
  }
  r /= c; g /= c; b /= c;
  return { r, g, b, ...hsv(r, g, b), l: luma(r, g, b) / 255 };
}
