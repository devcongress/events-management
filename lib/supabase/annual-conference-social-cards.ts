import crypto from 'crypto';
import { completeTestDispatchOrigin } from '@/server/complete-test-dispatch';
import type { Context } from 'hono';
import { DEVCON26_SOCIAL_CARD_BUCKET, hashDevcon26SocialCardCapability, type Devcon26SocialCardRole } from '@/lib/annual-conference-social-cards';
import { getSupabaseAdminClient, isSupabaseRuntimeEnabled } from '@/lib/supabase/server';
import { evictCachedStorageObject, sniffRasterImageType } from '@/server/http/storage-edge-cache';

export type AnnualConferenceSocialCard = {
  is_test?: boolean;
  id: string;
  edition_id: string;
  role: Devcon26SocialCardRole;
  display_name: string;
  public_slug: string;
  photo_path: string | null;
  crop_x: number;
  crop_y: number;
  crop_scale: number;
  public_enabled: boolean;
  revoked_at: string | null;
  ticket_id: string | null;
  session_id: string | null;
};

export type AnnualConferenceSocialCardEmailDelivery = {
  id: string;
  recipient_name: string;
  recipient_email: string;
  capability: string;
  idempotency_key: string;
  collection_order_id: string | null;
};

function mapCard(row: Record<string, unknown>): AnnualConferenceSocialCard {
  return {
    is_test: Boolean(row.is_test),
    id: String(row.id), edition_id: String(row.edition_id), role: row.subject_type as 'attendee' | 'speaker',
    display_name: String(row.display_name), public_slug: String(row.public_slug), photo_path: typeof row.photo_path === 'string' ? row.photo_path : null,
    crop_x: Number(row.crop_x), crop_y: Number(row.crop_y), crop_scale: Number(row.crop_scale), public_enabled: Boolean(row.public_enabled),
    revoked_at: typeof row.revoked_at === 'string' ? row.revoked_at : null,
    ticket_id: typeof row.ticket_id === 'string' ? row.ticket_id : null,
    session_id: typeof row.session_id === 'string' ? row.session_id : null,
  };
}

async function socialCardSubjectIsEligible(card: AnnualConferenceSocialCard, c?: Context): Promise<boolean> {
  const client = getSupabaseAdminClient(c);

  if (card.role === 'attendee') {
    if (!card.ticket_id) return false;
    const result = await client.from('annual_conference_tickets').select('id').eq('id', card.ticket_id).in('status', ['issued', 'checked_in']).maybeSingle();

    if (result.error) throw new Error(result.error.message);

    return Boolean(result.data);
  }

  if (!card.session_id) return false;
  const result = await client
    .from('annual_conference_sessions')
    .select('id, annual_conference_speaker_submissions!inner(status, selected_session_id)')
    .eq('id', card.session_id)
    .eq('status', 'confirmed')
    .eq('annual_conference_speaker_submissions.status', 'selected')
    .eq('annual_conference_speaker_submissions.selected_session_id', card.session_id)
    .maybeSingle();

  if (result.error) throw new Error(result.error.message);

  return Boolean(result.data);
}

export async function issueSupabaseAnnualConferenceSocialCardDelivery(input: { editionId: string; subjectType: 'attendee' | 'speaker'; subjectId: string }, c?: Context) {
  if (!isSupabaseRuntimeEnabled(c)) return null;
  const result = await getSupabaseAdminClient(c).rpc('issue_annual_conference_social_card_delivery' as never, {
    p_edition_id: input.editionId, p_subject_type: input.subjectType, p_subject_id: input.subjectId,
  } as never) as unknown as { data: Array<{ social_card_id: string; management_capability: string }> | null; error: { message: string } | null };

  if (result.error) throw new Error(result.error.message);

  return result.data?.[0] ?? null;
}

export async function claimSupabaseAnnualConferenceSocialCardEmailDeliveries(claimToken: string, limit: number, c?: Context, options: Readonly<{ managed?: boolean }> = {}): Promise<AnnualConferenceSocialCardEmailDelivery[]> {
  if (!isSupabaseRuntimeEnabled(c)) throw new Error('Social-card delivery storage is not configured.');
  const previewOrigin = completeTestDispatchOrigin(c, options);
  const result = await getSupabaseAdminClient(c).rpc((previewOrigin ? 'claim_complete_test_only_social_emails' : 'claim_annual_conference_social_card_email_outbox') as never, {
    ...(previewOrigin ? { p_origin: previewOrigin } : {}),
    p_claim_token: claimToken,
    p_limit: limit,
  } as never) as unknown as { data: AnnualConferenceSocialCardEmailDelivery[] | null; error: { message: string } | null };

  if (result.error) throw new Error(result.error.message);

  return result.data ?? [];
}

export async function finalizeSupabaseAnnualConferenceSocialCardEmailDelivery(input: {
  deliveryId: string;
  claimToken: string;
  status: 'accepted' | 'failed';
  providerEmailId?: string;
  lastError?: string;
  nextAttemptAt?: string;
}, c?: Context): Promise<void> {
  if (!isSupabaseRuntimeEnabled(c)) throw new Error('Social-card delivery storage is not configured.');
  const result = await getSupabaseAdminClient(c).rpc('finalize_annual_conference_social_card_email_outbox' as never, {
    p_outbox_id: input.deliveryId,
    p_claim_token: input.claimToken,
    p_status: input.status,
    p_provider_email_id: input.providerEmailId ?? null,
    p_last_error: input.lastError ?? null,
    p_next_attempt_at: input.nextAttemptAt ?? null,
  } as never) as unknown as { error: { message: string } | null };

  if (result.error) throw new Error(result.error.message);
}

export async function getSupabaseAnnualConferenceSocialCardByCapability(capability: string, c?: Context): Promise<AnnualConferenceSocialCard | null | undefined> {
  if (!isSupabaseRuntimeEnabled(c)) return undefined;
  const result = await getSupabaseAdminClient(c).from('annual_conference_social_cards' as never).select('*').eq('management_token_hash', hashDevcon26SocialCardCapability(capability)).is('revoked_at', null).maybeSingle() as unknown as { data: Record<string, unknown> | null; error: { message: string } | null };

  if (result.error) throw new Error(result.error.message);

  if (!result.data) return null;
  const card = mapCard(result.data);

  return await socialCardSubjectIsEligible(card, c) ? card : null;
}

export async function getSupabaseAnnualConferenceSocialCardCollection(capability: string, c?: Context) {
  if (!isSupabaseRuntimeEnabled(c)) return undefined;
  const result = await getSupabaseAdminClient(c).rpc('get_annual_conference_social_card_collection' as never, {
    p_capability: capability,
  } as never) as unknown as {
    data: Array<{ seat_number: number; display_name: string; crop_x: number; crop_y: number; crop_scale: number; public_enabled: boolean; public_slug: string; photo_available: boolean }> | null;
    error: { message: string } | null;
  };

  if (result.error) throw new Error(result.error.message);

  return result.data ?? [];
}

export async function getSupabaseAnnualConferenceSocialCardByCollectionCapability(capability: string, seatNumber: number, c?: Context): Promise<AnnualConferenceSocialCard | null | undefined> {
  if (!isSupabaseRuntimeEnabled(c)) return undefined;
  const client = getSupabaseAdminClient(c);
  const collectionResult = await client.from('annual_conference_social_card_collections' as never)
    .select('order_id')
    .eq('capability_hash', hashDevcon26SocialCardCapability(capability))
    .maybeSingle() as unknown as { data: { order_id: string } | null; error: { message: string } | null };

  if (collectionResult.error) throw new Error(collectionResult.error.message);
  if (!collectionResult.data) return null;

  const orderResult = await client.from('annual_conference_ticket_orders')
    .select('id')
    .eq('id', collectionResult.data.order_id)
    .eq('status', 'paid')
    .maybeSingle();

  if (orderResult.error) throw new Error(orderResult.error.message);
  if (!orderResult.data) return null;

  const ticketResult = await client.from('annual_conference_tickets')
    .select('id')
    .eq('order_id', collectionResult.data.order_id)
    .eq('order_seat_number', seatNumber)
    .in('status', ['issued', 'checked_in'])
    .maybeSingle();

  if (ticketResult.error) throw new Error(ticketResult.error.message);
  if (!ticketResult.data) return null;

  const cardResult = await client.from('annual_conference_social_cards' as never)
    .select('*')
    .eq('ticket_id', ticketResult.data.id)
    .is('revoked_at', null)
    .maybeSingle() as unknown as { data: Record<string, unknown> | null; error: { message: string } | null };

  if (cardResult.error) throw new Error(cardResult.error.message);

  return cardResult.data ? mapCard(cardResult.data) : null;
}

export async function getSupabaseAnnualConferenceSocialCardCollectionByOrder(orderId: string, c?: Context) {
  if (!isSupabaseRuntimeEnabled(c)) return undefined;
  const client = getSupabaseAdminClient(c);
  const orderResult = await client.from('annual_conference_ticket_orders').select('id').eq('id', orderId).eq('status', 'paid').maybeSingle();

  if (orderResult.error) throw new Error(orderResult.error.message);
  if (!orderResult.data) return null;

  const ticketResult = await client.from('annual_conference_tickets')
    .select('id, order_seat_number')
    .eq('order_id', orderId)
    .in('status', ['issued', 'checked_in'])
    .order('order_seat_number');

  if (ticketResult.error) throw new Error(ticketResult.error.message);

  const tickets = ticketResult.data ?? [];
  const cardsResult = tickets.length
    ? await client.from('annual_conference_social_cards' as never).select('*').in('ticket_id', tickets.map((ticket) => ticket.id)).is('revoked_at', null) as unknown as { data: Array<Record<string, unknown>> | null; error: { message: string } | null }
    : { data: [], error: null };

  if (cardsResult.error) throw new Error(cardsResult.error.message);
  const cardsByTicket = new Map((cardsResult.data ?? []).map((row) => [String(row.ticket_id), mapCard(row)]));

  return tickets.flatMap((ticket) => {
    const card = cardsByTicket.get(ticket.id);

    return card ? [{ seat_number: ticket.order_seat_number, card }] : [];
  });
}

export async function getSupabaseAnnualConferenceSocialCardByOrderSeat(orderId: string, seatNumber: number, c?: Context): Promise<AnnualConferenceSocialCard | null | undefined> {
  if (!isSupabaseRuntimeEnabled(c)) return undefined;
  const client = getSupabaseAdminClient(c);
  const orderResult = await client.from('annual_conference_ticket_orders').select('id').eq('id', orderId).eq('status', 'paid').maybeSingle();

  if (orderResult.error) throw new Error(orderResult.error.message);
  if (!orderResult.data) return null;

  const ticketResult = await client.from('annual_conference_tickets')
    .select('id')
    .eq('order_id', orderId)
    .eq('order_seat_number', seatNumber)
    .in('status', ['issued', 'checked_in'])
    .maybeSingle();

  if (ticketResult.error) throw new Error(ticketResult.error.message);
  if (!ticketResult.data) return null;

  const cardResult = await client.from('annual_conference_social_cards' as never)
    .select('*')
    .eq('ticket_id', ticketResult.data.id)
    .is('revoked_at', null)
    .maybeSingle() as unknown as { data: Record<string, unknown> | null; error: { message: string } | null };

  if (cardResult.error) throw new Error(cardResult.error.message);

  return cardResult.data ? mapCard(cardResult.data) : null;
}

export async function getSupabasePublicAnnualConferenceSocialCard(slug: string, c?: Context): Promise<AnnualConferenceSocialCard | null | undefined> {
  if (!isSupabaseRuntimeEnabled(c)) return undefined;
  const result = await getSupabaseAdminClient(c).from('annual_conference_social_cards' as never).select('*').eq('public_slug', slug).eq('public_enabled', true).is('revoked_at', null).maybeSingle() as unknown as { data: Record<string, unknown> | null; error: { message: string } | null };

  if (result.error) throw new Error(result.error.message);

  if (!result.data) return null;
  const card = mapCard(result.data);

  return await socialCardSubjectIsEligible(card, c) ? card : null;
}

export async function updateSupabaseAnnualConferenceSocialCard(id: string, input: { displayName?: string; crop?: { x: number; y: number; scale: number }; publicEnabled?: boolean; photoPath?: string | null }, c?: Context): Promise<AnnualConferenceSocialCard | null> {
  if (!isSupabaseRuntimeEnabled(c)) return null;
  const payload: Record<string, unknown> = {};

  if (input.displayName !== undefined) payload.display_name = input.displayName;
  if (input.crop) Object.assign(payload, { crop_x: input.crop.x, crop_y: input.crop.y, crop_scale: input.crop.scale });
  if (input.publicEnabled !== undefined) payload.public_enabled = input.publicEnabled;
  if (input.photoPath !== undefined) payload.photo_path = input.photoPath;
  const result = await getSupabaseAdminClient(c).from('annual_conference_social_cards' as never).update(payload as never).eq('id', id).select('*').single() as unknown as { data: Record<string, unknown> | null; error: { message: string } | null };

  if (result.error) throw new Error(result.error.message);

  return result.data ? mapCard(result.data) : null;
}

export async function uploadSupabaseAnnualConferenceSocialCardPhoto(cardId: string, file: File, c?: Context): Promise<string> {
  if (!isSupabaseRuntimeEnabled(c)) throw new Error('Social-card media storage is not configured.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const detectedType = sniffRasterImageType(bytes);

  if (!detectedType || detectedType !== file.type) {
    throw new Error('Image content does not match the selected raster image type.');
  }
  const extension = detectedType === 'image/jpeg' ? 'jpg' : detectedType.slice('image/'.length);
  const path = `cards/${cardId}/${crypto.randomUUID()}.${extension}`;
  const { error } = await getSupabaseAdminClient(c).storage.from(DEVCON26_SOCIAL_CARD_BUCKET).upload(path, bytes, { contentType: detectedType, cacheControl: '31536000', upsert: false });

  if (error) throw new Error(error.message);

  return path;
}

export async function removeSocialCardStorageObject(photoPath: string | null | undefined, c?: Context): Promise<void> {
  if (!photoPath || !isSupabaseRuntimeEnabled(c)) return;
  await getSupabaseAdminClient(c).storage.from(DEVCON26_SOCIAL_CARD_BUCKET).remove([photoPath]).catch(() => undefined);
  await evictCachedStorageObject(c, DEVCON26_SOCIAL_CARD_BUCKET, photoPath);
}

/**
 * Detach only the photo observed by the caller before deleting its unique storage
 * object. A concurrent replacement is left untouched.
 */
export async function removeSpeakerSocialCardPhoto(id: string, photoPath: string, c?: Context): Promise<AnnualConferenceSocialCard | null> {
  if (!isSupabaseRuntimeEnabled(c)) throw new Error('Social-card media storage is not configured.');
  const client = getSupabaseAdminClient(c);
  const detached = await client.from('annual_conference_social_cards' as never)
    .update({ photo_path: null } as never)
    .eq('id', id)
    .eq('photo_path', photoPath)
    .is('revoked_at', null)
    .select('*')
    .maybeSingle() as unknown as { data: Record<string, unknown> | null; error: { message: string } | null };

  if (detached.error) throw new Error(detached.error.message);
  if (!detached.data) return null;
  try {
    const removed = await client.storage.from(DEVCON26_SOCIAL_CARD_BUCKET).remove([photoPath]);

    if (removed.error) throw new Error(removed.error.message);
    await evictCachedStorageObject(c, DEVCON26_SOCIAL_CARD_BUCKET, photoPath);
  } catch {
    // Restore the reference only if another request has not already replaced it.
    await client.from('annual_conference_social_cards' as never)
      .update({ photo_path: photoPath } as never)
      .eq('id', id)
      .is('photo_path', null)
      .is('revoked_at', null);

    throw new Error('Unable to remove the badge photo from storage.');
  }

  return mapCard(detached.data);
}

/** Creates a private card once per accepted session without rotating existing links. */
export async function ensureSpeakerSocialCard(input: { editionId: string; sessionId: string; name: string }, c?: Context): Promise<AnnualConferenceSocialCard | null> {
  if (!isSupabaseRuntimeEnabled(c)) return null;
  const client = getSupabaseAdminClient(c);
  const existing = await client.from('annual_conference_social_cards' as never).select('*').eq('session_id', input.sessionId).eq('edition_id', input.editionId).maybeSingle() as unknown as { data: Record<string, unknown> | null; error: { message: string } | null };

  if (existing.error) throw new Error(existing.error.message);
  if (existing.data) return mapCard(existing.data);
  const capability = crypto.randomBytes(32).toString('base64url');
  const created = await client.from('annual_conference_social_cards' as never).upsert({
    edition_id: input.editionId,
    subject_type: 'speaker',
    session_id: input.sessionId,
    display_name: input.name,
    management_token_hash: hashDevcon26SocialCardCapability(capability),
    public_slug: crypto.randomBytes(24).toString('base64url'),
  } as never, { onConflict: 'session_id', ignoreDuplicates: true }).select('*').maybeSingle() as unknown as { data: Record<string, unknown> | null; error: { message: string } | null };

  if (created.error) throw new Error(created.error.message);
  if (created.data) return mapCard(created.data);
  const raced = await client.from('annual_conference_social_cards' as never).select('*').eq('session_id', input.sessionId).eq('edition_id', input.editionId).single() as unknown as { data: Record<string, unknown> | null; error: { message: string } | null };

  if (raced.error) throw new Error(raced.error.message);

  return raced.data ? mapCard(raced.data) : null;
}
