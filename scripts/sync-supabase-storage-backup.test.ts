import { describe, expect, it } from 'vitest';
import {
  buildMirroredStorageObjectKey,
  isSupportedBackupAgeRecipient,
  parseSyncStorageArguments,
  planIncrementalStorageDownloads,
  storageMirrorRootPrefix,
} from './sync-supabase-storage-backup';

describe('incremental Supabase Storage R2 mirror', () => {
  it('parses CLI arguments and enforces restore prerequisites', () => {
    expect(parseSyncStorageArguments([])).toEqual({
      dryRun: false,
      help: false,
      identityFile: null,
      inventoryFile: null,
      restoreTo: null,
    });
    expect(parseSyncStorageArguments(['--dry-run', '--inventory-file=/tmp/inv.json'])).toEqual({
      dryRun: true,
      help: false,
      identityFile: null,
      inventoryFile: '/tmp/inv.json',
      restoreTo: null,
    });
    expect(parseSyncStorageArguments([
      '--restore-to=/private/restore',
      '--identity=/private/key.txt',
      '--inventory-file=/private/inv.json',
    ])).toEqual({
      dryRun: false,
      help: false,
      identityFile: '/private/key.txt',
      inventoryFile: '/private/inv.json',
      restoreTo: '/private/restore',
    });
    expect(() => parseSyncStorageArguments(['--restore-to=/private/restore'])).toThrow('--identity');
    expect(() => parseSyncStorageArguments(['--force'])).toThrow('Unknown argument');
  });

  it('accepts age1, post-quantum age1pq1, and ssh public recipients matching backup-supabase.ts', () => {
    expect(isSupportedBackupAgeRecipient('age1ql3z7hjy54pw3hyww5ayyfg7zqgvc7w3j2elw8zmrj2kg5sfn9aqmcac8p')).toBe(true);
    expect(isSupportedBackupAgeRecipient('age1pq1examplepostquantumrecipient')).toBe(true);
    expect(isSupportedBackupAgeRecipient('ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExample')).toBe(true);
    expect(isSupportedBackupAgeRecipient('invalid-recipient')).toBe(false);
  });

  it('uses a sibling -storage R2 prefix and encodes id, size, and updatedAt into the version stamp', () => {
    expect(storageMirrorRootPrefix('events-management/supabase')).toBe('events-management/supabase-storage');

    const first = buildMirroredStorageObjectKey('events-management/supabase', 'meetup-media', {
      id: '11111111-2222-4333-8444-555555555555',
      path: 'events/september/covers/abc.webp',
      size: 80_000,
      updatedAt: '2026-12-10T00:00:00Z',
    });
    const upsertedSameId = buildMirroredStorageObjectKey('events-management/supabase', 'meetup-media', {
      id: '11111111-2222-4333-8444-555555555555',
      path: 'events/september/covers/abc.webp',
      size: 92_000,
      updatedAt: '2026-12-12T00:00:00Z',
    });

    expect(first).toMatch(
      /^events-management\/supabase-storage\/meetup-media\/events\/september\/covers\/abc\.webp--[a-f0-9]{20}\.age$/,
    );
    expect(upsertedSameId).not.toBe(first);

    expect(() => buildMirroredStorageObjectKey('events-management/supabase', 'meetup-media', {
      id: 'id-1',
      path: '../secret.png',
      size: 10,
      updatedAt: null,
    })).toThrow('Unsafe Storage object path');
    expect(() => buildMirroredStorageObjectKey('events-management/supabase', '../bucket', {
      id: 'id-1',
      path: 'cover.png',
      size: 10,
      updatedAt: null,
    })).toThrow('Invalid Storage bucket name');
    expect(() => buildMirroredStorageObjectKey('events-management/supabase', 'meetup-media', {
      id: 'bad/id',
      path: 'cover.png',
      size: 10,
      updatedAt: null,
    })).toThrow('Invalid Supabase Storage object ID');
  });

  it('skips unchanged objects and selects both new objects and in-place upserts with changed size or updatedAt', () => {
    const unchanged = { id: 'obj-1', path: 'cards/card-a/photo-1.webp', size: 80_000, updatedAt: '2026-12-10T00:00:00Z' };
    const replacedInPlace = { id: 'obj-2', path: 'cards/card-b/photo-2.webp', size: 75_000, updatedAt: '2026-12-12T01:00:00Z' };
    const previousVersion = { id: 'obj-2', path: 'cards/card-b/photo-2.webp', size: 70_000, updatedAt: '2026-12-10T00:00:00Z' };

    const existing = new Set([
      buildMirroredStorageObjectKey('events-management/supabase', 'annual-conference-social-cards', unchanged),
      buildMirroredStorageObjectKey('events-management/supabase', 'annual-conference-social-cards', previousVersion),
    ]);

    const pending = planIncrementalStorageDownloads(
      [unchanged, replacedInPlace],
      existing,
      'events-management/supabase',
      'annual-conference-social-cards',
    );

    expect(pending).toHaveLength(1);
    expect(pending[0]?.entry).toEqual(replacedInPlace);
  });
});
