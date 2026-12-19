import { reconcileManagedPayments } from '@/server/managed-payment-recovery';
import { dispatchTelegramPurchases } from '@/server/telegram-purchase-notifications';
import { checkUnresolvedPayments, unresolvedPaymentsDue } from '@/server/unresolved-payment-diagnostics';
import { isManagedRecoveryQueueRequest, isPaymentDiagnosticsDueRequest } from '@/server/managed-recovery-request';
import { completeTestDispatchOrigin } from '@/server/complete-test-dispatch';
import type { Hono, Context } from 'hono';
import crypto from 'node:crypto';
import { z } from 'zod';
import { CONFERENCE_REGISTRATION_ACTION, CONFERENCE_REGISTRATION_PATH, CONFERENCE_REGISTRATION_TURNSTILE_HOSTNAMES, conferenceRegistrationAccepted, conferenceRegistrationOverviewSchema, conferenceRegistrationSchema } from '@/lib/annual-conference-registration';
import { getSupabaseAdminClient } from '@/lib/supabase/server';
import { getAdminSession, requireAdmin } from '@/lib/supabase/admin-auth';
import { annualConferenceCapabilitiesForRequest, requireAnnualConferenceCapability } from '@/server/annual-conference-request';
import { ANNUAL_CONFERENCE_CAPABILITY_GATES, evaluateAnnualConferenceCapabilityGate, hasAnnualConferenceCapability, type AnnualConferenceCapability } from '@/lib/annual-conference-capabilities';
import { assessPublicSubmissionEmail, enforcePublicRateLimit, publicClientKey, publicEmailErrorPayload, requirePublicTurnstile } from '@/server/http/public-intake-protection';
import type { AppBindings } from '@/server/http/app-bindings';
import { recordProtectedMutationAudit } from '@/server/protected-mutation';
import { secureSharedSecret } from '@/lib/security/shared-secret';
import { envValue } from '@/server/env';
import { retryAnnualConferenceAdmissionEmails } from '@/server/annual-conference-admission-email-delivery';
import { retryAnnualConferenceAttendeeUpdates } from '@/server/annual-conference-attendee-updates';
import { localRegistrationRequest, registrationTesting, registrationTestingSchema } from '@/server/annual-conference-registration-testing';
import { retryAnnualConferenceSocialCardEmails } from '@/server/annual-conference-social-card-email-delivery';

export async function conferenceRegistrationOverview(c: Context, year: number) {
  const result = await getSupabaseAdminClient(c).rpc('get_annual_conference_registration_overview' as never, { p_year: year } as never);

  if (result.error) throw new Error('Registration settings unavailable.');
  const parsed = conferenceRegistrationOverviewSchema.safeParse(result.data);

  return parsed.success ? parsed.data : null;
}

export function registerAnnualConferenceRegistrationRoutes(app: Hono<AppBindings>) {
  app.post('/api/webhooks/telegram/devcon26-tickets', async (c) => {
    const expected = secureSharedSecret(envValue('DEVCON26_TELEGRAM_WEBHOOK_SECRET', c));
    const received = c.req.header('x-telegram-bot-api-secret-token');

    if (!expected || !received || Buffer.byteLength(expected) !== Buffer.byteLength(received)
      || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received))) return c.json({ error: 'Not found.' }, 404);

    const reader = c.req.raw.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;

    if (!reader) return c.json({ ok: true });
    for (;;) {
      const chunk = await reader.read();

      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 16_384) {
        await reader.cancel();

        return c.json({ error: 'Request too large.' }, 413);
      }
      chunks.push(chunk.value);
    }
    let update: unknown;

    try {
      update = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      return c.json({ ok: true });
    }
    const parsed = z.object({ message: z.object({ text: z.string(), chat: z.object({ id: z.number().int().safe(), type: z.enum(['group', 'supergroup']) }) }).optional(), edited_message: z.unknown().optional() }).safeParse(update);
    const chat = envValue('DEVCON26_TELEGRAM_CHAT_ID', c)?.trim();
    const username = envValue('DEVCON26_TELEGRAM_BOT_USERNAME', c)?.trim();
    const message = parsed.success && !parsed.data.edited_message ? parsed.data.message : undefined;

    if (!chat || !/^-?\d+$/.test(chat) || !message || String(message.chat.id) !== chat
      || (message.text !== '/status' && (!username || message.text !== `/status@${username}`))) return c.json({ ok: true });

    const enabled = envValue('DEVCON26_TELEGRAM_PURCHASE_NOTIFICATIONS_ENABLED', c) === 'true';
    let details = 'Delivery status unavailable.';

    try {
      const result = await getSupabaseAdminClient(c).rpc('get_devcon26_telegram_status' as never);
      const status = z.array(z.object({
        pending_count: z.number().int().nonnegative(),
        needs_review_count: z.number().int().nonnegative(),
        confirmed_count: z.number().int().nonnegative(),
        last_sent_at: z.string().datetime({ offset: true }).nullable(),
      })).length(1).parse(result.data);

      if (result.error) throw new Error('Status unavailable.');
      const last = status[0].last_sent_at
        ? new Intl.DateTimeFormat('en-GB', {
          day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'GMT',
        }).format(new Date(status[0].last_sent_at)).replace(',', ' ·') + ' GMT'
        : status[0].confirmed_count > 0 ? 'Time unavailable' : 'Never';

      details = `⏳ Pending or in flight · <b>${status[0].pending_count}</b>\n🛠 Needs review · <b>${status[0].needs_review_count}</b>\n✅ Last successful alert · ${last}`;
    } catch {
      // Keep database failures distinct from an empty queue.
    }

    return c.json({
      method: 'sendMessage',
      chat_id: chat,
      text: `🟢 <b>DevCon26 ticket alerts</b>\nConnected · Yes\nDelivery · ${enabled ? 'Enabled' : 'Disabled'}\n\n${details}`,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
    });
  });

  app.post('/api/internal/telegram-purchases/retry', async (c) => {
    const expected = secureSharedSecret(envValue('SLACK_EVENTS_RETRY_SECRET', c));
    const received = c.req.header('x-scheduled-job-secret')?.trim();

    if (!expected || !received || Buffer.byteLength(expected) !== Buffer.byteLength(received)
      || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received))) return c.json({ error: 'Not found.' }, 404);
    if (envValue('MANAGED_PAYMENT_RECOVERY_OWNER_ENABLED', c) !== 'true') return c.json({ configured: false });

    try {
      await dispatchTelegramPurchases(c);

      return c.json({ ok: true });
    } catch {
      return c.json({ error: 'Purchase notification dispatch unavailable.' }, 503);
    }
  });

  app.post('/api/internal/annual-conference-attendee-updates/retry', async (c) => {
    const expected = secureSharedSecret(envValue('SLACK_EVENTS_RETRY_SECRET', c));
    const received = c.req.header('x-scheduled-job-secret')?.trim();

    if (!expected || !received || Buffer.byteLength(expected) !== Buffer.byteLength(received)
      || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received))) return c.json({ error: 'Not found.' }, 404);
    const canonicalOwner = envValue('MANAGED_PAYMENT_RECOVERY_OWNER_ENABLED', c) === 'true';

    if (!canonicalOwner && completeTestDispatchOrigin(c)) return c.json({ configured: false });

    return c.json(await retryAnnualConferenceAttendeeUpdates(c));
  });

  app.post('/api/internal/managed-payments/reconcile', async (c) => {
    const expected = secureSharedSecret(envValue('SLACK_EVENTS_RETRY_SECRET', c));
    const received = c.req.header('x-scheduled-job-secret')?.trim();

    if (!expected || !received || Buffer.byteLength(expected) !== Buffer.byteLength(received)
      || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received))) return c.json({ error: 'Not found.' }, 404);
    if (!isManagedRecoveryQueueRequest(c.req.raw)) return c.json({ error: 'Not found.' }, 404);
    if (envValue('MANAGED_PAYMENT_RECOVERY_OWNER_ENABLED', c) !== 'true') return c.json({ checked: 0 });

    try {
      const result = await reconcileManagedPayments(c);

      if (result.checked > 0) console.info(JSON.stringify({ event: 'managed_payment_recovery', ...result }));

      return c.json(result);
    } catch {
      return c.json({ error: 'Payment recovery unavailable.' }, 503);
    }
  });

  app.post('/api/internal/payment-diagnostics/due', async (c) => {
    const expected = secureSharedSecret(envValue('SLACK_EVENTS_RETRY_SECRET', c));
    const received = c.req.header('x-scheduled-job-secret')?.trim();

    if (!expected || !received || Buffer.byteLength(expected) !== Buffer.byteLength(received)
      || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received))) return c.json({ error: 'Not found.' }, 404);
    if (!isPaymentDiagnosticsDueRequest(c.req.raw)) return c.json({ error: 'Not found.' }, 404);
    if (envValue('MANAGED_PAYMENT_RECOVERY_OWNER_ENABLED', c) !== 'true') return c.json({ due: false });

    try {
      return c.json({ due: await unresolvedPaymentsDue(c) });
    } catch {
      return c.json({ error: 'Payment diagnostics unavailable.' }, 503);
    }
  });

  app.post('/api/internal/payment-diagnostics/check', async (c) => {
    const expected = secureSharedSecret(envValue('SLACK_EVENTS_RETRY_SECRET', c));
    const received = c.req.header('x-scheduled-job-secret')?.trim();

    if (!expected || !received || Buffer.byteLength(expected) !== Buffer.byteLength(received)
      || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received))) return c.json({ error: 'Not found.' }, 404);
    if (!isManagedRecoveryQueueRequest(c.req.raw)) return c.json({ error: 'Not found.' }, 404);
    if (envValue('MANAGED_PAYMENT_RECOVERY_OWNER_ENABLED', c) !== 'true') return c.json({ checked: 0 });

    try {
      const result = await checkUnresolvedPayments(c);

      if (result.checked > 0) console.info(JSON.stringify({ event: 'unresolved_payment_diagnostics', ...result }));

      return c.json(result);
    } catch {
      return c.json({ error: 'Payment diagnostics unavailable.' }, 503);
    }
  });

  app.post('/api/internal/managed-admission-emails/retry', async (c) => {
    const expected = secureSharedSecret(envValue('SLACK_EVENTS_RETRY_SECRET', c));
    const received = c.req.header('x-scheduled-job-secret')?.trim();

    if (!expected || !received || Buffer.byteLength(expected) !== Buffer.byteLength(received)
      || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received))) return c.json({ error: 'Not found.' }, 404);
    if (!isManagedRecoveryQueueRequest(c.req.raw)) return c.json({ error: 'Not found.' }, 404);
    const owner = envValue('ADMISSION_RECOVERY_OWNER', c);

    if ((owner !== undefined && owner !== 'queue')
      || envValue('MANAGED_PAYMENT_RECOVERY_OWNER_ENABLED', c) !== 'true') return c.json({ admissions: { accepted: 0 } });

    try {
      const admissions = await retryAnnualConferenceAdmissionEmails(c, { managed: true, scheduled: true });

      return c.json({ admissions });
    } catch {
      return c.json({ error: 'Admission email retry could not complete.' }, 503);
    }
  });

  app.post('/api/internal/annual-conference-admission-emails/retry', async (c) => {
    const expected = secureSharedSecret(envValue('SLACK_EVENTS_RETRY_SECRET', c));
    const received = c.req.header('x-scheduled-job-secret')?.trim();

    if (!expected || !received || Buffer.byteLength(expected) !== Buffer.byteLength(received)
      || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received))) return c.json({ error: 'Not found.' }, 404);

    const owner = envValue('ADMISSION_RECOVERY_OWNER', c);

    if (owner !== undefined && owner !== 'queue') return c.json({ admissions: { accepted: 0, failed: 0 }, updates: { configured: false, accepted: 0, failed: 0 } });

    try {
      const admissions = await retryAnnualConferenceAdmissionEmails(c, { scheduled: true });
      const updates = { configured: false, accepted: 0, failed: 0 };

      return c.json({ admissions, updates });
    } catch (error) {
      const known = ['Admission email queue unavailable.', 'Admission email claim invalid.', 'Admission email acknowledgement failed.'];

      console.error(JSON.stringify({ event: 'admission_email_retry_failed', reason: error instanceof Error && known.includes(error.message) ? error.message : 'Unexpected dispatcher failure' }));

      return c.json({ error: 'Admission email retry could not complete.' }, 503);
    }
  });

  app.get(CONFERENCE_REGISTRATION_PATH, async (c) => {
    c.header('Cache-Control', 'no-store');

    try {
      const overview = await conferenceRegistrationOverview(c, 2026);

      if (!overview || overview.status !== 'open') return c.json({ mode: 'closed' });
      if (localRegistrationRequest(c)) {
        const testing = await registrationTesting(c, overview.edition_id);

        if (!testing.enabled) return c.json({ mode: 'closed' });
      }

      return c.json({ mode: overview.mode, waitlist: overview.reserved >= overview.capacity });
    } catch {
      return c.json({ error: 'Registration is temporarily unavailable.' }, 503);
    }
  });

  app.post(CONFERENCE_REGISTRATION_PATH, async (c) => {
    c.header('Cache-Control', 'no-store');
    const parsed = conferenceRegistrationSchema.safeParse(await c.req.json().catch(() => null));

    if (!parsed.success) return c.json({ error: 'Enter your name and a valid email address.' }, 400);
    const limit = await enforcePublicRateLimit(c, {
      action: CONFERENCE_REGISTRATION_ACTION, clientKey: publicClientKey(c), maxAttempts: 10, windowSeconds: 3600,
    }, 'Please wait before trying again.');

    if (limit) return limit;
    const local = localRegistrationRequest(c);
    const challenge = local ? null : await requirePublicTurnstile(c, {
      token: parsed.data.turnstile_token,
      submittedAction: parsed.data.turnstile_action,
      expectedAction: CONFERENCE_REGISTRATION_ACTION,
      expectedHostname: CONFERENCE_REGISTRATION_TURNSTILE_HOSTNAMES,
    });

    if (challenge) return challenge;
    const assessment = await assessPublicSubmissionEmail(c, parsed.data.email);

    if (assessment.status === 'invalid') return c.json(publicEmailErrorPayload(assessment), 422);
    const emailLimit = await enforcePublicRateLimit(c, {
      action: `${CONFERENCE_REGISTRATION_ACTION}:email`, clientKey: parsed.data.email.toLowerCase(), maxAttempts: 5, windowSeconds: 3600,
    }, 'Please wait before trying again.');

    if (emailLimit) return emailLimit;

    try {
      const overview = await conferenceRegistrationOverview(c, 2026);

      if (!overview || overview.mode !== 'free' || overview.status !== 'open') return c.json({ error: 'Free registration is not open.' }, 409);
      const testing = await registrationTesting(c, overview.edition_id);

      if ((local && !testing.enabled) || (testing.enabled && !testing.tester_emails.includes(parsed.data.email.toLowerCase()))) {
        return c.json({ error: 'Registration is not available for these details. Please contact the event team.' }, 403);
      }
      const result = await getSupabaseAdminClient(c).rpc((local ? 'register_for_annual_conference_test' : 'register_for_annual_conference') as never, {
        p_edition_id: overview.edition_id, p_name: parsed.data.name, p_email: parsed.data.email,
      } as never);

      if (result.error) throw new Error('Registration was not saved.');

      return c.json(conferenceRegistrationAccepted, 202);
    } catch {
      return c.json({ error: 'Unable to complete registration. Please try again.' }, 503);
    }
  });

  const privatePath = '/api/annual-conference/:year/registrations';

  app.use(`${privatePath}*`, async (c, next) => {
    const authError = await requireAdmin(c, ['owner', 'organizer', 'volunteer', 'member']);

    if (authError) return authError;
    const year = z.coerce.number().int().min(2000).max(2200).safeParse(c.req.param('year'));

    if (!year.success) return c.json({ error: 'Invalid conference year.' }, 400);
    const suffix = c.req.path.split('/registrations')[1] ?? '';
    let capability: AnnualConferenceCapability;

    if (!suffix) {
      const access = await annualConferenceCapabilitiesForRequest(c, year.data);
      const section = c.req.query('section');

      if (!access) return c.json({ error: 'Conference not found.' }, 404);
      if (section && !['summary', 'guests', 'form'].includes(section)) return c.json({ error: 'Unknown registration section.' }, 400);
      const allowed = section
        ? hasAnnualConferenceCapability(access.capabilities, `registration.${section}.view` as AnnualConferenceCapability)
        : evaluateAnnualConferenceCapabilityGate(access.capabilities, ANNUAL_CONFERENCE_CAPABILITY_GATES['registration.read']);

      if (!allowed) {
        return c.json({ error: 'This account has not been assigned that conference responsibility.' }, 403);
      }
      await next();

      return;
    }
    if (/^\/(testing|payment-mode)(\/|$)/.test(suffix)) {
      capability = c.req.method === 'GET' ? 'ticketing.overview.view' : 'ticketing.overview.manage';
    } else if (suffix === '/settings') {
      capability = 'registration.form.manage';
    } else if (suffix.startsWith('/blasts')) {
      capability = suffix.endsWith('/send') ? 'registration.blasts.send'
        : c.req.method === 'GET' ? 'registration.blasts.view' : 'registration.blasts.manage';
    } else {
      capability = c.req.method === 'GET' ? 'registration.guests.view' : 'registration.guests.manage';
    }
    const accessError = await requireAnnualConferenceCapability(c, year.data, capability);

    if (accessError) return accessError;
    await next();
  });

  app.get(privatePath, async (c) => {
    const page = z.coerce.number().int().min(0).max(5000).safeParse(c.req.query('offset') ?? 0);

    if (!page.success) return c.json({ error: 'Invalid page.' }, 400);
    const overview = await conferenceRegistrationOverview(c, Number(c.req.param('year')));

    if (!overview) return c.json({ error: 'Conference not found.' }, 404);
    const access = await annualConferenceCapabilitiesForRequest(c, Number(c.req.param('year')));
    const canViewGuests = Boolean((!c.req.query('section') || c.req.query('section') === 'guests')
      && access && hasAnnualConferenceCapability(access.capabilities, 'registration.guests.view'));
    const canViewOverview = Boolean(access && evaluateAnnualConferenceCapabilityGate(
      access.capabilities, ANNUAL_CONFERENCE_CAPABILITY_GATES['registration.overview'],
    ));

    c.header('Cache-Control', 'no-store');
    if (!canViewGuests) return c.json({ overview: canViewOverview ? overview : null, registrations: [] });
    const result = await getSupabaseAdminClient(c).rpc('list_annual_conference_registrations' as never, {
      p_edition_id: overview.edition_id, p_offset: page.data,
    } as never);

    if (result.error) return c.json({ error: 'Unable to load registrations.' }, 503);

    const registrations = (result.data ?? []) as Array<{ id: string } & Record<string, unknown>>;
    const session = c.get('adminSession') ?? await getAdminSession(c);

    if (!canViewOverview || !access || !evaluateAnnualConferenceCapabilityGate(
      access.capabilities, ANNUAL_CONFERENCE_CAPABILITY_GATES['registration.ticketDetails'],
    )
      || (session.authenticated && session.role === 'member')) {
      return c.json({
        overview: canViewOverview ? overview : null,
        registrations: registrations.map(({ id, name, email, status, created_at, is_test }) => ({
          id, name, email, status, created_at, is_test, ticket_id: null,
        })),
      });
    }
    const tickets = registrations.length ? await getSupabaseAdminClient(c)
      .from('annual_conference_tickets')
      .select('id,registration_id')
      .eq('edition_id', overview.edition_id)
      .in('registration_id', registrations.map((registration) => registration.id))
      .returns<Array<{ id: string; registration_id: string | null }>>()
      : { data: [], error: null };

    if (tickets.error) return c.json({ error: 'Unable to load registration admissions.' }, 503);
    const ticketIds = new Map((tickets.data ?? []).map((ticket) => [ticket.registration_id, ticket.id]));
    const emailRecords = registrations.length ? await getSupabaseAdminClient(c)
      .from('annual_conference_ticket_email_outbox')
      .select('registration_id,status')
      .eq('edition_id', overview.edition_id)
      .in('registration_id', registrations.map((registration) => registration.id))
      .order('created_at', { ascending: false })
      .returns<Array<{ registration_id: string | null; status: string }>>()
      : { data: [], error: null };
    const emailStatuses = new Map<string, string>();

    for (const email of emailRecords.data ?? []) {
      if (email.registration_id && !emailStatuses.has(email.registration_id)) emailStatuses.set(email.registration_id, email.status);
    }

    c.header('Cache-Control', 'no-store');

    return c.json({ overview, registrations: registrations.map((registration) => ({
      ...registration, ticket_id: ticketIds.get(registration.id) ?? null,
      email_status: emailRecords.error ? 'unavailable' : emailStatuses.get(registration.id) ?? 'not_sent',
    })) });
  });

  app.get(`${privatePath}/testing`, async (c) => {
    const overview = await conferenceRegistrationOverview(c, Number(c.req.param('year')));

    if (!overview) return c.json({ error: 'Conference not found.' }, 404);

    try {
      const localPage = c.req.header('Origin') || c.req.header('Referer');
      const localDelivery = envValue('NODE_ENV', c) === 'development'
        && /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/.test(c.req.url)
        && Boolean(localPage && /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/.test(localPage));

      return c.json({ ...await registrationTesting(c, overview.edition_id), local_delivery: localDelivery });
    } catch {
      return c.json({ error: 'Testing settings are unavailable. Check the registration testing migration.' }, 503);
    }
  });

  app.patch(`${privatePath}/testing`, async (c) => {
    const input = registrationTestingSchema.safeParse(await c.req.json().catch(() => null));

    if (!input.success) return c.json({ error: 'Use up to 200 valid tester email addresses.' }, 400);
    const overview = await conferenceRegistrationOverview(c, Number(c.req.param('year')));
    const session = await getAdminSession(c);

    if (!overview || !session.authenticated) return c.json({ error: 'Conference not found.' }, 404);
    if (overview.mode === 'paid') {
      return c.json({ error: 'Use the Payment mode form to update paid checkout and tester restrictions together.' }, 409);
    }
    const result = await getSupabaseAdminClient(c).rpc('configure_annual_conference_registration_testing' as never, {
      p_edition_id: overview.edition_id, p_enabled: input.data.enabled,
      p_emails: input.data.tester_emails, p_actor: session.email,
    } as never);

    if (result.error) return c.json({ error: 'Testing settings could not be saved.' }, 503);
    await recordProtectedMutationAudit(c, {
      action: 'annual_conference.registration.testing', targetType: 'annual_conference_edition', targetId: overview.edition_id,
      metadata: { enabled: input.data.enabled, tester_count: input.data.tester_emails.length },
    });

    return c.json({ ok: true });
  });

  app.post(`${privatePath}/testing/deliver`, async (c) => {
    const denied = await requireAdmin(c, ['owner']);

    if (denied) return denied;
    if (!localRegistrationRequest(c)) return c.json({ error: 'Not found.' }, 404);
    const overview = await conferenceRegistrationOverview(c, Number(c.req.param('year')));

    if (!overview || !(await registrationTesting(c, overview.edition_id)).enabled) return c.json({ error: 'Enable testing before processing local email.' }, 409);
    await recordProtectedMutationAudit(c, {
      action: 'annual_conference.registration.testing.deliver', targetType: 'annual_conference_edition', targetId: overview.edition_id,
    });
    const admissions = await retryAnnualConferenceAdmissionEmails(c);
    const social = await retryAnnualConferenceSocialCardEmails(c);
    const updates = Boolean(completeTestDispatchOrigin(c))
        ? { configured: false, accepted: 0, failed: 0 }
        : await retryAnnualConferenceAttendeeUpdates(c);

    return c.json({ admissions, social, updates });
  });

  app.patch(`${privatePath}/settings`, async (c) => {
    const parsed = z.object({ mode: z.enum(['free', 'paid']), status: z.enum(['draft', 'open', 'closed']) }).strict().safeParse(await c.req.json().catch(() => null));

    if (!parsed.success) return c.json({ error: 'Choose a mode and registration status.' }, 400);
    const overview = await conferenceRegistrationOverview(c, Number(c.req.param('year')));
    const session = await getAdminSession(c);

    if (!overview || !session.authenticated) return c.json({ error: 'Conference not found.' }, 404);
    const result = await getSupabaseAdminClient(c).rpc('configure_annual_conference_registration' as never, {
      p_edition_id: overview.edition_id, p_mode: parsed.data.mode, p_status: parsed.data.status, p_actor_email: session.email,
    } as never);

    if (result.error) return c.json({ error: 'Unable to change mode. Resolve the waitlist and active checkout holds before switching to paid.' }, 409);
    await recordProtectedMutationAudit(c, {
      action: 'annual_conference.registration.configure', targetType: 'annual_conference_edition', targetId: overview.edition_id,
      metadata: parsed.data,
    });

    return c.json({ ok: true });
  });

  app.post(`${privatePath}/:id/recover`, async (c) => {
    const ownerError = await requireAdmin(c, ['owner']);

    if (ownerError) return ownerError;
    const id = z.string().uuid().safeParse(c.req.param('id'));
    const body = z.object({ confirmed: z.literal(true) }).strict().safeParse(await c.req.json().catch(() => null));

    if (!id.success || !body.success) return c.json({ error: 'Confirm recovery of this cancelled registration.' }, 400);
    const overview = await conferenceRegistrationOverview(c, Number(c.req.param('year')));

    if (!overview) return c.json({ error: 'Conference not found.' }, 404);
    const result = await getSupabaseAdminClient(c).rpc('recover_annual_conference_registration' as never, {
      p_edition_id: overview.edition_id, p_registration_id: id.data,
    } as never);
    const errors: Record<string, string> = {
      conference_recovery_requires_cancelled: 'Only cancelled registrations can be recovered.',
      conference_registration_closed: 'Open free registration before recovering this guest.',
      conference_recovery_testing_disabled: 'Enable approved-tester registration before recovering a testing record.',
      conference_recovery_tester_not_allowed: 'Add this guest to the approved tester list before recovery.',
      conference_recovery_active_registration: 'This email already has an active registration. Refresh the guest list.',
    };

    if (result.error) return c.json({ error: errors[result.error.message] ?? 'Recovery is unavailable. Check the registration recovery migration and refresh before retrying.' }, 409);
    const recovery = z.object({ registration_id: z.string().uuid(), status: z.enum(['confirmed', 'waitlisted', 'cancelled']), created: z.boolean() }).safeParse(result.data);

    if (!recovery.success) return c.json({ error: 'Recovery could not be confirmed. Refresh before retrying.' }, 503);

    try {
      await recordProtectedMutationAudit(c, {
        action: 'annual_conference.registration.recover', targetType: 'annual_conference_registration', targetId: id.data,
        metadata: { edition_id: overview.edition_id, ...recovery.data },
      });
    } catch {
      console.warn(JSON.stringify({ event: 'conference_registration_recovery_audit_failed' }));
    }

    return c.json({ recovery: recovery.data });
  });

  app.post(`${privatePath}/:id/cancel`, async (c) => {
    const id = z.string().uuid().safeParse(c.req.param('id'));

    if (!id.success) return c.json({ error: 'Invalid registration.' }, 400);
    const overview = await conferenceRegistrationOverview(c, Number(c.req.param('year')));

    if (!overview) return c.json({ error: 'Conference not found.' }, 404);
    const result = await getSupabaseAdminClient(c).rpc('cancel_annual_conference_registration' as never, {
      p_edition_id: overview.edition_id, p_registration_id: id.data,
    } as never);

    if (result.error) return c.json({ error: 'Unable to cancel this registration.' }, 409);
    await recordProtectedMutationAudit(c, {
      action: 'annual_conference.registration.cancel', targetType: 'annual_conference_registration', targetId: id.data,
      metadata: { edition_id: overview.edition_id },
    });

    return c.json({ ok: true });
  });

  app.get(`${privatePath}/blasts`, async (c) => {
    const overview = await conferenceRegistrationOverview(c, Number(c.req.param('year')));

    if (!overview) return c.json({ error: 'Conference not found.' }, 404);
    const result = await getSupabaseAdminClient(c).rpc('list_annual_conference_attendee_blasts' as never, { p_edition_id: overview.edition_id } as never);

    if (result.error) return c.json({ error: 'Unable to load attendee updates.' }, 503);

    return c.json({ blasts: result.data });
  });

  app.post(`${privatePath}/blasts`, async (c) => {
    const input = z.object({
      subject: z.string().trim().min(1).max(160),
      body: z.string().trim().min(1).max(12000),
      audience_scope: z.enum(['attendees', 'all_community']).optional().default('attendees'),
    }).strict().safeParse(await c.req.json().catch(() => null));

    if (!input.success) return c.json({ error: 'Add a subject and message.' }, 400);
    const overview = await conferenceRegistrationOverview(c, Number(c.req.param('year')));
    const session = await getAdminSession(c);

    if (!overview || !session.authenticated) return c.json({ error: 'Conference not found.' }, 404);
    const result = await getSupabaseAdminClient(c).rpc('create_annual_conference_attendee_blast' as never, {
      p_edition_id: overview.edition_id,
      p_subject: input.data.subject,
      p_body: input.data.body,
      p_actor: session.email,
      p_audience_scope: input.data.audience_scope,
    } as never);

    if (result.error) return c.json({ error: 'Unable to prepare attendee update.' }, 503);
    await recordProtectedMutationAudit(c, {
      action: 'annual_conference.attendee_update.draft',
      targetType: 'annual_conference_edition',
      targetId: overview.edition_id,
      metadata: { audience_scope: input.data.audience_scope },
    });

    return c.json({ id: result.data }, 201);
  });

  app.post(`${privatePath}/blasts/:id/send`, async (c) => {
    const id = z.string().uuid().safeParse(c.req.param('id'));
    const input = z.object({ confirmed: z.literal(true) }).strict().safeParse(await c.req.json().catch(() => null));

    if (!id.success || !input.success) return c.json({ error: 'Confirm the reviewed update.' }, 400);
    const overview = await conferenceRegistrationOverview(c, Number(c.req.param('year')));

    if (!overview) return c.json({ error: 'Conference not found.' }, 404);
    const result = await getSupabaseAdminClient(c).rpc('queue_annual_conference_attendee_blast' as never, { p_edition_id: overview.edition_id, p_blast_id: id.data } as never);

    if (result.error) return c.json({ error: 'This update could not be queued.' }, 409);
    await recordProtectedMutationAudit(c, { action: 'annual_conference.attendee_update.queue', targetType: 'annual_conference_attendee_blast', targetId: id.data });
    try {
      c.executionCtx.waitUntil(retryAnnualConferenceAttendeeUpdates(c).catch(() => undefined));
    } catch {
      void retryAnnualConferenceAttendeeUpdates(c).catch(() => undefined);
    }

    return c.json({ queued: true });
  });
}
