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

export async function processFile(
  file: File,
  look: _LP,
  nudge?: _PN,
  geometry?: Geometry,
  opts?: { longEdge?: number; quality?: number },
  auto?: AutoParams | null,
): Promise<Blob> {
  const { width, height, pixels } = await decodeImage(file);
  const graded = processPixels(pixels, look, nudge, auto);
  const warped = geometry ? warpGeometry(graded, width, height, geometry) : graded;
  const out = sharpen(warped, width, height, 0.3);
  return encodeJpeg(out, width, height, opts);
}
