import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { normalizeMeetupForRecovery, pendingDraftMatches, pendingMatches, pendingServerMatches, readOutlineDraft, removeOutlineDraft, writeOutlineDraft } from './outline-draft';
import type { PublicMeetupScheduleItem } from '@/types';

const schema = z.object({ rows: z.array(z.string()) }).strict();
const record = { version: 1 as const, userId: 'one', resource: 'event:123', baseline: 'old', draft: { rows: [''] }, pending: null as string | null };

describe('outline draft storage', () => {
  beforeEach(() => {
    const data = new Map<string, string>();

    vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value), removeItem: (key: string) => data.delete(key) });
  });

  it('isolates users and resources and returns the exact saved token', () => {
    const saved = writeOutlineDraft(record, null);

    expect(saved).toEqual({ status: 'saved', token: JSON.stringify(record) });
    expect(readOutlineDraft('one', 'event:123', schema)).toEqual({ draft: record, available: true, token: JSON.stringify(record) });
    expect(readOutlineDraft('two', 'event:123', schema).draft).toBeNull();
    expect(readOutlineDraft('one', 'event:456', schema).draft).toBeNull();
  });

  it('prevents stale tabs from overwriting or removing newer drafts, including pending mutations', () => {
    const initial = writeOutlineDraft(record, null);

    if (initial.status !== 'saved') throw new Error('expected saved draft');
    const tokenA = initial.token;
    const tokenB = readOutlineDraft('one', 'event:123', schema).token;
    const pending = JSON.stringify({ server: { rows: ['sent'] }, draft: { rows: ['sent'] } });
    const newer = { ...record, draft: { rows: ['newer'] }, pending };
    const savedB = writeOutlineDraft(newer, tokenB);

    expect(savedB).toEqual({ status: 'saved', token: JSON.stringify(newer) });
    expect(writeOutlineDraft({ ...record, draft: { rows: ['stale'] } }, tokenA)).toEqual({ status: 'conflict' });
    expect(removeOutlineDraft('one', 'event:123', tokenA)).toBe(false);
    expect(readOutlineDraft('one', 'event:123', schema).draft).toEqual(newer);
    expect(removeOutlineDraft('one', 'event:123', JSON.stringify(newer))).toBe(true);
    expect(writeOutlineDraft(record, tokenA)).toEqual({ status: 'conflict' });
    expect(readOutlineDraft('one', 'event:123', schema).draft).toBeNull();
  });

  it('matches pending server and draft independently while preserving array order', () => {
    const pending = JSON.stringify({ server: { rows: [{ a: 1, b: 2 }, { a: 3 }] }, draft: { rows: ['x'] } });
    const server = { rows: [{ b: 2, a: 1 }, { a: 3 }] };

    expect(pendingMatches(pending, server, { rows: ['x'] })).toBe(true);
    expect(pendingServerMatches(pending, server)).toBe(true);
    expect(pendingDraftMatches(pending, { rows: ['new'] })).toBe(false);
    expect(pendingServerMatches(pending, { rows: [{ a: 3 }, { a: 1, b: 2 }] })).toBe(false);
    expect(pendingDraftMatches('{}', undefined)).toBe(false);
  });

  it('normalizes defaults and URLs and remains stable for multiple System Design rows', () => {
    const marker: PublicMeetupScheduleItem = {
      time: 'TBD', title: 'System Design', type: 'talk', lead: null, resources: [],
    };
    const explicit: PublicMeetupScheduleItem = {
      time: 'TBD',
      title: 'Scenario',
      type: 'system_design',
      lead: null,
      resources: [{ title: ' Slides ', url: 'https://example.com' }, { title: '', url: 'javascript:alert(1)' }],
      shared_links: ['https://example.org', 'bad'],
    };
    const normalized = normalizeMeetupForRecovery([marker, explicit, { ...explicit, title: 'Second scenario' }]);

    expect(normalizeMeetupForRecovery(normalized)).toEqual(normalized);
    expect(normalized[0].resources).toEqual([{ title: 'Slides', url: 'https://example.com/' }]);
    expect(normalized[0].shared_links).toEqual([]);
  });

  it('rejects malformed drafts, retains their token, and reports unavailable storage', () => {
    const invalid = writeOutlineDraft({ ...record, draft: { rows: [3] } }, null);

    expect(invalid.status).toBe('saved');
    expect(readOutlineDraft('one', 'event:123', schema)).toEqual({ draft: null, available: true, token: JSON.stringify({ ...record, draft: { rows: [3] } }) });
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    expect(readOutlineDraft('one', 'event:123', schema).available).toBe(false);
    expect(writeOutlineDraft(record, null)).toEqual({ status: 'unavailable' });
  });
});
