import { clamp8 } from './pixels';

// 가벼운 언샤프 마스크(라플라시안 기반). amount 0 = 무변화, 가장자리 픽셀은 유지.
// center - amount*Laplacian → 경계를 또렷하게. 폰 사진의 물렁한 디테일을 살린다.
export function sharpen(px: Uint8ClampedArray, w: number, h: number, amount: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(px);
  if (amount <= 0 || w < 3 || h < 3) return out;
  const rw = w * 4;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const center = px[i + c];
        const lap = px[i - 4 + c] + px[i + 4 + c] + px[i - rw + c] + px[i + rw + c] - 4 * center;
        out[i + c] = clamp8(center - amount * lap);
      }
    }
  }
  return out;
}
