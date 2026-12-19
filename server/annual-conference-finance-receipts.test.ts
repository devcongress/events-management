import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono, type Context } from 'hono';
import type { AppBindings } from '@/server/http/app-bindings';

const mocks = vi.hoisted(() => ({
  authenticated: true,
  role: 'owner' as 'owner' | 'organizer' | 'member',
  email: 'owner@devcongress.org',
  capabilities: new Set<string>(['finance.view', 'finance.manage']),
  supabaseConfigured: true,
  edition: { id: '11111111-1111-4111-8111-111111111111', year: 2026 } as { id: string; year: number } | null,
  receipts: [] as Array<Record<string, unknown>>,
  entryIds: new Set<string>(['22222222-2222-4222-8222-222222222222']),
  upload: vi.fn(),
  download: vi.fn(),
  remove: vi.fn(),
  audit: vi.fn(),
}));

vi.mock('@/lib/supabase/admin-auth', () => ({
  requireAdmin: async (c: Context) => (mocks.authenticated ? null : c.json({ error: 'Unauthorized' }, 401)),
  getAdminSession: async () => ({
    authenticated: mocks.authenticated,
    email: mocks.email,
    role: mocks.role,
  }),
}));

vi.mock('@/server/annual-conference-request', () => ({
  requireAnnualConferenceCapability: async (c: Context, _year: number, cap: string) => (
    mocks.capabilities.has(cap) ? null : c.json({ error: 'Forbidden' }, 403)
  ),
  getAnnualConferenceEditionByYear: async () => mocks.edition,
}));

vi.mock('@/server/protected-mutation', () => ({
  recordProtectedMutationAudit: mocks.audit,
}));

vi.mock('@/lib/supabase/server', () => ({
  isSupabaseServerConfigured: () => mocks.supabaseConfigured,
  getSupabaseAdminClient: () => ({
    storage: {
      from: () => ({
        upload: mocks.upload,
        download: mocks.download,
        remove: mocks.remove,
      }),
    },
    from: (table: string) => {
      if (table === 'annual_conference_finance_entries') {
        let id = '';

        return {
          select: () => ({
            eq: (_col: string, val: string) => {
              if (_col === 'id') id = val;

              return {
                eq: () => ({
                  maybeSingle: async () => ({
                    data: mocks.entryIds.has(id) ? { id } : null,
                    error: null,
                  }),
                }),
              };
            },
          }),
        };
      }

      return {
        select: () => {
          const filters: Record<string, string> = {};
          const chain = {
            eq: (col: string, val: string) => {
              filters[col] = val;

              return chain;
            },
            order: () => chain,
            maybeSingle: async () => {
              const found = mocks.receipts.find((row) => (
                Object.entries(filters).every(([key, val]) => row[key] === val)
              ));

              return { data: found ?? null, error: null };
            },
            then: (resolve: (val: unknown) => unknown) => {
              const rows = mocks.receipts.filter((row) => (
                Object.entries(filters).every(([key, val]) => row[key] === val)
              ));

              return Promise.resolve(resolve({ data: rows, error: null }));
            },
          };

          return chain;
        },
        insert: (row: Record<string, unknown>) => ({
          select: () => ({
            single: async () => {
              const saved = { ...row, created_at: '2026-12-19T03:00:00.000Z' };

              mocks.receipts.unshift(saved);

              return { data: saved, error: null };
            },
          }),
        }),
        update: (patch: Record<string, unknown>) => {
          const filters: Record<string, string> = {};
          const chain = {
            eq: (col: string, val: string) => {
              filters[col] = val;

              return chain;
            },
            select: () => ({
              maybeSingle: async () => {
                const found = mocks.receipts.find((row) => (
                  Object.entries(filters).every(([key, val]) => row[key] === val)
                ));

                if (!found) return { data: null, error: null };
                Object.assign(found, patch);

                return { data: found, error: null };
              },
            }),
          };

          return chain;
        },
        delete: () => {
          const filters: Record<string, string> = {};
          const chain = {
            eq: (col: string, val: string) => {
              filters[col] = val;

              return chain;
            },
            then: (resolve: (val: unknown) => unknown) => {
              mocks.receipts = mocks.receipts.filter((row) => (
                !Object.entries(filters).every(([key, val]) => row[key] === val)
              ));

              return Promise.resolve(resolve({ error: null }));
            },
          };

          return chain;
        },
      };
    },
  }),
}));

import { registerAnnualConferenceFinanceReceiptRoutes } from './routes/annual-conference-finance-receipts';

const app = new Hono<AppBindings>();

registerAnnualConferenceFinanceReceiptRoutes(app);

const VALID_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);

beforeEach(() => {
  mocks.authenticated = true;
  mocks.capabilities = new Set(['finance.view', 'finance.manage']);
  mocks.supabaseConfigured = true;
  mocks.receipts = [];
  mocks.upload.mockReset().mockResolvedValue({ data: { path: 'ok' }, error: null });
  mocks.download.mockReset().mockResolvedValue({ data: new Blob([VALID_PNG]), error: null });
  mocks.remove.mockReset().mockResolvedValue({ data: [], error: null });
  mocks.audit.mockReset().mockResolvedValue(undefined);
});

describe('annual conference finance receipt routes', () => {
  it('uploads, lists, previews, downloads, links, and removes a valid receipt', async () => {
    const form = new FormData();

    form.append('file', new File([VALID_PNG], 'venue-slip.png', { type: 'image/png' }));

    const uploadRes = await app.request('/api/annual-conference/2026/finance/receipts', {
      method: 'POST',
      body: form,
    });

    expect(uploadRes.status).toBe(201);
    const { receipt } = await uploadRes.json() as { receipt: { id: string; file_name: string; entry_id: string | null } };

    expect(receipt.file_name).toBe('venue-slip.png');
    expect(receipt.entry_id).toBeNull();
    expect(mocks.upload).toHaveBeenCalledTimes(1);
    expect(mocks.audit).toHaveBeenCalledTimes(1);

    const listRes = await app.request('/api/annual-conference/2026/finance/receipts');

    expect(listRes.status).toBe(200);
    const listData = await listRes.json() as { receipts: Array<{ id: string }> };

    expect(listData.receipts).toHaveLength(1);

    const inlineRes = await app.request(`/api/annual-conference/2026/finance/receipts/${receipt.id}/file?inline=1`);

    expect(inlineRes.status).toBe(200);
    expect(inlineRes.headers.get('content-type')).toBe('image/png');
    expect(inlineRes.headers.get('content-disposition')).toContain('inline');

    const downloadRes = await app.request(`/api/annual-conference/2026/finance/receipts/${receipt.id}/file`);

    expect(downloadRes.status).toBe(200);
    expect(downloadRes.headers.get('content-type')).toBe('application/octet-stream');
    expect(downloadRes.headers.get('content-disposition')).toContain('attachment');

    const patchRes = await app.request(`/api/annual-conference/2026/finance/receipts/${receipt.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entry_id: '22222222-2222-4222-8222-222222222222' }),
    });

    expect(patchRes.status).toBe(200);
    expect((await patchRes.json() as { receipt: { entry_id: string } }).receipt.entry_id).toBe('22222222-2222-4222-8222-222222222222');

    const deleteRes = await app.request(`/api/annual-conference/2026/finance/receipts/${receipt.id}`, {
      method: 'DELETE',
    });

    expect(deleteRes.status).toBe(200);
    expect(mocks.remove).toHaveBeenCalledTimes(1);
    expect(mocks.receipts).toHaveLength(0);
  });

  it('rejects spoofed files and enforces finance.manage on uploads', async () => {
    const spoofed = new FormData();

    spoofed.append('file', new File(['not-a-png'], 'fake.png', { type: 'image/png' }));
    const spoofedRes = await app.request('/api/annual-conference/2026/finance/receipts', {
      method: 'POST',
      body: spoofed,
    });

    expect(spoofedRes.status).toBe(400);
    expect(mocks.upload).not.toHaveBeenCalled();

    mocks.capabilities = new Set(['finance.view']);
    const form = new FormData();

    form.append('file', new File([VALID_PNG], 'valid.png', { type: 'image/png' }));
    const forbiddenRes = await app.request('/api/annual-conference/2026/finance/receipts', {
      method: 'POST',
      body: form,
    });

    expect(forbiddenRes.status).toBe(403);
  });
});
