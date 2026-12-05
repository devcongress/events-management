import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Event } from '@/types';

const originalDirectory = process.cwd();
let testDirectory: string | undefined;

afterEach(async () => {
  process.chdir(originalDirectory);
  if (testDirectory) await rm(testDirectory, { recursive: true, force: true });
  vi.resetModules();
});

describe('mock event updates', () => {
  it('serializes guarded updates, rejects stale versions without writes, and accepts legacy updates', async () => {
    testDirectory = await mkdtemp(join(tmpdir(), 'event-update-test-'));
    process.chdir(testDirectory);
    vi.resetModules();
    const { createEvent, updateEvent } = await import('./events');
    const event = await createEvent({ name: 'Test event', event_date: '2030-01-01', schedule: [] } as unknown as Omit<Event, 'id' | 'created_at' | 'updated_at' | 'status'>);
    const [first, stale] = await Promise.all([
      updateEvent(event.id, { name: 'First' }, event.updated_at),
      updateEvent(event.id, { name: 'Stale' }, event.updated_at),
    ]);

    expect(first?.name).toBe('First');
    expect(stale).toBeUndefined();
    const before = await readFile(join(testDirectory, 'data/events.json'), 'utf8');

    expect(JSON.parse(before)[0].name).toBe('First');
    await expect(updateEvent(event.id, { name: 'Stale again' }, event.updated_at)).resolves.toBeUndefined();
    expect(await readFile(join(testDirectory, 'data/events.json'), 'utf8')).toBe(before);
    await expect(updateEvent(event.id, { name: 'Legacy' })).resolves.toEqual(expect.objectContaining({ name: 'Legacy' }));
  });
});
