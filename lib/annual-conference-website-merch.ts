import { z } from 'zod';

export const PUBLIC_WEBSITE_MERCH_PATH = '/api/public/annual-conference/2026/merch';
export const PUBLIC_WEBSITE_MERCH_YEAR_PATH = '/api/public/annual-conference/:year/merch';
export const PUBLIC_WEBSITE_MERCH_IMAGE_PATH = `${PUBLIC_WEBSITE_MERCH_PATH}/:itemId/image`;
export const PUBLIC_WEBSITE_MERCH_YEAR_IMAGE_PATH = `${PUBLIC_WEBSITE_MERCH_YEAR_PATH}/:itemId/image`;
export const PUBLIC_WEBSITE_MERCH_CHECKOUT_INITIALIZE_PATH = `${PUBLIC_WEBSITE_MERCH_PATH}/checkout/initialize`;
export const PUBLIC_WEBSITE_MERCH_CHECKOUT_VERIFY_PATH = `${PUBLIC_WEBSITE_MERCH_PATH}/checkout/verify`;
export const ORGANIZER_WEBSITE_MERCH_PATH = '/api/annual-conference/:year/website-merch';
export const ORGANIZER_WEBSITE_MERCH_ITEM_PATH = `${ORGANIZER_WEBSITE_MERCH_PATH}/items/:itemId`;
export const ORGANIZER_WEBSITE_MERCH_ITEM_IMAGE_PATH = `${ORGANIZER_WEBSITE_MERCH_PATH}/items/:itemId/image`;
export const ORGANIZER_WEBSITE_MERCH_ORDERS_PATH = `${ORGANIZER_WEBSITE_MERCH_PATH}/orders`;
export const ORGANIZER_WEBSITE_MERCH_ORDER_FULFILL_PATH = `${ORGANIZER_WEBSITE_MERCH_PATH}/orders/:orderId/fulfill`;
export const WEBSITE_MERCH_ITEM_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
export const MERCH_PAYMENT_REFERENCE_PATTERN = /^devcon26-merch-(?:test|live)-[a-f0-9]{32}$/;
export const WEBSITE_MERCH_SHIRT_SIZES = ['S', 'M', 'L', 'XL', '2XL'] as const;

export const DEFAULT_MERCH_PICKUP_LOCATION = 'Accra Digital Center';
export type WebsiteMerchItemKind = 'shirt' | 'tote';
export type WebsiteMerchShirtSize = typeof WEBSITE_MERCH_SHIRT_SIZES[number];
export type MerchPaymentMode = 'live' | 'test';
export type MerchOrderStatus = 'pending' | 'paid' | 'failed';
export type MerchFulfillmentMethod = 'pickup' | 'courier';

export function isMerchCheckoutRequest(path: string, method: string): boolean {
  return method === 'POST' && (
    path === PUBLIC_WEBSITE_MERCH_CHECKOUT_INITIALIZE_PATH
    || path === PUBLIC_WEBSITE_MERCH_CHECKOUT_VERIFY_PATH
  );
}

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
  price_minor: number | null;
  available_for_sale: boolean;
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
  priceMinor: number | null;
  availableForSale: boolean;
  availableSizes: string[];
}

export interface WebsiteMerchVisibilityState {
  visible: boolean;
  pickupLocation: string;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface PublicWebsiteMerchResponse {
  year: number;
  visible: boolean;
  pickupLocation: string;
  updatedAt: string | null;
  paymentMode: MerchPaymentMode;
  processingFeeRateBasisPoints: number;
  checkoutReady: boolean;
  items: PublicWebsiteMerchItem[];
}

export interface OrganizerWebsiteMerchResponse {
  year: number;
  visible: boolean;
  pickupLocation: string;
  updatedAt: string | null;
  updatedBy: string | null;
  items: PublicWebsiteMerchItem[];
}

export interface StoredMerchOrder {
  id: string;
  edition_id: string;
  checkout_request_key: string;
  reference: string;
  pickup_code: string;
  payment_mode: MerchPaymentMode;
  status: MerchOrderStatus;
  fulfillment_method?: MerchFulfillmentMethod;
  buyer_name: string;
  buyer_email: string;
  buyer_phone: string;
  subtotal_minor: number;
  processing_fee_minor: number;
  total_minor: number;
  currency: 'GHS';
  paystack_authorization_url: string | null;
  paystack_transaction_id: string | null;
  paid_at: string | null;
  confirmation_email_sent_at: string | null;
  fulfilled_at: string | null;
  fulfilled_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface StoredMerchOrderItem {
  id: string;
  order_id: string;
  item_id: string;
  item_name: string;
  kind: WebsiteMerchItemKind;
  size: WebsiteMerchShirtSize | null;
  quantity: number;
  unit_price_minor: number;
  line_total_minor: number;
  created_at: string;
}

export interface MerchOrderItemResponse {
  item_id: string;
  item_name: string;
  kind: WebsiteMerchItemKind;
  size: WebsiteMerchShirtSize | null;
  quantity: number;
  unit_price_minor: number;
  line_total_minor: number;
}

export interface PublicMerchOrderReceiptResponse {
  status: MerchOrderStatus;
  reference: string;
  pickup_code: string;
  payment_mode: MerchPaymentMode;
  fulfillment_method: MerchFulfillmentMethod;
  buyer_name: string;
  buyer_email: string;
  buyer_phone: string;
  subtotal_minor: number;
  processing_fee_minor: number;
  total_minor: number;
  currency: 'GHS';
  paid_at: string | null;
  email_sent: boolean;
  items: MerchOrderItemResponse[];
}

export interface OrganizerMerchOrderResponse {
  id: string;
  reference: string;
  pickupCode: string;
  paymentMode: MerchPaymentMode;
  status: MerchOrderStatus;
  fulfillmentMethod: MerchFulfillmentMethod;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  subtotalMinor: number;
  processingFeeMinor: number;
  totalMinor: number;
  currency: 'GHS';
  paidAt: string | null;
  confirmationEmailSentAt: string | null;
  fulfilledAt: string | null;
  fulfilledBy: string | null;
  createdAt: string;
  items: MerchOrderItemResponse[];
}

export const websiteMerchVisibilitySchema = z.object({
  visible: z.boolean().optional(),
  pickupLocation: z.string().trim().min(2).max(160).optional(),
}).strict().refine(
  (value) => value.visible !== undefined || value.pickupLocation !== undefined,
  { message: 'Provide visible or pickupLocation.' },
);

export const websiteMerchItemUpdateSchema = z.object({
  priceMinor: z.number().int().min(0).max(100_000_000).nullable(),
  availableForSale: z.boolean(),
}).strict();

export const websiteMerchOrderFulfillSchema = z.object({
  fulfilled: z.boolean(),
}).strict();

export const merchCheckoutItemSchema = z.object({
  item_id: z.string().regex(WEBSITE_MERCH_ITEM_ID_PATTERN),
  size: z.enum(WEBSITE_MERCH_SHIRT_SIZES).nullable(),
  quantity: z.number().int().min(1).max(20),
}).strict();

export const merchCheckoutInitializeSchema = z.object({
  checkout_request_key: z.string().uuid(),
  expected_mode: z.enum(['live', 'test']),
  turnstile_token: z.string().trim().min(1).max(2048),
  turnstile_action: z.literal('devcon26_merch_checkout'),
  buyer_name: z.string().trim().min(1).max(120).regex(/^[^\u0000-\u001f\u007f]+$/),
  buyer_email: z.string().trim().toLowerCase().email().max(254),
  buyer_phone: z.string().trim().min(6).max(32).regex(/^[^\u0000-\u001f\u007f]+$/),
  buyer_whatsapp: z.string().trim().min(6).max(32).regex(/^[^\u0000-\u001f\u007f]+$/).optional(),
  fulfillment_method: z.enum(['pickup', 'courier']).optional().default('pickup'),
  items: z.array(merchCheckoutItemSchema).min(1).max(20),
}).strict();

export const merchCheckoutVerifySchema = z.object({
  reference: z.string().regex(MERCH_PAYMENT_REFERENCE_PATTERN),
}).strict();
