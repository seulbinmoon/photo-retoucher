import { clamp8, luminance, medianLuma, percentileLuma, channelMeans, meanSaturation, lumaStdDev } from './pixels';

// 한 사진의 분석값
export type ImageStats = {
  median: number;      // 중앙 휘도
  pLow: number;        // 하위 0.5% (블랙 포인트)
  pHigh: number;       // 상위 0.5% (화이트 포인트)
  p98: number;         // 하이라이트 가드
  contrast: number;    // 휘도 표준편차
  saturation: number;  // 평균 채도
  whitePatch: { r: number; g: number; b: number }; // 밝은 중립 픽셀 평균(흰벽/천장) → WB 기준
};

// 배치 전체에서 도출한 공통 자동보정값
export type AutoParams = {
  wb: { r: number; g: number; b: number }; // 공통 화이트밸런스 게인
  exposureTarget: number;                  // 공통 노출 목표 중앙값
  black: number;                           // 공통 블랙 포인트
  white: number;                           // 공통 화이트 포인트
  contrast: number;                        // 대비 가산량 (0..1)
  saturation: number;                      // 채도 배수
};

// 밝은 near-neutral 픽셀의 평균 RGB = 화이트 기준. 없으면 전체 평균으로 폴백.
function whitePatch(px: Uint8ClampedArray, pHigh: number): { r: number; g: number; b: number } {
  const lo = pHigh - Math.min(35, pHigh * 0.4); // 어두운 이미지에서도 상위 톤만 잡히게(음수 방지)
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue; // 투명 픽셀 제외
    const R = px[i], G = px[i + 1], B = px[i + 2];
    if (luminance(R, G, B) < lo) continue;
    if (Math.max(R, G, B) - Math.min(R, G, B) > 28) continue; // 색이 강한 픽셀은 흰색 기준 아님
    r += R; g += G; b += B; n++;
  }
  if (n < 8) { const m = channelMeans(px); return { r: m.r, g: m.g, b: m.b }; }
  return { r: r / n, g: g / n, b: b / n };
}

export function analyzeImage(px: Uint8ClampedArray): ImageStats {
  const pHigh = percentileLuma(px, 0.995);
  return {
    median: medianLuma(px),
    pLow: percentileLuma(px, 0.005),
    pHigh,
    p98: percentileLuma(px, 0.98),
    contrast: lumaStdDev(px),
    saturation: meanSaturation(px),
    whitePatch: whitePatch(px, pHigh),
  };
}

const avg = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const clampN = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

// 배치 전체 → 하나의 공통 보정값 (통일성). WB는 60% 부분 적용해 의도된 색감 보존.
export function analyzeBatch(list: ImageStats[]): AutoParams {
  if (list.length === 0) {
    return { wb: { r: 1, g: 1, b: 1 }, exposureTarget: 120, black: 0, white: 255, contrast: 0, saturation: 1 };
  }
  const wpR = avg(list.map((s) => s.whitePatch.r));
  const wpG = avg(list.map((s) => s.whitePatch.g));
  const wpB = avg(list.map((s) => s.whitePatch.b));
  const gray = (wpR + wpG + wpB) / 3;
  const wbStrength = 0.6;
  const blend = (gch: number) => 1 + (gch - 1) * wbStrength;
  const wb = {
    r: clampN(blend(gray / Math.max(1, wpR)), 0.5, 2),
    g: clampN(blend(gray / Math.max(1, wpG)), 0.5, 2),
    b: clampN(blend(gray / Math.max(1, wpB)), 0.5, 2),
  };

  const avgMedian = avg(list.map((s) => s.median));
  // 어두우면 최소 118로 올리고, 이미 밝으면 그대로(단조·연속) — 112~126로 한정
  const exposureTarget = clampN(Math.max(118, avgMedian), 112, 126);

  const black = clampN(avg(list.map((s) => s.pLow)) * 0.7, 0, 14);
  const white = clampN(avg(list.map((s) => s.pHigh)), 236, 252);

  const avgContrast = avg(list.map((s) => s.contrast));
  const contrast = clampN((55 - avgContrast) / 200, 0, 0.18); // 밋밋하면 대비 가산

  const avgSat = avg(list.map((s) => s.saturation));
  const saturation = clampN(1 + (55 - avgSat) / 300, 1, 1.15); // 칙칙하면 채도 소폭 상승

  return { wb, exposureTarget, black, white, contrast, saturation };
}

function applyGains(px: Uint8ClampedArray, gr: number, gg: number, gb: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(px.length);
  for (let i = 0; i < px.length; i += 4) {
    out[i] = clamp8(px[i] * gr); out[i + 1] = clamp8(px[i + 1] * gg); out[i + 2] = clamp8(px[i + 2] * gb); out[i + 3] = px[i + 3];
  }
  return out;
}

// 공통 자동보정값을 한 사진에 적용:
// WB → 노출(공통 목표, 하이라이트 보호) → 레벨(black/white) → 대비 → 채도.
// 노출은 사진별 median/p98로 계산되지만 모두 같은 목표로 수렴 → 통일 + 하이라이트 안전.
export function applyAuto(px: Uint8ClampedArray, p: AutoParams): Uint8ClampedArray {
  const wbd = applyGains(px, p.wb.r, p.wb.g, p.wb.b);

  const median = Math.max(1, medianLuma(wbd));
  const hi = Math.max(1, percentileLuma(wbd, 0.98));
  const gain = Math.max(0.6, Math.min(p.exposureTarget / median, 225 / hi, 8)); // 하이라이트 한계 gain(레벨·대비 여유 확보)
  const span = Math.max(1, p.white - p.black);
  const contrastF = 1 + p.contrast;
  // 레벨·대비 후 밝은 값이 255로 다시 몰리지 않게 최종 shoulder
  const KNEE = 238, RANGE = 255 - KNEE;
  const shoulder = (v: number) => (v <= KNEE ? v : KNEE + RANGE * ((v - KNEE) / (v - KNEE + RANGE)));

  const out = new Uint8ClampedArray(wbd.length);
  for (let i = 0; i < wbd.length; i += 4) {
    const lin: number[] = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      let v = wbd[i + c] * gain;              // 노출
      v = ((v - p.black) / span) * 255;       // 레벨 스트레치
      v = 128 + (v - 128) * contrastF;        // 대비
      lin[c] = shoulder(v);                   // 최종 하이라이트 보호
    }
    if (p.saturation !== 1) {                 // 채도
      const l = luminance(lin[0], lin[1], lin[2]);
      lin[0] = l + (lin[0] - l) * p.saturation;
      lin[1] = l + (lin[1] - l) * p.saturation;
      lin[2] = l + (lin[2] - l) * p.saturation;
    }
    out[i] = clamp8(lin[0]); out[i + 1] = clamp8(lin[1]); out[i + 2] = clamp8(lin[2]); out[i + 3] = wbd[i + 3];
  }
  return out;
}
