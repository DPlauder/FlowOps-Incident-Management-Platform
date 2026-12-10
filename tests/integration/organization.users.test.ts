import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { GET as listOrganizationUsersHandler } from "../../src/app/api/organization/users/route";
import { runMigrations } from "../helpers/migrate";
import {
  createAdminMembership,
  createTestOrganization,
  registerTestUser,
  requestMembership,
  responseJson,
} from "../helpers/membership-request";

describe("GET /api/organization/users", () => {
  beforeAll(async () => {
    await runMigrations(env.flowops_db);
  });

  it("OWNER kann alle Mitglieder der eigenen Organisation anzeigen", async () => {
    const owner = await registerTestUser("Organization Owner");
    const joiningUser = await registerTestUser("Pending Member");
    const organizationId = await createTestOrganization(owner.cookie);

    const membershipId = await requestMembership(
      organizationId,
      joiningUser,
    );

    const response = await listOrganizationUsersHandler(
      new Request(
        `http://localhost/api/organization/users?organizationId=${organizationId}`,
        {
          method: "GET",
          headers: {
            Cookie: owner.cookie,
          },
        },
      ),
    );

    expect(response.status).toBe(200);

    const data = await responseJson<{
      items: Array<{
        membershipId: string;
        organizationId: string;
        userId: string;
        email: string;
        displayName: string;
        role: string;
        status: string;
        createdAt: string;
      }>;
    }>(response);

    expect(data.items).toContainEqual(
      expect.objectContaining({
        membershipId,
        organizationId,
        userId: joiningUser.id,
        displayName: "Pending Member",
        role: "MEMBER",
        status: "PENDING",
      }),
    );

    expect(data.items).toContainEqual(
      expect.objectContaining({
        organizationId,
        userId: owner.id,
        displayName: "Organization Owner",
        role: "OWNER",
        status: "ACTIVE",
      }),
    );
  });

  it("ADMIN kann alle Mitglieder der eigenen Organisation anzeigen", async () => {
    const owner = await registerTestUser("Organization Owner");
    const admin = await registerTestUser("Organization Admin");
    const joiningUser = await registerTestUser("Pending Member");
    const organizationId = await createTestOrganization(owner.cookie);

    await createAdminMembership(organizationId, admin.id);

    const membershipId = await requestMembership(
      organizationId,
      joiningUser,
    );

    const response = await listOrganizationUsersHandler(
      new Request(
        `http://localhost/api/organization/users?organizationId=${organizationId}`,
        {
          method: "GET",
          headers: {
            Cookie: admin.cookie,
          },
        },
      ),
    );

    expect(response.status).toBe(200);

    const data = await responseJson<{
      items: Array<{
        membershipId: string;
        organizationId: string;
        userId: string;
        role: string;
        status: string;
      }>;
    }>(response);

    expect(data.items).toContainEqual(
      expect.objectContaining({
        membershipId,
        organizationId,
        userId: joiningUser.id,
        role: "MEMBER",
        status: "PENDING",
      }),
    );
  });

  it("weist einen MEMBER mit 403 ab", async () => {
    const owner = await registerTestUser("Organization Owner");
    const member = await registerTestUser("Organization Member");
    const organizationId = await createTestOrganization(owner.cookie);

    await requestMembership(organizationId, member);

    const response = await listOrganizationUsersHandler(
      new Request(
        `http://localhost/api/organization/users?organizationId=${organizationId}`,
        {
          method: "GET",
          headers: {
            Cookie: member.cookie,
          },
        },
      ),
    );

    expect(response.status).toBe(403);
  });

  it("weist eine Anfrage ohne Session mit 401 ab", async () => {
    const owner = await registerTestUser("Organization Owner");
    const organizationId = await createTestOrganization(owner.cookie);

    const response = await listOrganizationUsersHandler(
      new Request(
        `http://localhost/api/organization/users?organizationId=${organizationId}`,
        {
          method: "GET",
        },
      ),
    );

    expect(response.status).toBe(401);
  });

  it("weist den Zugriff auf eine fremde Organisation mit 403 ab", async () => {
    const firstOwner = await registerTestUser("First Organization Owner");
    const secondOwner = await registerTestUser("Second Organization Owner");

    const firstOrganizationId = await createTestOrganization(
      firstOwner.cookie,
    );

    await createTestOrganization(secondOwner.cookie);

    const response = await listOrganizationUsersHandler(
      new Request(
        `http://localhost/api/organization/users?organizationId=${firstOrganizationId}`,
        {
          method: "GET",
          headers: {
            Cookie: secondOwner.cookie,
          },
        },
      ),
    );

    expect(response.status).toBe(403);
  });

  it("weist eine Anfrage ohne organizationId mit 400 ab", async () => {
    const owner = await registerTestUser("Organization Owner");

    const response = await listOrganizationUsersHandler(
      new Request("http://localhost/api/organization/users", {
        method: "GET",
        headers: {
          Cookie: owner.cookie,
        },
      }),
    );

    expect(response.status).toBe(400);
  });
});