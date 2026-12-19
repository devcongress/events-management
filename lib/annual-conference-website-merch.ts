import { z } from 'zod';

export const PUBLIC_WEBSITE_MERCH_PATH = '/api/public/annual-conference/2026/merch';
export const ORGANIZER_WEBSITE_MERCH_PATH = '/api/annual-conference/:year/website-merch';

export interface WebsiteMerchVisibilityState {
  visible: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface PublicWebsiteMerchResponse {
  year: 2026;
  visible: boolean;
  updatedAt: string | null;
}

export interface OrganizerWebsiteMerchResponse {
  year: number;
  visible: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

export const websiteMerchVisibilitySchema = z.object({
  visible: z.boolean(),
}).strict();
