import { env } from "cloudflare:workers";
import { NextResponse } from "next/server";
import { requireAuth } from "../../../../../../server/auth/require-auth";
import {
  disableOrganizationMember,
  OrganizationMembershipAuthorizationError,
  OrganizationMembershipDeactivationError,
  OrganizationMembershipNotFoundError,
  OrganizationMembershipRoleError,
  requireOrganizationAdminMembership,
} from "../../../../../../server/organizations/organization.membership.service";
import { validateDisableOrganizationMemberInput } from "../../../../../../server/organizations/organization.user-status.validation";
import type { DisableOrganizationMemberInput } from "../../../../../../server/organizations/organization.membership.types";

function jsonError(message: string, status: number): NextResponse {
  return NextResponse.json({ error: message }, { status });
}

export async function PATCH(
  request: Request,
  context: {
    params: Promise<{ userId: string }>;
  },
): Promise<NextResponse> {
  const user = await requireAuth(request, env.flowops_db);

  if (!user) {
    return jsonError("Authentifizierung erforderlich.", 401);
  }

  const { userId } = await context.params;

  if (!userId) {
    return jsonError("Der Benutzer ist erforderlich.", 400);
  }

  const organizationId = new URL(request.url).searchParams.get(
    "organizationId",
  );

  if (!organizationId) {
    return jsonError("Eine Organisation ist erforderlich.", 400);
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return jsonError("Ungültige Anfrage.", 400);
  }

  let input: DisableOrganizationMemberInput;

  try {
    input = validateDisableOrganizationMemberInput(body);
  } catch (error) {
    if (error instanceof Error) {
      return jsonError(error.message, 400);
    }

    console.error(
      "Unbekannter Validierungsfehler bei der Membership-Deaktivierung:",
      error,
    );

    return jsonError("Interner Serverfehler aufgetreten.", 500);
  }

  if (input.status !== "DISABLED") {
    return jsonError("Der Membership-Status muss DISABLED sein.", 400);
  }

  try {
    const context = await requireOrganizationAdminMembership(
      env.flowops_db,
      user.id,
      organizationId,
    );

    const membership = await disableOrganizationMember(
      env.flowops_db,
      context,
      userId,
    );

    return NextResponse.json(membership);
  } catch (error) {
    if (
      error instanceof OrganizationMembershipAuthorizationError ||
      error instanceof OrganizationMembershipRoleError
    ) {
      return jsonError("Keine Berechtigung für diese Organisation.", 403);
    }

    if (error instanceof OrganizationMembershipNotFoundError) {
      return jsonError("Die Membership wurde nicht gefunden.", 404);
    }

    if (error instanceof OrganizationMembershipDeactivationError) {
      return jsonError(
        "Die Membership kann nicht deaktiviert werden.",
        409,
      );
    }

    console.error("Membership-Deaktivierung fehlgeschlagen:", error);
    return jsonError("Interner Serverfehler aufgetreten.", 500);
  }
}