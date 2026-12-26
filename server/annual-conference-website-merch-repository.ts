import { createHash } from 'node:crypto';
import type { Context } from 'hono';
import { DEVCON26_SOCIAL_CARD_BUCKET } from '@/lib/annual-conference-social-cards';
import {
  DEFAULT_MERCH_PICKUP_LOCATION,
  DEVCON26_DEFAULT_WEBSITE_MERCH_ITEMS,
  PUBLIC_WEBSITE_MERCH_PATH,
  WEBSITE_MERCH_SHIRT_SIZES,
  type PublicWebsiteMerchItem,
  type StoredMerchOrder,
  type StoredMerchOrderItem,
  type StoredWebsiteMerchItem,
  type WebsiteMerchVisibilityState,
} from '@/lib/annual-conference-website-merch';
import { readData, updateData } from '@/lib/mock-db';
import { getSupabaseAdminClient, isSupabaseRuntimeEnabled } from '@/lib/supabase/server';
import type { AppBindings } from '@/server/http/app-bindings';
import { downloadCachedStorageObject, evictCachedStorageObject } from '@/server/http/storage-edge-cache';

const MOCK_MERCH_SETTINGS_FILE = 'annual-conference-website-merch.json';
const MOCK_MERCH_ITEMS_FILE = 'annual-conference-website-merch-items.json';
const MOCK_MERCH_BLOBS_FILE = 'annual-conference-website-merch-blobs.json';
const MOCK_MERCH_ORDERS_FILE = 'annual-conference-merch-orders.json';
const MOCK_MERCH_ORDER_ITEMS_FILE = 'annual-conference-merch-order-items.json';

export const MAX_WEBSITE_MERCH_IMAGE_BYTES = 5 * 1024 * 1024;

interface MockWebsiteMerchRecord {
  edition_id: string;
  year: number;
  visible: boolean;
  pickup_location?: string | null;
  updated_at: string | null;
  updated_by: string | null;
}

interface MockMerchImageBlob {
  path: string;
  type: string;
  data: string;
}

interface EditionMerchRow {
  website_merch_visible?: boolean | null;
  website_merch_pickup_location?: string | null;
  website_merch_updated_at?: string | null;
  website_merch_updated_by?: string | null;
}

export class WebsiteMerchError extends Error {
  readonly status: 400 | 404 | 503;

  constructor(status: 400 | 404 | 503, message: string) {
    super(message);
    this.status = status;
  }
}

export function sniffWebsiteMerchImageType(bytes: Uint8Array): string | null {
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

export function websiteMerchImageVersion(
  item: Pick<StoredWebsiteMerchItem, 'image_storage_path' | 'image_revision'>,
): string | null {
  if (!item.image_storage_path) return null;

  return createHash('sha256')
    .update(`${item.image_storage_path}:${item.image_revision}`)
    .digest('base64url')
    .slice(0, 16);
}

export function projectPublicWebsiteMerchItem(
  row: StoredWebsiteMerchItem,
  apiOrigin: string,
  year = 2026,
): PublicWebsiteMerchItem {
  const version = websiteMerchImageVersion(row);
  const imageUrl = version
    ? `${apiOrigin}/api/public/annual-conference/${year}/merch/${encodeURIComponent(row.id)}/image?v=${encodeURIComponent(version)}`
    : null;

  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    description: row.description,
    material: row.material,
    detail: row.detail,
    imageUrl,
    imageVersion: version,
    priceMinor: typeof row.price_minor === 'number' ? row.price_minor : null,
    availableForSale: row.available_for_sale === true,
    availableSizes: row.kind === 'shirt' ? [...WEBSITE_MERCH_SHIRT_SIZES] : [],
  };
}

function buildDefaultRows(editionId: string): StoredWebsiteMerchItem[] {
  const now = new Date().toISOString();

  return DEVCON26_DEFAULT_WEBSITE_MERCH_ITEMS.map((seed) => ({
    edition_id: editionId,
    id: seed.id,
    kind: seed.kind,
    name: seed.name,
    description: seed.description,
    material: seed.material,
    detail: seed.detail,
    image_storage_path: null,
    image_revision: 0,
    sort_order: seed.sortOrder,
    price_minor: null,
    available_for_sale: false,
    created_at: now,
    updated_at: now,
    updated_by: 'system-seed',
  }));
}

function sortItems(rows: StoredWebsiteMerchItem[]): StoredWebsiteMerchItem[] {
  return [...rows].sort((left, right) => (
    left.sort_order - right.sort_order || left.id.localeCompare(right.id, 'en')
  ));
}

async function validateUploadedImage(file: File): Promise<{ bytes: Uint8Array; contentType: string }> {
  if (file.size === 0) {
    throw new WebsiteMerchError(400, 'Choose a non-empty image file.');
  }
  if (file.size > MAX_WEBSITE_MERCH_IMAGE_BYTES) {
    throw new WebsiteMerchError(400, 'Merch images must be 5 MB or smaller.');
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const contentType = sniffWebsiteMerchImageType(bytes);

  if (!contentType) {
    throw new WebsiteMerchError(400, 'Upload a JPEG, PNG, WebP, or AVIF image.');
  }

  return { bytes, contentType };
}

export function createAnnualConferenceWebsiteMerchRepository(c?: Context<AppBindings>) {
  const useSupabase = isSupabaseRuntimeEnabled(c);

  async function ensureSeeded(editionId: string): Promise<StoredWebsiteMerchItem[]> {
    if (!useSupabase) {
      const existing = (await readData<StoredWebsiteMerchItem>(MOCK_MERCH_ITEMS_FILE))
        .filter((item) => item.edition_id === editionId);

      if (existing.length > 0) return sortItems(existing);

      const seeded = buildDefaultRows(editionId);

      await updateData<StoredWebsiteMerchItem, void>(MOCK_MERCH_ITEMS_FILE, (all) => ({
        data: [...all.filter((item) => item.edition_id !== editionId), ...seeded],
        result: undefined,
      }));

      return sortItems(seeded);
    }

    const supabase = getSupabaseAdminClient(c);
    const { data, error } = await supabase
      .from('annual_conference_website_merch_items')
      .select('*')
      .eq('edition_id', editionId)
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true });

    if (error) {
      throw new Error(`Unable to load website merch items: ${error.message}`);
    }

    const rows = (data ?? []) as StoredWebsiteMerchItem[];

    if (rows.length > 0) return sortItems(rows);

    const defaults = buildDefaultRows(editionId);
    const { error: seedError } = await supabase
      .from('annual_conference_website_merch_items')
      .upsert(defaults, { onConflict: 'edition_id,id', ignoreDuplicates: true });

    if (seedError) {
      throw new Error(`Unable to seed website merch items: ${seedError.message}`);
    }

    return sortItems(defaults);
  }

  async function uploadImageBlob(path: string, bytes: Uint8Array, contentType: string): Promise<void> {
    if (!useSupabase) {
      await updateData<MockMerchImageBlob, void>(MOCK_MERCH_BLOBS_FILE, (blobs) => ({
        data: [
          ...blobs.filter((blob) => blob.path !== path),
          { path, type: contentType, data: Buffer.from(bytes).toString('base64') },
        ],
        result: undefined,
      }));

      return;
    }

    const supabase = getSupabaseAdminClient(c);
    const { error } = await supabase.storage
      .from(DEVCON26_SOCIAL_CARD_BUCKET)
      .upload(path, bytes, { contentType, upsert: true });

    if (error) {
      throw new WebsiteMerchError(503, `Unable to store merch image: ${error.message}`);
    }
  }

  async function removeImageBlob(path: string): Promise<void> {
    if (!useSupabase) {
      await updateData<MockMerchImageBlob, void>(MOCK_MERCH_BLOBS_FILE, (blobs) => ({
        data: blobs.filter((blob) => blob.path !== path),
        result: undefined,
      }));

      return;
    }

    const supabase = getSupabaseAdminClient(c);

    await supabase.storage.from(DEVCON26_SOCIAL_CARD_BUCKET).remove([path]).catch(() => undefined);
    await evictCachedStorageObject(c, DEVCON26_SOCIAL_CARD_BUCKET, path).catch(() => undefined);
  }

  return {
    async get(editionId: string, year: number): Promise<WebsiteMerchVisibilityState> {
      if (!useSupabase) {
        const records = await readData<MockWebsiteMerchRecord>(MOCK_MERCH_SETTINGS_FILE);
        const found = records.find((record) => record.edition_id === editionId && record.year === year);

        return {
          visible: found?.visible === true,
          pickupLocation: found?.pickup_location?.trim() || DEFAULT_MERCH_PICKUP_LOCATION,
          updatedAt: found?.updated_at ?? null,
          updatedBy: found?.updated_by ?? null,
        };
      }

      const supabase = getSupabaseAdminClient(c);
      const { data, error } = await supabase
        .from('annual_conference_editions')
        .select('website_merch_visible, website_merch_pickup_location, website_merch_updated_at, website_merch_updated_by')
        .eq('id', editionId)
        .eq('year', year)
        .maybeSingle();

      if (error) {
        if (error.message.includes('website_merch_pickup_location')) {
          const fallback = await supabase
            .from('annual_conference_editions')
            .select('website_merch_visible, website_merch_updated_at, website_merch_updated_by')
            .eq('id', editionId)
            .eq('year', year)
            .maybeSingle();

          if (fallback.error) {
            throw new Error(`Unable to load website merch visibility: ${fallback.error.message}`);
          }

          const row = fallback.data as EditionMerchRow | null;

          return {
            visible: row?.website_merch_visible === true,
            pickupLocation: DEFAULT_MERCH_PICKUP_LOCATION,
            updatedAt: row?.website_merch_updated_at ?? null,
            updatedBy: row?.website_merch_updated_by ?? null,
          };
        }

        throw new Error(`Unable to load website merch visibility: ${error.message}`);
      }

      const row = data as EditionMerchRow | null;

      return {
        visible: row?.website_merch_visible === true,
        pickupLocation: row?.website_merch_pickup_location?.trim() || DEFAULT_MERCH_PICKUP_LOCATION,
        updatedAt: row?.website_merch_updated_at ?? null,
        updatedBy: row?.website_merch_updated_by ?? null,
      };
    },

    async setVisibility(
      editionId: string,
      year: number,
      visible: boolean,
      actorEmail: string,
      pickupLocation?: string,
    ): Promise<WebsiteMerchVisibilityState> {
      const updatedAt = new Date().toISOString();
      const nextLocation = pickupLocation?.trim() || undefined;

      if (!useSupabase) {
        return updateData<MockWebsiteMerchRecord, WebsiteMerchVisibilityState>(
          MOCK_MERCH_SETTINGS_FILE,
          (records) => {
            const index = records.findIndex((record) => record.edition_id === editionId && record.year === year);
            const currentLocation = index >= 0 ? (records[index]?.pickup_location?.trim() || DEFAULT_MERCH_PICKUP_LOCATION) : DEFAULT_MERCH_PICKUP_LOCATION;
            const resolvedLocation = nextLocation ?? currentLocation;
            const nextRecord: MockWebsiteMerchRecord = {
              edition_id: editionId,
              year,
              visible,
              pickup_location: resolvedLocation,
              updated_at: updatedAt,
              updated_by: actorEmail,
            };
            const data = [...records];

            if (index >= 0) data[index] = nextRecord;
            else data.push(nextRecord);

            return {
              data,
              result: {
                visible,
                pickupLocation: resolvedLocation,
                updatedAt,
                updatedBy: actorEmail,
              },
            };
          },
        );
      }

      const supabase = getSupabaseAdminClient(c);
      const updatePayload: {
        website_merch_visible: boolean;
        website_merch_updated_at: string;
        website_merch_updated_by: string;
        website_merch_pickup_location?: string;
      } = {
        website_merch_visible: visible,
        website_merch_updated_at: updatedAt,
        website_merch_updated_by: actorEmail,
      };

      if (nextLocation !== undefined) {
        updatePayload.website_merch_pickup_location = nextLocation;
      }

      const { data, error } = await supabase
        .from('annual_conference_editions')
        .update(updatePayload)
        .eq('id', editionId)
        .eq('year', year)
        .select('website_merch_visible, website_merch_pickup_location, website_merch_updated_at, website_merch_updated_by')
        .single();

      if (error) {
        throw new Error(`Unable to update website merch visibility: ${error.message}`);
      }

      const row = data as EditionMerchRow;

      return {
        visible: row.website_merch_visible === true,
        pickupLocation: row.website_merch_pickup_location?.trim() || DEFAULT_MERCH_PICKUP_LOCATION,
        updatedAt: row.website_merch_updated_at ?? updatedAt,
        updatedBy: row.website_merch_updated_by ?? actorEmail,
      };
    },

    async listItems(editionId: string): Promise<StoredWebsiteMerchItem[]> {
      return ensureSeeded(editionId);
    },

    async getItemById(editionId: string, itemId: string): Promise<StoredWebsiteMerchItem | null> {
      const items = await ensureSeeded(editionId);

      return items.find((item) => item.id === itemId) ?? null;
    },

    async uploadItemImage(
      editionId: string,
      year: number,
      itemId: string,
      file: File,
      actorEmail: string,
    ): Promise<StoredWebsiteMerchItem> {
      const existing = await this.getItemById(editionId, itemId);

      if (!existing) {
        throw new WebsiteMerchError(404, 'Merch item not found.');
      }

      const { bytes, contentType } = await validateUploadedImage(file);
      const nextRevision = existing.image_revision + 1;
      const nextPath = `website-merch/${year}/${itemId}/image-${nextRevision}`;
      const updatedAt = new Date().toISOString();

      await uploadImageBlob(nextPath, bytes, contentType);

      try {
        if (!useSupabase) {
          const updated: StoredWebsiteMerchItem = {
            ...existing,
            image_storage_path: nextPath,
            image_revision: nextRevision,
            updated_at: updatedAt,
            updated_by: actorEmail,
          };

          await updateData<StoredWebsiteMerchItem, void>(MOCK_MERCH_ITEMS_FILE, (all) => ({
            data: all.map((row) => (row.edition_id === editionId && row.id === itemId ? updated : row)),
            result: undefined,
          }));

          if (existing.image_storage_path && existing.image_storage_path !== nextPath) {
            await removeImageBlob(existing.image_storage_path);
          }

          return updated;
        }

        const supabase = getSupabaseAdminClient(c);
        const { data, error } = await supabase
          .from('annual_conference_website_merch_items')
          .update({
            image_storage_path: nextPath,
            image_revision: nextRevision,
            updated_at: updatedAt,
            updated_by: actorEmail,
          })
          .eq('edition_id', editionId)
          .eq('id', itemId)
          .select('*')
          .single();

        if (error) {
          throw new Error(`Unable to save merch image metadata: ${error.message}`);
        }

        if (existing.image_storage_path && existing.image_storage_path !== nextPath) {
          await removeImageBlob(existing.image_storage_path);
        }

        return data as StoredWebsiteMerchItem;
      } catch (error) {
        await removeImageBlob(nextPath);

        throw error;
      }
    },

    async clearItemImage(
      editionId: string,
      itemId: string,
      actorEmail: string,
    ): Promise<StoredWebsiteMerchItem> {
      const existing = await this.getItemById(editionId, itemId);

      if (!existing) {
        throw new WebsiteMerchError(404, 'Merch item not found.');
      }

      const nextRevision = existing.image_revision + 1;
      const updatedAt = new Date().toISOString();
      const previousPath = existing.image_storage_path;

      if (!useSupabase) {
        const updated: StoredWebsiteMerchItem = {
          ...existing,
          image_storage_path: null,
          image_revision: nextRevision,
          updated_at: updatedAt,
          updated_by: actorEmail,
        };

        await updateData<StoredWebsiteMerchItem, void>(MOCK_MERCH_ITEMS_FILE, (all) => ({
          data: all.map((row) => (row.edition_id === editionId && row.id === itemId ? updated : row)),
          result: undefined,
        }));

        if (previousPath) await removeImageBlob(previousPath);

        return updated;
      }

      const supabase = getSupabaseAdminClient(c);
      const { data, error } = await supabase
        .from('annual_conference_website_merch_items')
        .update({
          image_storage_path: null,
          image_revision: nextRevision,
          updated_at: updatedAt,
          updated_by: actorEmail,
        })
        .eq('edition_id', editionId)
        .eq('id', itemId)
        .select('*')
        .single();

      if (error) {
        throw new Error(`Unable to clear merch image metadata: ${error.message}`);
      }

      if (previousPath) await removeImageBlob(previousPath);

      return data as StoredWebsiteMerchItem;
    },

    async readItemImageBytes(item: StoredWebsiteMerchItem): Promise<{ bytes: Uint8Array; contentType: string } | null> {
      if (!item.image_storage_path) return null;

      if (!useSupabase) {
        const blobs = await readData<MockMerchImageBlob>(MOCK_MERCH_BLOBS_FILE);
        const found = blobs.find((blob) => blob.path === item.image_storage_path);

        if (!found) return null;

        return {
          bytes: new Uint8Array(Buffer.from(found.data, 'base64')),
          contentType: found.type,
        };
      }

      const result = await downloadCachedStorageObject(
        c,
        DEVCON26_SOCIAL_CARD_BUCKET,
        item.image_storage_path,
        { maxBytes: MAX_WEBSITE_MERCH_IMAGE_BYTES, requireRasterImage: true },
      );

      if (!result) return null;

      return { bytes: result.bytes, contentType: result.contentType };
    },

    async updateItemPricing(
      editionId: string,
      itemId: string,
      input: { priceMinor: number | null; availableForSale: boolean },
      actorEmail: string,
    ): Promise<StoredWebsiteMerchItem> {
      const existing = await this.getItemById(editionId, itemId);

      if (!existing) {
        throw new WebsiteMerchError(404, 'Merch item not found.');
      }

      const updatedAt = new Date().toISOString();

      if (!useSupabase) {
        const updated: StoredWebsiteMerchItem = {
          ...existing,
          price_minor: input.priceMinor,
          available_for_sale: input.availableForSale,
          updated_at: updatedAt,
          updated_by: actorEmail,
        };

        await updateData<StoredWebsiteMerchItem, void>(MOCK_MERCH_ITEMS_FILE, (all) => ({
          data: all.map((row) => (row.edition_id === editionId && row.id === itemId ? updated : row)),
          result: undefined,
        }));

        return updated;
      }

      const supabase = getSupabaseAdminClient(c);
      const { data, error } = await supabase
        .from('annual_conference_website_merch_items')
        .update({
          price_minor: input.priceMinor,
          available_for_sale: input.availableForSale,
          updated_at: updatedAt,
          updated_by: actorEmail,
        })
        .eq('edition_id', editionId)
        .eq('id', itemId)
        .select('*')
        .single();

      if (error) {
        throw new Error(`Unable to update merch item pricing: ${error.message}`);
      }

      return data as StoredWebsiteMerchItem;
    },

    async getOrderByCheckoutRequestKey(
      editionId: string,
      checkoutRequestKey: string,
    ): Promise<{ order: StoredMerchOrder; items: StoredMerchOrderItem[] } | null> {
      if (!useSupabase) {
        const orders = await readData<StoredMerchOrder>(MOCK_MERCH_ORDERS_FILE);
        const order = orders.find((row) => row.edition_id === editionId && row.checkout_request_key === checkoutRequestKey);

        if (!order) return null;
        const items = (await readData<StoredMerchOrderItem>(MOCK_MERCH_ORDER_ITEMS_FILE))
          .filter((item) => item.order_id === order.id);

        return { order, items };
      }

      const supabase = getSupabaseAdminClient(c);
      const { data, error } = await supabase
        .from('annual_conference_merch_orders')
        .select('*')
        .eq('edition_id', editionId)
        .eq('checkout_request_key', checkoutRequestKey)
        .maybeSingle();

      if (error) {
        throw new Error(`Unable to load merch order: ${error.message}`);
      }
      if (!data) return null;

      const order = data as StoredMerchOrder;
      const { data: itemRows, error: itemsError } = await supabase
        .from('annual_conference_merch_order_items')
        .select('*')
        .eq('order_id', order.id)
        .order('created_at', { ascending: true });

      if (itemsError) {
        throw new Error(`Unable to load merch order items: ${itemsError.message}`);
      }

      return { order, items: (itemRows ?? []) as StoredMerchOrderItem[] };
    },

    async getOrderByReference(
      reference: string,
    ): Promise<{ order: StoredMerchOrder; items: StoredMerchOrderItem[] } | null> {
      if (!useSupabase) {
        const orders = await readData<StoredMerchOrder>(MOCK_MERCH_ORDERS_FILE);
        const order = orders.find((row) => row.reference === reference);

        if (!order) return null;
        const items = (await readData<StoredMerchOrderItem>(MOCK_MERCH_ORDER_ITEMS_FILE))
          .filter((item) => item.order_id === order.id);

        return { order, items };
      }

      const supabase = getSupabaseAdminClient(c);
      const { data, error } = await supabase
        .from('annual_conference_merch_orders')
        .select('*')
        .eq('reference', reference)
        .maybeSingle();

      if (error) {
        throw new Error(`Unable to load merch order by reference: ${error.message}`);
      }
      if (!data) return null;

      const order = data as StoredMerchOrder;
      const { data: itemRows, error: itemsError } = await supabase
        .from('annual_conference_merch_order_items')
        .select('*')
        .eq('order_id', order.id)
        .order('created_at', { ascending: true });

      if (itemsError) {
        throw new Error(`Unable to load merch order items: ${itemsError.message}`);
      }

      return { order, items: (itemRows ?? []) as StoredMerchOrderItem[] };
    },

    async createOrder(
      order: StoredMerchOrder,
      items: StoredMerchOrderItem[],
    ): Promise<{ order: StoredMerchOrder; items: StoredMerchOrderItem[] }> {
      if (!useSupabase) {
        await updateData<StoredMerchOrder, void>(MOCK_MERCH_ORDERS_FILE, (all) => ({
          data: [...all, order],
          result: undefined,
        }));
        await updateData<StoredMerchOrderItem, void>(MOCK_MERCH_ORDER_ITEMS_FILE, (all) => ({
          data: [...all, ...items],
          result: undefined,
        }));

        return { order, items };
      }

      const supabase = getSupabaseAdminClient(c);
      const { data: insertedOrder, error: orderError } = await supabase
        .from('annual_conference_merch_orders')
        .insert(order)
        .select('*')
        .single();

      if (orderError) {
        throw new Error(`Unable to create merch order: ${orderError.message}`);
      }

      const { data: insertedItems, error: itemsError } = await supabase
        .from('annual_conference_merch_order_items')
        .insert(items)
        .select('*');

      if (itemsError) {
        await supabase.from('annual_conference_merch_orders').delete().eq('id', order.id);

        throw new Error(`Unable to create merch order items: ${itemsError.message}`);
      }

      return {
        order: insertedOrder as StoredMerchOrder,
        items: (insertedItems ?? []) as StoredMerchOrderItem[],
      };
    },

    async setOrderAuthorizationUrl(orderId: string, authorizationUrl: string): Promise<StoredMerchOrder> {
      const updatedAt = new Date().toISOString();

      if (!useSupabase) {
        return updateData<StoredMerchOrder, StoredMerchOrder>(MOCK_MERCH_ORDERS_FILE, (all) => {
          let updated: StoredMerchOrder | null = null;
          const data = all.map((row) => {
            if (row.id !== orderId) return row;
            updated = {
              ...row,
              paystack_authorization_url: authorizationUrl,
              updated_at: updatedAt,
            };

            return updated;
          });

          if (!updated) throw new Error('Merch order not found.');

          return { data, result: updated };
        });
      }

      const supabase = getSupabaseAdminClient(c);
      const { data, error } = await supabase
        .from('annual_conference_merch_orders')
        .update({
          paystack_authorization_url: authorizationUrl,
          updated_at: updatedAt,
        })
        .eq('id', orderId)
        .select('*')
        .single();

      if (error) {
        throw new Error(`Unable to save merch authorization URL: ${error.message}`);
      }

      return data as StoredMerchOrder;
    },

    async markOrderPaid(
      orderId: string,
      paystackTransactionId: string,
      paidAt: string,
    ): Promise<{ order: StoredMerchOrder; newlyPaid: boolean }> {
      const updatedAt = new Date().toISOString();

      if (!useSupabase) {
        return updateData<StoredMerchOrder, { order: StoredMerchOrder; newlyPaid: boolean }>(
          MOCK_MERCH_ORDERS_FILE,
          (all) => {
            let resultOrder: StoredMerchOrder | null = null;
            let newlyPaid = false;
            const data = all.map((row) => {
              if (row.id !== orderId) return row;
              if (row.status === 'paid') {
                resultOrder = row;

                return row;
              }
              newlyPaid = true;
              resultOrder = {
                ...row,
                status: 'paid',
                paystack_transaction_id: paystackTransactionId,
                paid_at: paidAt,
                updated_at: updatedAt,
              };

              return resultOrder;
            });

            if (!resultOrder) throw new Error('Merch order not found.');

            return { data, result: { order: resultOrder, newlyPaid } };
          },
        );
      }

      const supabase = getSupabaseAdminClient(c);
      const { data: updated, error } = await supabase
        .from('annual_conference_merch_orders')
        .update({
          status: 'paid',
          paystack_transaction_id: paystackTransactionId,
          paid_at: paidAt,
          updated_at: updatedAt,
        })
        .eq('id', orderId)
        .neq('status', 'paid')
        .select('*')
        .maybeSingle();

      if (error) {
        throw new Error(`Unable to mark merch order paid: ${error.message}`);
      }
      if (updated) {
        return { order: updated as StoredMerchOrder, newlyPaid: true };
      }

      const { data: existing, error: fetchError } = await supabase
        .from('annual_conference_merch_orders')
        .select('*')
        .eq('id', orderId)
        .single();

      if (fetchError || !existing) {
        throw new Error(`Unable to reload paid merch order: ${fetchError?.message ?? 'not found'}`);
      }

      return { order: existing as StoredMerchOrder, newlyPaid: false };
    },

    async markOrderFailed(orderId: string): Promise<StoredMerchOrder> {
      const updatedAt = new Date().toISOString();

      if (!useSupabase) {
        return updateData<StoredMerchOrder, StoredMerchOrder>(MOCK_MERCH_ORDERS_FILE, (all) => {
          let resultOrder: StoredMerchOrder | null = null;
          const data = all.map((row) => {
            if (row.id !== orderId) return row;
            if (row.status === 'paid') {
              resultOrder = row;

              return row;
            }
            resultOrder = { ...row, status: 'failed', updated_at: updatedAt };

            return resultOrder;
          });

          if (!resultOrder) throw new Error('Merch order not found.');

          return { data, result: resultOrder };
        });
      }

      const supabase = getSupabaseAdminClient(c);
      const { data, error } = await supabase
        .from('annual_conference_merch_orders')
        .update({ status: 'failed', updated_at: updatedAt })
        .eq('id', orderId)
        .eq('status', 'pending')
        .select('*')
        .maybeSingle();

      if (error) {
        throw new Error(`Unable to mark merch order failed: ${error.message}`);
      }
      if (data) return data as StoredMerchOrder;

      const { data: existing, error: fetchError } = await supabase
        .from('annual_conference_merch_orders')
        .select('*')
        .eq('id', orderId)
        .single();

      if (fetchError || !existing) {
        throw new Error(`Unable to reload merch order: ${fetchError?.message ?? 'not found'}`);
      }

      return existing as StoredMerchOrder;
    },

    async markConfirmationEmailSent(orderId: string, sentAt: string): Promise<void> {
      const updatedAt = new Date().toISOString();

      if (!useSupabase) {
        await updateData<StoredMerchOrder, void>(MOCK_MERCH_ORDERS_FILE, (all) => ({
          data: all.map((row) => (
            row.id === orderId
              ? { ...row, confirmation_email_sent_at: sentAt, updated_at: updatedAt }
              : row
          )),
          result: undefined,
        }));

        return;
      }

      const supabase = getSupabaseAdminClient(c);
      const { error } = await supabase
        .from('annual_conference_merch_orders')
        .update({
          confirmation_email_sent_at: sentAt,
          updated_at: updatedAt,
        })
        .eq('id', orderId);

      if (error) {
        throw new Error(`Unable to record merch confirmation email timestamp: ${error.message}`);
      }
    },

    async listOrders(
      editionId: string,
    ): Promise<Array<{ order: StoredMerchOrder; items: StoredMerchOrderItem[] }>> {
      if (!useSupabase) {
        const orders = (await readData<StoredMerchOrder>(MOCK_MERCH_ORDERS_FILE))
          .filter((row) => row.edition_id === editionId)
          .sort((a, b) => b.created_at.localeCompare(a.created_at));
        const allItems = await readData<StoredMerchOrderItem>(MOCK_MERCH_ORDER_ITEMS_FILE);

        return orders.map((order) => ({
          order,
          items: allItems.filter((item) => item.order_id === order.id),
        }));
      }

      const supabase = getSupabaseAdminClient(c);
      const { data: orderRows, error: ordersError } = await supabase
        .from('annual_conference_merch_orders')
        .select('*')
        .eq('edition_id', editionId)
        .order('created_at', { ascending: false });

      if (ordersError) {
        throw new Error(`Unable to list merch orders: ${ordersError.message}`);
      }

      const orders = (orderRows ?? []) as StoredMerchOrder[];

      if (orders.length === 0) return [];

      const { data: itemRows, error: itemsError } = await supabase
        .from('annual_conference_merch_order_items')
        .select('*')
        .in('order_id', orders.map((order) => order.id))
        .order('created_at', { ascending: true });

      if (itemsError) {
        throw new Error(`Unable to list merch order items: ${itemsError.message}`);
      }

      const itemsByOrderId = new Map<string, StoredMerchOrderItem[]>();

      for (const item of (itemRows ?? []) as StoredMerchOrderItem[]) {
        const list = itemsByOrderId.get(item.order_id) ?? [];

        list.push(item);
        itemsByOrderId.set(item.order_id, list);
      }

      return orders.map((order) => ({
        order,
        items: itemsByOrderId.get(order.id) ?? [],
      }));
    },

    async setOrderFulfilled(
      editionId: string,
      orderId: string,
      fulfilled: boolean,
      actorEmail: string,
    ): Promise<{ order: StoredMerchOrder; items: StoredMerchOrderItem[] }> {
      const now = new Date().toISOString();
      const fulfilledAt = fulfilled ? now : null;
      const fulfilledBy = fulfilled ? actorEmail : null;

      if (!useSupabase) {
        const updatedOrder = await updateData<StoredMerchOrder, StoredMerchOrder | null>(
          MOCK_MERCH_ORDERS_FILE,
          (all) => {
            let matched: StoredMerchOrder | null = null;
            const data = all.map((row) => {
              if (row.edition_id !== editionId || row.id !== orderId) return row;
              matched = {
                ...row,
                fulfilled_at: fulfilledAt,
                fulfilled_by: fulfilledBy,
                updated_at: now,
              };

              return matched;
            });

            return { data, result: matched };
          },
        );

        if (!updatedOrder) {
          throw new WebsiteMerchError(404, 'Merch order not found.');
        }

        const items = (await readData<StoredMerchOrderItem>(MOCK_MERCH_ORDER_ITEMS_FILE))
          .filter((item) => item.order_id === updatedOrder.id);

        return { order: updatedOrder, items };
      }

      const supabase = getSupabaseAdminClient(c);
      const { data: updated, error } = await supabase
        .from('annual_conference_merch_orders')
        .update({
          fulfilled_at: fulfilledAt,
          fulfilled_by: fulfilledBy,
          updated_at: now,
        })
        .eq('edition_id', editionId)
        .eq('id', orderId)
        .select('*')
        .maybeSingle();

      if (error) {
        throw new Error(`Unable to update merch order fulfillment: ${error.message}`);
      }
      if (!updated) {
        throw new WebsiteMerchError(404, 'Merch order not found.');
      }

      const { data: itemRows, error: itemsError } = await supabase
        .from('annual_conference_merch_order_items')
        .select('*')
        .eq('order_id', orderId)
        .order('created_at', { ascending: true });

      if (itemsError) {
        throw new Error(`Unable to load merch order items: ${itemsError.message}`);
      }

      return {
        order: updated as StoredMerchOrder,
        items: (itemRows ?? []) as StoredMerchOrderItem[],
      };
    },
  };
}
