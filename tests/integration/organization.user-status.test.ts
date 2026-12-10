import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { PATCH as updateOrganizationUserStatusHandler } from "../../src/app/api/organization/users/[userId]/status/route";
import { requireOrganizationMembership } from "../../src/server/organizations/organization.membership.service";
import { runMigrations } from "../helpers/migrate";
import {
  createAdminMembership,
  createJsonRequest,
  createTestOrganization,
  registerTestUser,
  requestMembership,
  responseJson,
} from "../helpers/membership-request";

async function setMembershipStatus(
  membershipId: string,
  status: "ACTIVE" | "PENDING" | "DISABLED",
): Promise<void> {
  const now = new Date().toISOString();

  await env.flowops_db
    .prepare(
      `UPDATE organization_members
       SET status = ?,
           updated_at = ?
       WHERE id = ?`,
    )
    .bind(status, now, membershipId)
    .run();
}

async function updateStatus(
  organizationId: string,
  targetUserId: string,
  actorCookie: string,
  status: unknown,
): Promise<Response> {
  const request = createJsonRequest(
    `http://localhost/api/organization/users/${targetUserId}/status?organizationId=${organizationId}`,
    "PATCH",
    { status },
    actorCookie,
  );

  return updateOrganizationUserStatusHandler(request, {
    params: Promise.resolve({ userId: targetUserId }),
  });
}

describe("PATCH /api/organization/users/:userId/status", () => {
  beforeAll(async () => {
    await runMigrations(env.flowops_db);
  });

  it("OWNER kann eine aktive MEMBER-Membership deaktivieren", async () => {
    const owner = await registerTestUser("Organization Owner");
    const member = await registerTestUser("Organization Member");
    const organizationId = await createTestOrganization(owner.cookie);
    const membershipId = await requestMembership(organizationId, member);

    await setMembershipStatus(membershipId, "ACTIVE");

    const response = await updateStatus(
      organizationId,
      member.id,
      owner.cookie,
      "DISABLED",
    );

    expect(response.status).toBe(200);

    const data = await responseJson<{
      membershipId: string;
      organizationId: string;
      userId: string;
      role: string;
      status: string;
    }>(response);

    expect(data).toEqual({
      membershipId,
      organizationId,
      userId: member.id,
      role: "MEMBER",
      status: "DISABLED",
    });
  });

  it("ADMIN kann eine aktive Membership deaktivieren", async () => {
    const owner = await registerTestUser("Organization Owner");
    const admin = await registerTestUser("Organization Admin");
    const member = await registerTestUser("Organization Member");
    const organizationId = await createTestOrganization(owner.cookie);

    await createAdminMembership(organizationId, admin.id);

    const membershipId = await requestMembership(organizationId, member);
    await setMembershipStatus(membershipId, "ACTIVE");

    const response = await updateStatus(
      organizationId,
      member.id,
      admin.cookie,
      "DISABLED",
    );

    expect(response.status).toBe(200);

    await expect(
      env.flowops_db
        .prepare(
          `SELECT status
           FROM organization_members
           WHERE id = ?`,
        )
        .bind(membershipId)
        .first(),
    ).resolves.toEqual({
      status: "DISABLED",
    });
  });

  it("weist einen MEMBER als ausführenden Benutzer mit 403 ab", async () => {
    const owner = await registerTestUser("Organization Owner");
    const actor = await registerTestUser("Organization Member");
    const target = await registerTestUser("Target Member");
    const organizationId = await createTestOrganization(owner.cookie);

    const actorMembershipId = await requestMembership(
      organizationId,
      actor,
    );
    const targetMembershipId = await requestMembership(
      organizationId,
      target,
    );

    await setMembershipStatus(actorMembershipId, "ACTIVE");
    await setMembershipStatus(targetMembershipId, "ACTIVE");

    const response = await updateStatus(
      organizationId,
      target.id,
      actor.cookie,
      "DISABLED",
    );

    expect(response.status).toBe(403);
  });

  it("schützt die OWNER-Membership mit 409", async () => {
    const owner = await registerTestUser("Organization Owner");
    const organizationId = await createTestOrganization(owner.cookie);

    const response = await updateStatus(
      organizationId,
      owner.id,
      owner.cookie,
      "DISABLED",
    );

    expect(response.status).toBe(409);
  });

  it("weist eine PENDING-Ziel-Membership mit 409 ab", async () => {
    const owner = await registerTestUser("Organization Owner");
    const member = await registerTestUser("Pending Member");
    const organizationId = await createTestOrganization(owner.cookie);

    await requestMembership(organizationId, member);

    const response = await updateStatus(
      organizationId,
      member.id,
      owner.cookie,
      "DISABLED",
    );

    expect(response.status).toBe(409);
  });

  it("weist eine bereits DISABLED-Ziel-Membership mit 409 ab", async () => {
    const owner = await registerTestUser("Organization Owner");
    const member = await registerTestUser("Disabled Member");
    const organizationId = await createTestOrganization(owner.cookie);
    const membershipId = await requestMembership(organizationId, member);

    await setMembershipStatus(membershipId, "DISABLED");

    const response = await updateStatus(
      organizationId,
      member.id,
      owner.cookie,
      "DISABLED",
    );

    expect(response.status).toBe(409);
  });

  it("verhindert Cross-Tenant-Deaktivierungen", async () => {
    const firstOwner = await registerTestUser("First Organization Owner");
    const secondOwner = await registerTestUser("Second Organization Owner");
    const member = await registerTestUser("Foreign Member");

    const firstOrganizationId = await createTestOrganization(
      firstOwner.cookie,
    );
    const secondOrganizationId = await createTestOrganization(
      secondOwner.cookie,
    );

    const membershipId = await requestMembership(
      firstOrganizationId,
      member,
    );
    await setMembershipStatus(membershipId, "ACTIVE");

    const response = await updateStatus(
      secondOrganizationId,
      member.id,
      secondOwner.cookie,
      "DISABLED",
    );

    expect(response.status).toBe(404);

    await expect(
      env.flowops_db
        .prepare(
          `SELECT organization_id, status
           FROM organization_members
           WHERE id = ?`,
        )
        .bind(membershipId)
        .first(),
    ).resolves.toEqual({
      organization_id: firstOrganizationId,
      status: "ACTIVE",
    });
  });

  it("weist einen ungültigen Status mit 400 ab", async () => {
    const owner = await registerTestUser("Organization Owner");
    const member = await registerTestUser("Organization Member");
    const organizationId = await createTestOrganization(owner.cookie);
    const membershipId = await requestMembership(organizationId, member);

    await setMembershipStatus(membershipId, "ACTIVE");

    const response = await updateStatus(
      organizationId,
      member.id,
      owner.cookie,
      "ACTIVE",
    );

    expect(response.status).toBe(400);
  });

  it("weist eine unbekannte Membership mit 404 ab", async () => {
    const owner = await registerTestUser("Organization Owner");
    const unknownUser = await registerTestUser("Unknown User");
    const organizationId = await createTestOrganization(owner.cookie);

    const response = await updateStatus(
      organizationId,
      unknownUser.id,
      owner.cookie,
      "DISABLED",
    );

    expect(response.status).toBe(404);
  });

  it("weist eine Anfrage ohne Session mit 401 ab", async () => {
    const owner = await registerTestUser("Organization Owner");
    const member = await registerTestUser("Organization Member");
    const organizationId = await createTestOrganization(owner.cookie);

    const response = await updateOrganizationUserStatusHandler(
      createJsonRequest(
        `http://localhost/api/organization/users/${member.id}/status?organizationId=${organizationId}`,
        "PATCH",
        { status: "DISABLED" },
      ),
      {
        params: Promise.resolve({ userId: member.id }),
      },
    );

    expect(response.status).toBe(401);
  });

  it("verliert nach der Deaktivierung sofort den Organisationszugriff", async () => {
    const owner = await registerTestUser("Organization Owner");
    const member = await registerTestUser("Organization Member");
    const organizationId = await createTestOrganization(owner.cookie);
    const membershipId = await requestMembership(organizationId, member);

    await setMembershipStatus(membershipId, "ACTIVE");

    const response = await updateStatus(
      organizationId,
      member.id,
      owner.cookie,
      "DISABLED",
    );

    expect(response.status).toBe(200);

    await expect(
      requireOrganizationMembership(
        env.flowops_db,
        member.id,
        organizationId,
      ),
    ).rejects.toThrow();
  });
});