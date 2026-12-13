import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnnualConferenceTask } from '@/lib/annual-conference-work-plan';
import type { VolunteerApplication } from '@/types';
import type { AdminRole } from '@/types/supabase';

const mocks = vi.hoisted(() => ({
  session: {
    authenticated: true as const,
    user_id: 'volunteer-user',
    membership_id: 'volunteer-membership',
    email: 'volunteer@example.com',
    display_name: 'Conference Volunteer',
    role: 'volunteer' as AdminRole,
    expires_at: '2099-01-01T00:00:00.000Z',
  },
  updateTask: vi.fn(),
  setGrant: vi.fn(),
  ticketingRead: vi.fn(),
  registrationReads: vi.fn(),
  grants: [] as Array<import('@/lib/annual-conference-capabilities').AnnualConferenceCapability>,
  applications: [] as VolunteerApplication[],
  team: [] as Array<{ id: string; email: string; display_name: string; role: 'volunteer' }>,
}));

const assignedTask: AnnualConferenceTask = {
  id: 'task-assigned',
  edition_id: 'edition-2026',
  title: 'Send speaker invitations',
  details: 'Contact the approved speakers.',
  internal_note: 'Private organizer context.',
  phase_id: null,
  workstream: 'programme_speakers',
  accountable_owner: 'volunteer@example.com',
  collaborators: [],
  priority: 'high',
  target_date: null,
  status: 'not_started',
  dependency_note: null,
  dependency_task_ids: [],
  source: 'manual',
  source_row: null,
  sort_order: 1,
  created_by_email: 'owner@example.com',
  updated_by_email: 'owner@example.com',
  completed_at: null,
  created_at: '2026-08-03T00:00:00.000Z',
  updated_at: '2026-08-03T00:00:00.000Z',
};

const unrelatedTask: AnnualConferenceTask = {
  ...assignedTask,
  id: 'task-unrelated',
  title: 'Approve the conference budget',
  accountable_owner: 'owner@example.com',
};

const collaboratorTask: AnnualConferenceTask = {
  ...assignedTask,
  id: 'task-collaborator',
  title: 'Review the run of show',
  accountable_owner: 'owner@example.com',
  collaborators: ['volunteer@example.com'],
};

vi.mock('@/lib/supabase/admin-auth', async () => {
  const actual = await vi.importActual<typeof import('@/lib/supabase/admin-auth')>('@/lib/supabase/admin-auth');

  return {
    ...actual,
    getAdminSession: vi.fn(async () => mocks.session),
    requireAdmin: vi.fn(async (c: { set: (key: string, value: unknown) => void }, roles = ['owner', 'organizer']) => {
      if (!roles.includes(mocks.session.role)) {
        return new Response(JSON.stringify({ error: 'forbidden' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      c.set('adminSession', mocks.session);

      return null;
    }),
    recordAdminAudit: vi.fn(async () => undefined),
  };
});

vi.mock('@/lib/supabase/server', async () => {
  const actual = await vi.importActual<typeof import('@/lib/supabase/server')>('@/lib/supabase/server');

  return {
    ...actual,
    getSupabaseAdminClient: vi.fn(() => ({
      rpc: mocks.registrationReads,
      from: vi.fn(() => {
        let year = 2026;
        const builder = {
          select: vi.fn(() => builder),
          eq: vi.fn((key: string, value: unknown) => {
            if (key === 'year') year = Number(value);

            return builder;
          }),
          maybeSingle: vi.fn(async () => ({
            data: { id: `edition-${year}`, task_creator_email: 'owner@example.com' },
            error: null,
          })),
        };

        return builder;
      }),
    })),
  };
});

vi.mock('@/lib/supabase/annual-conference-work-plan', () => ({
  getSupabaseAnnualConferenceWorkPlan: vi.fn(async () => ({
    edition: {
      id: 'edition-2026',
      year: 2026,
      name: 'DevCongress Annual Conference',
      label: 'December 2026',
      provisional_date: '2026-12-19',
      date_status: 'provisional',
      venue_note: null,
      keynote_note: null,
      task_creator_email: 'owner@example.com',
      created_at: '2026-08-03T00:00:00.000Z',
      updated_at: '2026-08-03T00:00:00.000Z',
    },
    phases: [],
    tasks: [assignedTask, collaboratorTask, unrelatedTask],
  })),
  createSupabaseAnnualConferenceTask: vi.fn(),
  updateSupabaseAnnualConferenceTask: mocks.updateTask,
}));

vi.mock('@/lib/supabase/annual-conference-access-grants', () => ({
  clearAnnualConferenceAccessGrantsForMembership: vi.fn(async () => undefined),
  getAnnualConferenceAccessGrants: vi.fn(async (editionId: string) => editionId === 'edition-2026' ? mocks.grants : []),
  listRestrictedConferenceAccess: vi.fn(async () => []),
  listAnnualConferenceAccessMembers: vi.fn(),
  listAnnualConferenceVolunteerTeam: vi.fn(async () => mocks.team),
  setAnnualConferenceAccessGrant: mocks.setGrant,
}));

vi.mock('@/lib/supabase/annual-conference-ticketing', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/supabase/annual-conference-ticketing')>(),
  getSupabaseAnnualConferenceTicketing: mocks.ticketingRead,
}));

vi.mock('@/lib/mock-db/volunteer-applications', () => ({
  createVolunteerApplication: vi.fn(),
  getVolunteerApplicationByEmail: vi.fn(),
  getVolunteerApplications: vi.fn(async () => mocks.applications),
}));

describe('annual conference volunteer API access', () => {
  beforeEach(() => {
    mocks.session.email = 'volunteer@example.com';
    mocks.session.display_name = 'Conference Volunteer';
    mocks.session.role = 'volunteer';
    mocks.updateTask.mockReset();
    mocks.setGrant.mockReset();
    mocks.ticketingRead.mockReset().mockResolvedValue({ settings: { edition_id: 'edition-2026' } });
    mocks.registrationReads.mockReset().mockImplementation(async (name: string) => ({
      data: name === 'get_annual_conference_registration_overview'
        ? { edition_id: '10000000-0000-4000-8000-000000000001', mode: 'free', status: 'open', capacity: 20, reserved: 0, confirmed: 0, waitlisted: 0 }
        : [],
      error: null,
    }));
    mocks.grants = [];
    mocks.applications = [];
    mocks.team = [];
    mocks.updateTask.mockImplementation(async (_editionId, _taskId, input) => ({
      ...assignedTask,
      ...input,
      internal_note: 'Private organizer context.',
    }));
  });

  it.each([
    ['POST', '/api/annual-conference/2026/phases', { name: 'Phase', starts_on: '2026-12-31', ends_on: '2026-12-01' }, 400],
    ['PUT', '/api/annual-conference/2026/phases/order', { phase_ids: ['10000000-0000-4000-8000-000000000001'] }, 400],
    ['PATCH', '/api/annual-conference/2026/phases/missing', { name: 'Updated' }, 404],
    ['DELETE', '/api/annual-conference/2026/phases/missing', undefined, 404],
  ])('checks the phase grant for member %s %s', async (method, path, body, grantedStatus) => {
    const { default: app } = await import('./app');
    const request = () => app.request(`http://localhost${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    mocks.session.role = 'member';
    mocks.grants = ['work_plan.phases.manage'];
    expect((await request()).status).toBe(grantedStatus);

    mocks.grants = [];
    expect((await request()).status).toBe(403);
  });

  it('returns only assigned work without organizer-only notes', async () => {
    const { default: app } = await import('./app');
    const response = await app.request('http://localhost/api/annual-conference/2026/work-plan');

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      tasks: expect.arrayContaining([
        expect.objectContaining({ id: 'task-assigned', internal_note: null }),
        expect.objectContaining({ id: 'task-collaborator', internal_note: null }),
      ]),
      permissions: {
        access_scope: 'assigned',
        can_create_tasks: false,
        can_edit_all_tasks: false,
        can_edit_assigned_tasks: false,
        can_update_assigned_task_status: true,
      },
    });
  });

  it('allows status-only updates to assigned tasks', async () => {
    const { default: app } = await import('./app');
    const response = await app.request('http://localhost/api/annual-conference/2026/work-plan/task-assigned', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'in_progress' }),
    });

    expect(response.status).toBe(200);
    expect(mocks.updateTask).toHaveBeenCalledWith(
      'edition-2026',
      'task-assigned',
      { status: 'in_progress' },
      'volunteer@example.com',
      expect.anything(),
    );
    await expect(response.json()).resolves.toMatchObject({ status: 'in_progress', internal_note: null });
  });

  it('allows status-only updates to tasks where the volunteer is a collaborator', async () => {
    const { default: app } = await import('./app');
    const response = await app.request('http://localhost/api/annual-conference/2026/work-plan/task-collaborator', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'done' }),
    });

    expect(response.status).toBe(200);
    expect(mocks.updateTask).toHaveBeenCalledWith(
      'edition-2026',
      'task-collaborator',
      { status: 'done' },
      'volunteer@example.com',
      expect.anything(),
    );
  });

  it('saves validated rich details for an organizer without granting volunteer detail editing', async () => {
    const { default: app } = await import('./app');
    const details = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Speaker brief', marks: [{ type: 'bold' }] }] }] });
    const request = () => app.request('http://localhost/api/annual-conference/2026/work-plan/task-assigned', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ details, details_format: 'rich_text' }),
    });

    expect((await request()).status).toBe(403);
    expect(mocks.updateTask).not.toHaveBeenCalled();
    mocks.session.role = 'owner';
    mocks.session.email = 'owner@example.com';
    expect((await request()).status).toBe(200);
    expect(mocks.updateTask).toHaveBeenCalledWith('edition-2026', 'task-assigned', { details, details_format: 'rich_text' }, 'owner@example.com', expect.anything());
  });

  it.each([
    { details_format: 'rich_text' },
    { details: 'x'.repeat(2001) },
    { details: '<script>alert(1)</script>', details_format: 'rich_text' },
    { details: JSON.stringify({ type: 'doc', content: [{ type: 'image', attrs: { src: 'bad' } }] }), details_format: 'rich_text' },
  ])('rejects invalid details before persistence: %j', async (input) => {
    mocks.session.role = 'owner';
    const { default: app } = await import('./app');
    const response = await app.request('http://localhost/api/annual-conference/2026/work-plan/task-assigned', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
    });

    expect(response.status).toBe(400);
    expect(mocks.updateTask).not.toHaveBeenCalled();
  });

  it('expands a volunteer workspace only after an explicit edition grant', async () => {
    mocks.grants = ['work_plan.tasks.view'];
    const { default: app } = await import('./app');
    const response = await app.request('http://localhost/api/annual-conference/2026/work-plan');

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      tasks: expect.arrayContaining([
        expect.objectContaining({ id: 'task-assigned', internal_note: null }),
        expect.objectContaining({ id: 'task-collaborator', internal_note: null }),
        expect.objectContaining({ id: 'task-unrelated', internal_note: null }),
      ]),
      permissions: {
        access_scope: 'all',
        can_create_tasks: false,
      },
    });
  });

  it('lets a delegated volunteer manager edit any task and see internal notes', async () => {
    mocks.grants = ['work_plan.tasks.manage'];
    const { default: app } = await import('./app');
    const workspaceResponse = await app.request('http://localhost/api/annual-conference/2026/work-plan');
    const updateResponse = await app.request('http://localhost/api/annual-conference/2026/work-plan/task-unrelated', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Delegated manager update', status: 'not_started' }),
    });

    expect(workspaceResponse.status).toBe(200);
    await expect(workspaceResponse.json()).resolves.toMatchObject({
      tasks: expect.arrayContaining([
        expect.objectContaining({ id: 'task-assigned', internal_note: 'Private organizer context.' }),
      ]),
      permissions: { can_edit_all_tasks: true, can_create_tasks: true },
    });
    expect(updateResponse.status).toBe(200);
    expect(mocks.updateTask).toHaveBeenCalledWith(
      'edition-2026',
      'task-unrelated',
      expect.objectContaining({ title: 'Delegated manager update', status: 'not_started' }),
      'volunteer@example.com',
      expect.anything(),
    );
  });

  it('lets a delegated volunteer manager change another person’s status', async () => {
    mocks.grants = ['work_plan.tasks.manage'];
    const { default: app } = await import('./app');
    const response = await app.request('http://localhost/api/annual-conference/2026/work-plan/task-unrelated', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'done' }),
    });

    expect(response.status).toBe(200);
    expect(mocks.updateTask).toHaveBeenCalledWith(
      'edition-2026',
      'task-unrelated',
      { status: 'done' },
      'volunteer@example.com',
      expect.anything(),
    );
  });

  it('rejects task detail changes and unrelated organizer APIs', async () => {
    const { default: app } = await import('./app');
    const taskResponse = await app.request('http://localhost/api/annual-conference/2026/work-plan/task-assigned', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Changed title' }),
    });
    const organizerResponse = await app.request('http://localhost/api/admin/organizers');

    expect(taskResponse.status).toBe(403);
    expect(organizerResponse.status).toBe(403);
    expect(mocks.updateTask).not.toHaveBeenCalled();
  });

  it('rejects an organizer editing a task they do not own or collaborate on', async () => {
    mocks.session.role = 'organizer';
    mocks.session.email = 'organizer@example.com';
    const { default: app } = await import('./app');

    const response = await app.request('http://localhost/api/annual-conference/2026/work-plan/task-unrelated', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Changed title' }),
    });

    expect(response.status).toBe(403);
    expect(mocks.updateTask).not.toHaveBeenCalled();
  });

  it('allows an assigned organizer to edit their task details', async () => {
    mocks.session.role = 'organizer';
    mocks.session.email = 'volunteer@example.com';
    const { default: app } = await import('./app');

    const response = await app.request('http://localhost/api/annual-conference/2026/work-plan/task-assigned', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Updated speaker invitations' }),
    });

    expect(response.status).toBe(200);
    expect(mocks.updateTask).toHaveBeenCalledWith(
      'edition-2026',
      'task-assigned',
      expect.objectContaining({ title: 'Updated speaker invitations' }),
      'volunteer@example.com',
      expect.anything(),
    );
  });

  it('allows a platform owner to edit any task without being the edition planning owner', async () => {
    mocks.session.role = 'owner';
    mocks.session.email = 'platform-owner@example.com';
    const { default: app } = await import('./app');

    const response = await app.request('http://localhost/api/annual-conference/2026/work-plan/task-assigned', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Platform owner update' }),
    });

    expect(response.status).toBe(200);
    expect(mocks.updateTask).toHaveBeenCalled();
  });

  it('returns full planning capabilities to a platform owner', async () => {
    mocks.session.role = 'owner';
    mocks.session.email = 'platform-owner@example.com';
    const { default: app } = await import('./app');

    const response = await app.request('http://localhost/api/annual-conference/2026/work-plan');

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      permissions: {
        can_create_tasks: true,
        can_manage_phases: true,
        can_edit_all_tasks: true,
        access_scope: 'all',
      },
    });
  });

  it('rejects responsibility delegation to a member role that cannot receive it', async () => {
    mocks.session.role = 'owner';
    mocks.session.email = 'platform-owner@example.com';
    mocks.setGrant.mockResolvedValue('not_eligible');
    const { default: app } = await import('./app');

    const response = await app.request('http://localhost/api/annual-conference/2026/access-grants/10000000-0000-4000-8000-000000000001', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ capability: 'work_plan.timeline.view', enabled: true }),
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: 'This responsibility cannot be delegated to that member role.',
    });
  });

  it('validates an entire responsibility batch before updating it', async () => {
    mocks.session.role = 'owner';
    mocks.session.email = 'platform-owner@example.com';
    mocks.setGrant.mockClear();
    const { default: app } = await import('./app');
    const url = 'http://localhost/api/annual-conference/2026/access-grants/10000000-0000-4000-8000-000000000001';
    const response = await app.request(url, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ changes: [
        { capability: 'speakers.proposals.view', enabled: true },
        { capability: 'not-a-capability', enabled: true },
      ] }),
    });

    expect(response.status).toBe(400);
    expect(mocks.setGrant).not.toHaveBeenCalled();
  });

  it('sends a valid responsibility batch as a single update', async () => {
    mocks.session.role = 'owner';
    mocks.session.email = 'platform-owner@example.com';
    mocks.setGrant.mockReset().mockResolvedValue('updated');
    const { default: app } = await import('./app');
    const changes = [
      { capability: 'speakers.proposals.view', enabled: true },
      { capability: 'programme.view', enabled: false },
    ];
    const response = await app.request('http://localhost/api/annual-conference/2026/access-grants/10000000-0000-4000-8000-000000000001', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ changes }),
    });

    expect(response.status).toBe(200);
    expect(mocks.setGrant).toHaveBeenCalledOnce();
    expect(mocks.setGrant).toHaveBeenCalledWith(expect.objectContaining({ changes }), expect.anything());
  });

  it('scopes restricted ticketing and registration reads to the grant and edition on every request', async () => {
    const { default: app } = await import('./app');

    mocks.session.role = 'member';
    const request = (path: string, method = 'GET', body?: unknown) => app.request(`http://localhost/api/${path}`, {
      method,
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });

    expect((await request('events')).status).toBe(403);
    expect((await request('admin/organizers')).status).toBe(403);
    expect((await request('annual-conference/2026/work-plan')).status).toBe(403);
    mocks.grants = ['ticketing.overview.view'];
    expect((await request('annual-conference/2026/ticketing')).status).toBe(200);
    expect((await request('annual-conference/2027/ticketing')).status).toBe(403);
    expect((await request('annual-conference/2026/registrations')).status).toBe(403);
    expect((await request('annual-conference/2026/ticketing/capacity', 'PATCH', { public_capacity: 50 })).status).toBe(403);
    const bootstrap = await request('annual-conference/2026/work-plan');

    expect(bootstrap.status).toBe(200);
    await expect(bootstrap.json()).resolves.toMatchObject({
      tasks: [],
      phases: [],
      edition: { task_creator_email: '' },
      permissions: { capabilities: ['ticketing.overview.view'], can_edit_assigned_tasks: false },
    });
    expect((await request('annual-conference/2026/work-plan/task-assigned', 'PATCH', { status: 'done' })).status).toBe(403);
    expect(mocks.updateTask).not.toHaveBeenCalled();
    mocks.grants = ['ticketing.overview.manage'];
    expect((await request('annual-conference/2026/check-in/attendees')).status).toBe(403);
    expect((await request('annual-conference/2026/ticketing/check-in', 'POST', { qr_token: 'f'.repeat(64) })).status).toBe(403);
    mocks.grants = ['registration.guests.view'];
    expect((await request('annual-conference/2026/ticketing')).status).toBe(403);
    expect((await request('annual-conference/2026/registrations')).status).toBe(200);
    expect((await request('annual-conference/2026/registrations/10000000-0000-4000-8000-000000000001/cancel', 'POST', {})).status).toBe(403);
    expect((await request('annual-conference/2026/registrations/blasts')).status).toBe(403);
    expect((await request('annual-conference/2026/check-in/attendees')).status).toBe(403);
    mocks.grants = [];
    expect((await request('annual-conference/2026/registrations')).status).toBe(403);
  });

  it('isolates summary, guests and blast send permissions', async () => {
    const { default: app } = await import('./app');
    const guest = { id: '10000000-0000-4000-8000-000000000001', name: 'Private Guest', email: 'private@example.com', status: 'confirmed', created_at: '2026-01-01', is_test: false };

    mocks.session.role = 'member';
    mocks.registrationReads.mockImplementation(async (name: string) => ({
      data: name === 'get_annual_conference_registration_overview'
        ? { edition_id: '10000000-0000-4000-8000-000000000001', mode: 'free', status: 'open', capacity: 20, reserved: 1, confirmed: 1, waitlisted: 0 }
        : [guest],
      error: null,
    }));
    mocks.grants = ['registration.summary.view'];
    const summary = await app.request('http://localhost/api/annual-conference/2026/registrations');

    expect(summary.status).toBe(200);
    expect(await summary.json()).toMatchObject({ registrations: [] });
    expect(mocks.registrationReads).not.toHaveBeenCalledWith('list_annual_conference_registrations', expect.anything());
    mocks.grants = ['registration.guests.view'];
    const guests = await app.request('http://localhost/api/annual-conference/2026/registrations');

    expect(await guests.json()).toMatchObject({ overview: null, registrations: [guest] });
    mocks.grants = ['registration.blasts.manage'];
    const forged = await app.request('http://localhost/api/annual-conference/2026/registrations/blasts/10000000-0000-4000-8000-000000000001/send', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirmed: true }),
    });

    expect(forged.status).toBe(403);
  });

  it('enforces separate registration form, email and community leaves', async () => {
    const { default: app } = await import('./app');
    const get = (path: string) => app.request(`http://localhost/api/annual-conference/2026/${path}`);
    const patchSettings = () => app.request('http://localhost/api/annual-conference/2026/registrations/settings', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'free', status: 'open' }),
    });

    mocks.session.role = 'member';
    mocks.grants = ['registration.form.view'];
    expect((await patchSettings()).status).toBe(403);
    expect((await get('ticketing/email-deliveries')).status).toBe(403);
    expect((await get('ticketing/flexible/community-pool/purchases')).status).toBe(403);
    mocks.grants = ['registration.form.manage'];
    expect((await patchSettings()).status).toBe(200);
    mocks.grants = ['registration.emails.view'];
    expect((await get('ticketing/email-deliveries')).status).not.toBe(403);
    mocks.grants = ['registration.community.view'];
    expect((await get('ticketing/flexible/community-pool/purchases')).status).not.toBe(403);
  });

  it('marks matching applicants active without exposing team email addresses', async () => {
    mocks.grants = ['volunteers.directory.view', 'volunteers.reviews.view'];
    mocks.applications = [
      {
        id: 'application-active',
        campaign_id: 'december-mega-meetup',
        name: 'Active Applicant',
        email: 'active@example.com',
        x_handle: '@active',
        slack_name: 'active',
        created_at: '2026-07-26T15:05:00.000Z',
      },
      {
        id: 'application-pending',
        campaign_id: 'december-mega-meetup',
        name: 'Pending Applicant',
        email: 'pending@example.com',
        x_handle: '@pending',
        slack_name: 'pending',
        created_at: '2026-07-25T15:05:00.000Z',
      },
    ];
    mocks.team = [{
      id: 'membership-active',
      email: 'ACTIVE@example.com',
      display_name: 'Active Applicant',
      role: 'volunteer',
    }];
    const { default: app } = await import('./app');

    const applicationsResponse = await app.request('http://localhost/api/annual-conference/2026/volunteer-applications');
    const teamResponse = await app.request('http://localhost/api/annual-conference/2026/team');

    expect(applicationsResponse.status).toBe(200);
    await expect(applicationsResponse.json()).resolves.toMatchObject({
      applications: [
        { id: 'application-active', membership_id: 'membership-active', status: 'active' },
        { id: 'application-pending', membership_id: null, status: 'applicant' },
      ],
    });
    expect(teamResponse.status).toBe(200);
    await expect(teamResponse.json()).resolves.toEqual({
      members: [{
        id: 'membership-active',
        display_name: 'Active Applicant',
        role: 'volunteer',
      }],
    });
  });

  it('keeps review, directory and campaign permissions separate and denies forged sends', async () => {
    mocks.session.role = 'member';
    const { default: app } = await import('./app');
    const request = (path: string, method = 'GET') => app.request(`http://localhost/api/annual-conference/2026/${path}`, {
      method,
      ...(method !== 'GET' ? { headers: { 'Content-Type': 'application/json' }, body: '{}' } : {}),
    });

    mocks.grants = ['volunteers.reviews.view'];
    expect((await request('volunteer-follow-up')).status).toBe(403);
    expect((await request('team')).status).toBe(403);
    expect((await request('volunteer-follow-up/recipients/test/review', 'PATCH')).status).toBe(403);

    mocks.grants = ['volunteers.directory.view'];
    expect((await request('team')).status).toBe(200);
    expect((await request('volunteer-applications')).status).toBe(403);

    mocks.grants = ['volunteers.campaign.view'];
    expect((await request('volunteer-follow-up/blasts/confirm', 'POST')).status).toBe(403);
    expect((await request('volunteer-follow-up/outcomes/test', 'POST')).status).toBe(403);
    expect((await request('volunteer-follow-up/control', 'POST')).status).toBe(403);
  });
});
