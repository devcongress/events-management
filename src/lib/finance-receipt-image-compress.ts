import {
  FINANCE_RECEIPT_MAX_BYTES,
  financeReceiptExtension,
  isFinanceReceiptImageType,
  type FinanceReceiptMimeType,
} from '@/lib/annual-conference-finance-receipts';

export const FINANCE_RECEIPT_IMAGE_MAX_EDGE = 2000;
export const FINANCE_RECEIPT_COMPRESS_MIN_BYTES = 350 * 1024;
export const FINANCE_RECEIPT_IMAGE_QUALITY = 0.82;
export const FINANCE_RECEIPT_RAW_IMAGE_MAX_BYTES = 24 * 1024 * 1024;

export interface ReceiptCompressionResult {
  file: File;
  compressed: boolean;
  originalBytes: number;
}

export function computeReceiptResizeDimensions(
  width: number,
  height: number,
  maxEdge = FINANCE_RECEIPT_IMAGE_MAX_EDGE,
): { width: number; height: number; resized: boolean } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { width: 0, height: 0, resized: false };
  }

  const longest = Math.max(width, height);

  if (longest <= maxEdge) {
    return { width: Math.round(width), height: Math.round(height), resized: false };
  }

  const scale = maxEdge / longest;

  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    resized: true,
  };
}

export function replaceReceiptFileExtension(
  fileName: string,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp',
): string {
  const nextExt = mimeType === 'image/jpeg'
    ? 'jpg'
    : mimeType === 'image/webp'
      ? 'webp'
      : 'png';

  if (/\.(jpe?g|png|webp)$/i.test(fileName)) {
    return fileName.replace(/\.(jpe?g|png|webp)$/i, `.${nextExt}`);
  }

  return `${fileName}.${nextExt}`;
}

function inferImageMimeType(file: File): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  const ext = financeReceiptExtension(file.name);

  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (file.type === 'image/jpg') return 'image/jpeg';
  if (isFinanceReceiptImageType(file.type)) {
    return file.type as Exclude<FinanceReceiptMimeType, 'application/pdf'>;
  }

  return null;
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Unable to decode image for optimization.'));
    };

    img.src = objectUrl;
  });
}

function encodeCanvasBlob(
  img: HTMLImageElement,
  width: number,
  height: number,
  targetMime: 'image/jpeg' | 'image/webp',
  quality: number,
): Promise<Blob | null> {
  const canvas = document.createElement('canvas');

  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');

  if (!ctx) return Promise.resolve(null);

  if (targetMime === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), targetMime, quality);
  });
}

/**
 * Downscale and re-encode large payment receipt images in the browser so phone
 * camera photos shrink from several megabytes to a few hundred kilobytes while
 * keeping text crisp for accounting review and future OCR extraction.
 */
export async function compressFinanceReceiptImage(file: File): Promise<ReceiptCompressionResult> {
  const originalBytes = file.size;
  const sourceMime = inferImageMimeType(file);

  if (!sourceMime || typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return { file, compressed: false, originalBytes };
  }

  try {
    const img = await loadImageElement(file);
    const naturalWidth = img.naturalWidth || img.width;
    const naturalHeight = img.naturalHeight || img.height;
    const { width, height, resized } = computeReceiptResizeDimensions(naturalWidth, naturalHeight);

    if (width <= 0 || height <= 0) {
      return { file, compressed: false, originalBytes };
    }

    if (!resized && originalBytes <= FINANCE_RECEIPT_COMPRESS_MIN_BYTES) {
      return { file, compressed: false, originalBytes };
    }

    const preferredMime: 'image/jpeg' | 'image/webp' = sourceMime === 'image/webp' ? 'image/webp' : 'image/jpeg';
    const preferredQuality = sourceMime === 'image/png' ? 0.84 : FINANCE_RECEIPT_IMAGE_QUALITY;

    let blob = await encodeCanvasBlob(img, width, height, preferredMime, preferredQuality);

    // Older browsers that do not encode WebP via canvas fall back to PNG; re-encode as JPEG instead.
    if (blob && preferredMime === 'image/webp' && blob.type !== 'image/webp') {
      blob = await encodeCanvasBlob(img, width, height, 'image/jpeg', FINANCE_RECEIPT_IMAGE_QUALITY);
    }

    if (blob && blob.size > FINANCE_RECEIPT_MAX_BYTES) {
      const tighter = computeReceiptResizeDimensions(naturalWidth, naturalHeight, 1600);
      const retryMime: 'image/jpeg' | 'image/webp' = blob.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
      const retryBlob = await encodeCanvasBlob(img, tighter.width, tighter.height, retryMime, 0.72);

      if (retryBlob && retryBlob.size < blob.size) {
        blob = retryBlob;
      }
    }

    if (!blob || blob.size <= 0) {
      return { file, compressed: false, originalBytes };
    }

    const encodedMime = blob.type === 'image/webp'
      ? 'image/webp'
      : blob.type === 'image/jpeg'
        ? 'image/jpeg'
        : null;

    if (!encodedMime) {
      return { file, compressed: false, originalBytes };
    }

    if (blob.size >= originalBytes && originalBytes <= FINANCE_RECEIPT_MAX_BYTES) {
      return { file, compressed: false, originalBytes };
    }

    const nextName = replaceReceiptFileExtension(file.name, encodedMime);
    const compressedFile = new File([blob], nextName, {
      type: encodedMime,
      lastModified: file.lastModified,
    });

    return {
      file: compressedFile,
      compressed: true,
      originalBytes,
    };
  } catch {
    return { file, compressed: false, originalBytes };
  }
}
