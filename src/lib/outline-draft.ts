import { z } from 'zod';
import type { PublicMeetupScheduleItem } from '@/types';
import { safeHttpUrl } from '@/lib/safe-url';
import { canonicalizeSystemDesignSchedule } from '@/lib/system-design';

const envelope = z.object({
  version: z.literal(1),
  userId: z.string().min(1),
  resource: z.string().min(1),
  baseline: z.string(),
  draft: z.unknown(),
  pending: z.string().nullable(),
}).strict();

export type OutlineDraft<T> = { version: 1; userId: string; resource: string; baseline: string; draft: T; pending: string | null };

function key(userId: string, resource: string) {
  return `ems:outline:v1:${encodeURIComponent(userId)}:${encodeURIComponent(resource)}`;
}

export function readOutlineDraft<T>(userId: string, resource: string, schema: z.ZodType<T>): { draft: OutlineDraft<T> | null; available: boolean; token: string | null } {
  try {
    const raw = localStorage.getItem(key(userId, resource));

    if (raw === null) return { draft: null, available: true, token: null };
    let value: unknown;

    try {
      value = JSON.parse(raw);
    } catch {
      return { draft: null, available: true, token: raw };
    }
    const parsed = envelope.safeParse(value);

    if (!parsed.success || parsed.data.userId !== userId || parsed.data.resource !== resource) return { draft: null, available: true, token: raw };
    const content = schema.safeParse(parsed.data.draft);

    if (!content.success) return { draft: null, available: true, token: raw };

    return { draft: { ...parsed.data, draft: content.data }, available: true, token: raw };
  } catch {
    return { draft: null, available: false, token: null };
  }
}

export function writeOutlineDraft<T>(
  record: OutlineDraft<T>,
  expectedToken: string | null,
): { status: 'saved'; token: string } | { status: 'conflict' | 'unavailable' } {
  try {
    const storageKey = key(record.userId, record.resource);

    if (localStorage.getItem(storageKey) !== expectedToken) return { status: 'conflict' };
    const token = JSON.stringify(record);

    localStorage.setItem(storageKey, token);

    return { status: 'saved', token };
  } catch {
    return { status: 'unavailable' };
  }
}

export function removeOutlineDraft(userId: string, resource: string, expected?: string | null): boolean {
  try {
    if (expected !== undefined && localStorage.getItem(key(userId, resource)) !== expected) return false;
    localStorage.removeItem(key(userId, resource));

    return true;
  } catch {
    return false;
  }
}

export function outlineDraftToken(userId: string, resource: string): string | null {
  try {
    return localStorage.getItem(key(userId, resource));
  } catch {
    return null;
  }
}

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, stable(entry)]));
  }

  return value;
}

function pendingFieldMatches(pending: string | null, field: 'server' | 'draft', value: unknown): boolean {
  if (!pending) return false;
  try {
    const parsed = JSON.parse(pending) as Record<string, unknown>;

    if (!parsed || typeof parsed !== 'object' || !(field in parsed)) return false;

    return JSON.stringify(stable(parsed[field])) === JSON.stringify(stable(value));
  } catch {
    return false;
  }
}

export function pendingServerMatches(pending: string | null, server: unknown): boolean {
  return pendingFieldMatches(pending, 'server', server);
}

export function pendingDraftMatches(pending: string | null, draft: unknown): boolean {
  return pendingFieldMatches(pending, 'draft', draft);
}

export function pendingMatches(pending: string | null, server: unknown, draft: unknown): boolean {
  return pendingServerMatches(pending, server) && pendingDraftMatches(pending, draft);
}

/** Match the event API's schedule defaults and URL normalization for recovery. */
export function normalizeMeetupForRecovery(items: PublicMeetupScheduleItem[]) {
  let canonical = items.map((item) => ({ ...item, resources: item.resources ?? [] }));
  let previousLength: number;

  do {
    previousLength = canonical.length;
    canonical = canonicalizeSystemDesignSchedule(canonical);
  } while (canonical.length < previousLength);

  return canonical.map((item) => ({
    time: item.time,
    title: item.title,
    type: item.type,
    lead: item.lead ?? null,
    description: item.description ?? null,
    system_design_title: item.system_design_title ?? null,
    facilitators: item.facilitators?.filter((value) => value.trim()).map((value) => value.trim()).slice(0, 12),
    resources: (item.resources ?? []).flatMap((resource) => {
      const url = safeHttpUrl(resource.url);

      return url ? [{ title: resource.title?.trim() || 'Resource', url }] : [];
    }),
    shared_links: (item.shared_links ?? []).flatMap((link) => {
      const url = safeHttpUrl(link);

      return url ? [url] : [];
    }),
  }));
}
