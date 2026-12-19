import { describe, expect, it } from 'vitest';
import { adminRolesForApiRequest } from '@/server/admin-api-access';
import {
  deriveRegistrationPassToken,
  hashRegistrationPassToken,
  registrationPassRoleLabel,
} from '@/server/routes/annual-conference-registration-pass';
import { canViewConferenceRegistrationPass, volunteerCanAccessOrganizerPath } from '@/src/annual-conference';

describe('annual conference registration pass', () => {
  it('maps owner and organizer to Organizer, volunteer to Volunteer, and member to Team member', () => {
    expect(registrationPassRoleLabel('owner')).toBe('Organizer');
    expect(registrationPassRoleLabel('organizer')).toBe('Organizer');
    expect(registrationPassRoleLabel('volunteer')).toBe('Volunteer');
    expect(registrationPassRoleLabel('member')).toBe('Team member');
  });

  it('derives deterministic 64-char hex bearer tokens compatible with check-in scanning', () => {
    const tokenA = deriveRegistrationPassToken('secret-key', 'edition-1', 'Volunteer@Example.com');
    const tokenB = deriveRegistrationPassToken('secret-key', 'edition-1', '  volunteer@example.com  ');
    const tokenOther = deriveRegistrationPassToken('secret-key', 'edition-1', 'other@example.com');

    expect(tokenA).toMatch(/^[0-9a-f]{64}$/);
    expect(tokenA).toBe(tokenB);
    expect(tokenA).not.toBe(tokenOther);
    expect(hashRegistrationPassToken(tokenA)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('allows all authenticated EMS roles to access the registration pass API and route', () => {
    expect(adminRolesForApiRequest('/api/annual-conference/2026/registration-pass', 'GET')).toEqual([
      'owner',
      'organizer',
      'volunteer',
      'member',
    ]);
    expect(canViewConferenceRegistrationPass('2026', 'owner')).toBe(true);
    expect(canViewConferenceRegistrationPass('2026', 'organizer')).toBe(true);
    expect(canViewConferenceRegistrationPass('2026', 'volunteer')).toBe(true);
    expect(canViewConferenceRegistrationPass('2026', 'member')).toBe(true);
    expect(canViewConferenceRegistrationPass('2025', 'owner')).toBe(false);
    expect(volunteerCanAccessOrganizerPath('/organizer-console/annual-conference/2026/pass', [])).toBe(true);
  });
});
