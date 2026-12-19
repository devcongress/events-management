import { z } from 'zod';
import { safePublicResourceUrl } from '@/lib/safe-url';

export const WEBSITE_RESOURCE_KINDS = ['doc', 'sheet', 'slides', 'folder', 'form', 'link'] as const;

export type WebsiteResourceKind = (typeof WEBSITE_RESOURCE_KINDS)[number];

export interface WebsiteResourceKindMeta {
  id: WebsiteResourceKind;
  label: string;
  shortLabel: string;
}

export const WEBSITE_RESOURCE_KIND_META: readonly WebsiteResourceKindMeta[] = [
  { id: 'doc', label: 'Google Doc', shortLabel: 'Doc' },
  { id: 'sheet', label: 'Google Sheet', shortLabel: 'Sheet' },
  { id: 'slides', label: 'Google Slides', shortLabel: 'Slides' },
  { id: 'folder', label: 'Drive Folder', shortLabel: 'Folder' },
  { id: 'form', label: 'Google Form', shortLabel: 'Form' },
  { id: 'link', label: 'General Link', shortLabel: 'Link' },
] as const;

export const WEBSITE_RESOURCE_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface StoredWebsiteResource {
  id: string;
  edition_id: string;
  title: string;
  description: string | null;
  url: string;
  kind: WebsiteResourceKind;
  category: string | null;
  featured: boolean;
  published: boolean;
  sort_order: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface PublicWebsiteResource {
  id: string;
  title: string;
  description: string | null;
  url: string;
  kind: WebsiteResourceKind;
  category: string | null;
  featured: boolean;
  sortOrder: number;
  updatedAt: string;
}

export interface OrganizerWebsiteResource extends PublicWebsiteResource {
  published: boolean;
  createdBy: string;
  createdAt: string;
}

export interface PublicWebsiteResourcesResponse {
  year: number;
  updatedAt: string | null;
  resources: PublicWebsiteResource[];
}

export function websiteResourceKindLabel(kind: WebsiteResourceKind): string {
  return WEBSITE_RESOURCE_KIND_META.find((item) => item.id === kind)?.label ?? 'General Link';
}

export function websiteResourceKindShortLabel(kind: WebsiteResourceKind): string {
  return WEBSITE_RESOURCE_KIND_META.find((item) => item.id === kind)?.shortLabel ?? 'Link';
}

export function inferWebsiteResourceKind(rawUrl: string): WebsiteResourceKind {
  const trimmed = rawUrl.trim();

  if (!trimmed) return 'link';

  let parsed: URL;

  try {
    parsed = new URL(trimmed);
  } catch {
    return 'link';
  }

  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname.toLowerCase();

  if (host === 'forms.gle') return 'form';

  if (host === 'docs.google.com') {
    if (path.startsWith('/document')) return 'doc';
    if (path.startsWith('/spreadsheets')) return 'sheet';
    if (path.startsWith('/presentation')) return 'slides';
    if (path.startsWith('/forms')) return 'form';
  }

  if (host === 'drive.google.com') {
    if (
      path.startsWith('/drive/folders')
      || /^\/drive\/u\/\d+\/folders(?:\/|$)/.test(path)
      || path.startsWith('/folderview')
    ) {
      return 'folder';
    }
  }

  return 'link';
}

export function normalizeWebsiteResourceUrl(value: string | null | undefined): string {
  if (typeof value !== 'string') {
    throw new Error('Enter a valid https:// resource URL.');
  }

  const trimmed = value.trim();

  if (!trimmed) {
    throw new Error('Enter a resource URL.');
  }
  if (trimmed.length > 2048) {
    throw new Error('Resource URL must be 2048 characters or fewer.');
  }

  const safeUrl = safePublicResourceUrl(trimmed);

  if (!safeUrl) {
    throw new Error('Enter a valid public https:// resource URL without credentials.');
  }

  return safeUrl;
}

export function normalizeOptionalResourceText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();

  return trimmed || null;
}

const safeResourceUrlField = z
  .string()
  .trim()
  .min(1, 'Enter a resource URL.')
  .max(2048, 'Resource URL must be 2048 characters or fewer.')
  .refine((value) => safePublicResourceUrl(value) !== null, 'Enter a valid public https:// resource URL without credentials.');

const optionalDescriptionField = z
  .string()
  .trim()
  .max(500, 'Description must be 500 characters or fewer.')
  .nullable()
  .optional()
  .transform((value) => (value === undefined ? undefined : value && value.length > 0 ? value : null));

const optionalCategoryField = z
  .string()
  .trim()
  .max(80, 'Category must be 80 characters or fewer.')
  .nullable()
  .optional()
  .transform((value) => (value === undefined ? undefined : value && value.length > 0 ? value : null));

export const websiteResourceKindSchema = z.enum(WEBSITE_RESOURCE_KINDS);

export const websiteResourceCreateSchema = z.object({
  title: z.string().trim().min(1, 'Enter a resource title.').max(160, 'Title must be 160 characters or fewer.'),
  description: optionalDescriptionField,
  url: safeResourceUrlField,
  kind: websiteResourceKindSchema.optional(),
  category: optionalCategoryField,
  featured: z.boolean().optional(),
  published: z.boolean().optional(),
}).strict();

export const websiteResourcePatchSchema = z.object({
  title: z.string().trim().min(1, 'Enter a resource title.').max(160, 'Title must be 160 characters or fewer.').optional(),
  description: optionalDescriptionField,
  url: safeResourceUrlField.optional(),
  kind: websiteResourceKindSchema.optional(),
  category: optionalCategoryField,
  featured: z.boolean().optional(),
  published: z.boolean().optional(),
}).strict();

export const websiteResourceReorderSchema = z.object({
  ordered_ids: z.array(z.string().regex(WEBSITE_RESOURCE_UUID_PATTERN, 'Invalid resource identifier.')).min(1).max(200),
}).strict().refine(
  (value) => new Set(value.ordered_ids).size === value.ordered_ids.length,
  'Resource order contains duplicate identifiers.',
);
