import { randomUUID } from 'node:crypto';
import type { Context } from 'hono';
import {
  inferWebsiteResourceKind,
  normalizeOptionalResourceText,
  normalizeWebsiteResourceUrl,
  type OrganizerWebsiteResource,
  type PublicWebsiteResource,
  type StoredWebsiteResource,
  type WebsiteResourceKind,
} from '@/lib/annual-conference-website-resources';
import { readData, updateData } from '@/lib/mock-db';
import { getSupabaseAdminClient, isSupabaseRuntimeEnabled } from '@/lib/supabase/server';

const RESOURCES_MOCK_FILE = 'annual-conference-website-resources';

export class WebsiteResourceError extends Error {
  readonly status: 400 | 404 | 409 | 503;

  readonly details?: Record<string, unknown>;

  constructor(status: 400 | 404 | 409 | 503, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

function sortStoredResources(rows: StoredWebsiteResource[]): StoredWebsiteResource[] {
  return [...rows].sort((left, right) => {
    if (left.featured !== right.featured) return left.featured ? -1 : 1;
    if (left.sort_order !== right.sort_order) return left.sort_order - right.sort_order;

    return left.id.localeCompare(right.id, 'en');
  });
}

export function projectPublicWebsiteResource(row: StoredWebsiteResource): PublicWebsiteResource {
  return {
    id: row.id,
    title: row.title.trim(),
    description: row.description,
    url: row.url,
    kind: row.kind,
    category: row.category,
    featured: row.featured,
    sortOrder: row.sort_order,
    updatedAt: row.updated_at,
  };
}

export function projectOrganizerWebsiteResource(row: StoredWebsiteResource): OrganizerWebsiteResource {
  return {
    ...projectPublicWebsiteResource(row),
    published: row.published,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

export function createAnnualConferenceWebsiteResourcesRepository(c?: Context) {
  const remote = isSupabaseRuntimeEnabled(c);

  async function listRaw(editionId: string): Promise<StoredWebsiteResource[]> {
    if (!remote) {
      const rows = (await readData<StoredWebsiteResource>(RESOURCES_MOCK_FILE))
        .filter((item) => item.edition_id === editionId);

      return sortStoredResources(rows);
    }

    const result = await getSupabaseAdminClient(c)
      .from('annual_conference_website_resources' as never)
      .select('*')
      .eq('edition_id', editionId)
      .order('featured', { ascending: false })
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true }) as unknown as {
        data: StoredWebsiteResource[] | null;
        error: { message: string } | null;
      };

    if (result.error) throw new Error(result.error.message);

    return sortStoredResources(result.data ?? []);
  }

  async function listPublished(editionId: string): Promise<StoredWebsiteResource[]> {
    if (!remote) {
      const rows = await listRaw(editionId);

      return rows.filter((row) => row.published === true);
    }

    const result = await getSupabaseAdminClient(c)
      .from('annual_conference_website_resources' as never)
      .select('*')
      .eq('edition_id', editionId)
      .eq('published', true)
      .order('featured', { ascending: false })
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true }) as unknown as {
        data: StoredWebsiteResource[] | null;
        error: { message: string } | null;
      };

    if (result.error) throw new Error(result.error.message);

    return sortStoredResources((result.data ?? []).filter((row) => row.published === true));
  }

  async function getById(editionId: string, resourceId: string): Promise<StoredWebsiteResource | null> {
    const rows = await listRaw(editionId);

    return rows.find((row) => row.id === resourceId) ?? null;
  }

  return {
    listRaw,
    listPublished,
    getById,

    async create(input: {
      editionId: string;
      title: string;
      description?: string | null;
      url: string;
      kind?: WebsiteResourceKind;
      category?: string | null;
      featured?: boolean;
      published?: boolean;
      actor: string;
    }): Promise<StoredWebsiteResource> {
      let url: string;

      try {
        url = normalizeWebsiteResourceUrl(input.url);
      } catch (error) {
        throw new WebsiteResourceError(400, error instanceof Error ? error.message : 'Check the resource URL.');
      }

      const kind = input.kind ?? inferWebsiteResourceKind(url);
      const rows = await listRaw(input.editionId);
      const nextSortOrder = rows.reduce((max, row) => Math.max(max, row.sort_order), -1) + 1;
      const now = new Date().toISOString();
      const nextRow: StoredWebsiteResource = {
        id: randomUUID(),
        edition_id: input.editionId,
        title: input.title.trim(),
        description: normalizeOptionalResourceText(input.description),
        url,
        kind,
        category: normalizeOptionalResourceText(input.category),
        featured: input.featured ?? false,
        published: input.published ?? true,
        sort_order: nextSortOrder,
        created_by: input.actor,
        created_at: now,
        updated_at: now,
      };

      if (!remote) {
        await updateData<StoredWebsiteResource, void>(RESOURCES_MOCK_FILE, (items) => ({
          data: [...items, nextRow],
          result: undefined,
        }));

        return nextRow;
      }

      const insert = await getSupabaseAdminClient(c)
        .from('annual_conference_website_resources' as never)
        .insert(nextRow as never)
        .select('*')
        .single() as unknown as { data: StoredWebsiteResource | null; error: { message: string } | null };

      if (insert.error || !insert.data) {
        throw new WebsiteResourceError(503, 'Unable to create resource.');
      }

      return insert.data;
    },

    async update(input: {
      editionId: string;
      resourceId: string;
      title?: string;
      description?: string | null;
      url?: string;
      kind?: WebsiteResourceKind;
      category?: string | null;
      featured?: boolean;
      published?: boolean;
    }): Promise<StoredWebsiteResource> {
      const existing = await getById(input.editionId, input.resourceId);

      if (!existing) throw new WebsiteResourceError(404, 'Resource not found.');

      let nextUrl = existing.url;

      if (input.url !== undefined) {
        try {
          nextUrl = normalizeWebsiteResourceUrl(input.url);
        } catch (error) {
          throw new WebsiteResourceError(400, error instanceof Error ? error.message : 'Check the resource URL.');
        }
      }

      const now = new Date().toISOString();
      const patch = {
        title: input.title !== undefined ? input.title.trim() : existing.title,
        description: input.description !== undefined ? normalizeOptionalResourceText(input.description) : existing.description,
        url: nextUrl,
        kind: input.kind ?? existing.kind,
        category: input.category !== undefined ? normalizeOptionalResourceText(input.category) : existing.category,
        featured: input.featured ?? existing.featured,
        published: input.published ?? existing.published,
        updated_at: now,
      };

      if (!remote) {
        const updated = await updateData<StoredWebsiteResource, StoredWebsiteResource | null>(RESOURCES_MOCK_FILE, (items) => {
          const target = items.find((item) => item.edition_id === input.editionId && item.id === input.resourceId);

          if (!target) return { data: items, result: null };
          const next = { ...target, ...patch };

          return {
            data: items.map((item) => (item.edition_id === input.editionId && item.id === input.resourceId ? next : item)),
            result: next,
          };
        });

        if (!updated) throw new WebsiteResourceError(404, 'Resource not found.');

        return updated;
      }

      const result = await getSupabaseAdminClient(c)
        .from('annual_conference_website_resources' as never)
        .update(patch as never)
        .eq('edition_id', input.editionId)
        .eq('id', input.resourceId)
        .select('*')
        .maybeSingle() as unknown as { data: StoredWebsiteResource | null; error: { message: string } | null };

      if (result.error) throw new Error(result.error.message);
      if (!result.data) throw new WebsiteResourceError(404, 'Resource not found.');

      return result.data;
    },

    async reorder(input: {
      editionId: string;
      orderedIds: string[];
    }): Promise<StoredWebsiteResource[]> {
      const rows = await listRaw(input.editionId);

      if (
        rows.length !== input.orderedIds.length
        || rows.some((row) => !input.orderedIds.includes(row.id))
      ) {
        throw new WebsiteResourceError(409, 'The resources list changed. Refresh and try reordering again.');
      }

      const orderById = new Map(input.orderedIds.map((id, index) => [id, index]));
      const now = new Date().toISOString();

      if (!remote) {
        await updateData<StoredWebsiteResource, void>(RESOURCES_MOCK_FILE, (items) => ({
          data: items.map((item) => {
            if (item.edition_id !== input.editionId) return item;
            const nextOrder = orderById.get(item.id);

            return nextOrder === undefined
              ? item
              : { ...item, sort_order: nextOrder, updated_at: now };
          }),
          result: undefined,
        }));

        return listRaw(input.editionId);
      }

      const client = getSupabaseAdminClient(c);

      for (const [id, sortOrder] of orderById.entries()) {
        const update = await client
          .from('annual_conference_website_resources' as never)
          .update({ sort_order: sortOrder, updated_at: now } as never)
          .eq('edition_id', input.editionId)
          .eq('id', id);

        if (update.error) throw new Error(update.error.message);
      }

      return listRaw(input.editionId);
    },

    async remove(input: {
      editionId: string;
      resourceId: string;
    }): Promise<void> {
      const existing = await getById(input.editionId, input.resourceId);

      if (!existing) throw new WebsiteResourceError(404, 'Resource not found.');

      if (!remote) {
        await updateData<StoredWebsiteResource, void>(RESOURCES_MOCK_FILE, (items) => ({
          data: items.filter((item) => !(item.edition_id === input.editionId && item.id === input.resourceId)),
          result: undefined,
        }));

        return;
      }

      const deletion = await getSupabaseAdminClient(c)
        .from('annual_conference_website_resources' as never)
        .delete()
        .eq('edition_id', input.editionId)
        .eq('id', input.resourceId);

      if (deletion.error) throw new Error(deletion.error.message);
    },
  };
}
