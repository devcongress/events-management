import crypto from 'node:crypto';
import type { Hono } from 'hono';
import { z } from 'zod';
import { isAnnualConferenceCheckInOpen } from '@/lib/annual-conference-check-in';
import { DEVCON26_TICKET_VENUE } from '@/lib/email/templates/conference-ticket-design';
import { getAdminSession, requireAdmin, type AdminRole } from '@/lib/supabase/admin-auth';
import { getSupabaseAdminClient, isSupabaseRuntimeEnabled } from '@/lib/supabase/server';
import { TICKET_PURCHASE_URL } from '@/short-links/ticket-purchase';
import { getAnnualConferenceEditionByYear, requireAnnualConferenceCapability } from '@/server/annual-conference-request';
import { envValue } from '@/server/env';
import type { AppBindings } from '@/server/http/app-bindings';

const TEAM_PASS_ALLOCATION_NAME = 'Conference team passes';

export function registrationPassRoleLabel(role: AdminRole): string {
  if (role === 'owner' || role === 'organizer') return 'Organizer';
  if (role === 'volunteer') return 'Volunteer';

  return 'Team member';
}

export function deriveRegistrationPassToken(secret: string, editionId: string, email: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`devcon-registration-pass:v1:${editionId}:${email.trim().toLowerCase()}`)
    .digest('hex');
}

export function hashRegistrationPassToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function registerAnnualConferenceRegistrationPassRoutes(app: Hono<AppBindings>) {
  app.get('/api/annual-conference/:year/registration-pass', async (c) => {
    const year = z.coerce.number().int().min(2000).max(2200).safeParse(c.req.param('year'));

    if (!year.success) return c.json({ error: 'Choose a valid conference year.' }, 400);

    const auth = await requireAdmin(c, ['owner', 'organizer', 'volunteer', 'member']);

    if (auth) return auth;

    const session = c.get('adminSession') ?? await getAdminSession(c);

    if (!session.authenticated || !session.email || !session.role) {
      return c.json({ error: 'Sign in to view your registration QR pass.' }, 401);
    }

    if (!isSupabaseRuntimeEnabled(c)) {
      return c.json({ error: 'Registration pass storage is not configured for this environment.' }, 503);
    }

    const edition = await getAnnualConferenceEditionByYear(year.data, c);

    if (!edition) return c.json({ error: 'Conference not found.' }, 404);

    const secret = envValue('SUPABASE_SERVICE_ROLE_KEY', c)?.trim()
      || envValue('ADMIN_SESSION_SECRET', c)?.trim();

    if (!secret) {
      return c.json({ error: 'Registration pass signing is not configured.' }, 503);
    }

    const email = session.email.trim().toLowerCase();
    const displayName = session.display_name?.trim() || email.split('@')[0] || 'Conference team';
    const qrToken = deriveRegistrationPassToken(secret, edition.id, email);
    const qrTokenHash = hashRegistrationPassToken(qrToken);
    const client = getSupabaseAdminClient(c);

    const existingPass = await client
      .from('annual_conference_tickets')
      .select('id,status,attendee_name,attendee_email,checked_in_at')
      .eq('edition_id', edition.id)
      .eq('qr_token_hash', qrTokenHash)
      .in('status', ['issued', 'checked_in'])
      .maybeSingle();

    if (existingPass.error) {
      return c.json({ error: 'Unable to load your registration pass.' }, 503);
    }

    let ticket = existingPass.data;

    if (!ticket) {
      const allocationLookup = await client
        .from('annual_conference_sponsor_ticket_allocations')
        .select('id')
        .eq('edition_id', edition.id)
        .eq('sponsor_name', TEAM_PASS_ALLOCATION_NAME)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();

      if (allocationLookup.error) {
        return c.json({ error: 'Unable to prepare your registration pass.' }, 503);
      }

      let allocationId = allocationLookup.data?.id ?? null;

      if (!allocationId) {
        const createdAllocation = await client
          .from('annual_conference_sponsor_ticket_allocations')
          .insert({
            edition_id: edition.id,
            sponsor_name: TEAM_PASS_ALLOCATION_NAME,
            contact_name: 'Conference team',
            contact_email: email,
            quantity: 0,
            released_quantity: 1,
            created_by_email: email,
          } as never)
          .select('id')
          .single();

        if (createdAllocation.error || !createdAllocation.data) {
          return c.json({ error: 'Unable to prepare your registration pass.' }, 503);
        }

        allocationId = createdAllocation.data.id;
      }

      const inserted = await client
        .from('annual_conference_tickets')
        .insert({
          edition_id: edition.id,
          order_id: null,
          order_seat_number: null,
          sponsor_allocation_id: allocationId,
          status: 'issued',
          attendee_name: displayName,
          attendee_email: email,
          qr_token_hash: qrTokenHash,
          issued_at: new Date().toISOString(),
          checked_in_at: null,
          checked_in_by_email: null,
        })
        .select('id,status,attendee_name,attendee_email,checked_in_at')
        .single();

      if (inserted.error) {
        if (inserted.error.code === '23505') {
          const raced = await client
            .from('annual_conference_tickets')
            .select('id,status,attendee_name,attendee_email,checked_in_at')
            .eq('edition_id', edition.id)
            .eq('qr_token_hash', qrTokenHash)
            .maybeSingle();

          if (raced.error || !raced.data) {
            return c.json({ error: 'Unable to load your registration pass.' }, 503);
          }

          ticket = raced.data;
        } else {
          return c.json({ error: 'Unable to issue your registration pass.' }, 503);
        }
      } else {
        ticket = inserted.data;
      }
    }

    let status = ticket.status;
    let checkedInAt = ticket.checked_in_at;

    if (status !== 'checked_in') {
      const otherCheckedIn = await client
        .from('annual_conference_tickets')
        .select('checked_in_at')
        .eq('edition_id', edition.id)
        .ilike('attendee_email', email)
        .eq('status', 'checked_in')
        .limit(1)
        .maybeSingle();

      if (!otherCheckedIn.error && otherCheckedIn.data) {
        status = 'checked_in';
        checkedInAt = otherCheckedIn.data.checked_in_at;
      }
    }

    const checkInDenied = await requireAnnualConferenceCapability(c, year.data, 'ticketing.check_in');
    const canScanCheckIn = checkInDenied === null;

    c.header('Cache-Control', 'private, no-store');

    return c.json({
      edition: {
        year: edition.year,
        label: edition.label,
        name: edition.name,
        date: edition.provisional_date,
        venue: DEVCON26_TICKET_VENUE,
      },
      pass: {
        ticket_id: ticket.id,
        name: ticket.attendee_name?.trim() || displayName,
        email,
        role_label: registrationPassRoleLabel(session.role),
        status,
        checked_in_at: checkedInAt,
        qr_token: qrToken,
      },
      walk_in_registration: {
        url: TICKET_PURCHASE_URL,
      },
      can_scan_check_in: canScanCheckIn,
      check_in_open: isAnnualConferenceCheckInOpen(edition.provisional_date),
    });
  });
}
