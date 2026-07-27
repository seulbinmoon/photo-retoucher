import { clamp8 } from './pixels';

// 국소 노출 줄이기(번). 브러쉬로 칠한 곳(coverage>0)만 어둡게 한다.
// 하이라이트 우선: 밝은 픽셀일수록 더 많이 눌러 과노출된 빛/간접조명 디테일을 복구.
// coverage: 길이 w*h, 0..1 (칠한 정도). strength: 0..1 (coverage=1·밝은 픽셀에서의 최대 감소).
// 색상(hue)은 유지되도록 RGB에 동일 게인을 곱한다. alpha는 보존.
export function applyLocalBurn(
  px: Uint8ClampedArray,
  coverage: ArrayLike<number>,
  strength: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(px);
  const s = strength < 0 ? 0 : strength > 1 ? 1 : strength;
  if (s <= 0) return out;

  const LO = 110, HI = 255, SPAN = HI - LO; // 휘도 이 구간에서 하이라이트 가중 상승
  const BASE = 0.28;                         // 어두운 곳도 최소 이만큼은 반응(칠하면 눌리도록)
  const n = px.length >> 2;
  for (let p = 0; p < n; p++) {
    const c = coverage[p];
    if (!c) continue;
    const i = p << 2;
    const r = px[i], g = px[i + 1], b = px[i + 2];
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    let hw = (luma - LO) / SPAN;
    hw = hw < 0 ? 0 : hw > 1 ? 1 : hw;
    hw = hw * hw * (3 - 2 * hw);             // smoothstep: 하이라이트로 갈수록 완만히 강해짐
    const reduce = s * (c > 1 ? 1 : c) * (BASE + (1 - BASE) * hw);
    const gain = 1 - reduce;
    out[i] = clamp8(r * gain);
    out[i + 1] = clamp8(g * gain);
    out[i + 2] = clamp8(b * gain);
  }
  return out;
}
