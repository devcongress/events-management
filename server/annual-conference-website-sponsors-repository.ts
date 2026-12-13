import { createHash, randomUUID } from 'node:crypto';
import type { Context } from 'hono';
import { DEVCON26_SOCIAL_CARD_BUCKET } from '@/lib/annual-conference-social-cards';
import {
  DEVCON26_INITIAL_WEBSITE_SPONSORS,
  WEBSITE_SPONSOR_CATEGORIES,
  normalizeWebsiteSponsorBackgroundColor,
  normalizeWebsiteSponsorSeedLogoUrl,
  normalizeWebsiteSponsorUrl,
  slugifyWebsiteSponsorId,
  type OrganizerWebsiteSponsor,
  type PublicWebsiteSponsor,
  type StoredWebsiteSponsor,
  type WebsiteSponsorCategory,
} from '@/lib/annual-conference-website-sponsors';
import { readData, updateData } from '@/lib/mock-db';
import { getSupabaseAdminClient, isSupabaseRuntimeEnabled } from '@/lib/supabase/server';
import { createAnnualConferenceProgrammeRepository } from '@/server/annual-conference-programme-repository';
import { downloadCachedStorageObject, evictCachedStorageObject } from '@/server/http/storage-edge-cache';

const SPONSORS_MOCK_FILE = 'annual-conference-website-sponsors';
const SEEDED_EDITIONS_MOCK_FILE = 'annual-conference-website-sponsors-seeded';
const LOGOS_MOCK_FILE = 'annual-conference-website-sponsor-logos';

export const MAX_WEBSITE_SPONSOR_LOGO_BYTES = 2 * 1024 * 1024;
export const PUBLIC_WEBSITE_SPONSORS_PATH = '/api/public/annual-conference/2026/sponsors';

type MockSeededEdition = { edition_id: string; seeded_at: string };
type MockLogoBlob = { path: string; type: string; data: string };

export class WebsiteSponsorError extends Error {
  readonly status: 400 | 404 | 409 | 503;

  readonly details?: Record<string, unknown>;

  constructor(status: 400 | 404 | 409 | 503, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function sniffWebsiteSponsorLogoType(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte)) {
    return 'image/png';
  }

  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.slice(start, end));

  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') {
    return 'image/webp';
  }
  if (bytes.length >= 16 && ascii(4, 8) === 'ftyp' && ['avif', 'avis'].includes(ascii(8, 12))) {
    return 'image/avif';
  }

  return null;
}

export function websiteSponsorLogoVersion(
  sponsor: Pick<StoredWebsiteSponsor, 'logo_storage_path' | 'logo_revision'>,
): string | null {
  if (!sponsor.logo_storage_path) return null;

  return createHash('sha256')
    .update(`${sponsor.logo_storage_path}:${sponsor.logo_revision}`)
    .digest('base64url')
    .slice(0, 16);
}

function categoryOrderIndex(category: WebsiteSponsorCategory): number {
  return WEBSITE_SPONSOR_CATEGORIES.indexOf(category);
}

function sortStoredSponsors(rows: StoredWebsiteSponsor[]): StoredWebsiteSponsor[] {
  return [...rows].sort((left, right) => {
    const categoryDiff = categoryOrderIndex(left.category) - categoryOrderIndex(right.category);

    if (categoryDiff !== 0) return categoryDiff;
    if (left.sort_order !== right.sort_order) return left.sort_order - right.sort_order;

    return left.id.localeCompare(right.id, 'en');
  });
}

export function projectPublicWebsiteSponsor(
  row: StoredWebsiteSponsor,
  apiOrigin: string,
): PublicWebsiteSponsor | null {
  const version = websiteSponsorLogoVersion(row);
  const logoUrl = version
    ? `${apiOrigin}${PUBLIC_WEBSITE_SPONSORS_PATH}/${encodeURIComponent(row.id)}/logo?v=${encodeURIComponent(version)}`
    : row.seed_logo_url;

  if (!logoUrl) return null;

  return {
    id: row.id,
    category: row.category,
    name: row.name.trim(),
    url: row.website_url,
    backgroundColor: row.background_color,
    logoUrl,
    logoVersion: version,
  };
}

export function projectOrganizerWebsiteSponsor(
  row: StoredWebsiteSponsor,
  apiOrigin: string,
  websiteOrigin: string,
): OrganizerWebsiteSponsor | null {
  const projected = projectPublicWebsiteSponsor(row, apiOrigin);

  if (!projected) return null;

  const previewLogoUrl = !projected.logoVersion && projected.logoUrl.startsWith('/')
    ? `${websiteOrigin}${projected.logoUrl}`
    : projected.logoUrl;

  return {
    ...projected,
    logoUrl: previewLogoUrl,
    seedLogoUrl: row.seed_logo_url,
    hasUploadedLogo: Boolean(row.logo_storage_path),
    sortOrder: row.sort_order,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  };
}

function buildSeedRows(editionId: string, now = new Date().toISOString()): StoredWebsiteSponsor[] {
  return DEVCON26_INITIAL_WEBSITE_SPONSORS.map((seed) => ({
    edition_id: editionId,
    id: seed.id,
    category: seed.category,
    name: seed.name,
    website_url: seed.website_url,
    background_color: seed.background_color,
    seed_logo_url: seed.seed_logo_url,
    logo_storage_path: null,
    logo_revision: 0,
    sort_order: seed.sort_order,
    created_at: now,
    updated_at: now,
    updated_by: 'system-seed',
  }));
}

async function validateUploadedLogo(file: File): Promise<{ bytes: Uint8Array; contentType: string }> {
  if (file.size === 0) {
    throw new WebsiteSponsorError(400, 'Choose a non-empty logo image.');
  }
  if (file.size > MAX_WEBSITE_SPONSOR_LOGO_BYTES) {
    throw new WebsiteSponsorError(400, 'Logo image must be 2 MB or smaller.');
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const contentType = sniffWebsiteSponsorLogoType(bytes);

  if (!contentType) {
    throw new WebsiteSponsorError(400, 'Upload a PNG, WebP, JPG, or AVIF logo image.');
  }

  return { bytes, contentType };
}

export function createAnnualConferenceWebsiteSponsorsRepository(c?: Context) {
  const remote = isSupabaseRuntimeEnabled(c);

  async function uploadLogoBlob(editionId: string, sponsorId: string, bytes: Uint8Array, contentType: string): Promise<string> {
    const storagePath = `website-sponsors/${editionId}/${sponsorId}/${randomUUID()}`;

    if (!remote) {
      const encoded = Buffer.from(bytes).toString('base64');

      await updateData<MockLogoBlob, void>(LOGOS_MOCK_FILE, (items) => ({
        data: [...items.filter((item) => item.path !== storagePath), { path: storagePath, type: contentType, data: encoded }],
        result: undefined,
      }));

      return storagePath;
    }

    const upload = await getSupabaseAdminClient(c).storage
      .from(DEVCON26_SOCIAL_CARD_BUCKET)
      .upload(storagePath, bytes, { contentType, upsert: false });

    if (upload.error) {
      throw new WebsiteSponsorError(503, 'Unable to upload sponsor logo.');
    }

    return storagePath;
  }

  async function removeLogoBlob(storagePath: string | null | undefined): Promise<void> {
    if (!storagePath) return;

    if (!remote) {
      await updateData<MockLogoBlob, void>(LOGOS_MOCK_FILE, (items) => ({
        data: items.filter((item) => item.path !== storagePath),
        result: undefined,
      }));

      return;
    }

    await getSupabaseAdminClient(c).storage
      .from(DEVCON26_SOCIAL_CARD_BUCKET)
      .remove([storagePath])
      .catch(() => undefined);
    await evictCachedStorageObject(c, DEVCON26_SOCIAL_CARD_BUCKET, storagePath);
  }

  async function ensureSeeded(editionId: string, year: number): Promise<boolean> {
    if (!remote) {
      const seeded = await readData<MockSeededEdition>(SEEDED_EDITIONS_MOCK_FILE);

      if (seeded.some((entry) => entry.edition_id === editionId)) return true;
      if (year !== 2026) return false;

      const now = new Date().toISOString();

      await updateData<StoredWebsiteSponsor, void>(SPONSORS_MOCK_FILE, (items) => {
        const existingIds = new Set(items.filter((row) => row.edition_id === editionId).map((row) => row.id));
        const additions = buildSeedRows(editionId, now).filter((row) => !existingIds.has(row.id));

        return { data: [...items, ...additions], result: undefined };
      });
      await updateData<MockSeededEdition, void>(SEEDED_EDITIONS_MOCK_FILE, (items) => ({
        data: items.some((entry) => entry.edition_id === editionId)
          ? items
          : [...items, { edition_id: editionId, seeded_at: now }],
        result: undefined,
      }));

      return true;
    }

    const client = getSupabaseAdminClient(c);
    const editionLookup = await client
      .from('annual_conference_editions' as never)
      .select('id, website_sponsors_seeded')
      .eq('id', editionId)
      .maybeSingle() as unknown as {
        data: { id: string; website_sponsors_seeded: boolean } | null;
        error: { message: string } | null;
      };

    if (editionLookup.error) throw new Error(editionLookup.error.message);
    if (!editionLookup.data) return false;
    if (editionLookup.data.website_sponsors_seeded) return true;
    if (year !== 2026) return false;

    const seedRows = DEVCON26_INITIAL_WEBSITE_SPONSORS.map((seed) => ({
      edition_id: editionId,
      id: seed.id,
      category: seed.category,
      name: seed.name,
      website_url: seed.website_url,
      background_color: seed.background_color,
      seed_logo_url: seed.seed_logo_url,
      sort_order: seed.sort_order,
      updated_by: 'system-seed',
    }));

    const insert = await client
      .from('annual_conference_website_sponsors' as never)
      .upsert(seedRows as never, { onConflict: 'edition_id,id', ignoreDuplicates: true });

    if (insert.error) throw new Error(insert.error.message);

    const markSeeded = await client
      .from('annual_conference_editions' as never)
      .update({ website_sponsors_seeded: true } as never)
      .eq('id', editionId)
      .eq('website_sponsors_seeded', false);

    if (markSeeded.error) throw new Error(markSeeded.error.message);

    return true;
  }

  async function markEditionInitialized(editionId: string): Promise<void> {
    if (!remote) {
      const now = new Date().toISOString();

      await updateData<MockSeededEdition, void>(SEEDED_EDITIONS_MOCK_FILE, (items) => ({
        data: items.some((entry) => entry.edition_id === editionId)
          ? items
          : [...items, { edition_id: editionId, seeded_at: now }],
        result: undefined,
      }));

      return;
    }

    const result = await getSupabaseAdminClient(c)
      .from('annual_conference_editions' as never)
      .update({ website_sponsors_seeded: true } as never)
      .eq('id', editionId);

    if (result.error) throw new Error(result.error.message);
  }

  async function listRaw(editionId: string, year: number): Promise<{ initialized: boolean; rows: StoredWebsiteSponsor[] }> {
    const initialized = await ensureSeeded(editionId, year);

    if (!remote) {
      const rows = (await readData<StoredWebsiteSponsor>(SPONSORS_MOCK_FILE))
        .filter((item) => item.edition_id === editionId);

      return { initialized: initialized || rows.length > 0, rows: sortStoredSponsors(rows) };
    }

    const result = await getSupabaseAdminClient(c)
      .from('annual_conference_website_sponsors' as never)
      .select('*')
      .eq('edition_id', editionId)
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true }) as unknown as {
        data: StoredWebsiteSponsor[] | null;
        error: { message: string } | null;
      };

    if (result.error) throw new Error(result.error.message);

    const rows = sortStoredSponsors(result.data ?? []);

    return { initialized: initialized || rows.length > 0, rows };
  }

  async function getById(editionId: string, year: number, sponsorId: string): Promise<StoredWebsiteSponsor | null> {
    const { rows } = await listRaw(editionId, year);

    return rows.find((row) => row.id === sponsorId) ?? null;
  }

  return {
    listRaw,
    getById,

    async readLogoBytes(sponsor: StoredWebsiteSponsor): Promise<{ bytes: Uint8Array; contentType: string } | null> {
      if (!sponsor.logo_storage_path) return null;

      if (!remote) {
        const found = (await readData<MockLogoBlob>(LOGOS_MOCK_FILE))
          .find((item) => item.path === sponsor.logo_storage_path);

        if (!found) return null;
        const bytes = new Uint8Array(Buffer.from(found.data, 'base64'));
        const contentType = sniffWebsiteSponsorLogoType(bytes);

        if (!contentType || bytes.byteLength > MAX_WEBSITE_SPONSOR_LOGO_BYTES) return null;

        return { bytes, contentType };
      }

      const cached = await downloadCachedStorageObject(
        c,
        DEVCON26_SOCIAL_CARD_BUCKET,
        sponsor.logo_storage_path,
        { maxBytes: MAX_WEBSITE_SPONSOR_LOGO_BYTES },
      );

      if (!cached) return null;

      const contentType = sniffWebsiteSponsorLogoType(cached.bytes);

      if (!contentType || cached.bytes.byteLength > MAX_WEBSITE_SPONSOR_LOGO_BYTES) return null;

      return { bytes: cached.bytes, contentType };
    },

    async create(input: {
      editionId: string;
      year: number;
      name: string;
      category: WebsiteSponsorCategory;
      url?: string | null;
      backgroundColor?: string | null;
      logoUrl?: string | null;
      logoFile?: File | null;
      actor: string;
    }): Promise<StoredWebsiteSponsor> {
      let websiteUrl: string | null;
      let backgroundColor: string | null;
      let seedLogoUrl: string | null;

      try {
        websiteUrl = normalizeWebsiteSponsorUrl(input.url);
        backgroundColor = normalizeWebsiteSponsorBackgroundColor(input.backgroundColor);
        seedLogoUrl = normalizeWebsiteSponsorSeedLogoUrl(input.logoUrl);
      } catch (error) {
        throw new WebsiteSponsorError(400, error instanceof Error ? error.message : 'Check the sponsor details.');
      }

      if (!input.logoFile && !seedLogoUrl) {
        throw new WebsiteSponsorError(400, 'Upload a logo image or enter an https:// logo URL.');
      }

      const validatedLogo = input.logoFile ? await validateUploadedLogo(input.logoFile) : null;
      const { rows } = await listRaw(input.editionId, input.year);
      const existingIds = new Set(rows.map((row) => row.id));
      const id = slugifyWebsiteSponsorId(input.name, existingIds);
      const categoryRows = rows.filter((row) => row.category === input.category);
      const nextSortOrder = categoryRows.reduce((max, row) => Math.max(max, row.sort_order), -1) + 1;
      const storagePath = validatedLogo
        ? await uploadLogoBlob(input.editionId, id, validatedLogo.bytes, validatedLogo.contentType)
        : null;
      const now = new Date().toISOString();
      const nextRow: StoredWebsiteSponsor = {
        edition_id: input.editionId,
        id,
        category: input.category,
        name: input.name.trim(),
        website_url: websiteUrl,
        background_color: backgroundColor,
        seed_logo_url: seedLogoUrl,
        logo_storage_path: storagePath,
        logo_revision: storagePath ? 1 : 0,
        sort_order: nextSortOrder,
        created_at: now,
        updated_at: now,
        updated_by: input.actor,
      };

      await markEditionInitialized(input.editionId);

      if (!remote) {
        await updateData<StoredWebsiteSponsor, void>(SPONSORS_MOCK_FILE, (items) => ({
          data: [...items, nextRow],
          result: undefined,
        }));

        return nextRow;
      }

      const insert = await getSupabaseAdminClient(c)
        .from('annual_conference_website_sponsors' as never)
        .insert(nextRow as never)
        .select('*')
        .single() as unknown as { data: StoredWebsiteSponsor | null; error: { message: string } | null };

      if (insert.error || !insert.data) {
        await removeLogoBlob(storagePath);

        throw new WebsiteSponsorError(503, 'Unable to create sponsor.');
      }

      return insert.data;
    },

    async update(input: {
      editionId: string;
      year: number;
      sponsorId: string;
      name?: string;
      category?: WebsiteSponsorCategory;
      url?: string | null;
      backgroundColor?: string | null;
      logoUrl?: string | null;
      actor: string;
    }): Promise<StoredWebsiteSponsor> {
      const { rows } = await listRaw(input.editionId, input.year);
      const existing = rows.find((row) => row.id === input.sponsorId);

      if (!existing) throw new WebsiteSponsorError(404, 'Sponsor or partner not found.');

      let nextUrl = existing.website_url;
      let nextBackground = existing.background_color;
      let nextSeedLogo = existing.seed_logo_url;

      try {
        if (input.url !== undefined) nextUrl = normalizeWebsiteSponsorUrl(input.url);
        if (input.backgroundColor !== undefined) nextBackground = normalizeWebsiteSponsorBackgroundColor(input.backgroundColor);
        if (input.logoUrl !== undefined) nextSeedLogo = normalizeWebsiteSponsorSeedLogoUrl(input.logoUrl);
      } catch (error) {
        throw new WebsiteSponsorError(400, error instanceof Error ? error.message : 'Check the sponsor details.');
      }

      if (!nextSeedLogo && !existing.logo_storage_path) {
        throw new WebsiteSponsorError(400, 'Every sponsor or partner must retain a logo image or https:// logo URL.');
      }

      const nextCategory = input.category ?? existing.category;
      const nextSortOrder = nextCategory === existing.category
        ? existing.sort_order
        : rows.filter((row) => row.category === nextCategory).reduce((max, row) => Math.max(max, row.sort_order), -1) + 1;
      const now = new Date().toISOString();
      const patch = {
        name: input.name !== undefined ? input.name.trim() : existing.name,
        category: nextCategory,
        website_url: nextUrl,
        background_color: nextBackground,
        seed_logo_url: nextSeedLogo,
        sort_order: nextSortOrder,
        updated_at: now,
        updated_by: input.actor,
      };

      if (!remote) {
        const updated = await updateData<StoredWebsiteSponsor, StoredWebsiteSponsor | null>(SPONSORS_MOCK_FILE, (items) => {
          const target = items.find((item) => item.edition_id === input.editionId && item.id === input.sponsorId);

          if (!target) return { data: items, result: null };
          const next = { ...target, ...patch };

          return {
            data: items.map((item) => (item.edition_id === input.editionId && item.id === input.sponsorId ? next : item)),
            result: next,
          };
        });

        if (!updated) throw new WebsiteSponsorError(404, 'Sponsor or partner not found.');

        return updated;
      }

      const result = await getSupabaseAdminClient(c)
        .from('annual_conference_website_sponsors' as never)
        .update(patch as never)
        .eq('edition_id', input.editionId)
        .eq('id', input.sponsorId)
        .select('*')
        .maybeSingle() as unknown as { data: StoredWebsiteSponsor | null; error: { message: string } | null };

      if (result.error) throw new Error(result.error.message);
      if (!result.data) throw new WebsiteSponsorError(404, 'Sponsor or partner not found.');

      return result.data;
    },

    async saveLogo(input: {
      editionId: string;
      year: number;
      sponsorId: string;
      file: File;
      actor: string;
    }): Promise<StoredWebsiteSponsor> {
      const existing = await getById(input.editionId, input.year, input.sponsorId);

      if (!existing) throw new WebsiteSponsorError(404, 'Sponsor or partner not found.');

      const validated = await validateUploadedLogo(input.file);
      const nextPath = await uploadLogoBlob(input.editionId, input.sponsorId, validated.bytes, validated.contentType);
      const previousPath = existing.logo_storage_path;
      const now = new Date().toISOString();

      if (!remote) {
        const updated = await updateData<StoredWebsiteSponsor, StoredWebsiteSponsor | null>(SPONSORS_MOCK_FILE, (items) => {
          const target = items.find((item) => item.edition_id === input.editionId && item.id === input.sponsorId);

          if (!target || target.logo_storage_path !== previousPath) return { data: items, result: null };
          const next: StoredWebsiteSponsor = {
            ...target,
            logo_storage_path: nextPath,
            logo_revision: target.logo_revision + 1,
            updated_at: now,
            updated_by: input.actor,
          };

          return {
            data: items.map((item) => (item.edition_id === input.editionId && item.id === input.sponsorId ? next : item)),
            result: next,
          };
        });

        if (!updated) {
          await removeLogoBlob(nextPath);

          throw new WebsiteSponsorError(409, 'Sponsor logo changed in another tab. Refresh and try again.');
        }
        await removeLogoBlob(previousPath);

        return updated;
      }

      let query = getSupabaseAdminClient(c)
        .from('annual_conference_website_sponsors' as never)
        .update({
          logo_storage_path: nextPath,
          logo_revision: existing.logo_revision + 1,
          updated_at: now,
          updated_by: input.actor,
        } as never)
        .eq('edition_id', input.editionId)
        .eq('id', input.sponsorId);

      query = previousPath
        ? query.eq('logo_storage_path', previousPath)
        : query.is('logo_storage_path', null);

      const result = await query.select('*').maybeSingle() as unknown as {
        data: StoredWebsiteSponsor | null;
        error: { message: string } | null;
      };

      if (result.error) {
        await removeLogoBlob(nextPath);

        throw new Error(result.error.message);
      }
      if (!result.data) {
        await removeLogoBlob(nextPath);

        throw new WebsiteSponsorError(409, 'Sponsor logo changed in another tab. Refresh and try again.');
      }

      await removeLogoBlob(previousPath);

      return result.data;
    },

    async clearUploadedLogo(input: {
      editionId: string;
      year: number;
      sponsorId: string;
      actor: string;
    }): Promise<StoredWebsiteSponsor> {
      const existing = await getById(input.editionId, input.year, input.sponsorId);

      if (!existing) throw new WebsiteSponsorError(404, 'Sponsor or partner not found.');
      if (!existing.seed_logo_url) {
        throw new WebsiteSponsorError(400, 'Upload a replacement logo instead; this item has no default fallback logo.');
      }
      if (!existing.logo_storage_path) return existing;

      const previousPath = existing.logo_storage_path;
      const now = new Date().toISOString();

      if (!remote) {
        const updated = await updateData<StoredWebsiteSponsor, StoredWebsiteSponsor | null>(SPONSORS_MOCK_FILE, (items) => {
          const target = items.find((item) => item.edition_id === input.editionId && item.id === input.sponsorId);

          if (!target || target.logo_storage_path !== previousPath) return { data: items, result: null };
          const next: StoredWebsiteSponsor = {
            ...target,
            logo_storage_path: null,
            logo_revision: target.logo_revision + 1,
            updated_at: now,
            updated_by: input.actor,
          };

          return {
            data: items.map((item) => (item.edition_id === input.editionId && item.id === input.sponsorId ? next : item)),
            result: next,
          };
        });

        if (!updated) throw new WebsiteSponsorError(409, 'Sponsor logo changed in another tab. Refresh and try again.');
        await removeLogoBlob(previousPath);

        return updated;
      }

      const result = await getSupabaseAdminClient(c)
        .from('annual_conference_website_sponsors' as never)
        .update({
          logo_storage_path: null,
          logo_revision: existing.logo_revision + 1,
          updated_at: now,
          updated_by: input.actor,
        } as never)
        .eq('edition_id', input.editionId)
        .eq('id', input.sponsorId)
        .eq('logo_storage_path', previousPath)
        .select('*')
        .maybeSingle() as unknown as { data: StoredWebsiteSponsor | null; error: { message: string } | null };

      if (result.error) throw new Error(result.error.message);
      if (!result.data) throw new WebsiteSponsorError(409, 'Sponsor logo changed in another tab. Refresh and try again.');

      await removeLogoBlob(previousPath);

      return result.data;
    },

    async reorder(input: {
      editionId: string;
      year: number;
      category: WebsiteSponsorCategory;
      orderedIds: string[];
      actor: string;
    }): Promise<StoredWebsiteSponsor[]> {
      const { rows } = await listRaw(input.editionId, input.year);
      const categoryRows = rows.filter((row) => row.category === input.category);

      if (
        categoryRows.length !== input.orderedIds.length
        || categoryRows.some((row) => !input.orderedIds.includes(row.id))
      ) {
        throw new WebsiteSponsorError(409, 'The sponsor list changed. Refresh and try reordering again.');
      }

      const orderById = new Map(input.orderedIds.map((id, index) => [id, index]));
      const now = new Date().toISOString();

      if (!remote) {
        await updateData<StoredWebsiteSponsor, void>(SPONSORS_MOCK_FILE, (items) => ({
          data: items.map((item) => {
            if (item.edition_id !== input.editionId || item.category !== input.category) return item;
            const nextOrder = orderById.get(item.id);

            return nextOrder === undefined
              ? item
              : { ...item, sort_order: nextOrder, updated_at: now, updated_by: input.actor };
          }),
          result: undefined,
        }));

        return (await listRaw(input.editionId, input.year)).rows;
      }

      const client = getSupabaseAdminClient(c);

      for (const [id, sortOrder] of orderById.entries()) {
        const update = await client
          .from('annual_conference_website_sponsors' as never)
          .update({ sort_order: sortOrder, updated_at: now, updated_by: input.actor } as never)
          .eq('edition_id', input.editionId)
          .eq('id', id)
          .eq('category', input.category);

        if (update.error) throw new Error(update.error.message);
      }

      return (await listRaw(input.editionId, input.year)).rows;
    },

    async remove(input: {
      editionId: string;
      year: number;
      sponsorId: string;
      unlinkProgramme: boolean;
      actor: string;
    }): Promise<void> {
      const existing = await getById(input.editionId, input.year, input.sponsorId);

      if (!existing) throw new WebsiteSponsorError(404, 'Sponsor or partner not found.');

      const programmeRepo = createAnnualConferenceProgrammeRepository(c);
      const programme = await programmeRepo.get(input.editionId);
      const referencingRows = programme.rows.filter((row) => row.sponsorIds?.includes(input.sponsorId));

      if (referencingRows.length > 0) {
        if (!input.unlinkProgramme) {
          const titles = referencingRows.map((row) => row.title).slice(0, 5);

          throw new WebsiteSponsorError(
            409,
            `${existing.name} is linked to ${referencingRows.length} programme ${referencingRows.length === 1 ? 'session' : 'sessions'}. Confirm removal to unlink it from the programme.`,
            {
              code: 'programme_reference_conflict',
              referencing_sessions: titles,
              referencing_count: referencingRows.length,
            },
          );
        }

        const strippedRows = programme.rows.map((row) => {
          if (!row.sponsorIds?.includes(input.sponsorId)) return row;
          const remaining = row.sponsorIds.filter((id) => id !== input.sponsorId);

          return {
            ...row,
            sponsorIds: remaining.length > 0 ? remaining : undefined,
          };
        });
        const savedProgramme = await programmeRepo.save(
          input.editionId,
          { revision: programme.revision, rows: strippedRows },
          input.actor,
        );

        if (!savedProgramme) {
          throw new WebsiteSponsorError(409, 'The programme changed while unlinking this sponsor. Try again.');
        }
      }

      await markEditionInitialized(input.editionId);

      if (!remote) {
        await updateData<StoredWebsiteSponsor, void>(SPONSORS_MOCK_FILE, (items) => ({
          data: items.filter((item) => !(item.edition_id === input.editionId && item.id === input.sponsorId)),
          result: undefined,
        }));
        await removeLogoBlob(existing.logo_storage_path);

        return;
      }

      const deletion = await getSupabaseAdminClient(c)
        .from('annual_conference_website_sponsors' as never)
        .delete()
        .eq('edition_id', input.editionId)
        .eq('id', input.sponsorId);

      if (deletion.error) throw new Error(deletion.error.message);

      await removeLogoBlob(existing.logo_storage_path);
    },
  };
}
