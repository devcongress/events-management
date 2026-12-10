import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminRole } from '@/lib/supabase/admin-auth';
import type { AppBindings } from '@/server/http/app-bindings';
import { registerConferenceReferralBatches } from '@/server/routes/conference-referral-batches';

const { rpc, audit } = vi.hoisted(() => ({ rpc: vi.fn(), audit: vi.fn() }));

vi.mock('@/server/managed-conference-checkout', () => ({
  managedCheckoutSettings: async () => ({ edition_id: 'edition' }),
  managedCheckoutRpc: rpc,
}));
vi.mock('@/server/protected-mutation', () => ({ recordProtectedMutationAudit: audit }));

const app = new Hono<AppBindings>();
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const path = 'https://ems.example/api/annual-conference/2026/ticketing/referral-coupons';
const input = { referrer: 'AmaliTech', discount_percent: 40, seats_per_code: 3, code_count: 20, expires_at: null, request_key: id };
const codes = { id, codes: ['A1B2C3-123456-ABCDEF-987654'] };
let role: AdminRole = 'owner';

app.use('*', async (c, next) => {
  c.set('adminSession', {
    authenticated: true, mode: 'supabase', role, email: 'owner@example.test', user_id: id,
    membership_id: id, display_name: 'Owner', expires_at: '2099-01-01T00:00:00Z',
  });
  await next();
});
registerConferenceReferralBatches(app);

function create(body: unknown, origin = 'https://ems.example') {
  return app.request(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body),
  });
}

beforeEach(() => {
  role = 'owner';
  vi.resetAllMocks();
});

describe('live referral batches', () => {
  it('restricts live financial controls, raw codes and buyer details to owners', async () => {
    role = 'organizer';
    for (const route of [path, path + '/' + id + '/codes', path + '/' + id + '/redemptions']) {
      expect((await app.request(route)).status).toBe(403);
    }
    expect((await create(input)).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('rejects a cross-origin mutation and invalid counts before issuance', async () => {
    expect((await create(input, 'https://other.example')).status).toBe(403);
    expect((await create({ ...input, code_count: 0 })).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('returns codes only in a private response, carries the retry key, and audits the batch', async () => {
    rpc.mockResolvedValue(codes);
    const result = await create(input);

    expect(result.status).toBe(201);
    expect(result.headers.get('cache-control')).toContain('no-store');
    expect(await result.json()).toEqual({ ...codes, max_uses_per_code: 1 });
    expect(rpc).toHaveBeenCalledWith(expect.anything(), 'create_conference_referral_batch', expect.objectContaining({
      p_edition_id: 'edition', p_referrer: 'AmaliTech', p_actor: 'owner@example.test', p_seats_per_code: 3,
      p_discount_percent: 40, p_code_count: 20, p_max_uses_per_code: 1, p_request_key: id, p_custom_codes: null,
    }));
    expect(JSON.stringify(audit.mock.calls[0][1])).not.toContain(codes.codes[0]);
  });

  it('normalizes and creates a batch with multiple custom coupon codes without auditing the raw codes', async () => {
    const customResult = { id, max_uses_per_code: 1, codes: ['DEVCON-ADA', 'DEVCON-KWAME'] };

    rpc.mockResolvedValue(customResult);
    const result = await create({ ...input, code_count: 2, custom_codes: [' devcon-ada ', 'devcon-kwame'] });

    expect(result.status).toBe(201);
    expect(await result.json()).toEqual(customResult);
    expect(rpc).toHaveBeenCalledWith(expect.anything(), 'create_conference_referral_batch', expect.objectContaining({
      p_code_count: 2, p_max_uses_per_code: 1, p_custom_codes: ['DEVCON-ADA', 'DEVCON-KWAME'],
    }));
    expect(JSON.stringify(audit.mock.calls[0][1])).not.toContain('DEVCON-ADA');
    expect(JSON.stringify(audit.mock.calls[0][1])).not.toContain('DEVCON-KWAME');
  });

  it('creates a shared multi-use custom code batch and rejects invalid multi-use counts', async () => {
    const sharedResult = { id, max_uses_per_code: 100, codes: ['SEDEM20'] };

    rpc.mockResolvedValue(sharedResult);
    expect((await create({ ...input, code_count: 2, max_uses_per_code: 100, custom_codes: ['SEDEM1', 'SEDEM2'] })).status).toBe(400);

    const result = await create({ ...input, code_count: 1, max_uses_per_code: 100, custom_codes: [' sedem20 '] });

    expect(result.status).toBe(201);
    expect(await result.json()).toEqual(sharedResult);
    expect(rpc).toHaveBeenCalledWith(expect.anything(), 'create_conference_referral_batch', expect.objectContaining({
      p_code_count: 1, p_max_uses_per_code: 100, p_custom_codes: ['SEDEM20'],
    }));
  });

  it('rejects invalid, mismatched, duplicate, or colliding custom coupon codes', async () => {
    expect((await create({ ...input, code_count: 1, custom_codes: ['ab'] })).status).toBe(400);
    expect((await create({ ...input, code_count: 1, custom_codes: ['BAD CODE!'] })).status).toBe(400);
    expect((await create({ ...input, code_count: 2, custom_codes: ['KWEKU20'] })).status).toBe(400);
    expect((await create({ ...input, code_count: 2, custom_codes: ['DEVCON-1', 'DEVCON1'] })).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();

    rpc.mockRejectedValueOnce(new Error('referral_custom_code_exists'));
    expect((await create({ ...input, code_count: 1, custom_codes: ['KWEKU20'] })).status).toBe(409);

    rpc.mockRejectedValueOnce(new Error('referral_custom_code_duplicate'));
    expect((await create({ ...input, code_count: 2, custom_codes: ['DEVCON-1', 'DEVCON-2'] })).status).toBe(400);

    rpc.mockRejectedValueOnce(new Error('referral_custom_code_invalid'));
    expect((await create({ ...input, code_count: 1, custom_codes: ['KWEKU20'] })).status).toBe(400);
  });

  it('pages only the selected edition and batch and returns a private report', async () => {
    rpc.mockResolvedValue({ redemptions: [], total: 0 });
    const result = await app.request(path + '/' + id + '/redemptions?page=2');

    expect(result.status).toBe(200);
    expect(result.headers.get('cache-control')).toContain('no-store');
    expect(rpc).toHaveBeenCalledWith(expect.anything(), 'get_conference_referral_batch_report', {
      p_edition_id: 'edition', p_batch_id: id, p_limit: 10, p_offset: 10,
    });
  });
});
