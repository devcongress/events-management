import { describe, expect, it } from 'vitest';

import {
  assertMatchingSupabaseProject,
  createBackupStorageClient,
  isPathInside,
  isMissingSchemaDumpError,
  parseBackupArguments,
  parseBucketNames,
  safeStorageDestination,
} from './backup-supabase';

describe('Supabase backup safeguards', () => {
  it('parses preflight, skip-storage, inventory-output, and help without accepting unknown flags', () => {
    expect(parseBackupArguments(['--preflight'])).toEqual({ help: false, inventoryOutput: null, preflight: true, skipStorage: false });
    expect(parseBackupArguments(['--help'])).toEqual({ help: true, inventoryOutput: null, preflight: false, skipStorage: false });
    expect(parseBackupArguments(['--skip-storage', '--inventory-output=/tmp/inv.json'])).toEqual({
      help: false,
      inventoryOutput: '/tmp/inv.json',
      preflight: false,
      skipStorage: true,
    });
    expect(() => parseBackupArguments(['--execute'])).toThrow('Unknown argument');
  });

  it('backs up meetup and social-card buckets by default and rejects unsafe names', () => {
    expect(parseBucketNames(undefined)).toEqual(['meetup-media', 'annual-conference-social-cards']);
    expect(parseBucketNames('meetup-media, speaker-slides,meetup-media')).toEqual([
      'meetup-media',
      'speaker-slides',
    ]);
    expect(() => parseBucketNames('../private')).toThrow('Invalid Supabase Storage bucket name');
  });

  it('recognizes repository descendants without confusing sibling paths', () => {
    expect(isPathInside('/workspace/events', '/workspace/events/backups')).toBe(true);
    expect(isPathInside('/workspace/events', '/workspace/events-archive')).toBe(false);
    expect(isPathInside('/workspace/events', '/private/backups')).toBe(false);
  });

  it('keeps downloaded objects inside their bucket directory', () => {
    expect(safeStorageDestination('/private/backup/meetup-media', 'covers/event.webp'))
      .toBe('/private/backup/meetup-media/covers/event.webp');
    expect(() => safeStorageDestination('/private/backup/meetup-media', '../secret'))
      .toThrow('Unsafe Storage object path');
    expect(() => safeStorageDestination('/private/backup/meetup-media', 'covers//event.webp'))
      .toThrow('Unsafe Storage object path');
  });

  it('refuses to combine database and Storage data from different projects', () => {
    expect(() => assertMatchingSupabaseProject(
      new URL('https://projectone.supabase.co'),
      new URL('postgresql://postgres.projectone:password@aws-0-region.pooler.supabase.com/postgres'),
    )).not.toThrow();
    expect(() => assertMatchingSupabaseProject(
      new URL('https://projectone.supabase.co'),
      new URL('postgresql://postgres.projecttwo:password@aws-0-region.pooler.supabase.com/postgres'),
    )).toThrow('different Supabase projects');
  });

  it('recognizes only the expected absent migration-schema dump error', () => {
    expect(isMissingSchemaDumpError(new Error(
      'supabase failed with exit code 1: pg_dump: error: no matching schemas were found',
    ))).toBe(true);
    expect(isMissingSchemaDumpError(new Error('connection refused'))).toBe(false);
  });

  it('constructs the Storage client without a native WebSocket', () => {
    const originalWebSocket = globalThis.WebSocket;

    try {
      Object.defineProperty(globalThis, 'WebSocket', {
        configurable: true,
        value: undefined,
      });

      const client = createBackupStorageClient('https://example.supabase.co', 'service-role-key');

      expect(client.storage.from('meetup-media')).toBeDefined();
    } finally {
      Object.defineProperty(globalThis, 'WebSocket', {
        configurable: true,
        value: originalWebSocket,
      });
    }
  });
});
