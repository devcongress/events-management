import { describe, expect, it } from "vitest";
import { adminRolesForApiRequest } from "./admin-api-access";

describe("admin API role policy", () => {
  it.each([
    ['GET', '/api/annual-conference/2026/programme'],
    ['PUT', '/api/annual-conference/2026/programme'],
    ['POST', '/api/annual-conference/2026/speaker-outcomes/preview'],
    ['GET', '/api/annual-conference/2026/speaker-updates'],
    ['GET', '/api/annual-conference/2026/speaker-submissions/id/materials'],
    ['POST', '/api/annual-conference/2026/volunteer-follow-up/blasts/preview'],
    ['PUT', '/api/annual-conference/2026/phases/order'],
    ['GET', '/api/annual-conference/2026/ticketing/test-coupons'],
    ['POST', '/api/annual-conference/2026/ticketing/complimentary/preview'],
    ['PATCH', '/api/annual-conference/2026/registrations/payment-mode'],
  ])('admits delegated roles for %s %s', (method, path) => {
    expect(adminRolesForApiRequest(path, method)).toEqual(expect.arrayContaining(['owner', 'organizer', 'volunteer', 'member']));
  });
  it('admits delegated members only to the specific diagnostic POST route', () => {
    const base = '/api/annual-conference/2026/ticketing/orders/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/paystack-check';

    expect(adminRolesForApiRequest(base, 'POST')).toContain('member');
    expect(adminRolesForApiRequest(base, 'PATCH')).not.toContain('member');
    expect(adminRolesForApiRequest(base + '/extra', 'POST')).not.toContain('member');
    expect(adminRolesForApiRequest('/api/annual-conference/2026/ticketing/orders/other/confirm', 'POST')).not.toContain('member');
  });

  it("keeps the presentation form catalog owner-only", () => {
    expect(
      adminRolesForApiRequest("/api/admin/presentation-forms", "GET"),
    ).toEqual(["owner"]);
  });

  it("keeps access request review and decisions owner-only", () => {
    expect(
      adminRolesForApiRequest("/api/admin/access-requests", "GET"),
    ).toEqual(["owner"]);
    expect(
      adminRolesForApiRequest("/api/admin/access-requests/id/approve", "POST"),
    ).toEqual(["owner"]);
    expect(
      adminRolesForApiRequest("/api/admin/access-requests/id/decline", "POST"),
    ).toEqual(["owner"]);
  });

  it("admits volunteers only to assigned-work reads and task status updates", () => {
    expect(
      adminRolesForApiRequest("/api/annual-conference/2026/work-plan", "GET"),
    ).toContain("volunteer");
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/2026/work-plan/task-1",
        "PATCH",
      ),
    ).toContain("volunteer");
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/2026/work-plan/task-1/resources",
        "GET",
      ),
    ).toContain("volunteer");
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/2026/work-plan/task-1/resources",
        "POST",
      ),
    ).toContain("volunteer");
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/2026/work-plan/task-1/resources/resource-1",
        "PATCH",
      ),
    ).toContain("volunteer");
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/2026/work-plan/task-1/resources/resource-1",
        "DELETE",
      ),
    ).toContain("volunteer");
    expect(adminRolesForApiRequest("/api/auth/logout", "POST")).toContain(
      "volunteer",
    );
  });

  it("admits conference members to capability-gated conference operations only", () => {
    expect(
      adminRolesForApiRequest("/api/annual-conference/2026/work-plan", "POST"),
    ).toContain("volunteer");
    expect(
      adminRolesForApiRequest("/api/annual-conference/2026/phases", "POST"),
    ).toContain("volunteer");
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/2026/volunteer-applications",
        "GET",
      ),
    ).toContain("volunteer");
    expect(
      adminRolesForApiRequest("/api/admin/organizers", "GET"),
    ).not.toContain("volunteer");
    expect(
      adminRolesForApiRequest("/api/admin/organizers", "POST"),
    ).not.toContain("volunteer");
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/2026/access-grants",
        "GET",
      ),
    ).not.toContain("volunteer");
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/2026/access-grants/member-1",
        "PATCH",
      ),
    ).not.toContain("volunteer");
    expect(
      adminRolesForApiRequest("/api/admin/volunteer-applications", "GET"),
    ).not.toContain("volunteer");
    expect(adminRolesForApiRequest("/api/events", "GET")).toEqual([
      "owner",
      "organizer",
    ]);
    expect(
      adminRolesForApiRequest("/api/annual-conference/2026/finance", "GET"),
    ).toEqual(["owner", "organizer", "member"]);
    expect(
      adminRolesForApiRequest("/api/annual-conference/2026/finance", "GET"),
    ).not.toContain("volunteer");
    expect(
      adminRolesForApiRequest("/api/events/event-1/finance", "GET"),
    ).toEqual(["owner", "organizer"]);
    expect(
      adminRolesForApiRequest("/api/events/event-1/finance", "GET"),
    ).not.toContain("volunteer");
    expect(
      adminRolesForApiRequest("/api/events/event-1/finance/categories", "POST"),
    ).toEqual(["owner", "organizer"]);
    expect(
      adminRolesForApiRequest("/api/events/event-1/finance/categories", "POST"),
    ).not.toContain("volunteer");
    expect(
      adminRolesForApiRequest("/api/events/event-1/finance/expenses", "POST"),
    ).toEqual(["owner", "organizer"]);
    expect(
      adminRolesForApiRequest("/api/events/event-1/finance/expenses", "POST"),
    ).not.toContain("volunteer");
    expect(
      adminRolesForApiRequest(
        "/api/events/event-1/finance/expenses/expense-1",
        "PATCH",
      ),
    ).toEqual(["owner", "organizer"]);
    expect(
      adminRolesForApiRequest(
        "/api/events/event-1/finance/expenses/expense-1",
        "PATCH",
      ),
    ).not.toContain("volunteer");
    expect(
      adminRolesForApiRequest(
        "/api/events/event-1/registrations/registration-1/check-in",
        "POST",
      ),
    ).toEqual(["owner", "organizer"]);
    expect(
      adminRolesForApiRequest(
        "/api/events/event-1/registrations/registration-1/check-in",
        "DELETE",
      ),
    ).toEqual(["owner", "organizer"]);
    expect(
      adminRolesForApiRequest(
        "/api/events/event-1/registrations/registration-1/check-in",
        "DELETE",
      ),
    ).not.toContain("volunteer");
    expect(
      adminRolesForApiRequest(
        "/api/events/event-1/registrations/registration-1/cancel",
        "POST",
      ),
    ).toEqual(["owner", "organizer"]);
    expect(
      adminRolesForApiRequest(
        "/api/events/event-1/registrations/registration-1/cancel",
        "POST",
      ),
    ).not.toContain("volunteer");
  });

  it("allows volunteers to read only the annual check-in attendee list endpoint", () => {
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/2026/check-in/attendees",
        "GET",
      ),
    ).toContain("volunteer");
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/2026/check-in/attendees",
        "POST",
      ),
    ).not.toContain("volunteer");
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/2026/check-in/attendees/extra",
        "GET",
      ),
    ).not.toContain("volunteer");
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/2026/check-in/search",
        "GET",
      ),
    ).not.toContain("volunteer");
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/2026/check-in/status",
        "PATCH",
      ),
    ).toEqual(["owner"]);
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/2026/check-in/tickets/20000000-0000-4000-8000-000000000001",
        "DELETE",
      ),
    ).toEqual(["owner"]);
  });

  it("admits delegated campaign and reviewer requests to their handler authorization", () => {
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/2026/volunteer-follow-up/reviews",
        "GET",
      ),
    ).toContain("volunteer");
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/2026/volunteer-follow-up/recipients/recipient-1/review",
        "PATCH",
      ),
    ).toContain("organizer");
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/2026/volunteer-follow-up",
        "GET",
      ),
    ).toContain("member");
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/2026/volunteer-follow-up/preview",
        "GET",
      ),
    ).toContain("member");
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/2026/volunteer-follow-up/reviews",
        "PATCH",
      ),
    ).not.toContain("volunteer");
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/2026/volunteer-follow-up/recipients/recipient-1/review",
        "GET",
      ),
    ).not.toContain("volunteer");
  });

  it("keeps existing member role changes owner-only", () => {
    expect(
      adminRolesForApiRequest("/api/admin/organizers/member-1/role", "PATCH"),
    ).toEqual(["owner"]);
    expect(
      adminRolesForApiRequest("/api/admin/organizers/member-1/role", "GET"),
    ).toEqual(["owner", "organizer"]);
    expect(
      adminRolesForApiRequest("/api/admin/organizers/member-1/enable", "POST"),
    ).toEqual(["owner"]);
    expect(
      adminRolesForApiRequest(
        "/api/admin/organizers/member-1/permanent",
        "DELETE",
      ),
    ).toEqual(["owner"]);
  });

  it("keeps permanent guest removal owner-only", () => {
    expect(
      adminRolesForApiRequest(
        "/api/events/event-1/registrations/registration-1",
        "DELETE",
      ),
    ).toEqual(["owner"]);
    expect(
      adminRolesForApiRequest(
        "/api/events/event-1/registrations/registration-1",
        "DELETE",
      ),
    ).not.toContain("organizer");
    expect(
      adminRolesForApiRequest(
        "/api/events/event-1/registrations/registration-1",
        "DELETE",
      ),
    ).not.toContain("volunteer");
    expect(
      adminRolesForApiRequest(
        "/api/events/event-1/registrations/registration-1",
        "GET",
      ),
    ).toEqual(["owner", "organizer"]);
  });

  it("keeps event removal and restore owner-only", () => {
    expect(adminRolesForApiRequest("/api/events/event-1", "DELETE")).toEqual([
      "owner",
    ]);
    expect(
      adminRolesForApiRequest("/api/events/event-1", "DELETE"),
    ).not.toContain("organizer");
    expect(
      adminRolesForApiRequest("/api/events/event-1", "DELETE"),
    ).not.toContain("volunteer");
    expect(
      adminRolesForApiRequest("/api/events/event-1/restore", "POST"),
    ).toEqual(["owner"]);
    expect(
      adminRolesForApiRequest("/api/events/event-1/restore", "POST"),
    ).not.toContain("organizer");
    expect(
      adminRolesForApiRequest("/api/events/event-1/restore", "POST"),
    ).not.toContain("volunteer");
    expect(
      adminRolesForApiRequest("/api/events/event-1/restore", "GET"),
    ).toEqual(["owner", "organizer"]);
    expect(
      adminRolesForApiRequest("/api/admin/archived-events", "GET"),
    ).toEqual(["owner"]);
    expect(
      adminRolesForApiRequest("/api/admin/archived-events", "GET"),
    ).not.toContain("organizer");
  });

  it("keeps rendered email previews owner-only", () => {
    expect(adminRolesForApiRequest("/api/admin/email-previews/registration_confirmed/send-test", "POST")).toEqual(["owner"]);
    expect(adminRolesForApiRequest("/api/admin/email-previews", "GET")).toEqual(
      ["owner"],
    );
    expect(
      adminRolesForApiRequest("/api/admin/email-previews", "GET"),
    ).not.toContain("organizer");
    expect(
      adminRolesForApiRequest(
        "/api/admin/email-previews/registration_confirmed/html",
        "GET",
      ),
    ).toEqual(["owner"]);
    expect(
      adminRolesForApiRequest(
        "/api/admin/email-previews/registration_confirmed/html",
        "GET",
      ),
    ).not.toContain("organizer");
    expect(
      adminRolesForApiRequest("/api/admin/email-previews", "POST"),
    ).toEqual(["owner", "organizer"]);
  });

  it("keeps synthetic selected-speaker test emails owner-only", () => {
    expect(
      adminRolesForApiRequest(
        "/api/events/event-1/selected-speaker-emails/test",
        "POST",
      ),
    ).toEqual(["owner"]);
    expect(
      adminRolesForApiRequest(
        "/api/events/event-1/selected-speaker-emails/test",
        "POST",
      ),
    ).not.toContain("organizer");
    expect(
      adminRolesForApiRequest(
        "/api/events/event-1/selected-speaker-emails/test",
        "GET",
      ),
    ).toEqual(["owner", "organizer"]);
  });

  it("does not admit similarly prefixed or malformed paths", () => {
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/2026/work-plan/export",
        "GET",
      ),
    ).not.toContain("volunteer");
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/2026/work-plan/task-1/resources/extra/path",
        "GET",
      ),
    ).not.toContain("volunteer");
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/2026/work-plan/task-1/resources",
        "PUT",
      ),
    ).not.toContain("volunteer");
    expect(
      adminRolesForApiRequest(
        "/api/annual-conference/current/work-plan",
        "GET",
      ),
    ).not.toContain("volunteer");
    expect(
      adminRolesForApiRequest("/api/auth/logout/other", "POST"),
    ).not.toContain("volunteer");
    expect(adminRolesForApiRequest("/api/auth/logout", "GET")).not.toContain(
      "volunteer",
    );
  });
});
