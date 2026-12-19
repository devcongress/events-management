import type { Context, Hono } from 'hono';
import crypto from 'node:crypto';
import { z } from 'zod';
import type { AppBindings } from '@/server/http/app-bindings';
import { hasAnnualConferenceCapability } from '@/lib/annual-conference-capabilities';
import {
  ANNUAL_CONFERENCE_FINANCE_CATEGORIES,
  ANNUAL_CONFERENCE_FINANCE_EXPENSE_STATUSES,
  ANNUAL_CONFERENCE_FINANCE_INCOME_STATUSES,
} from '@/lib/annual-conference-finance';
import { getAdminSession, requireAdmin } from '@/lib/supabase/admin-auth';
import {
  annualConferenceCapabilitiesForRequest,
  requireAnnualConferenceCapability,
} from '@/server/annual-conference-request';
import { createAnnualConferenceFinanceRepository } from '@/server/annual-conference-finance-repository';
import {
  annualConferenceFinanceErrorStatus,
  AnnualConferenceFinanceServiceError,
  createAnnualConferenceFinanceService,
} from '@/server/annual-conference-finance-service';
import { recordProtectedMutationAudit } from '@/server/protected-mutation';

const ALLOWED_FINANCE_ROLES = ['owner', 'organizer', 'member'] as const;

const yearParamSchema = z.coerce.number().int().min(2000).max(2200);
const uuidParamSchema = z.string().uuid();
const dateStringSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format.');

const budgetSchema = z.object({
  category: z.enum(ANNUAL_CONFERENCE_FINANCE_CATEGORIES),
  label: z.string().trim().min(1, 'Budget label is required.').max(140),
  amount_minor: z.number().int().min(0).max(1_000_000_000),
});

const entrySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('expense'),
    category: z.enum(ANNUAL_CONFERENCE_FINANCE_CATEGORIES),
    description: z.string().trim().min(1, 'Item name is required.').max(180),
    amount_minor: z.number().int().min(1, 'Budgeted cost must be greater than zero.').max(1_000_000_000),
    paid_amount_minor: z.number().int().min(0).max(1_000_000_000).optional(),
    status: z.enum(ANNUAL_CONFERENCE_FINANCE_EXPENSE_STATUSES),
    vendor: z.string().trim().max(120).nullable().optional(),
    entry_date: dateStringSchema.nullable().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
  }),
  z.object({
    kind: z.literal('income'),
    category: z.enum(ANNUAL_CONFERENCE_FINANCE_CATEGORIES),
    description: z.string().trim().min(1, 'Source or donor name is required.').max(180),
    amount_minor: z.number().int().min(1, 'Amount must be greater than zero.').max(1_000_000_000),
    status: z.enum(ANNUAL_CONFERENCE_FINANCE_INCOME_STATUSES),
    vendor: z.string().trim().max(120).nullable().optional(),
    entry_date: dateStringSchema.nullable().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
  }),
]);

const amendIncomeSchema = z.object({
  amount_minor: z.number().int().min(1).max(1_000_000_000),
  reason: z.string().trim().min(2, 'Please provide a brief reason.').max(300),
});

const incomeReceiptSchema = z.object({
  amount_minor: z.number().int().min(1).max(1_000_000_000),
  received_date: dateStringSchema,
  payment_reference: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(300).nullable().optional(),
  idempotency_key: z.string().trim().min(8).max(120).optional(),
});

const cancelIncomeSchema = z.object({
  reason: z.string().trim().min(2, 'Please provide a reason for cancelling.').max(300),
});

function parseYear(raw: string): number | null {
  const parsed = yearParamSchema.safeParse(raw);

  return parsed.success ? parsed.data : null;
}

async function financeServiceForRequest(c: Context, year: number) {
  const session = c.get('adminSession') ?? await getAdminSession(c);

  if (!session.authenticated) {
    throw new AnnualConferenceFinanceServiceError('forbidden', 'Finance access required.');
  }

  const access = await annualConferenceCapabilitiesForRequest(c, year);
  const canManage = access
    ? hasAnnualConferenceCapability(access.capabilities, 'finance.manage')
    : session.role === 'owner';

  return createAnnualConferenceFinanceService({
    repository: createAnnualConferenceFinanceRepository(c),
    actor: {
      email: session.email,
      role: session.role,
      canManage,
    },
    audit: (event) => recordProtectedMutationAudit(c, event),
  });
}

function handleFinanceError(c: Context, error: unknown) {
  if (error instanceof AnnualConferenceFinanceServiceError) {
    return c.json({ error: error.message }, annualConferenceFinanceErrorStatus(error));
  }

  throw error;
}

export function registerAnnualConferenceFinanceRoutes(app: Hono<AppBindings>): void {
  app.get('/api/annual-conference/:year/finance', async (c) => {
    const adminError = await requireAdmin(c, [...ALLOWED_FINANCE_ROLES]);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year'));

    if (!year) return c.json({ error: 'Invalid conference year.' }, 400);

    const capabilityError = await requireAnnualConferenceCapability(c, year, 'finance.view');

    if (capabilityError) return capabilityError;

    try {
      const service = await financeServiceForRequest(c, year);
      const data = await service.getFinance(year);

      c.header('Cache-Control', 'no-store');

      return c.json(data);
    } catch (error) {
      return handleFinanceError(c, error);
    }
  });

  app.post('/api/annual-conference/:year/finance/budgets', async (c) => {
    const adminError = await requireAdmin(c, [...ALLOWED_FINANCE_ROLES]);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year'));

    if (!year) return c.json({ error: 'Invalid conference year.' }, 400);

    const capabilityError = await requireAnnualConferenceCapability(c, year, 'finance.manage');

    if (capabilityError) return capabilityError;

    const parsed = budgetSchema.safeParse(await c.req.json().catch(() => null));

    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid budget details.' }, 400);
    }

    try {
      const service = await financeServiceForRequest(c, year);
      const budget = await service.createBudgetLine(year, parsed.data);

      return c.json({ budget }, 201);
    } catch (error) {
      return handleFinanceError(c, error);
    }
  });

  app.patch('/api/annual-conference/:year/finance/budgets/:budgetId', async (c) => {
    const adminError = await requireAdmin(c, [...ALLOWED_FINANCE_ROLES]);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year'));
    const budgetId = uuidParamSchema.safeParse(c.req.param('budgetId'));

    if (!year || !budgetId.success) return c.json({ error: 'Invalid budget request.' }, 400);

    const capabilityError = await requireAnnualConferenceCapability(c, year, 'finance.manage');

    if (capabilityError) return capabilityError;

    const parsed = budgetSchema.safeParse(await c.req.json().catch(() => null));

    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid budget details.' }, 400);
    }

    try {
      const service = await financeServiceForRequest(c, year);
      const budget = await service.updateBudgetLine(year, budgetId.data, parsed.data);

      return c.json({ budget });
    } catch (error) {
      return handleFinanceError(c, error);
    }
  });

  app.post('/api/annual-conference/:year/finance/entries', async (c) => {
    const adminError = await requireAdmin(c, [...ALLOWED_FINANCE_ROLES]);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year'));

    if (!year) return c.json({ error: 'Invalid conference year.' }, 400);

    const capabilityError = await requireAnnualConferenceCapability(c, year, 'finance.manage');

    if (capabilityError) return capabilityError;

    const parsed = entrySchema.safeParse(await c.req.json().catch(() => null));

    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid finance entry.' }, 400);
    }

    try {
      const service = await financeServiceForRequest(c, year);
      const entry = await service.createEntry(year, {
        ...parsed.data,
        vendor: parsed.data.vendor?.trim() || null,
        entry_date: parsed.data.entry_date || null,
        notes: parsed.data.notes?.trim() || null,
      });

      return c.json({ entry }, 201);
    } catch (error) {
      return handleFinanceError(c, error);
    }
  });

  app.patch('/api/annual-conference/:year/finance/entries/:entryId', async (c) => {
    const adminError = await requireAdmin(c, [...ALLOWED_FINANCE_ROLES]);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year'));
    const entryId = c.req.param('entryId')?.trim();

    if (!year || !entryId) return c.json({ error: 'Invalid finance record request.' }, 400);

    const capabilityError = await requireAnnualConferenceCapability(c, year, 'finance.manage');

    if (capabilityError) return capabilityError;

    const parsed = entrySchema.safeParse(await c.req.json().catch(() => null));

    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid finance entry.' }, 400);
    }

    try {
      const service = await financeServiceForRequest(c, year);
      const entry = await service.updateEntry(year, entryId, {
        ...parsed.data,
        vendor: parsed.data.vendor?.trim() || null,
        entry_date: parsed.data.entry_date || null,
        notes: parsed.data.notes?.trim() || null,
      });

      return c.json({ entry });
    } catch (error) {
      return handleFinanceError(c, error);
    }
  });

  app.patch('/api/annual-conference/:year/finance/entries/:entryId/expected', async (c) => {
    const adminError = await requireAdmin(c, [...ALLOWED_FINANCE_ROLES]);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year'));
    const entryId = c.req.param('entryId')?.trim();

    if (!year || !entryId) return c.json({ error: 'Invalid income expectation request.' }, 400);

    const capabilityError = await requireAnnualConferenceCapability(c, year, 'finance.manage');

    if (capabilityError) return capabilityError;

    const parsed = amendIncomeSchema.safeParse(await c.req.json().catch(() => null));

    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid amendment details.' }, 400);
    }

    try {
      const service = await financeServiceForRequest(c, year);
      const entry = await service.amendIncomeExpectation(year, entryId, parsed.data);

      return c.json({ entry });
    } catch (error) {
      return handleFinanceError(c, error);
    }
  });

  app.post('/api/annual-conference/:year/finance/entries/:entryId/receipts', async (c) => {
    const adminError = await requireAdmin(c, [...ALLOWED_FINANCE_ROLES]);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year'));
    const entryId = c.req.param('entryId')?.trim();

    if (!year || !entryId) return c.json({ error: 'Invalid income receipt request.' }, 400);

    const capabilityError = await requireAnnualConferenceCapability(c, year, 'finance.manage');

    if (capabilityError) return capabilityError;

    const parsed = incomeReceiptSchema.safeParse(await c.req.json().catch(() => null));

    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid receipt details.' }, 400);
    }

    try {
      const service = await financeServiceForRequest(c, year);
      const entry = await service.recordIncomeReceipt(year, entryId, {
        amount_minor: parsed.data.amount_minor,
        received_date: parsed.data.received_date,
        payment_reference: parsed.data.payment_reference?.trim() || null,
        notes: parsed.data.notes?.trim() || null,
        idempotency_key: parsed.data.idempotency_key ?? crypto.randomUUID(),
      });

      return c.json({ entry }, 201);
    } catch (error) {
      return handleFinanceError(c, error);
    }
  });

  app.post('/api/annual-conference/:year/finance/entries/:entryId/cancel', async (c) => {
    const adminError = await requireAdmin(c, [...ALLOWED_FINANCE_ROLES]);

    if (adminError) return adminError;

    const year = parseYear(c.req.param('year'));
    const entryId = c.req.param('entryId')?.trim();

    if (!year || !entryId) return c.json({ error: 'Invalid cancellation request.' }, 400);

    const capabilityError = await requireAnnualConferenceCapability(c, year, 'finance.manage');

    if (capabilityError) return capabilityError;

    const parsed = cancelIncomeSchema.safeParse(await c.req.json().catch(() => null));

    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid cancellation reason.' }, 400);
    }

    try {
      const service = await financeServiceForRequest(c, year);
      const entry = await service.cancelIncomeExpectation(year, entryId, parsed.data);

      return c.json({ entry });
    } catch (error) {
      return handleFinanceError(c, error);
    }
  });
}
