import { describe, expect, it } from 'vitest';
import {
  FINANCE_RECEIPT_MAX_BATCH_FILES,
  FINANCE_RECEIPT_MAX_BYTES,
  financeReceiptTypeBadge,
  formatFinanceReceiptSize,
  sanitizeFinanceReceiptFileName,
  validateFinanceReceiptBytes,
  validateFinanceReceiptFileMeta,
} from './annual-conference-finance-receipts';

describe('annual conference finance receipts validation', () => {
  it('enforces the 8 MiB per-file limit and 7-file batch cap', () => {
    expect(FINANCE_RECEIPT_MAX_BYTES).toBe(8 * 1024 * 1024);
    expect(FINANCE_RECEIPT_MAX_BATCH_FILES).toBe(7);

    expect(validateFinanceReceiptFileMeta({
      name: 'venue-receipt.pdf',
      type: 'application/pdf',
      size: FINANCE_RECEIPT_MAX_BYTES,
    })).toEqual({ ok: true, contentType: 'application/pdf' });

    expect(validateFinanceReceiptFileMeta({
      name: 'huge.pdf',
      type: 'application/pdf',
      size: FINANCE_RECEIPT_MAX_BYTES + 1,
    }).ok).toBe(false);

    expect(validateFinanceReceiptFileMeta({
      name: 'empty.png',
      type: 'image/png',
      size: 0,
    }).ok).toBe(false);
  });

  it('validates magic bytes for PDF, JPEG, PNG, and WebP and rejects spoofed files', () => {
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const webp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46,
      0x10, 0x00, 0x00, 0x00,
      0x57, 0x45, 0x42, 0x50,
    ]);
    const html = new TextEncoder().encode('<script>alert(1)</script>');

    expect(validateFinanceReceiptBytes('invoice.pdf', 'application/pdf', pdf)).toBe('application/pdf');
    expect(validateFinanceReceiptBytes('momo.JPG', 'image/jpeg', jpg)).toBe('image/jpeg');
    expect(validateFinanceReceiptBytes('momo.jpg', 'image/jpg', jpg)).toBe('image/jpeg');
    expect(validateFinanceReceiptBytes('slip.png', 'image/png', png)).toBe('image/png');
    expect(validateFinanceReceiptBytes('photo.webp', 'image/webp', webp)).toBe('image/webp');

    expect(validateFinanceReceiptBytes('spoofed.pdf', 'application/pdf', html)).toBeNull();
    expect(validateFinanceReceiptBytes('spoofed.png', 'image/png', jpg)).toBeNull();
    expect(validateFinanceReceiptBytes('vector.svg', 'image/svg+xml', html)).toBeNull();
  });

  it('sanitizes filenames, formats byte sizes, and returns crisp type badges', () => {
    expect(sanitizeFinanceReceiptFileName('../evil/path\\receipt\n01.pdf')).toBe('.._evil_path_receipt_01.pdf');
    expect(formatFinanceReceiptSize(512)).toBe('512 B');
    expect(formatFinanceReceiptSize(2048)).toBe('2.0 KB');
    expect(formatFinanceReceiptSize(2.5 * 1024 * 1024)).toBe('2.50 MB');
    expect(financeReceiptTypeBadge('image/jpeg')).toBe('JPG');
    expect(financeReceiptTypeBadge('image/png')).toBe('PNG');
    expect(financeReceiptTypeBadge('image/webp')).toBe('WEBP');
    expect(financeReceiptTypeBadge('application/pdf')).toBe('PDF');
  });
});
