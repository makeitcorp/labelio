export interface LoadedImage {
  src: string;
  width: number;
  height: number;
}

/** 비율을 지키며 상자 안으로 줄인다. 작은 그림은 키우지 않는다 */
export function fitInside(w: number, h: number, maxW: number, maxH: number) {
  const k = Math.min(1, maxW / w, maxH / h);
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("그림 파일을 읽지 못했습니다"));
    reader.readAsDataURL(file);
  });
}

function decode(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("그림으로 열 수 없는 파일입니다"));
    img.src = src;
  });
}

/**
 * 그림 파일을 data URL로 읽는다. 라벨보다 큰 그림은 어차피 다 찍히지 않으므로
 * 라벨 크기로 줄여 담아 양식 파일이 커지지 않게 한다.
 */
export async function loadImageFile(file: File, maxW: number, maxH: number): Promise<LoadedImage> {
  const src = await readAsDataUrl(file);
  const img = await decode(src);
  if (!img.naturalWidth || !img.naturalHeight) {
    throw new Error("그림 크기를 알 수 없습니다. PNG나 JPG로 바꿔서 넣어 주세요");
  }
  const size = fitInside(img.naturalWidth, img.naturalHeight, maxW, maxH);
  const keepOriginal =
    size.width === img.naturalWidth && /^image\/(png|jpeg)$/.test(file.type);
  if (keepOriginal) return { src, ...size };

  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("그림을 변환하지 못했습니다");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, size.width, size.height);
  return { src: canvas.toDataURL("image/png"), ...size };
}
