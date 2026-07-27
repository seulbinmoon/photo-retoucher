import { clamp8, medianLuma, percentileLuma, channelMeans } from './pixels';

// 하이라이트 보호 자동 노출:
// - 중앙값을 target 쪽으로 올리되, **상위 2% 밝기가 HL_LIMIT를 넘지 않도록 gain을 제한**한다.
//   → 이미 밝은(무드있는) 장면은 억지로 안 밝히고, 어두운 장면만 하이라이트가 타기 직전까지만 밝힘.
// - 남는 최상단은 soft shoulder로 부드럽게 압축해 계조 유지.
export function autoExposure(px: Uint8ClampedArray, target = 120): Uint8ClampedArray {
  const median = Math.max(1, medianLuma(px));
  const hi = Math.max(1, percentileLuma(px, 0.98));
  const HL_LIMIT = 235;
  const gain = Math.max(0.6, Math.min(target / median, HL_LIMIT / hi, 8));
  const KNEE = 235, RANGE = 255 - KNEE;
  const tone = (v: number): number => {
    const s = v * gain;
    if (s <= KNEE) return s;
    const over = s - KNEE;
    return KNEE + RANGE * (over / (over + RANGE));
  };
  const out = new Uint8ClampedArray(px.length);
  for (let i = 0; i < px.length; i += 4) {
    out[i] = clamp8(tone(px[i]));
    out[i + 1] = clamp8(tone(px[i + 1]));
    out[i + 2] = clamp8(tone(px[i + 2]));
    out[i + 3] = px[i + 3];
  }
  return out;
}

function applyGains(px: Uint8ClampedArray, gr: number, gg: number, gb: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(px.length);
  for (let i = 0; i < px.length; i += 4) {
    out[i] = clamp8(px[i] * gr);
    out[i + 1] = clamp8(px[i + 1] * gg);
    out[i + 2] = clamp8(px[i + 2] * gb);
    out[i + 3] = px[i + 3];
  }
  return out;
}

// 부분 화이트밸런스: 극단적 색 캐스트는 잡되, 의도된 따뜻함(간접조명 등)은 일부 보존.
export function autoWhiteBalance(px: Uint8ClampedArray, strength = 0.6): Uint8ClampedArray {
  const m = channelMeans(px);
  const gray = (m.r + m.g + m.b) / 3;
  const blend = (g: number) => 1 + (g - 1) * strength;
  return applyGains(px,
    blend(gray / Math.max(1, m.r)),
    blend(gray / Math.max(1, m.g)),
    blend(gray / Math.max(1, m.b)),
  );
}

export function whiteBalanceFromPoint(px: Uint8ClampedArray, r: number, g: number, b: number): Uint8ClampedArray {
  const gray = (r + g + b) / 3;
  return applyGains(px, gray / Math.max(1, r), gray / Math.max(1, g), gray / Math.max(1, b));
}
