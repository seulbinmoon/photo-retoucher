export type LookStats = {
  luma: number;       // 0-255 중앙 휘도
  warmth: number;     // meanR - meanB
  contrast: number;   // 휘도 표준편차
  saturation: number; // 평균 채도 (max-min), 0-255
};

export type Adjust = {
  exposure: number;   // -100..100 (%)
  temp: number;       // -100..100 (따뜻+/차가움-)
  tint: number;       // -100..100 (마젠타+/초록-)
  contrast: number;   // -100..100
  highlights: number; // -100..100
  shadows: number;    // -100..100
  saturation: number; // -100..100
};

export type LookParams = { stats: LookStats; matchStrength: number; adjust: Adjust };
export type ProjectLook = LookParams;
export type PhotoNudge = Partial<Adjust>;

export type Preset = { id: string; name: string; look: LookParams; createdAt: string };
export type Project = { id: string; name: string; look: ProjectLook; createdAt: string; updatedAt: string };

export const zeroAdjust: Adjust = {
  exposure: 0, temp: 0, tint: 0, contrast: 0, highlights: 0, shadows: 0, saturation: 0,
};
export const neutralStats: LookStats = { luma: 128, warmth: 0, contrast: 52, saturation: 60 };

// 장별 수동 수직수평(기하) 보정. 각 값 -100..100, 0이면 무변화.
export type Geometry = {
  vKeystone: number; // 세로 원근 (수직선 수렴 교정)
  hKeystone: number; // 가로 원근
  rotation: number;  // 수평(회전) 미세
};
export const zeroGeometry: Geometry = { vKeystone: 0, hKeystone: 0, rotation: 0 };

// 기본은 매칭 강도 0 = 기준 이미지가 없으면 룩 적용 안 함(원본 무드 보존).
// 기준 이미지를 올리면 extractLook이 0.65로 세팅.
export function defaultLookParams(): LookParams {
  return { stats: { ...neutralStats }, matchStrength: 0, adjust: { ...zeroAdjust } };
}
