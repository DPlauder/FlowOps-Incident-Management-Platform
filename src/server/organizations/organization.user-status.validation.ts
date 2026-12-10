import type { DisableOrganizationMemberInput } from "./organization.membership.types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateDisableOrganizationMemberInput(
  value: unknown,
): DisableOrganizationMemberInput {
  if (!isRecord(value)) {
    throw new Error("Ungültige Anfrage.");
  }

  if (value.status !== "DISABLED") {
    throw new Error(
      "Der Membership-Status muss DISABLED sein.",
    );
  }

  return {
    status: "DISABLED",
  };
}