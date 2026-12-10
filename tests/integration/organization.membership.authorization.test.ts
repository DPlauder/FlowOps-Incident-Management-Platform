import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import {
  OrganizationMembershipAuthorizationError,
  requireOrganizationMembership,
} from "../../src/server/organizations/organization.membership.service";
import { runMigrations } from "../helpers/migrate";
import {
  createTestOrganization,
  registerTestUser,
  requestMembership,
} from "../helpers/membership-request";

async function setMembershipStatus(
  membershipId: string,
  status: "ACTIVE" | "DISABLED",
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

describe("requireOrganizationMembership", () => {
  beforeAll(async () => {
    await runMigrations(env.flowops_db);
  });

  it("gibt den Kontext für eine ACTIVE-Membership zurück", async () => {
    const owner = await registerTestUser("Organization Owner");
    const member = await registerTestUser("Active Member");
    const organizationId = await createTestOrganization(owner.cookie);
    const membershipId = await requestMembership(organizationId, member);

    await setMembershipStatus(membershipId, "ACTIVE");

    await expect(
      requireOrganizationMembership(
        env.flowops_db,
        member.id,
        organizationId,
      ),
    ).resolves.toEqual({
      userId: member.id,
      organizationId,
      role: "MEMBER",
    });
  });

  it("weist eine PENDING-Membership ab", async () => {
    const owner = await registerTestUser("Organization Owner");
    const member = await registerTestUser("Pending Member");
    const organizationId = await createTestOrganization(owner.cookie);

    await requestMembership(organizationId, member);

    await expect(
      requireOrganizationMembership(
        env.flowops_db,
        member.id,
        organizationId,
      ),
    ).rejects.toBeInstanceOf(OrganizationMembershipAuthorizationError);
  });

  it("weist eine DISABLED-Membership ab", async () => {
    const owner = await registerTestUser("Organization Owner");
    const member = await registerTestUser("Disabled Member");
    const organizationId = await createTestOrganization(owner.cookie);
    const membershipId = await requestMembership(organizationId, member);

    await setMembershipStatus(membershipId, "DISABLED");

    await expect(
      requireOrganizationMembership(
        env.flowops_db,
        member.id,
        organizationId,
      ),
    ).rejects.toBeInstanceOf(OrganizationMembershipAuthorizationError);
  });

  it("weist eine fehlende Membership ab", async () => {
    const owner = await registerTestUser("Organization Owner");
    const user = await registerTestUser("Unrelated User");
    const organizationId = await createTestOrganization(owner.cookie);

    await expect(
      requireOrganizationMembership(
        env.flowops_db,
        user.id,
        organizationId,
      ),
    ).rejects.toBeInstanceOf(OrganizationMembershipAuthorizationError);
  });

  it("wertet Membership-Status je Organisation getrennt aus", async () => {
    const firstOwner = await registerTestUser("First Organization Owner");
    const secondOwner = await registerTestUser("Second Organization Owner");
    const member = await registerTestUser("Member in Multiple Organizations");

    const firstOrganizationId = await createTestOrganization(
      firstOwner.cookie,
    );
    const secondOrganizationId = await createTestOrganization(
      secondOwner.cookie,
    );

    const firstMembershipId = await requestMembership(
      firstOrganizationId,
      member,
    );

    await requestMembership(secondOrganizationId, member);

    await setMembershipStatus(firstMembershipId, "ACTIVE");

    await expect(
      requireOrganizationMembership(
        env.flowops_db,
        member.id,
        firstOrganizationId,
      ),
    ).resolves.toEqual({
      userId: member.id,
      organizationId: firstOrganizationId,
      role: "MEMBER",
    });

    await expect(
      requireOrganizationMembership(
        env.flowops_db,
        member.id,
        secondOrganizationId,
      ),
    ).rejects.toBeInstanceOf(OrganizationMembershipAuthorizationError);
  });
});