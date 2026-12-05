import { describe, expect, it } from 'vitest';
import { isHeadshotSharePageUrl, safeHeadshotImageUrl, safePublicResourceUrl } from './safe-url';

describe('safePublicResourceUrl', () => {
  it.each([
    ['https://example.com/slides', 'https://example.com/slides'],
    [' https://github.com/devcongress/demo ', 'https://github.com/devcongress/demo'],
    ['https://fdroid.example/demo', 'https://fdroid.example/demo'],
  ])('accepts a public HTTPS resource: %s', (value, expected) => {
    expect(safePublicResourceUrl(value)).toBe(expected);
  });

  it.each([
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'http://example.com/slides',
    'https://user:password@example.com/slides',
    'https://localhost/slides',
    'https://127.0.0.1/slides',
    'https://10.0.0.4/slides',
  ])('rejects an unsafe presenter resource: %s', (value) => {
    expect(safePublicResourceUrl(value)).toBeNull();
  });
});

describe('safeHeadshotImageUrl', () => {
  it.each([
    ['https://cdn.example.com/headshots/speaker.jpg', 'https://cdn.example.com/headshots/speaker.jpg'],
    ['https://www.dropbox.com/s/abc/photo.jpg?raw=1', 'https://www.dropbox.com/s/abc/photo.jpg?raw=1'],
  ])('accepts direct HTTPS headshot links: %s', (value, expected) => {
    expect(safeHeadshotImageUrl(value)).toBe(expected);
    expect(isHeadshotSharePageUrl(value)).toBe(false);
  });

  it.each([
    'https://drive.google.com/file/d/1h-uSqTGGbbgo5PMWMnSRP0f8UQZ4Zs4Y/view?usp=sharing',
    'https://drive.google.com/uc?export=view&id=1h-uSqTGGbbgo5PMWMnSRP0f8UQZ4Zs4Y',
    'https://docs.google.com/presentation/d/123/edit',
    'https://www.dropbox.com/s/abc/photo.jpg?dl=0',
    'https://1drv.ms/i/s!abc',
    'https://onedrive.live.com/?id=123',
    'https://share.icloud.com/photos/123',
    'https://photos.app.goo.gl/abc',
  ])('rejects cloud viewer or non-embeddable share pages: %s', (value) => {
    expect(safeHeadshotImageUrl(value)).toBeNull();
    expect(isHeadshotSharePageUrl(value)).toBe(true);
  });
});
