import type { LookParams } from './types';
import { zeroAdjust } from './types';
import { measureStats } from './pixels';

export function extractLook(px: Uint8ClampedArray): LookParams {
  return { stats: measureStats(px), matchStrength: 0.65, adjust: { ...zeroAdjust } };
}
