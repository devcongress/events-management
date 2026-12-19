import { z } from 'zod';

export const PUBLIC_WEBSITE_MERCH_PATH = '/api/public/annual-conference/2026/merch';
export const PUBLIC_WEBSITE_MERCH_IMAGE_PATH = `${PUBLIC_WEBSITE_MERCH_PATH}/:itemId/image`;
export const ORGANIZER_WEBSITE_MERCH_PATH = '/api/annual-conference/:year/website-merch';
export const ORGANIZER_WEBSITE_MERCH_ITEM_IMAGE_PATH = `${ORGANIZER_WEBSITE_MERCH_PATH}/items/:itemId/image`;
export const WEBSITE_MERCH_ITEM_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export type WebsiteMerchItemKind = 'shirt' | 'tote';

export interface WebsiteMerchSeedItem {
  id: string;
  kind: WebsiteMerchItemKind;
  name: string;
  description: string;
  material: string;
  detail: string;
  sortOrder: number;
}

export const DEVCON26_DEFAULT_WEBSITE_MERCH_ITEMS: readonly WebsiteMerchSeedItem[] = [
  {
    id: 'shirt-1',
    kind: 'shirt',
    name: 'DevCon26 T-Shirt · Light',
    description: 'Relaxed-fit heavyweight cotton tee with our limited DevCon26 Accra mark.',
    material: 'Heavyweight cotton',
    detail: 'Sizes & pricing soon',
    sortOrder: 0,
  },
  {
    id: 'tote-bag',
    kind: 'tote',
    name: 'DevCongress Tote Bag',
    description: 'Sized for a 16-inch laptop, notebook, and meetup essentials.',
    material: 'Heavyweight canvas',
    detail: 'Pickup at DevCon26',
    sortOrder: 1,
  },
  {
    id: 'shirt-2',
    kind: 'shirt',
    name: 'DevCon26 T-Shirt · Dark',
    description: 'Classic conference tee crafted for everyday builds and community nights.',
    material: 'Heavyweight cotton',
    detail: 'Sizes & pricing soon',
    sortOrder: 2,
  },
] as const;

export interface StoredWebsiteMerchItem {
  edition_id: string;
  id: string;
  kind: WebsiteMerchItemKind;
  name: string;
  description: string;
  material: string;
  detail: string;
  image_storage_path: string | null;
  image_revision: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
  updated_by: string;
}

export interface PublicWebsiteMerchItem {
  id: string;
  kind: WebsiteMerchItemKind;
  name: string;
  description: string;
  material: string;
  detail: string;
  imageUrl: string | null;
  imageVersion: string | null;
}

export interface WebsiteMerchVisibilityState {
  visible: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface PublicWebsiteMerchResponse {
  year: 2026;
  visible: boolean;
  updatedAt: string | null;
  items: PublicWebsiteMerchItem[];
}

export interface OrganizerWebsiteMerchResponse {
  year: number;
  visible: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
  items: PublicWebsiteMerchItem[];
}

export const websiteMerchVisibilitySchema = z.object({
  visible: z.boolean(),
}).strict();
