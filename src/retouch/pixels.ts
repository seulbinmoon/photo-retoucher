import type { LookStats } from './types';

export function clamp8(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

export function luminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function medianLuma(px: Uint8ClampedArray): number {
  const hist = new Array(256).fill(0);
  let n = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    hist[Math.round(luminance(px[i], px[i + 1], px[i + 2]))]++;
    n++;
  }
  if (n === 0) return 128;
  let cum = 0;
  for (let v = 0; v < 256; v++) {
    cum += hist[v];
    if (cum >= n / 2) return v;
  }
  return 128;
}

// q 분위수의 휘도 (예: 0.98 = 상위 2% 밝기). 하이라이트 보호용.
export function percentileLuma(px: Uint8ClampedArray, q: number): number {
  const hist = new Array(256).fill(0);
  let n = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue; // 투명 픽셀 제외 (다른 통계 함수와 일관)
    hist[Math.round(luminance(px[i], px[i + 1], px[i + 2]))]++;
    n++;
  }
  if (!n) return 0;
  const target = q * n;
  let cum = 0;
  for (let v = 0; v < 256; v++) {
    cum += hist[v];
    if (cum >= target) return v;
  }
  return 255;
}

export function channelMeans(px: Uint8ClampedArray): { r: number; g: number; b: number } {
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    r += px[i]; g += px[i + 1]; b += px[i + 2]; n++;
  }
  return n ? { r: r / n, g: g / n, b: b / n } : { r: 0, g: 0, b: 0 };
}

export function lumaStdDev(px: Uint8ClampedArray): number {
  let sum = 0, n = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    sum += luminance(px[i], px[i + 1], px[i + 2]); n++;
  }
  if (!n) return 0;
  const mean = sum / n;
  let varr = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    const d = luminance(px[i], px[i + 1], px[i + 2]) - mean;
    varr += d * d;
  }
  return Math.sqrt(varr / n);
}

export function meanSaturation(px: Uint8ClampedArray): number {
  let sum = 0, n = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    const max = Math.max(px[i], px[i + 1], px[i + 2]);
    const min = Math.min(px[i], px[i + 1], px[i + 2]);
    sum += max - min; n++;
  }
  return n ? sum / n : 0;
}

export function measureStats(px: Uint8ClampedArray): LookStats {
  const m = channelMeans(px);
  return {
    luma: medianLuma(px),
    warmth: m.r - m.b,
    contrast: lumaStdDev(px),
    saturation: meanSaturation(px),
  };
}
