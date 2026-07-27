import type { Adjust, LookParams, LookStats, PhotoNudge } from './types';
import { clamp8, luminance, medianLuma, percentileLuma, channelMeans, lumaStdDev, meanSaturation } from './pixels';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function scaleRGB(px: Uint8ClampedArray, gr: number, gg: number, gb: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(px.length);
  for (let i = 0; i < px.length; i += 4) {
    out[i] = clamp8(px[i] * gr); out[i+1] = clamp8(px[i+1] * gg); out[i+2] = clamp8(px[i+2] * gb); out[i+3] = px[i+3];
  }
  return out;
}

function contrastAround(px: Uint8ClampedArray, factor: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(px.length);
  for (let i = 0; i < px.length; i += 4) {
    out[i]   = clamp8(128 + (px[i] - 128) * factor);
    out[i+1] = clamp8(128 + (px[i+1] - 128) * factor);
    out[i+2] = clamp8(128 + (px[i+2] - 128) * factor);
    out[i+3] = px[i+3];
  }
  return out;
}

function saturate(px: Uint8ClampedArray, factor: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(px.length);
  for (let i = 0; i < px.length; i += 4) {
    const l = luminance(px[i], px[i+1], px[i+2]);
    out[i]   = clamp8(l + (px[i] - l) * factor);
    out[i+1] = clamp8(l + (px[i+1] - l) * factor);
    out[i+2] = clamp8(l + (px[i+2] - l) * factor);
    out[i+3] = px[i+3];
  }
  return out;
}

// 사진의 통계를 target 쪽으로 strength만큼 이동 (내용 불변, 전역 매핑만)
export function matchToStats(px: Uint8ClampedArray, target: LookStats, strength: number): Uint8ClampedArray {
  if (strength <= 0) return new Uint8ClampedArray(px);
  // 1) 노출: 중앙 휘도 (하이라이트 보호 — 상위 2%가 240을 넘게 밀지 않음)
  const cur = Math.max(1, medianLuma(px));
  const hi = Math.max(1, percentileLuma(px, 0.98));
  const wantGain = lerp(1, target.luma / cur, strength);
  const gain = Math.max(0.4, Math.min(wantGain, 240 / hi));
  let out = scaleRGB(px, gain, gain, gain);
  // 2) 따뜻함: meanR - meanB
  const m = channelMeans(out);
  const curWarmth = m.r - m.b;
  const desiredWarmth = lerp(curWarmth, target.warmth, strength);
  const dW = (desiredWarmth - curWarmth) / 2;
  out = (() => {
    const o = new Uint8ClampedArray(out.length);
    for (let i = 0; i < out.length; i += 4) {
      o[i] = clamp8(out[i] + dW); o[i+1] = out[i+1]; o[i+2] = clamp8(out[i+2] - dW); o[i+3] = out[i+3];
    }
    return o;
  })();
  // 3) 대비: 휘도 표준편차
  const curStd = Math.max(1, lumaStdDev(out));
  out = contrastAround(out, lerp(1, target.contrast / curStd, strength));
  // 4) 채도
  const curSat = Math.max(1, meanSaturation(out));
  out = saturate(out, lerp(1, target.saturation / curSat, strength));
  return out;
}

// 사용자 수동 조정 (슬라이더/nudge). 모든 값 -100..100, 0이면 무변화.
export function applyAdjust(px: Uint8ClampedArray, a: Adjust): Uint8ClampedArray {
  let out: Uint8ClampedArray = new Uint8ClampedArray(px);
  if (a.exposure !== 0) { const g = 1 + a.exposure / 100; out = scaleRGB(out, g, g, g); }
  if (a.temp !== 0 || a.tint !== 0) {
    const dTemp = a.temp * 0.5, dTint = a.tint * 0.5;
    const o = new Uint8ClampedArray(out.length);
    for (let i = 0; i < out.length; i += 4) {
      o[i]   = clamp8(out[i] + dTemp + dTint * 0.5);
      o[i+1] = clamp8(out[i+1] - dTint);
      o[i+2] = clamp8(out[i+2] - dTemp + dTint * 0.5);
      o[i+3] = out[i+3];
    }
    out = o;
  }
  if (a.contrast !== 0) out = contrastAround(out, 1 + a.contrast / 100);
  if (a.shadows !== 0 || a.highlights !== 0) {
    const s = a.shadows / 100, h = a.highlights / 100;
    const o = new Uint8ClampedArray(out.length);
    for (let i = 0; i < out.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        const v = out[i + c]; const t = v / 255;
        o[i + c] = clamp8(v + s * (1 - t) * 64 + h * t * 64);
      }
      o[i + 3] = out[i + 3];
    }
    out = o;
  }
  if (a.saturation !== 0) out = saturate(out, 1 + a.saturation / 100);
  return out;
}

export function applyLook(px: Uint8ClampedArray, look: LookParams, nudge?: PhotoNudge): Uint8ClampedArray {
  const matched = matchToStats(px, look.stats, look.matchStrength);
  const adjust: Adjust = { ...look.adjust };
  (Object.keys(adjust) as (keyof Adjust)[]).forEach((k) => {
    adjust[k] = Math.max(-100, Math.min(100, look.adjust[k] + (nudge?.[k] ?? 0)));
  });
  return applyAdjust(matched, adjust);
}
