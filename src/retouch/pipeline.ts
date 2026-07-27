import type { LookParams, PhotoNudge } from './types';
import { autoWhiteBalance, autoExposure } from './normalize';
import { applyLook } from './grade';
import { applyAuto, type AutoParams } from './autocorrect';

// 순수: 보정(스마트오토 auto가 있으면 배치 통일값, 없으면 기본 WB+노출) → 룩 적용
export function processPixels(
  px: Uint8ClampedArray, look: LookParams, nudge?: PhotoNudge, auto?: AutoParams | null,
): Uint8ClampedArray {
  const corrected = auto ? applyAuto(px, auto) : autoExposure(autoWhiteBalance(px), 120);
  return applyLook(corrected, look, nudge);
}

import type { LookParams as _LP, PhotoNudge as _PN, Geometry } from './types';
import { decodeImage } from './decode';
import { encodeJpeg } from './encode';
import { warpGeometry } from './geometry';
import { sharpen } from './sharpen';
import { applyLocalBurn } from './dodgeburn';

// 국소 노출 줄이기(브러쉬). sampleCoverage 는 최종(워프 후) 해상도 w*h 의 coverage 배열을 돌려줌.
export type BurnInput = {
  strength: number;
  sampleCoverage: (w: number, h: number) => ArrayLike<number>;
};

export async function processFile(
  file: File,
  look: _LP,
  nudge?: _PN,
  geometry?: Geometry,
  opts?: { longEdge?: number; quality?: number },
  auto?: AutoParams | null,
  burn?: BurnInput | null,
): Promise<Blob> {
  const { width, height, pixels } = await decodeImage(file);
  const graded = processPixels(pixels, look, nudge, auto);
  const warped = geometry ? warpGeometry(graded, width, height, geometry) : graded;
  let out: Uint8ClampedArray = sharpen(warped, width, height, 0.3);
  if (burn && burn.strength > 0) out = applyLocalBurn(out, burn.sampleCoverage(width, height), burn.strength);
  return encodeJpeg(out, width, height, opts);
}
