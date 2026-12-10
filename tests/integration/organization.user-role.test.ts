import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { PATCH as updateOrganizationUserRoleHandler } from "../../src/app/api/organization/users/[userId]/role/route";
import { runMigrations } from "../helpers/migrate";
import {
  createAdminMembership,
  createJsonRequest,
  createTestOrganization,
  registerTestUser,
  requestMembership,
  responseJson,
} from "../helpers/membership-request";

async function setMembershipState(
  membershipId: string,
  role: "MEMBER" | "ADMIN",
  status: "ACTIVE" | "PENDING" | "DISABLED",
): Promise<void> {
  const now = new Date().toISOString();

  await env.flowops_db
    .prepare(
      `UPDATE organization_members
       SET role = ?,
           status = ?,
           updated_at = ?
       WHERE id = ?`,
    )
    .bind(role, status, now, membershipId)
    .run();
}

async function updateRole(
  organizationId: string,
  targetUserId: string,
  actorCookie: string,
  role: unknown,
): Promise<Response> {
  const request = createJsonRequest(
    `http://localhost/api/organization/users/${targetUserId}/role?organizationId=${organizationId}`,
    "PATCH",
    { role },
    actorCookie,
  );

  return updateOrganizationUserRoleHandler(request, {
    params: Promise.resolve({ userId: targetUserId }),
  });
}

describe("PATCH /api/organization/users/:userId/role", () => {
  beforeAll(async () => {
    await runMigrations(env.flowops_db);
  });

  it("OWNER kann MEMBER zu ADMIN ändern", async () => {
    const owner = await registerTestUser("Organization Owner");
    const member = await registerTestUser("Organization Member");
    const organizationId = await createTestOrganization(owner.cookie);
    const membershipId = await requestMembership(organizationId, member);

    await setMembershipState(membershipId, "MEMBER", "ACTIVE");

    const response = await updateRole(
      organizationId,
      member.id,
      owner.cookie,
      "ADMIN",
    );

    expect(response.status).toBe(200);

    await expect(
      env.flowops_db
        .prepare(
          `SELECT role, status
           FROM organization_members
           WHERE id = ?`,
        )
        .bind(membershipId)
        .first(),
    ).resolves.toEqual({
      role: "ADMIN",
      status: "ACTIVE",
    });
  });

  it("ADMIN kann MEMBER zu ADMIN ändern", async () => {
    const owner = await registerTestUser("Organization Owner");
    const admin = await registerTestUser("Organization Admin");
    const member = await registerTestUser("Organization Member");
    const organizationId = await createTestOrganization(owner.cookie);

    await createAdminMembership(organizationId, admin.id);

    const membershipId = await requestMembership(organizationId, member);
    await setMembershipState(membershipId, "MEMBER", "ACTIVE");

    const response = await updateRole(
      organizationId,
      member.id,
      admin.cookie,
      "ADMIN",
    );

    expect(response.status).toBe(200);

    const data = await responseJson<{
      userId: string;
      organizationId: string;
      role: string;
      status: string;
    }>(response);

    expect(data).toEqual(
      expect.objectContaining({
        userId: member.id,
        organizationId,
        role: "ADMIN",
        status: "ACTIVE",
      }),
    );
  });

  it("ADMIN kann ADMIN zu MEMBER ändern", async () => {
    const owner = await registerTestUser("Organization Owner");
    const actingAdmin = await registerTestUser("Acting Admin");
    const targetAdmin = await registerTestUser("Target Admin");
    const organizationId = await createTestOrganization(owner.cookie);

    await createAdminMembership(organizationId, actingAdmin.id);

    const targetMembershipId = await requestMembership(
      organizationId,
      targetAdmin,
    );

    await setMembershipState(targetMembershipId, "ADMIN", "ACTIVE");

    const response = await updateRole(
      organizationId,
      targetAdmin.id,
      actingAdmin.cookie,
      "MEMBER",
    );

    expect(response.status).toBe(200);

    await expect(
      env.flowops_db
        .prepare(
          `SELECT role
           FROM organization_members
           WHERE id = ?`,
        )
        .bind(targetMembershipId)
        .first(),
    ).resolves.toEqual({
      role: "MEMBER",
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

    await setMembershipState(actorMembershipId, "MEMBER", "ACTIVE");
    await setMembershipState(targetMembershipId, "MEMBER", "ACTIVE");

    const response = await updateRole(
      organizationId,
      target.id,
      actor.cookie,
      "ADMIN",
    );

    expect(response.status).toBe(403);
  });

  it("weist eine PENDING-Membership als ausführenden Benutzer mit 403 ab", async () => {
    const owner = await registerTestUser("Organization Owner");
    const actor = await registerTestUser("Pending Actor");
    const target = await registerTestUser("Target Member");
    const organizationId = await createTestOrganization(owner.cookie);

    await requestMembership(organizationId, actor);

    const targetMembershipId = await requestMembership(
      organizationId,
      target,
    );
    await setMembershipState(targetMembershipId, "MEMBER", "ACTIVE");

    const response = await updateRole(
      organizationId,
      target.id,
      actor.cookie,
      "ADMIN",
    );

    expect(response.status).toBe(403);
  });

  it("weist eine DISABLED-Membership als ausführenden Benutzer mit 403 ab", async () => {
    const owner = await registerTestUser("Organization Owner");
    const actor = await registerTestUser("Disabled Actor");
    const target = await registerTestUser("Target Member");
    const organizationId = await createTestOrganization(owner.cookie);

    const actorMembershipId = await requestMembership(
      organizationId,
      actor,
    );
    await setMembershipState(actorMembershipId, "MEMBER", "DISABLED");

    const targetMembershipId = await requestMembership(
      organizationId,
      target,
    );
    await setMembershipState(targetMembershipId, "MEMBER", "ACTIVE");

    const response = await updateRole(
      organizationId,
      target.id,
      actor.cookie,
      "ADMIN",
    );

    expect(response.status).toBe(403);
  });

  it("verhindert die Änderung der OWNER-Membership mit 409", async () => {
    const owner = await registerTestUser("Organization Owner");
    const organizationId = await createTestOrganization(owner.cookie);

    const response = await updateRole(
      organizationId,
      owner.id,
      owner.cookie,
      "MEMBER",
    );

    expect(response.status).toBe(409);
  });

  it("verhindert Cross-Tenant-Änderungen", async () => {
    const firstOwner = await registerTestUser("First Organization Owner");
    const secondOwner = await registerTestUser("Second Organization Owner");
    const target = await registerTestUser("Foreign Member");

    const firstOrganizationId = await createTestOrganization(
      firstOwner.cookie,
    );
    const secondOrganizationId = await createTestOrganization(
      secondOwner.cookie,
    );

    const targetMembershipId = await requestMembership(
      firstOrganizationId,
      target,
    );
    await setMembershipState(targetMembershipId, "MEMBER", "ACTIVE");

    const response = await updateRole(
      secondOrganizationId,
      target.id,
      secondOwner.cookie,
      "ADMIN",
    );

    expect(response.status).toBe(404);

    await expect(
      env.flowops_db
        .prepare(
          `SELECT role, organization_id
           FROM organization_members
           WHERE id = ?`,
        )
        .bind(targetMembershipId)
        .first(),
    ).resolves.toEqual({
      role: "MEMBER",
      organization_id: firstOrganizationId,
    });
  });

  it("weist eine ungültige Zielrolle mit 400 ab", async () => {
    const owner = await registerTestUser("Organization Owner");
    const member = await registerTestUser("Organization Member");
    const organizationId = await createTestOrganization(owner.cookie);

    const membershipId = await requestMembership(organizationId, member);
    await setMembershipState(membershipId, "MEMBER", "ACTIVE");

    const response = await updateRole(
      organizationId,
      member.id,
      owner.cookie,
      "OWNER",
    );

    expect(response.status).toBe(400);
  });

  it("weist eine unbekannte Ziel-Membership mit 404 ab", async () => {
    const owner = await registerTestUser("Organization Owner");
    const unknownUser = await registerTestUser("Unknown User");
    const organizationId = await createTestOrganization(owner.cookie);

    const response = await updateRole(
      organizationId,
      unknownUser.id,
      owner.cookie,
      "ADMIN",
    );

    expect(response.status).toBe(404);
  });

  it("weist eine Anfrage ohne Session mit 401 ab", async () => {
    const owner = await registerTestUser("Organization Owner");
    const member = await registerTestUser("Organization Member");
    const organizationId = await createTestOrganization(owner.cookie);

    const response = await updateOrganizationUserRoleHandler(
      createJsonRequest(
        `http://localhost/api/organization/users/${member.id}/role?organizationId=${organizationId}`,
        "PATCH",
        { role: "ADMIN" },
      ),
      {
        params: Promise.resolve({ userId: member.id }),
      },
    );

    expect(response.status).toBe(401);
  });
});