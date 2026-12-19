import type { Context, Hono } from 'hono';
import { z } from 'zod';
import {
  FINANCE_RECEIPT_BUCKET,
  isFinanceReceiptImageType,
  sanitizeFinanceReceiptFileName,
  validateFinanceReceiptBytes,
  type AnnualConferenceFinanceReceipt,
  type FinanceReceiptMimeType,
} from '@/lib/annual-conference-finance-receipts';
import { getAdminSession, requireAdmin } from '@/lib/supabase/admin-auth';
import { getSupabaseAdminClient, isSupabaseServerConfigured } from '@/lib/supabase/server';
import {
  getAnnualConferenceEditionByYear,
  requireAnnualConferenceCapability,
} from '@/server/annual-conference-request';
import type { AppBindings } from '@/server/http/app-bindings';
import { internalErrorResponse } from '@/server/http/internal-error-response';
import { recordProtectedMutationAudit } from '@/server/protected-mutation';

const ALLOWED_FINANCE_ROLES = ['owner', 'organizer', 'member'] as const;
const yearParamSchema = z.coerce.number().int().min(2000).max(2200);
const uuidSchema = z.string().uuid();

const patchReceiptSchema = z.object({
  entry_id: z.string().uuid().nullable().optional(),
  notes: z.string().trim().max(300).nullable().optional(),
}).strict().refine(
  (value) => value.entry_id !== undefined || value.notes !== undefined,
  'Provide an entry link or note to update.',
);

interface ReceiptRow {
  id: string;
  edition_id: string;
  entry_id: string | null;
  file_name: string;
  content_type: FinanceReceiptMimeType;
  size_bytes: number;
  storage_path: string;
  uploaded_by_email: string;
  notes: string | null;
  created_at: string;
}

function toPublicReceipt(row: ReceiptRow): AnnualConferenceFinanceReceipt {
  return {
    id: row.id,
    edition_id: row.edition_id,
    entry_id: row.entry_id,
    file_name: row.file_name,
    content_type: row.content_type,
    size_bytes: row.size_bytes,
    uploaded_by_email: row.uploaded_by_email,
    notes: row.notes,
    created_at: row.created_at,
  };
}

function encodeContentDispositionFilename(fileName: string): string {
  return encodeURIComponent(fileName).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

async function resolveFinanceReceiptAccess(
  c: Context<AppBindings>,
  capability: 'finance.view' | 'finance.manage',
) {
  const adminError = await requireAdmin(c, [...ALLOWED_FINANCE_ROLES]);

  if (adminError) return { error: adminError };

  const parsedYear = yearParamSchema.safeParse(c.req.param('year'));

  if (!parsedYear.success) {
    return { error: c.json({ error: 'Invalid conference year.' }, 400) };
  }

  const capabilityError = await requireAnnualConferenceCapability(c, parsedYear.data, capability);

  if (capabilityError) return { error: capabilityError };

  if (!isSupabaseServerConfigured(c)) {
    return { error: c.json({ error: 'Receipt storage is temporarily unavailable.' }, 503) };
  }

  const edition = await getAnnualConferenceEditionByYear(parsedYear.data, c);

  if (!edition) {
    return { error: c.json({ error: 'Annual conference edition not found.' }, 404) };
  }

  const session = c.get('adminSession') ?? await getAdminSession(c);

  return {
    year: parsedYear.data,
    edition,
    actorEmail: session.authenticated ? session.email : 'unknown',
  };
}

async function entryBelongsToEdition(
  c: Context<AppBindings>,
  editionId: string,
  entryId: string,
): Promise<boolean> {
  const result = await getSupabaseAdminClient(c)
    .from('annual_conference_finance_entries' as never)
    .select('id')
    .eq('id', entryId)
    .eq('edition_id', editionId)
    .maybeSingle() as unknown as { data: { id: string } | null; error: unknown };

  if (result.error) throw result.error;

  return Boolean(result.data?.id);
}

export function registerAnnualConferenceFinanceReceiptRoutes(app: Hono<AppBindings>): void {
  const basePath = '/api/annual-conference/:year/finance/receipts';

  app.get(basePath, async (c) => {
    c.header('Cache-Control', 'no-store');
    try {
      const access = await resolveFinanceReceiptAccess(c, 'finance.view');

      if ('error' in access) return access.error;

      const rawEntryId = c.req.query('entryId');
      let entryId: string | null = null;

      if (rawEntryId) {
        const parsedEntryId = uuidSchema.safeParse(rawEntryId);

        if (!parsedEntryId.success) {
          return c.json({ error: 'Invalid finance entry ID.' }, 400);
        }
        entryId = parsedEntryId.data;
      }

      const client = getSupabaseAdminClient(c);
      let query = client
        .from('annual_conference_finance_receipts' as never)
        .select('*')
        .eq('edition_id', access.edition.id)
        .order('created_at', { ascending: false });

      if (entryId) {
        query = query.eq('entry_id', entryId);
      }

      const result = await query as unknown as { data: ReceiptRow[] | null; error: unknown };

      if (result.error) throw result.error;

      return c.json({
        receipts: (result.data ?? []).map(toPublicReceipt),
      });
    } catch (error) {
      return internalErrorResponse(c, 'finance_receipts_list_failed', error, 'Unable to load payment receipts.');
    }
  });

  app.post(basePath, async (c) => {
    c.header('Cache-Control', 'no-store');
    try {
      const access = await resolveFinanceReceiptAccess(c, 'finance.manage');

      if ('error' in access) return access.error;

      const form = await c.req.formData().catch(() => null);
      const file = form?.get('file');

      if (!(file instanceof File)) {
        return c.json({ error: 'Choose a JPG, PNG, WebP, or PDF receipt file.' }, 400);
      }

      const rawEntryId = form?.get('entry_id');
      let entryId: string | null = null;

      if (typeof rawEntryId === 'string' && rawEntryId.trim() !== '') {
        const parsedEntryId = uuidSchema.safeParse(rawEntryId.trim());

        if (!parsedEntryId.success) {
          return c.json({ error: 'Invalid finance entry ID.' }, 400);
        }
        entryId = parsedEntryId.data;
      }

      const rawNotes = form?.get('notes');
      let notes: string | null = null;

      if (typeof rawNotes === 'string' && rawNotes.trim() !== '') {
        const trimmedNotes = rawNotes.trim();

        if (trimmedNotes.length > 300) {
          return c.json({ error: 'Receipt note must be 300 characters or fewer.' }, 400);
        }
        notes = trimmedNotes;
      }

      const arrayBuffer = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      const contentType = validateFinanceReceiptBytes(file.name, file.type, bytes);

      if (!contentType) {
        return c.json({ error: 'Choose a valid JPG, PNG, WebP, or PDF receipt no larger than 8 MB.' }, 400);
      }

      if (entryId) {
        const exists = await entryBelongsToEdition(c, access.edition.id, entryId);

        if (!exists) {
          return c.json({ error: 'Selected finance entry was not found for this conference year.' }, 404);
        }
      }

      const id = crypto.randomUUID();
      const fileName = sanitizeFinanceReceiptFileName(file.name);
      const storagePath = `${access.edition.id}/${id}`;
      const client = getSupabaseAdminClient(c);

      const uploaded = await client.storage
        .from(FINANCE_RECEIPT_BUCKET)
        .upload(storagePath, arrayBuffer, { contentType, upsert: false });

      if (uploaded.error) throw uploaded.error;

      const inserted = await client
        .from('annual_conference_finance_receipts' as never)
        .insert({
          id,
          edition_id: access.edition.id,
          entry_id: entryId,
          file_name: fileName,
          content_type: contentType,
          size_bytes: bytes.byteLength,
          storage_path: storagePath,
          uploaded_by_email: access.actorEmail,
          notes,
        } as never)
        .select('*')
        .single() as unknown as { data: ReceiptRow | null; error: unknown };

      if (inserted.error || !inserted.data) {
        await client.storage.from(FINANCE_RECEIPT_BUCKET).remove([storagePath]);

        throw inserted.error ?? new Error('Receipt metadata was not saved.');
      }

      await recordProtectedMutationAudit(c, {
        action: 'annual_conference_finance.receipt_uploaded',
        targetType: 'annual_conference_finance_receipt',
        targetId: inserted.data.id,
        metadata: {
          year: access.year,
          editionId: access.edition.id,
          entryId: inserted.data.entry_id,
          contentType: inserted.data.content_type,
          sizeBytes: inserted.data.size_bytes,
        },
      });

      return c.json({ receipt: toPublicReceipt(inserted.data) }, 201);
    } catch (error) {
      return internalErrorResponse(c, 'finance_receipt_upload_failed', error, 'Unable to upload the receipt. Please try again.');
    }
  });

  app.patch(`${basePath}/:receiptId`, async (c) => {
    c.header('Cache-Control', 'no-store');
    try {
      const access = await resolveFinanceReceiptAccess(c, 'finance.manage');

      if ('error' in access) return access.error;

      const receiptId = uuidSchema.safeParse(c.req.param('receiptId'));

      if (!receiptId.success) {
        return c.json({ error: 'Receipt not found.' }, 404);
      }

      const parsed = patchReceiptSchema.safeParse(await c.req.json().catch(() => null));

      if (!parsed.success) {
        return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid receipt update.' }, 400);
      }

      if (parsed.data.entry_id) {
        const exists = await entryBelongsToEdition(c, access.edition.id, parsed.data.entry_id);

        if (!exists) {
          return c.json({ error: 'Selected finance entry was not found for this conference year.' }, 404);
        }
      }

      const patch: Record<string, unknown> = {};

      if (parsed.data.entry_id !== undefined) patch.entry_id = parsed.data.entry_id;
      if (parsed.data.notes !== undefined) patch.notes = parsed.data.notes || null;

      const updated = await getSupabaseAdminClient(c)
        .from('annual_conference_finance_receipts' as never)
        .update(patch as never)
        .eq('id', receiptId.data)
        .eq('edition_id', access.edition.id)
        .select('*')
        .maybeSingle() as unknown as { data: ReceiptRow | null; error: unknown };

      if (updated.error) throw updated.error;
      if (!updated.data) return c.json({ error: 'Receipt not found.' }, 404);

      await recordProtectedMutationAudit(c, {
        action: 'annual_conference_finance.receipt_updated',
        targetType: 'annual_conference_finance_receipt',
        targetId: updated.data.id,
        metadata: {
          year: access.year,
          editionId: access.edition.id,
          entryId: updated.data.entry_id,
        },
      });

      return c.json({ receipt: toPublicReceipt(updated.data) });
    } catch (error) {
      return internalErrorResponse(c, 'finance_receipt_update_failed', error, 'Unable to update the receipt.');
    }
  });

  app.get(`${basePath}/:receiptId/file`, async (c) => {
    c.header('Cache-Control', 'private, no-store');
    try {
      const access = await resolveFinanceReceiptAccess(c, 'finance.view');

      if ('error' in access) return access.error;

      const receiptId = uuidSchema.safeParse(c.req.param('receiptId'));

      if (!receiptId.success) {
        return c.json({ error: 'Receipt not found.' }, 404);
      }

      const client = getSupabaseAdminClient(c);
      const result = await client
        .from('annual_conference_finance_receipts' as never)
        .select('*')
        .eq('id', receiptId.data)
        .eq('edition_id', access.edition.id)
        .maybeSingle() as unknown as { data: ReceiptRow | null; error: unknown };

      if (result.error) throw result.error;
      if (!result.data) return c.json({ error: 'Receipt not found.' }, 404);

      const download = await client.storage
        .from(FINANCE_RECEIPT_BUCKET)
        .download(result.data.storage_path);

      if (download.error || !download.data) {
        throw download.error ?? new Error('Receipt file unavailable.');
      }

      const wantsInline = c.req.query('inline') === '1' && isFinanceReceiptImageType(result.data.content_type);
      const encodedName = encodeContentDispositionFilename(result.data.file_name);

      c.header('X-Content-Type-Options', 'nosniff');
      c.header('Content-Type', wantsInline ? result.data.content_type : 'application/octet-stream');
      c.header(
        'Content-Disposition',
        `${wantsInline ? 'inline' : 'attachment'}; filename="receipt"; filename*=UTF-8''${encodedName}`,
      );

      return c.body(await download.data.arrayBuffer());
    } catch (error) {
      return internalErrorResponse(c, 'finance_receipt_download_failed', error, 'Unable to download the receipt.');
    }
  });

  app.delete(`${basePath}/:receiptId`, async (c) => {
    c.header('Cache-Control', 'no-store');
    try {
      const access = await resolveFinanceReceiptAccess(c, 'finance.manage');

      if ('error' in access) return access.error;

      const receiptId = uuidSchema.safeParse(c.req.param('receiptId'));

      if (!receiptId.success) {
        return c.json({ error: 'Receipt not found.' }, 404);
      }

      const client = getSupabaseAdminClient(c);
      const existing = await client
        .from('annual_conference_finance_receipts' as never)
        .select('*')
        .eq('id', receiptId.data)
        .eq('edition_id', access.edition.id)
        .maybeSingle() as unknown as { data: ReceiptRow | null; error: unknown };

      if (existing.error) throw existing.error;
      if (!existing.data) return c.json({ ok: true });

      const removed = await client.storage
        .from(FINANCE_RECEIPT_BUCKET)
        .remove([existing.data.storage_path]);

      if (removed.error) throw removed.error;

      const deleted = await client
        .from('annual_conference_finance_receipts' as never)
        .delete()
        .eq('id', receiptId.data)
        .eq('edition_id', access.edition.id)
        .eq('storage_path', existing.data.storage_path);

      if (deleted.error) throw deleted.error;

      await recordProtectedMutationAudit(c, {
        action: 'annual_conference_finance.receipt_deleted',
        targetType: 'annual_conference_finance_receipt',
        targetId: existing.data.id,
        metadata: {
          year: access.year,
          editionId: access.edition.id,
          entryId: existing.data.entry_id,
        },
      });

      return c.json({ ok: true });
    } catch (error) {
      return internalErrorResponse(c, 'finance_receipt_delete_failed', error, 'Unable to remove the receipt. Please try again.');
    }
  });
}
