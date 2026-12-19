import { describe, expect, it } from 'vitest';
import { buildXlsxWorkbook } from './xlsx';

function readZipEntries(bytes: Uint8Array): Record<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const entries: Record<string, string> = {};
  let offset = 0;

  while (offset + 4 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const compressedSize = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength));

    entries[name] = decoder.decode(bytes.subarray(dataStart, dataStart + compressedSize));
    offset = dataStart + compressedSize;
  }

  return entries;
}

describe('buildXlsxWorkbook', () => {
  it('builds a valid OOXML xlsx archive with escaped inline string cells', () => {
    const bytes = buildXlsxWorkbook({
      sheetName: 'DevCon 2026: Attendees*',
      headers: ['Attendee Name', 'Email'],
      rows: [
        ['Ada & Grace <VIP>', 'ada@example.test'],
        ['=CMD()', 'safe@example.test'],
      ],
    });

    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);

    const entries = readZipEntries(bytes);

    expect(Object.keys(entries).sort()).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/workbook.xml',
      'xl/worksheets/sheet1.xml',
    ]);
    expect(entries['xl/workbook.xml']).toContain('name="DevCon 2026  Attendees"');
    expect(entries['xl/worksheets/sheet1.xml']).toContain('Ada &amp; Grace &lt;VIP&gt;');
    expect(entries['xl/worksheets/sheet1.xml']).toContain('t="inlineStr"');
    expect(entries['xl/worksheets/sheet1.xml']).toContain('=CMD()');
  });
});
