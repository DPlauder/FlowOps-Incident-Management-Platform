import type {
  OrganizationAssignableRole,
  UpdateOrganizationUserRoleInput,
} from "./organization.membership.types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAssignableRole(value: unknown): value is OrganizationAssignableRole {
  return value === "ADMIN" || value === "MEMBER";
}

export function validateUpdateOrganizationUserRoleInput(
  value: unknown,
): UpdateOrganizationUserRoleInput {
  if (!isRecord(value)) {
    throw new Error("Ungültige Anfrage.");
  }

  if (!isAssignableRole(value.role)) {
    throw new Error(
      "Die Zielrolle muss ADMIN oder MEMBER sein.",
    );
  }

  return {
    role: value.role,
  };
}