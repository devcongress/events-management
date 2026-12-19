export const FINANCE_RECEIPT_BUCKET = 'annual-conference-finance-receipts';

export const FINANCE_RECEIPT_MAX_BYTES = 8 * 1024 * 1024; // 8 MiB

export const FINANCE_RECEIPT_MAX_BATCH_FILES = 7;

export const FINANCE_RECEIPT_ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export type FinanceReceiptMimeType = typeof FINANCE_RECEIPT_ALLOWED_MIME_TYPES[number];

export interface AnnualConferenceFinanceReceipt {
  id: string;
  edition_id: string;
  entry_id: string | null;
  file_name: string;
  content_type: FinanceReceiptMimeType;
  size_bytes: number;
  uploaded_by_email: string;
  notes: string | null;
  created_at: string;
}

const EXTENSION_MIME_MAP: Record<string, FinanceReceiptMimeType> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
};

export function financeReceiptExtension(fileName: string): string | null {
  const match = fileName.trim().toLowerCase().match(/\.(jpe?g|png|webp|pdf)$/);

  return match ? match[1] : null;
}

export function isFinanceReceiptImageType(contentType: string): boolean {
  return contentType === 'image/jpeg' || contentType === 'image/png' || contentType === 'image/webp';
}

export function financeReceiptTypeBadge(contentType: FinanceReceiptMimeType): string {
  if (contentType === 'image/jpeg') return 'JPG';
  if (contentType === 'image/png') return 'PNG';
  if (contentType === 'image/webp') return 'WEBP';

  return 'PDF';
}

export function sanitizeFinanceReceiptFileName(raw: string): string {
  const cleaned = raw
    .replace(/[\x00-\x1f\x7f/\\]/g, '_')
    .trim();

  if (!cleaned) return 'receipt';

  return cleaned.length > 160 ? cleaned.slice(-160) : cleaned;
}

export function formatFinanceReceiptSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;

  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 2 : 1)} MB`;
}

export function validateFinanceReceiptFileMeta(file: {
  name: string;
  type: string;
  size: number;
}): { ok: true; contentType: FinanceReceiptMimeType } | { ok: false; error: string } {
  const extension = financeReceiptExtension(file.name);

  if (!extension) {
    return { ok: false, error: 'Use a JPG, PNG, WebP, or PDF receipt file.' };
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, error: 'Receipt file cannot be empty.' };
  }

  if (file.size > FINANCE_RECEIPT_MAX_BYTES) {
    return { ok: false, error: 'Receipt file must be 8 MB or smaller.' };
  }

  const expectedMime = EXTENSION_MIME_MAP[extension];

  if (file.type && file.type !== expectedMime && file.type !== 'application/octet-stream') {
    // Allow image/jpg alias used by some mobile browsers.
    if (!(expectedMime === 'image/jpeg' && file.type === 'image/jpg')) {
      return { ok: false, error: 'File type does not match its extension. Use JPG, PNG, WebP, or PDF.' };
    }
  }

  return { ok: true, contentType: expectedMime };
}

function startsWithBytes(bytes: Uint8Array, signature: readonly number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false;

  return signature.every((byte, idx) => bytes[offset + idx] === byte);
}

/**
 * Inspect file magic bytes on the server so spoofed extensions or MIME headers are rejected.
 */
export function validateFinanceReceiptBytes(
  fileName: string,
  mimeType: string,
  bytes: Uint8Array,
): FinanceReceiptMimeType | null {
  const meta = validateFinanceReceiptFileMeta({
    name: fileName,
    type: mimeType,
    size: bytes.byteLength,
  });

  if (!meta.ok) return null;

  const expected = meta.contentType;

  if (expected === 'application/pdf' && startsWithBytes(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    return 'application/pdf';
  }

  if (expected === 'image/jpeg' && startsWithBytes(bytes, [0xff, 0xd8, 0xff])) {
    return 'image/jpeg';
  }

  if (expected === 'image/png' && startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'image/png';
  }

  if (
    expected === 'image/webp'
    && startsWithBytes(bytes, [0x52, 0x49, 0x46, 0x46], 0)
    && startsWithBytes(bytes, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return 'image/webp';
  }

  return null;
}
