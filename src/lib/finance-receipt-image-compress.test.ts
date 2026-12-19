import { describe, expect, it } from 'vitest';
import {
  compressFinanceReceiptImage,
  computeReceiptResizeDimensions,
  replaceReceiptFileExtension,
} from './finance-receipt-image-compress';

describe('finance receipt image compression helpers', () => {
  it('keeps dimensions within the 2000px edge limit while preserving aspect ratio', () => {
    expect(computeReceiptResizeDimensions(1200, 900)).toEqual({
      width: 1200,
      height: 900,
      resized: false,
    });

    expect(computeReceiptResizeDimensions(4000, 3000)).toEqual({
      width: 2000,
      height: 1500,
      resized: true,
    });

    expect(computeReceiptResizeDimensions(3000, 6000)).toEqual({
      width: 1000,
      height: 2000,
      resized: true,
    });
  });

  it('updates file extensions cleanly when re-encoding images', () => {
    expect(replaceReceiptFileExtension('momo-slip.PNG', 'image/jpeg')).toBe('momo-slip.jpg');
    expect(replaceReceiptFileExtension('photo.jpeg', 'image/jpeg')).toBe('photo.jpg');
    expect(replaceReceiptFileExtension('scan.webp', 'image/webp')).toBe('scan.webp');
    expect(replaceReceiptFileExtension('receipt', 'image/jpeg')).toBe('receipt.jpg');
  });

  it('leaves PDF receipts untouched', async () => {
    const pdf = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], 'invoice.pdf', {
      type: 'application/pdf',
    });

    const result = await compressFinanceReceiptImage(pdf);

    expect(result.compressed).toBe(false);
    expect(result.file).toBe(pdf);
    expect(result.originalBytes).toBe(pdf.size);
  });
});
