import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { getAdminSession, requireAdmin } from '@/lib/supabase/admin-auth';
import { getSupabaseAdminClient } from '@/lib/supabase/server';
import { getAnnualConferenceEditionByYear, requireAnnualConferenceCapability } from '@/server/annual-conference-request';
import { recordProtectedMutationAudit } from '@/server/protected-mutation';
import type { AppBindings } from '@/server/http/app-bindings';
import { CONFERENCE_CHECK_IN_UNAVAILABLE, isAnnualConferenceCheckInOpen } from '@/lib/annual-conference-check-in';
import { buildXlsxWorkbook } from '@/lib/xlsx';

export async function requireConferenceCheckIn(c: Context, year: number) {
  const auth = await requireAdmin(c, ['owner', 'organizer', 'volunteer', 'member']);

  if (auth) return auth;

  return await requireAnnualConferenceCapability(c, year, 'ticketing.check_in');
}

export function registerAnnualConferenceCheckInRoutes(app: Hono<AppBindings>) {
  const path = '/api/annual-conference/:year/check-in';

  app.get(`${path}/attendees`, async (c) => {
    const year = z.coerce.number().int().min(2000).max(2200).safeParse(c.req.param('year'));
    const query = z.object({
      page: z.coerce.number().int().min(1).max(10_000).default(1),
      page_size: z.coerce.number().int().min(1).max(100).default(100),
    }).strict().safeParse(c.req.query());

    if (!year.success || !query.success) return c.json({ error: 'Choose a valid attendee list page.' }, 400);
    const auth = await requireConferenceCheckIn(c, year.data);

    if (auth) return auth;
    const edition = await getAnnualConferenceEditionByYear(year.data, c);

    if (!edition) return c.json({ error: 'Conference not found.' }, 404);
    const { page, page_size: pageSize } = query.data;
    const from = (page - 1) * pageSize;
    const result = await getSupabaseAdminClient(c)
      .from('annual_conference_tickets')
      .select('id,attendee_name,status,checked_in_at,order_seat_number')
      .eq('edition_id', edition.id)
      .in('status', ['issued', 'checked_in'])
      .order('id', { ascending: true })
      .range(from, from + pageSize);

    if (result.error) return c.json({ error: 'Unable to load attendees.' }, 503);
    const rows = result.data ?? [];

    c.header('Cache-Control', 'no-store');

    return c.json({
      attendees: rows.slice(0, pageSize).map((ticket) => ({
        ticket_id: ticket.id,
        attendee_name: ticket.attendee_name,
        status: ticket.status,
        checked_in_at: ticket.checked_in_at,
        order_seat_number: ticket.order_seat_number,
      })),
      page,
      page_size: pageSize,
      has_more: rows.length > pageSize,
    });
  });

  app.get(`${path}/export.xlsx`, async (c) => {
    const year = z.coerce.number().int().min(2000).max(2200).safeParse(c.req.param('year'));

    if (!year.success) return c.json({ error: 'Invalid conference year.' }, 400);
    const auth = await requireAdmin(c, ['owner', 'organizer']);

    if (auth) return auth;
    const capability = await requireAnnualConferenceCapability(c, year.data, 'registration.guests.manage');

    if (capability) return capability;
    const edition = await getAnnualConferenceEditionByYear(year.data, c);

    if (!edition) return c.json({ error: 'Conference not found.' }, 404);

    type ExportTicketRow = {
      id: string;
      attendee_name: string | null;
      attendee_email: string | null;
      status: string;
      checked_in_at: string | null;
      order_seat_number: number | null;
    };
    type ExportSessionRow = {
      id: string;
      speaker_name: string | null;
      speaker_email: string | null;
      participant_category: string | null;
    };
    type ExportSubmissionRow = {
      id: string;
      speaker_name: string | null;
      speaker_email: string | null;
    };
    type ExportMembershipRow = {
      id: string;
      email: string | null;
      display_name: string | null;
      role: string;
    };
    type ExportAcceptedVolunteerRow = {
      id: string;
      applicant_name: string | null;
      applicant_email: string | null;
    };

    const client = getSupabaseAdminClient(c);
    const pageSize = 1000;
    const tickets: ExportTicketRow[] = [];

    for (let offset = 0; offset < 20_000; offset += pageSize) {
      const result = await client
        .from('annual_conference_tickets')
        .select('id,attendee_name,attendee_email,status,checked_in_at,order_seat_number')
        .eq('edition_id', edition.id)
        .in('status', ['issued', 'checked_in'])
        .order('id', { ascending: true })
        .range(offset, offset + pageSize - 1);

      if (result.error) return c.json({ error: 'Unable to export attendees.' }, 503);
      const batch = (result.data ?? []) as ExportTicketRow[];

      tickets.push(...batch);
      if (batch.length < pageSize) break;
    }

    const [sessionsResult, submissionsResult, membershipsResult, acceptedVolunteersResult] = await Promise.all([
      client
        .from('annual_conference_sessions')
        .select('id,speaker_name,speaker_email,participant_category')
        .eq('edition_id', edition.id)
        .eq('status', 'confirmed')
        .order('id', { ascending: true })
        .range(0, 999),
      client
        .from('annual_conference_speaker_submissions')
        .select('id,speaker_name,speaker_email')
        .eq('edition_id', edition.id)
        .eq('status', 'selected')
        .order('id', { ascending: true })
        .range(0, 999),
      client
        .from('admin_memberships')
        .select('id,email,display_name,role')
        .eq('status', 'active')
        .in('role', ['owner', 'organizer', 'volunteer'])
        .order('id', { ascending: true })
        .range(0, 999),
      client
        .from('volunteer_follow_up_recipients')
        .select('id,applicant_name,applicant_email')
        .eq('decision', 'accepted')
        .order('id', { ascending: true })
        .range(0, 999),
    ]);

    if (sessionsResult.error || submissionsResult.error || membershipsResult.error || acceptedVolunteersResult.error) {
      return c.json({ error: 'Unable to export attendees.' }, 503);
    }

    const sessions = (sessionsResult.data ?? []) as ExportSessionRow[];
    const submissions = (submissionsResult.data ?? []) as ExportSubmissionRow[];
    const memberships = (membershipsResult.data ?? []) as ExportMembershipRow[];
    const acceptedVolunteers = (acceptedVolunteersResult.data ?? []) as ExportAcceptedVolunteerRow[];

    type ExportPerson = {
      name: string;
      email: string;
      roles: Set<string>;
      status: string;
      checkedInAt: string;
      seatNumber: string;
      ticketId: string;
      sortId: string;
    };

    const peopleByKey = new Map<string, ExportPerson>();
    const keyFor = (email: string, name: string, fallbackId: string) => {
      const normalizedEmail = email.trim().toLowerCase();

      if (normalizedEmail) return `email:${normalizedEmail}`;
      const normalizedName = name.trim().toLowerCase();

      return normalizedName ? `name:${normalizedName}` : `id:${fallbackId}`;
    };
    const roleLabel = (category: string | null | undefined) => (
      category === 'moderator' ? 'Moderator' : category === 'panelist' ? 'Panelist' : 'Speaker'
    );

    for (const ticket of tickets) {
      const name = ticket.attendee_name?.trim() || '';
      const email = ticket.attendee_email?.trim() || '';
      const key = `ticket:${ticket.id}`;
      const emailKey = email ? `email:${email.toLowerCase()}` : null;
      const person: ExportPerson = {
        name: name || 'Unnamed ticket',
        email,
        roles: new Set(['Attendee']),
        status: ticket.status === 'checked_in' ? 'Checked in' : 'Not checked in',
        checkedInAt: ticket.checked_in_at ?? '',
        seatNumber: ticket.order_seat_number !== null && ticket.order_seat_number !== undefined ? String(ticket.order_seat_number) : '',
        ticketId: ticket.id,
        sortId: ticket.id,
      };

      peopleByKey.set(emailKey && !peopleByKey.has(emailKey) ? emailKey : key, person);
    }

    const addParticipant = (rawName: string | null, rawEmail: string | null, role: string, fallbackId: string) => {
      const name = rawName?.trim() || '';
      const email = rawEmail?.trim() || '';

      if (!name && !email) return;
      const emailKey = email ? `email:${email.toLowerCase()}` : null;
      const nameKey = name ? `name:${name.toLowerCase()}` : null;
      const existing = (emailKey ? peopleByKey.get(emailKey) : undefined)
        ?? (nameKey ? peopleByKey.get(nameKey) : undefined)
        ?? Array.from(peopleByKey.values()).find((person) => name && person.name.toLowerCase() === name.toLowerCase());

      if (existing) {
        existing.roles.delete('Attendee');
        existing.roles.add(role);
        if (existing.name === 'Unnamed ticket' && name) existing.name = name;
        if (!existing.email && email) existing.email = email;

        return;
      }

      const key = keyFor(email, name, fallbackId);

      peopleByKey.set(key, {
        name: name || email,
        email,
        roles: new Set([role]),
        status: 'Confirmed participant',
        checkedInAt: '',
        seatNumber: '',
        ticketId: '',
        sortId: fallbackId,
      });
    };

    for (const session of sessions) {
      addParticipant(session.speaker_name, session.speaker_email, roleLabel(session.participant_category), session.id);
    }
    for (const submission of submissions) {
      addParticipant(submission.speaker_name, submission.speaker_email, 'Speaker', submission.id);
    }
    for (const member of memberships) {
      const memberRole = member.role === 'volunteer' ? 'Volunteer' : 'Organizer';

      addParticipant(member.display_name, member.email, memberRole, member.id);
    }
    for (const volunteer of acceptedVolunteers) {
      addParticipant(volunteer.applicant_name, volunteer.applicant_email, 'Volunteer', volunteer.id);
    }

    const roleOrder = ['Organizer', 'Speaker', 'Moderator', 'Panelist', 'Volunteer', 'Attendee'];
    const people = Array.from(peopleByKey.values()).sort((left, right) => {
      const leftUnnamed = left.name === 'Unnamed ticket';
      const rightUnnamed = right.name === 'Unnamed ticket';

      if (leftUnnamed && !rightUnnamed) return 1;
      if (!leftUnnamed && rightUnnamed) return -1;

      const byName = left.name.localeCompare(right.name, 'en', { sensitivity: 'base' });

      return byName !== 0 ? byName : left.sortId.localeCompare(right.sortId);
    });

    const workbook = buildXlsxWorkbook({
      sheetName: `DevCon ${year.data} Attendees`,
      headers: ['Name', 'Role', 'Email', 'Status', 'Checked In At', 'Seat Number', 'Ticket ID'],
      rows: people.map((person) => [
        person.name,
        Array.from(person.roles)
          .sort((a, b) => roleOrder.indexOf(a) - roleOrder.indexOf(b))
          .join(', '),
        person.email,
        person.status,
        person.checkedInAt,
        person.seatNumber,
        person.ticketId,
      ]),
    });

    await recordProtectedMutationAudit(c, {
      action: 'annual_conference.attendees.export',
      targetType: 'annual_conference_edition',
      targetId: edition.id,
      metadata: { edition_year: year.data, attendee_count: people.length },
    });

    const body = workbook.buffer.slice(workbook.byteOffset, workbook.byteOffset + workbook.byteLength) as ArrayBuffer;

    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="devcon-${year.data}-attendees.xlsx"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });

  app.post(`${path}/search`, async (c) => {
    const year = z.coerce.number().int().min(2000).max(2200).safeParse(c.req.param('year'));
    const input = z.object({ search: z.string().trim().min(3).max(254) }).strict().safeParse(await c.req.json().catch(() => null));

    if (!year.success || !input.success) return c.json({ error: 'Enter at least three characters of a name or the full email.' }, 400);
    const auth = await requireConferenceCheckIn(c, year.data);

    if (auth) return auth;
    const edition = await getAnnualConferenceEditionByYear(year.data, c);

    if (!edition) return c.json({ error: 'Conference not found.' }, 404);
    const result = await getSupabaseAdminClient(c).rpc('find_annual_conference_admissions' as never, {
      p_edition_id: edition.id, p_search: input.data.search,
    } as never);

    if (result.error) return c.json({ error: 'Unable to search admissions.' }, 503);
    c.header('Cache-Control', 'no-store');

    return c.json({ attendees: result.data });
  });

  app.post(`${path}/admit`, async (c) => {
    const year = z.coerce.number().int().min(2000).max(2200).safeParse(c.req.param('year'));
    const input = z.object({ ticket_id: z.string().uuid(), confirmed: z.literal(true) }).strict().safeParse(await c.req.json().catch(() => null));

    if (!year.success || !input.success) return c.json({ error: 'Confirm the attendee before admission.' }, 400);
    const auth = await requireConferenceCheckIn(c, year.data);

    if (auth) return auth;
    const edition = await getAnnualConferenceEditionByYear(year.data, c);
    const session = await getAdminSession(c);

    if (!edition || !session.authenticated) return c.json({ error: 'Conference not found.' }, 404);
    if (!isAnnualConferenceCheckInOpen(edition.provisional_date, new Date(), Boolean(edition.check_in_override_open))) return c.json({ error: CONFERENCE_CHECK_IN_UNAVAILABLE }, 409);
    const result = await getSupabaseAdminClient(c).rpc('check_in_annual_conference_named_ticket' as never, {
      p_edition_id: edition.id, p_ticket_id: input.data.ticket_id, p_actor: session.email,
    } as never);

    if (result.error) return c.json({ error: 'Admission was not confirmed. Retry before admitting.' }, 503);
    const outcome: unknown = result.data;

    if (outcome === 'checked_in') await recordProtectedMutationAudit(c, {
      action: 'annual_conference.ticketing.manual_check_in', targetType: 'annual_conference_ticket', targetId: input.data.ticket_id,
      metadata: { edition_year: year.data },
    });

    return c.json({ outcome });
  });

  app.patch(`${path}/status`, async (c) => {
    const year = z.coerce.number().int().min(2000).max(2200).safeParse(c.req.param('year'));
    const input = z.object({ open: z.boolean() }).strict().safeParse(await c.req.json().catch(() => null));

    if (!year.success || !input.success) return c.json({ error: 'Choose whether check-in should be open.' }, 400);
    const auth = await requireAdmin(c, ['owner']);

    if (auth) return auth;
    const edition = await getAnnualConferenceEditionByYear(year.data, c);

    if (!edition) return c.json({ error: 'Conference not found.' }, 404);
    const updateResult = await getSupabaseAdminClient(c)
      .from('annual_conference_editions')
      .update({ check_in_override_open: input.data.open })
      .eq('id', edition.id);

    if (updateResult.error) return c.json({ error: 'Unable to update check-in status.' }, 503);
    await recordProtectedMutationAudit(c, {
      action: 'annual_conference.check_in.override_updated',
      targetType: 'annual_conference_edition',
      targetId: edition.id,
      metadata: { edition_year: year.data, check_in_override_open: input.data.open },
    });

    return c.json({ check_in_override_open: input.data.open });
  });

  app.delete(`${path}/tickets/:ticketId`, async (c) => {
    const year = z.coerce.number().int().min(2000).max(2200).safeParse(c.req.param('year'));
    const ticketId = z.string().uuid().safeParse(c.req.param('ticketId'));

    if (!year.success || !ticketId.success) return c.json({ error: 'Invalid ticket.' }, 400);
    const auth = await requireAdmin(c, ['owner']);

    if (auth) return auth;
    const edition = await getAnnualConferenceEditionByYear(year.data, c);
    const session = await getAdminSession(c);

    if (!edition || !session.authenticated) return c.json({ error: 'Conference not found.' }, 404);
    const result = await getSupabaseAdminClient(c).rpc('undo_check_in_annual_conference_ticket' as never, {
      p_edition_id: edition.id, p_ticket_id: ticketId.data, p_actor: session.email,
    } as never);

    if (result.error) return c.json({ error: 'Unable to undo check-in right now.' }, 503);
    const outcome = result.data as unknown;

    if (outcome === 'not_found') return c.json({ error: 'Ticket not found.' }, 404);
    if (outcome === 'not_checked_in') return c.json({ error: 'Guest is not checked in.' }, 409);
    await recordProtectedMutationAudit(c, {
      action: 'annual_conference.ticketing.check_in_undo',
      targetType: 'annual_conference_ticket',
      targetId: ticketId.data,
      metadata: { edition_year: year.data },
    });

    return c.json({ outcome: 'undone' });
  });
}
