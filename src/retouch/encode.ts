export async function encodeJpeg(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  opts: { longEdge?: number; quality?: number } = {},
): Promise<Blob> {
  const longEdge = opts.longEdge; // undefined = 원본(디코드) 해상도 유지, 다운스케일 안 함
  const quality = opts.quality ?? 0.94;

  const src = new OffscreenCanvas(width, height);
  const sctx = src.getContext('2d');
  if (!sctx) throw new Error('canvas 2d context를 만들 수 없습니다');
  sctx.putImageData(new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);

  const scale = longEdge ? Math.min(1, longEdge / Math.max(width, height)) : 1;
  const outW = Math.round(width * scale);
  const outH = Math.round(height * scale);
  const dst = new OffscreenCanvas(outW, outH);
  const dctx = dst.getContext('2d');
  if (!dctx) throw new Error('canvas 2d context를 만들 수 없습니다');
  dctx.imageSmoothingQuality = 'high';
  dctx.drawImage(src, 0, 0, outW, outH);

  return dst.convertToBlob({ type: 'image/jpeg', quality });
}
