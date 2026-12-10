import { describe, expect, it } from "vitest";
import {
  OrganizationMembershipRoleError,
  requireOrganizationRole,
} from "../../src/server/organizations/organization.membership.service";
import type { OrganizationContext } from "../../src/server/organizations/organization.membership.types";

function createContext(
  role: OrganizationContext["role"],
): OrganizationContext {
  return {
    userId: "user-1",
    organizationId: "organization-1",
    role,
  };
}

describe("requireOrganizationRole", () => {
  it("erlaubt OWNER für eine OWNER-Aktion", () => {
    const context = createContext("OWNER");

    expect(() =>
      requireOrganizationRole(context, ["OWNER"]),
    ).not.toThrow();
  });

  it("erlaubt ADMIN für eine ADMIN-Aktion", () => {
    const context = createContext("ADMIN");

    expect(() =>
      requireOrganizationRole(context, ["OWNER", "ADMIN"]),
    ).not.toThrow();
  });

  it("erlaubt MEMBER für eine allgemeine Organisationsaktion", () => {
    const context = createContext("MEMBER");

    expect(() =>
      requireOrganizationRole(context, ["OWNER", "ADMIN", "MEMBER"]),
    ).not.toThrow();
  });

  it("weist MEMBER bei einer OWNER-only-Aktion ab", () => {
    const context = createContext("MEMBER");

    expect(() =>
      requireOrganizationRole(context, ["OWNER"]),
    ).toThrow(OrganizationMembershipRoleError);
  });

  it("weist MEMBER bei einer ADMIN-Aktion ab", () => {
    const context = createContext("MEMBER");

    expect(() =>
      requireOrganizationRole(context, ["OWNER", "ADMIN"]),
    ).toThrow(OrganizationMembershipRoleError);
  });

  it("gibt den unveränderten Kontext zurück", () => {
    const context = createContext("ADMIN");

    const result = requireOrganizationRole(context, ["OWNER", "ADMIN"]);

    expect(result).toBe(context);
  });
});