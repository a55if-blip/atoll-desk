export interface CompressedImageResult {
  dataUrl: string;
  mimeType: string;
  width: number;
  height: number;
}

export async function compressImageFile(
  file: File,
  maxDimension = 1280,
  quality = 0.84,
): Promise<CompressedImageResult> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadHtmlImage(objectUrl);
    return drawResizedImage(img, maxDimension, quality);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function urlToCompressedDataUrl(
  url: string,
  maxDimension = 1280,
  quality = 0.86,
): Promise<CompressedImageResult> {
  if (url.startsWith('data:')) {
    const img = await loadHtmlImage(url);
    return drawResizedImage(img, maxDimension, quality);
  }
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not load image from source (${response.status})`);
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await loadHtmlImage(objectUrl);
    return drawResizedImage(img, maxDimension, quality);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image file.'));
    img.src = src;
  });
}

function drawResizedImage(
  img: HTMLImageElement,
  maxDimension: number,
  quality: number,
): CompressedImageResult {
  const scale = Math.min(1, maxDimension / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const width = Math.max(1, Math.round((img.naturalWidth || 1024) * scale));
  const height = Math.max(1, Math.round((img.naturalHeight || 768) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable.');
  }
  ctx.drawImage(img, 0, 0, width, height);
  const mimeType = 'image/jpeg';
  const dataUrl = canvas.toDataURL(mimeType, quality);
  return { dataUrl, mimeType, width, height };
}

export function extractBase64FromDataUrl(dataUrl: string): { base64: string; mimeType: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error('Image must be a base64 data URL.');
  }
  return { mimeType: match[1], base64: match[2] };
}
