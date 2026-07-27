import type { Geometry } from './types';

// 가장자리 클램프 바이리니어 샘플 → 빈 픽셀(투명 삼각형) 없이 워프
function sample(px: Uint8ClampedArray, w: number, h: number, x: number, y: number, out: Uint8ClampedArray, oi: number) {
  if (x < 0) x = 0; else if (x > w - 1) x = w - 1;
  if (y < 0) y = 0; else if (y > h - 1) y = h - 1;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = x0 + 1 < w ? x0 + 1 : x0;
  const y1 = y0 + 1 < h ? y0 + 1 : y0;
  const fx = x - x0, fy = y - y0;
  const i00 = (y0 * w + x0) * 4, i10 = (y0 * w + x1) * 4, i01 = (y1 * w + x0) * 4, i11 = (y1 * w + x1) * 4;
  for (let c = 0; c < 4; c++) {
    const top = px[i00 + c] + (px[i10 + c] - px[i00 + c]) * fx;
    const bot = px[i01 + c] + (px[i11 + c] - px[i01 + c]) * fx;
    out[oi + c] = top + (bot - top) * fy;
  }
}

type Pt = { x: number; y: number };

// 수동 키스톤 + 수평(회전) 보정.
// - 소스 사변형(이미지 안에 내접하는 사다리꼴)을 출력 사각형 전체로 매핑 → 수렴선을 곧게 펴며 자동 크롭.
// - 회전은 소스 코너를 중심 기준으로 돌려 반영. 전부 결정적.
export function warpGeometry(px: Uint8ClampedArray, w: number, h: number, g: Geometry): Uint8ClampedArray {
  if (g.vKeystone === 0 && g.hKeystone === 0 && g.rotation === 0) return new Uint8ClampedArray(px);

  const kv = (g.vKeystone / 100) * 0.5;  // -0.5..0.5
  const kh = (g.hKeystone / 100) * 0.5;
  const theta = (g.rotation / 100) * (15 * Math.PI / 180); // ±15°
  const cos = Math.cos(theta), sin = Math.sin(theta);

  const topInsetX = kv > 0 ? kv : 0;     // 세로 원근: 위/아래 코너를 x로 내접
  const botInsetX = kv < 0 ? -kv : 0;
  const leftInsetY = kh > 0 ? kh : 0;    // 가로 원근: 좌/우 코너를 y로 내접
  const rightInsetY = kh < 0 ? -kh : 0;

  // 정규화 [0,1] 소스 코너 (TL, TR, BL, BR)
  let TL: Pt = { x: topInsetX, y: leftInsetY };
  let TR: Pt = { x: 1 - topInsetX, y: rightInsetY };
  let BL: Pt = { x: botInsetX, y: 1 - leftInsetY };
  let BR: Pt = { x: 1 - botInsetX, y: 1 - rightInsetY };

  const rot = (p: Pt): Pt => {
    const dx = p.x - 0.5, dy = p.y - 0.5;
    return { x: 0.5 + dx * cos - dy * sin, y: 0.5 + dx * sin + dy * cos };
  };
  TL = rot(TL); TR = rot(TR); BL = rot(BL); BR = rot(BR);

  const out = new Uint8ClampedArray(px.length);
  const mw = w - 1, mh = h - 1;
  for (let oy = 0; oy < h; oy++) {
    const dy = h > 1 ? oy / mh : 0;
    for (let ox = 0; ox < w; ox++) {
      const dx = w > 1 ? ox / mw : 0;
      // 사변형 바이리니어 보간: 출력(dx,dy) → 소스(sx,sy)
      const tx = TL.x + (TR.x - TL.x) * dx, ty = TL.y + (TR.y - TL.y) * dx;
      const bx = BL.x + (BR.x - BL.x) * dx, by = BL.y + (BR.y - BL.y) * dx;
      const sx = tx + (bx - tx) * dy;
      const sy = ty + (by - ty) * dy;
      sample(px, w, h, sx * mw, sy * mh, out, (oy * w + ox) * 4);
    }
  }
  return out;
}
