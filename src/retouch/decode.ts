export const SUPPORTED = ['image/jpeg', 'image/png'];

export class UnsupportedFormatError extends Error {
  constructor(public readonly type: string) {
    super(`지원하지 않는 형식입니다: ${type || '알 수 없음'}. JPEG 또는 PNG로 올려주세요. (아이폰은 설정 → 카메라 → 포맷 → "높은 호환성")`);
    this.name = 'UnsupportedFormatError';
  }
}

export function isSupported(file: File): boolean {
  return SUPPORTED.includes(file.type);
}

export async function decodeImage(file: File): Promise<{ width: number; height: number; pixels: Uint8ClampedArray }> {
  if (!isSupported(file)) throw new UnsupportedFormatError(file.type);
  const bitmap = await createImageBitmap(file);
  const MAX_EDGE = 4096;
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const tw = Math.round(bitmap.width * scale);
  const th = Math.round(bitmap.height * scale);
  const canvas = new OffscreenCanvas(tw, th);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d context를 만들 수 없습니다');
  ctx.drawImage(bitmap, 0, 0, tw, th);
  const data = ctx.getImageData(0, 0, tw, th);
  bitmap.close();
  return { width: tw, height: th, pixels: data.data };
}
