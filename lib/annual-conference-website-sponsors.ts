import { z } from 'zod';
import { safePublicResourceUrl } from '@/lib/safe-url';

export const WEBSITE_SPONSOR_CATEGORIES = ['sponsors', 'media', 'community', 'showcase'] as const;

export type WebsiteSponsorCategory = (typeof WEBSITE_SPONSOR_CATEGORIES)[number];

export interface WebsiteSponsorCategoryMeta {
  id: WebsiteSponsorCategory;
  label: string;
  singularLabel: string;
  description: string;
  isSponsor: boolean;
}

export const WEBSITE_SPONSOR_CATEGORY_META: readonly WebsiteSponsorCategoryMeta[] = [
  {
    id: 'sponsors',
    label: 'Sponsors',
    singularLabel: 'Sponsor',
    description: 'Backing the venue, accessibility, and full-day conference experience.',
    isSponsor: true,
  },
  {
    id: 'media',
    label: 'Media Partners',
    singularLabel: 'Media Partner',
    description: 'Amplifying the stories, sessions, and builders in the room.',
    isSponsor: false,
  },
  {
    id: 'community',
    label: 'Community Partners',
    singularLabel: 'Community Partner',
    description: 'Connecting developer circles and ecosystems across Ghana.',
    isSponsor: false,
  },
  {
    id: 'showcase',
    label: 'Product Showcases',
    singularLabel: 'Product Showcase',
    description: 'Products and demos featured in the conference programme without appearing in the public Sponsors & Partners section.',
    isSponsor: false,
  },
] as const;

export const WEBSITE_SPONSOR_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
export const WEBSITE_SPONSOR_HEX_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const SEED_LOCAL_LOGO_PATTERN = /^\/images\/partners\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,120}$/;

export interface WebsiteSponsorSeedItem {
  id: string;
  category: WebsiteSponsorCategory;
  name: string;
  website_url: string | null;
  background_color: string | null;
  seed_logo_url: string;
  sort_order: number;
}

export interface StoredWebsiteSponsor {
  edition_id: string;
  id: string;
  category: WebsiteSponsorCategory;
  name: string;
  website_url: string | null;
  background_color: string | null;
  seed_logo_url: string | null;
  logo_storage_path: string | null;
  logo_revision: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
  updated_by: string;
}

export interface PublicWebsiteSponsor {
  id: string;
  category: WebsiteSponsorCategory;
  name: string;
  url: string | null;
  backgroundColor: string | null;
  logoUrl: string;
  logoVersion: string | null;
}

export interface OrganizerWebsiteSponsor extends PublicWebsiteSponsor {
  seedLogoUrl: string | null;
  hasUploadedLogo: boolean;
  sortOrder: number;
  updatedAt: string;
  updatedBy: string;
}

export const DEVCON26_INITIAL_WEBSITE_SPONSORS: readonly WebsiteSponsorSeedItem[] = [
  {
    id: 'paystack',
    category: 'sponsors',
    name: 'Paystack',
    website_url: 'https://paystack.com/',
    background_color: '#f1fef4f2',
    seed_logo_url: 'https://cdn-assets-cloud.frontify.com/s3/frontify-cloud-files-us/eyJwYXRoIjoiZnJvbnRpZnlcL2FjY291bnRzXC8yYVwvMTQxNzczXC9wcm9qZWN0c1wvMTc4NjE0XC9hc3NldHNcL2E5XC8zNTI0MTM2XC9jYmJkNzA1OTEyN2NlOGU3ZDI5ZDM5NmJkMzhmMzkwNi0xNTY5MjE3MjIzLnBuZyJ9:frontify:xd65O1_BCk88mGEkjq6maiXPQH5Ol5Vhn97tbY1vl0c?width=1600&format=webp&quality=100',
    sort_order: 0,
  },
  {
    id: 'wewire',
    category: 'sponsors',
    name: 'WeWire',
    website_url: 'https://www.wewire.com/',
    background_color: '#fa4303',
    seed_logo_url: '/images/partners/wewire.png',
    sort_order: 1,
  },
  {
    id: 'ghana_digital_centres',
    category: 'sponsors',
    name: 'Ghana Digital Centres Limited',
    website_url: 'https://www.gdcl.gov.gh',
    background_color: '#000000',
    seed_logo_url: '/images/partners/ghana-digital-centres.png',
    sort_order: 2,
  },
  {
    id: 'dekka',
    category: 'sponsors',
    name: 'Dekka',
    website_url: null,
    background_color: '#ffffff',
    seed_logo_url: '/images/partners/dekka.png',
    sort_order: 3,
  },
  {
    id: 'reluinteractives',
    category: 'sponsors',
    name: 'Relu Interactives',
    website_url: null,
    background_color: '#000000',
    seed_logo_url: '/images/partners/reluinteractives.svg',
    sort_order: 4,
  },
  {
    id: 'appyl',
    category: 'sponsors',
    name: 'Appyl',
    website_url: 'https://appyl.ai',
    background_color: '#F2F0EA',
    seed_logo_url: '/images/partners/appyl.png',
    sort_order: 5,
  },
  {
    id: 'kweku_tech',
    category: 'media',
    name: 'Kweku Tech Media',
    website_url: 'https://kweku.tech',
    background_color: '#ffffff',
    seed_logo_url: '/images/partners/kweku-tech.png',
    sort_order: 0,
  },
  {
    id: 'slightly_techie',
    category: 'community',
    name: 'Slightly Techie',
    website_url: 'https://www.slightlytechie.com/',
    background_color: '#000000',
    seed_logo_url: '/images/partners/slightly-techie.png',
    sort_order: 0,
  },
  {
    id: 'developers_in_vogue',
    category: 'community',
    name: 'Developers in Vogue',
    website_url: 'https://developersinvogue.org/',
    background_color: '#000000',
    seed_logo_url: '/images/partners/developers-in-vogue.png',
    sort_order: 1,
  },
  {
    id: 'everything_open_source',
    category: 'community',
    name: 'Everything Open Source',
    website_url: 'https://everythingopensource.org/',
    background_color: '#ffffff',
    seed_logo_url: '/images/partners/everything-open-source.png',
    sort_order: 2,
  },
] as const;

export function websiteSponsorCategoryLabel(category: WebsiteSponsorCategory): string {
  return WEBSITE_SPONSOR_CATEGORY_META.find((item) => item.id === category)?.singularLabel ?? 'Sponsor';
}

export function normalizeWebsiteSponsorUrl(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();

  if (!trimmed) return null;
  if (trimmed.length > 2048) throw new Error('Website link must be 2048 characters or fewer.');

  let parsed: URL;

  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Enter a valid http:// or https:// website link.');
  }

  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new Error('Enter a valid http:// or https:// website link.');
  }

  return parsed.toString();
}

export function normalizeWebsiteSponsorBackgroundColor(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();

  if (!trimmed) return null;
  const prefixed = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;

  if (!WEBSITE_SPONSOR_HEX_COLOR_PATTERN.test(prefixed)) {
    throw new Error('Enter a hex color such as #F2F0EA or leave blank for no background.');
  }

  return prefixed;
}

export function normalizeWebsiteSponsorSeedLogoUrl(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();

  if (!trimmed) return null;
  if (SEED_LOCAL_LOGO_PATTERN.test(trimmed) && !trimmed.includes('..')) {
    return trimmed;
  }

  const safeHttps = safePublicResourceUrl(trimmed);

  if (!safeHttps) {
    throw new Error('Logo URL must be an https:// image URL.');
  }

  let parsed: URL;

  try {
    parsed = new URL(safeHttps);
  } catch {
    throw new Error('Logo URL must be an https:// image URL.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Logo URL must use https://.');
  }

  return parsed.toString();
}

export function slugifyWebsiteSponsorId(name: string, existingIds: ReadonlySet<string>): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'sponsor';

  const normalizedBase = /^[a-z0-9]/.test(base) ? base : `s_${base}`;

  if (!existingIds.has(normalizedBase)) return normalizedBase;

  for (let suffix = 2; suffix <= 999; suffix += 1) {
    const candidate = `${normalizedBase.slice(0, 58)}_${suffix}`;

    if (!existingIds.has(candidate)) return candidate;
  }

  return `${normalizedBase.slice(0, 50)}_${Date.now().toString(36)}`;
}

export const websiteSponsorCategorySchema = z.enum(WEBSITE_SPONSOR_CATEGORIES);

export const websiteSponsorMetadataSchema = z.object({
  name: z.string().trim().min(1, 'Enter the sponsor or partner name.').max(160, 'Name must be 160 characters or fewer.'),
  category: websiteSponsorCategorySchema,
  url: z.string().max(2048).nullable().optional(),
  backgroundColor: z.string().max(32).nullable().optional(),
  logoUrl: z.string().max(2048).nullable().optional(),
}).strict();

export const websiteSponsorPatchSchema = z.object({
  name: z.string().trim().min(1, 'Enter the sponsor or partner name.').max(160, 'Name must be 160 characters or fewer.').optional(),
  category: websiteSponsorCategorySchema.optional(),
  url: z.string().max(2048).nullable().optional(),
  backgroundColor: z.string().max(32).nullable().optional(),
  logoUrl: z.string().max(2048).nullable().optional(),
}).strict();

export const websiteSponsorReorderSchema = z.object({
  category: websiteSponsorCategorySchema,
  ordered_ids: z.array(z.string().regex(WEBSITE_SPONSOR_ID_PATTERN, 'Invalid sponsor identifier.')).min(1).max(200),
}).strict().refine(
  (value) => new Set(value.ordered_ids).size === value.ordered_ids.length,
  'Sponsor order contains duplicate identifiers.',
);
